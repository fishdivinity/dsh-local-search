import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { EngineError } from './errors.js'
import { MAX_OFFSET, SAMPLE_TIMEOUT_MS } from './limits.js'
import { filetimeToIso } from './time.js'
import { detect, expandHome } from './platform.js'

const ES_MAX_OUTPUT_BYTES = 8 * 1024 * 1024
const ES_MAX_STDERR_BYTES = 64 * 1024
const EXCLUDED = [/\\\$RECYCLE\.BIN\\/i, /\\System Volume Information\\/i]

let cachedEsPath

/** 按控制台代码页解码 es.exe 的 stdout（简中下是 GBK）。 */
export function decodeEs(buffer, encoding = 'gbk') {
  try {
    return new TextDecoder(encoding).decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

/** es.exe 的候选位置，按优先级排列。 */
export function esCandidates() {
  const localAppData = process.env.LOCALAPPDATA || ''
  return [
    'C:\\Program Files\\Everything\\es.exe',
    'C:\\Program Files (x86)\\Everything\\es.exe',
    localAppData ? `${localAppData}\\Microsoft\\WindowsApps\\es.exe` : '',
  ].filter(Boolean)
}

/** 从配置、环境变量、PATH 或常见安装目录解析出 es.exe。 */
export function resolveEsPath(config = {}, platform = detect()) {
  if (config.esPath) {
    // 页面的草稿校验会把 `~` 展开再判存在；这里必须用同一条规则，否则手写的 `~` 能过校验、
    // 真检索却找不到文件。
    const configured = expandHome(config.esPath, platform)
    if (!existsSync(configured)) {
      // 报用户写的那一份：展开后的绝对路径会把家目录带进模型可见的报错里。
      throw new EngineError(`es.exe not found at the configured esPath: ${config.esPath}`, 'EVERYTHING_ES_NOT_FOUND', {
        hint: 'Point esPath at the es.exe download from https://www.voidtools.com/downloads/',
      })
    }
    return configured
  }
  if (process.env.ES_PATH && existsSync(process.env.ES_PATH)) return process.env.ES_PATH
  if (cachedEsPath && existsSync(cachedEsPath)) return cachedEsPath
  for (const candidate of esCandidates()) {
    if (existsSync(candidate)) {
      cachedEsPath = candidate
      return candidate
    }
  }
  try {
    const output = execFileSync('where.exe', ['es.exe'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2000,
    })
    const first = output.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
    if (first && existsSync(first)) {
      cachedEsPath = first
      return first
    }
  } catch {
    // where.exe 不可用或什么也没找到；继续往下走。
  }
  throw new EngineError('es.exe was not found', 'EVERYTHING_ES_NOT_FOUND', {
    hint: 'Install es.exe (https://www.voidtools.com/downloads/), add it to PATH, or set esPath in the plugin config.',
  })
}

/**
 * `buildEsArgs` / `searchFiles` 的入参。查询缺了报 `INVALID_ARGUMENT`，所以标可选。
 * @typedef {object} EsSearchOptions
 * @property {string} [query] - 模型给的查询文本
 * @property {string} [dir] - 只在这一个绝对目录里找
 * @property {number} [limit] - 每页条数上限
 * @property {number} [offset] - 从第几条开始（`-viewport-offset`），0 表示首页
 */

/**
 * 校验 `dir` 是不是一个存在的绝对目录。
 *
 * 检索和计数都要用它：两边的路径规则必须一样，否则总数和这一页对不上。
 * @param {string|undefined} dir - 调用方给的绝对目录
 * @returns {string|undefined} 可以交给 `-path` 的值
 */
function checkedDir(dir) {
  if (!dir) return undefined
  if (!isAbsolute(dir) || !existsSync(dir)) {
    throw new EngineError(`dir is not an existing absolute directory: ${dir}`, 'ROOT_NOT_FOUND')
  }
  return dir
}

/**
 * 跑 es.exe 的传输参数；`esPath` 缺省时由 `resolveEsPath` 现解析。
 * @typedef {object} EsTransport
 * @property {string} [esPath] - es.exe 路径
 * @property {number} [timeoutMs] - 进程截止时间
 * @property {AbortSignal} [signal] - 调用方的取消信号
 * @property {string} [encoding] - stdout/stderr 的代码页
 */

/**
 * 拼出固定、只读的 es.exe argv。模型给的文本永远放在 `--` 之后。
 *
 * `offset` 只有大于 0 时才落成 `-viewport-offset`：旧版 es.exe 不认这个开关，首页检索不该
 * 平白多出一项。
 *
 * `-n` 是窗口的**终点**而不是每页条数：实测 `-n 10 -viewport-offset 5` 只返回第 5–9 条。
 * 所以翻页时必须传 `offset + limit`，只传 limit 会让第二页起一律为空。
 * @param {EsSearchOptions} [options]
 * @returns {string[]} 可以直接交给 spawn 的 argv
 */
export function buildEsArgs({ query, limit = 20, dir, offset = 0 } = {}) {
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new EngineError('query must be a non-empty string', 'INVALID_ARGUMENT')
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new EngineError('limit must be a positive integer', 'INVALID_ARGUMENT')
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new EngineError('offset must be a non-negative integer', 'INVALID_ARGUMENT')
  }
  if (offset > MAX_OFFSET) {
    throw new EngineError(`offset must be at most ${MAX_OFFSET}`, 'INVALID_ARGUMENT', {
      hint: 'Narrow the query instead of paging that deep.',
    })
  }
  const scoped = checkedDir(dir)
  const args = ['-n', String(offset > 0 ? offset + limit : limit), '-json', '-size', '-date-modified']
  if (offset > 0) args.push('-viewport-offset', String(offset))
  if (scoped) args.push('-path', scoped)
  args.push('--', query)
  return args
}

/**
 * 计数请求的 argv：与检索共用同一个 `-path` 与 `--` 之后的 query，只把窗口换成计数开关。
 * @param {{query?: string, dir?: string}} [options] - 同 {@link buildEsArgs} 的查询与目录
 * @returns {string[]} 可以直接交给 spawn 的 argv
 */
export function buildCountArgs({ query, dir } = {}) {
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new EngineError('query must be a non-empty string', 'INVALID_ARGUMENT')
  }
  const scoped = checkedDir(dir)
  const args = ['-get-result-count']
  if (scoped) args.push('-path', scoped)
  args.push('--', query)
  return args
}

/**
 * 读 `-get-result-count` 的答案：取最后一行整数。
 *
 * 出错时 es.exe 会在 stdout 上留下别的文字，所以非数字一律当计数失败——宁可只报本页，也不
 * 把一段错误信息读成 0。
 * @param {string} text - es.exe 的 stdout
 * @returns {number|undefined} 匹配条数，读不出来时为 undefined
 */
export function parseEsCount(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const last = lines[lines.length - 1]
  if (typeof last !== 'string' || !/^\d+$/.test(last)) return undefined
  const value = Number(last)
  return Number.isSafeInteger(value) ? value : undefined
}

/**
 * 问一次「这个 query 一共多少条」。读不到就返回 undefined，因为总数只是附加信息，缺了也不该让检索失败。
 *
 * 它有自己的 2 秒上限：万一 `-get-result-count` 卡住，只丢总数，不能让这次检索跟着超时。
 * @param {EsSearchOptions & EsTransport & {runText?: typeof runEsText}} [options]
 * @returns {Promise<number|undefined>} 总数，或读不出来时 undefined
 */
export async function countFiles({ query, dir, esPath, timeoutMs, signal, encoding, runText = runEsText } = {}) {
  const executable = esPath || resolveEsPath({})
  const budget = Math.min(timeoutMs ?? SAMPLE_TIMEOUT_MS, SAMPLE_TIMEOUT_MS)
  try {
    const text = await runText(buildCountArgs({ query, dir }), {
      esPath: executable,
      timeoutMs: budget,
      signal,
      encoding,
    })
    return parseEsCount(text)
  } catch {
    return undefined
  }
}

/**
 * 带缓冲上限、超时与取消地跑 es.exe。
 * @param {string[]} args - `buildEsArgs` 拼出来的 argv
 * @param {EsTransport} [options]
 * @returns {Promise<string>} 去掉首尾空白的 stdout
 */
export function runEsText(args, { esPath, timeoutMs = 15000, signal, encoding = 'gbk' } = {}) {
  return new Promise((resolve, reject) => {
    const executable = esPath || resolveEsPath({})
    let settled = false
    let timer
    let child

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
    const finish = (error, text) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve(text)
    }
    const stop = (error) => {
      try {
        child?.kill()
      } catch {
        // 进程已经没了。
      }
      finish(error)
    }
    const onAbort = () =>
      stop(new EngineError('Everything search was aborted', 'EVERYTHING_ABORTED'))

    if (signal?.aborted) {
      onAbort()
      return
    }

    try {
      child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      finish(
        new EngineError(`cannot start es.exe: ${error.message}`, 'EVERYTHING_DOWN', {
          cause: error,
          hint: 'Check that Everything/es.exe is installed and that esPath is correct.',
        }),
      )
      return
    }

    const stdout = []
    const stderr = []
    let stdoutBytes = 0
    let stderrBytes = 0

    timer = setTimeout(() => {
      stop(new EngineError('Everything search timed out', 'EVERYTHING_TIMEOUT', { hint: 'Narrow the query or raise timeoutMs.' }))
    }, timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.on('data', (chunk) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > ES_MAX_OUTPUT_BYTES) {
        stop(new EngineError('Everything output exceeded 8 MB', 'EVERYTHING_TOO_LARGE', { hint: 'Narrow the query.' }))
        return
      }
      stdout.push(chunk)
    })
    child.stderr.on('data', (chunk) => {
      if (stderrBytes >= ES_MAX_STDERR_BYTES) return
      stderrBytes += chunk.length
      stderr.push(chunk)
    })
    child.on('error', /** @param {NodeJS.ErrnoException} error */ (error) => {
      const code = error.code === 'ENOENT' ? 'EVERYTHING_ES_NOT_FOUND' : 'EVERYTHING_DOWN'
      stop(
        new EngineError(`cannot start es.exe: ${error.message}`, code, {
          cause: error,
          hint: 'Start the Everything executable and verify esPath.',
        }),
      )
    })
    child.on('close', (code) => {
      const output = decodeEs(Buffer.concat(stdout), encoding).trim()
      if (isFailedExit(code, output)) {
        const detail = decodeEs(Buffer.concat(stderr), encoding).trim()
        return finish(
          new EngineError(`es.exe exited ${code}${detail ? `: ${detail}` : ''}`, 'EVERYTHING_DOWN', {
            hint: 'Start the Everything executable, then retry.',
          }),
        )
      }
      finish(undefined, output)
    })
  })
}

/**
 * es.exe 这次退出是「没有答案」还是「没有命中」。
 *
 * es.exe 对「什么也没匹配到」和「连接失败」都用 exit 1，光看 code 判不出来；stdout 为空而
 * stderr 有内容才是失败，其余都算有结果。
 * @param {number} code - 进程的退出码
 * @param {string} output - 去掉首尾空白的 stdout
 * @returns 这次调用没有拿到可用答案时为 true
 */
export function isFailedExit(code, output) {
  return code !== 0 && (code !== 1 || output === '')
}

/**
 * 把 es.exe 的 `-json` 输出解析成行，这一步在任何排除过滤之前。
 *
 * 每一行都必须带 `filename`。悄悄丢掉没有名字的行会让这一页比 es.exe 实际返回的少，
 * 翻页位置和「还有没有下一页」也就跟着算错，所以宁可整条报错。
 * @param {string} text - es.exe 的 stdout
 * @returns {Array<{path: string, size?: number, modified?: string}>} 解析出来的行
 */
export function parseEsJson(text) {
  if (!text || text.trim().length === 0) return []
  let rows
  try {
    rows = JSON.parse(text)
  } catch (error) {
    throw new EngineError('es.exe returned unparsable JSON', 'EVERYTHING_BAD_OUTPUT', { cause: error })
  }
  if (!Array.isArray(rows)) {
    throw new EngineError('es.exe JSON output was not an array', 'EVERYTHING_BAD_OUTPUT')
  }
  const nameless = rows.findIndex((row) => !row || typeof row.filename !== 'string')
  if (nameless !== -1) {
    throw new EngineError(`es.exe row ${nameless + 1} has no filename`, 'EVERYTHING_BAD_OUTPUT', {
      hint: 'Point esPath at the official es.exe, then retry.',
    })
  }
  return rows.map((row) => {
    const item = { path: row.filename }
    if (typeof row.size === 'number') item.size = row.size
    const modified = filetimeToIso(row.date_modified)
    if (modified) item.modified = modified
    return item
  })
}

/**
 * 丢掉落在我们从不暴露的索引里的行。
 * @param {Array<{path: string}>} rows - 已解析的行
 * @returns {Array<{path: string}>} 工具可以返回的行
 */
export function withoutExcludedPaths(rows) {
  return rows.filter((row) => !EXCLUDED.some((re) => re.test(row.path)))
}

/** Everything.exe 的候选位置，按优先级排列。 */
export function everythingCandidates() {
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  return [`${programFiles}\\Everything\\Everything.exe`, `${programFilesX86}\\Everything\\Everything.exe`]
}

/**
 * Everything 本身装了没有，与 es.exe 无关。
 *
 * 服务不存在时 `sc query` 退出码非零，这是本地化的 Windows 控制台下唯一还立得住的信号。装在
 * Program Files 之外（或便携版）只能靠那个服务找到，所以一个根本没能跑起来的检查报
 * `known: false`，而不是断言「没装」。
 * @returns {{installed: boolean, via?: 'exe'|'service', known: boolean}} 安装证据
 */
export function everythingInstalled() {
  for (const candidate of everythingCandidates()) {
    if (existsSync(candidate)) return { installed: true, via: 'exe', known: true }
  }
  try {
    execFileSync('sc.exe', ['query', 'Everything'], { encoding: 'utf8', windowsHide: true, timeout: 2000 })
    return { installed: true, via: 'service', known: true }
  } catch (error) {
    // `status` 是数字说明 sc.exe 跑起来了、服务确实不在；spawn 失败（EPERM、ENOENT）说明不了
    // 这台机器的任何事。
    const ran = typeof error?.status === 'number'
    return { installed: false, known: ran }
  }
}

/**
 * 通过 Everything 检索文件名/路径。只有这一页装满了（说明可能还有更多）才多问一次总数，
 * 大约 10–30 ms；问不到就只少了 `total`，这一页照常返回。
 *
 * 翻页的位置按**过滤前**的行数算：`es.exe` 的 `-viewport-offset` 数的就是过滤前的行，
 * 用过滤后的条数会算偏，下一页会重复、最后一页还会误报「还有更多」。
 * @param {EsSearchOptions & EsTransport & {runText?: typeof runEsText, count?: typeof countFiles}} [options]
 * @returns {Promise<{items: Array<object>, truncated: boolean, total?: number, nextOffset?: number}>} 过滤掉排除目录之后的那一页
 */
export async function searchFiles({
  query, dir, limit = 20, offset = 0, esPath, timeoutMs, signal, encoding, runText = runEsText, count = countFiles,
} = {}) {
  // 先拼参数：`offset` 不合法时要在解析 es.exe 之前就报 INVALID_ARGUMENT。
  const args = buildEsArgs({ query, dir, limit, offset })
  const executable = esPath || resolveEsPath({})
  const text = await runText(args, { esPath: executable, timeoutMs, signal, encoding })
  const rows = parseEsJson(text)
  // 一页最多 limit 行。更多就说明这个 es.exe 没按「-n 是窗口终点」解释（有的旧版会把 -n 当成
  // 「从起点数几行」，还有的干脆忽略 -viewport-offset）：继续算下去会跳页或返回超大页，所以
  // 直接报错，把「换个 es.exe」说清楚，而不是让分页悄悄错位。
  if (rows.length > limit) {
    throw new EngineError(`es.exe returned ${rows.length} rows for a page of ${limit}`, 'EVERYTHING_BAD_OUTPUT', {
      hint: 'This es.exe may not support -viewport-offset; upgrade es.exe (https://www.voidtools.com/downloads/).',
    })
  }
  // 用过滤前的行数判断「可能还有更多」：一整页都落在 $RECYCLE.BIN 时，这一页会变成空的，
  // 但总数恰恰是唯一能说清「本来有命中」的东西。
  const capped = rows.length >= limit
  const total = capped ? await count({ query, dir, esPath: executable, timeoutMs, signal, encoding, runText }) : undefined
  const items = withoutExcludedPaths(rows)
  const nextOffset = offset + rows.length
  const truncated = typeof total === 'number' ? total > nextOffset : capped
  const result = { items, truncated }
  if (typeof total === 'number') result.total = total
  // 只在还有下一页时给：最后一页给了只会让人多翻一次空页。
  if (truncated) result.nextOffset = nextOffset
  return result
}

/**
 * 读正在运行的 Everything 版本。
 * @param {EsTransport} [options]
 * @returns {Promise<string>} 版本串
 */
async function getEsVersion({ esPath, timeoutMs, signal, encoding } = {}) {
  const executable = esPath || resolveEsPath({})
  const text = await runEsText(['-get-everything-version'], { esPath: executable, timeoutMs, signal, encoding })
  if (!text) throw new EngineError('Everything version probe returned nothing', 'EVERYTHING_DOWN')
  return text
}

/**
 * 一次 Everything 探测落成哪一态、哪种修法。
 *
 * `missing-tool` 只有「es.exe 找不到」这一种；缺的是 es.exe 还是整个 Everything，只能由安装证据
 * （{@link everythingInstalled}）分辨，页面照 `detail` 选修法句子。取消与超时都不算「没在运行」，
 * 也没有「哪一环坏了」可说，所以归 `down` + `unknown`：给它一个 `not-running` 会让人去查一个没坏的东西。
 * @param {string} code - 探测产生的错误码
 * @param {{installed: boolean, known: boolean}} [presence] - 安装证据；只有 ES_NOT_FOUND 用得上
 * @returns {{state: string, detail: string}} 四态与细分
 */
export function classifyEverything(code, presence) {
  if (code === 'EVERYTHING_ES_NOT_FOUND') {
    if (!presence?.known) return { state: 'missing-tool', detail: 'unknown' }
    if (!presence.installed) return { state: 'missing-tool', detail: 'not-installed' }
    return { state: 'missing-tool', detail: 'es-missing' }
  }
  // 超时不是「没在运行」：可能是正忙或刚启动，说成没运行会把人引去查一个没坏的东西。
  if (typeof code === 'string' && code.endsWith('_TIMEOUT')) return { state: 'down', detail: 'unknown' }
  return { state: 'down', detail: typeof code === 'string' && code.endsWith('_ABORTED') ? 'unknown' : 'not-running' }
}

/**
 * 探测 Everything 一次，永不抛异常。
 *
 * 起不来、超时、输出坏了、被取消都合成 `down`：页面能给的只有「去把它启动起来」。
 * `versionProbe` / `presence` 是测试注入点（真实实现要 spawn `es.exe`、跑 `sc.exe`）。
 * @param {object} [args] - esPath / timeoutMs / signal / encoding / versionProbe / presence
 * @returns {Promise<object>} `ready` 带 `version` / `path`，其余四态带 `code` / `message`
 */
export async function probe({ esPath, timeoutMs, signal, encoding, versionProbe = getEsVersion, presence = everythingInstalled } = {}) {
  try {
    // 先解析路径：起不来是 `down`，路径本身就是 `missing-tool`，两者页面要的建议不同。
    const executable = resolveEsPath({ esPath })
    const version = await versionProbe({ esPath: executable, timeoutMs, signal, encoding })
    return { state: 'ready', version, path: executable }
  } catch (error) {
    const code = error?.code || 'EVERYTHING_DOWN'
    // 安装证据要跑一次 sc.exe，只有「找不到 es.exe」这一条才用得上它。
    const verdict = classifyEverything(code, code === 'EVERYTHING_ES_NOT_FOUND' ? presence() : undefined)
    return { ...verdict, code, message: error?.message }
  }
}
