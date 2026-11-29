import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EngineError } from '../lib/errors.js'
import { SAMPLE_TIMEOUT_MS } from '../lib/limits.js'
import {
  buildCountArgs,
  buildEsArgs,
  classifyEverything,
  countFiles,
  decodeEs,
  esCandidates,
  everythingCandidates,
  isFailedExit,
  parseEsCount,
  parseEsJson,
  probe,
  resolveEsPath,
  searchFiles,
  withoutExcludedPaths,
} from '../lib/everything.js'

test('buildEsArgs keeps the model text after -- and scopes with -path', () => {
  const dir = process.cwd()
  assert.deepEqual(buildEsArgs({ query: '*.md', limit: 5, dir }), [
    '-n',
    '5',
    '-json',
    '-size',
    '-date-modified',
    '-path',
    dir,
    '--',
    '*.md',
  ])
})

test('buildEsArgs cannot turn a query into a switch', () => {
  const args = buildEsArgs({ query: '-exit', limit: 1 })
  assert.equal(args[args.length - 2], '--')
  assert.equal(args[args.length - 1], '-exit')
  assert.ok(!args.includes('-export-json'))
})

test('buildEsArgs rejects empty queries and missing dirs', () => {
  assert.throws(() => buildEsArgs({ query: '   ' }), /non-empty/)
  assert.throws(() => buildEsArgs({ query: 'x', dir: 'D:\\no-such-dir-xyz' }), /existing absolute directory/)
})

test('buildEsArgs ends the window at offset + limit and only adds -viewport-offset when it pages', () => {
  // es.exe 的 -n 是窗口终点：-n 10 -viewport-offset 5 只回第 5–9 条，所以翻页要传 7。
  assert.deepEqual(buildEsArgs({ query: 'x', limit: 2, offset: 5 }), [
    '-n',
    '7',
    '-json',
    '-size',
    '-date-modified',
    '-viewport-offset',
    '5',
    '--',
    'x',
  ])
  // 首页（0）不该多一项：旧版 es.exe 不认这个开关。
  assert.equal(buildEsArgs({ query: 'x', offset: 0 }).includes('-viewport-offset'), false)
  assert.throws(() => buildEsArgs({ query: 'x', offset: -1 }), /offset/)
  assert.throws(() => buildEsArgs({ query: 'x', offset: 1.5 }), /offset/)
})

test('the count request uses the same -path and -- query as the search', () => {
  const dir = process.cwd()
  const count = buildCountArgs({ query: '*.md', dir })
  assert.deepEqual(count, ['-get-result-count', '-path', dir, '--', '*.md'])
  const search = buildEsArgs({ query: '*.md', dir, limit: 5, offset: 10 })
  // 计数与检索必须同构，否则两边的数字对不上。
  assert.deepEqual(search.slice(search.indexOf('-path'), search.indexOf('--') + 2), count.slice(1))
  assert.equal(count.includes('-viewport-offset'), false, 'the total does not depend on the page')
  assert.throws(() => buildCountArgs({ query: ' ' }), /non-empty/)
})

test('parseEsCount takes the last integer line and refuses anything else', () => {
  assert.equal(parseEsCount('315'), 315)
  assert.equal(parseEsCount('Everything is starting…\n12\r\n'), 12)
  assert.equal(parseEsCount('12\nno more'), undefined)
  assert.equal(parseEsCount(''), undefined)
  // 出错时 es.exe 的 stdout 上会留下文字：宁可让总数缺席，也不能把它读成 0。
  assert.equal(parseEsCount('Error 8: Unable to connect to Everything'), undefined)
})

/** 造一页 `-json` 输出；`limit` 与返回行数一起决定「可能还有更多」。 */
function esRows(count, prefix = 'D:\\docs\\file') {
  return JSON.stringify(Array.from({ length: count }, (_, index) => ({
    filename: `${prefix}${index}.txt`,
    size: index,
    date_modified: 134368593493822223,
  })))
}

test('searchFiles asks for the total only when the raw window is full', async () => {
  const calls = []
  const counted = []
  const result = await searchFiles({
    query: 'x',
    limit: 2,
    esPath: process.execPath,
    runText: async (args) => {
      calls.push(args)
      return esRows(2)
    },
    count: async (options) => {
      counted.push(options.query)
      return 42
    },
  })
  assert.equal(calls.length, 1)
  assert.deepEqual(counted, ['x'])
  assert.deepEqual({ items: result.items.length, truncated: result.truncated, total: result.total }, {
    items: 2,
    truncated: true,
    total: 42,
  })
})

test('searchFiles leaves the total alone when the page cannot be capped', async () => {
  let counted = 0
  const result = await searchFiles({
    query: 'x',
    limit: 20,
    esPath: process.execPath,
    runText: async () => esRows(2),
    count: async () => {
      counted += 1
      return 42
    },
  })
  assert.equal(counted, 0, 'a short page cannot be truncated: no extra process')
  assert.equal('total' in result, false)
  assert.equal(result.truncated, false)
})

test('a failed count leaves the page usable and the total absent', async () => {
  // 计数超时/失败/Everything 未运行都走这里：只报本页，不把检索变成错误。
  const result = await searchFiles({
    query: 'x',
    limit: 2,
    esPath: process.execPath,
    runText: async () => esRows(2),
    count: async () => undefined,
  })
  assert.equal(result.items.length, 2)
  assert.equal(result.truncated, true, 'a full window still means more may exist')
  assert.equal('total' in result, false)
})

test('an excluded row does not hide the fact that the window was full', async () => {
  const rows = JSON.stringify([
    { filename: 'D:\\$RECYCLE.BIN\\x.txt', size: 1 },
    { filename: 'D:\\docs\\a.txt', size: 2 },
  ])
  const result = await searchFiles({
    query: 'x',
    limit: 2,
    esPath: process.execPath,
    runText: async () => rows,
    count: async () => 5,
  })
  assert.deepEqual(result.items.map((item) => item.path), ['D:\\docs\\a.txt'])
  assert.equal(result.total, 5)
  assert.equal(result.truncated, true)
  // 下一页从原始窗口末尾开始，不是从过滤后剩下的一条开始。
  assert.equal(result.nextOffset, 2)
})

test('successive offset pages cover the result set without gaps or duplicates', async () => {
  // 夹具按 `-viewport-offset` 与 `-n` 切同一份数据，模拟 es.exe 的分页语义。
  const all = Array.from({ length: 5 }, (_, index) => ({ filename: `D:\\docs\\f${index}.txt` }))
  const runText = async (args) => {
    const at = args.indexOf('-viewport-offset')
    const offset = at === -1 ? 0 : Number(args[at + 1])
    const end = Number(args[args.indexOf('-n') + 1])
    return JSON.stringify(all.slice(offset, end))
  }
  const seen = []
  let offset = 0
  for (let page = 0; page < 4; page += 1) {
    const result = await searchFiles({
      query: 'x',
      limit: 2,
      offset,
      esPath: process.execPath,
      runText,
      count: async () => all.length,
    })
    seen.push(...result.items.map((item) => item.path))
    if (!result.truncated) break
    offset = result.nextOffset
  }
  assert.deepEqual(seen, all.map((row) => row.filename))
})

test('paging with excluded rows follows the raw window, not the filtered count', async () => {
  // 回归：`-viewport-offset` 按过滤前的行数编号。若下一页起点用过滤后的条数算，第二页会把
  // 已经看过的 a.txt 再返回一次；截断判断也会在已经到底时仍说还有更多。
  const raw = [
    { filename: 'D:\\$RECYCLE.BIN\\x.txt' },
    { filename: 'D:\\docs\\a.txt' },
    { filename: 'D:\\docs\\b.txt' },
  ]
  const runText = async (args) => {
    const at = args.indexOf('-viewport-offset')
    const offset = at === -1 ? 0 : Number(args[at + 1])
    const end = Number(args[args.indexOf('-n') + 1])
    return JSON.stringify(raw.slice(offset, end))
  }
  const first = await searchFiles({
    query: 'x', limit: 2, offset: 0, esPath: process.execPath, runText, count: async () => raw.length,
  })
  assert.deepEqual(first.items.map((item) => item.path), ['D:\\docs\\a.txt'])
  assert.equal(first.truncated, true)
  assert.equal(first.nextOffset, 2, 'the next page starts after the excluded row')

  const second = await searchFiles({
    query: 'x', limit: 2, offset: first.nextOffset, esPath: process.execPath, runText, count: async () => raw.length,
  })
  assert.deepEqual(second.items.map((item) => item.path), ['D:\\docs\\b.txt'])
  assert.equal(second.truncated, false, 'the raw window reached the end')
  assert.equal('nextOffset' in second, false, 'the last page has no next page to name')
})

test('the count call gets its own short budget instead of the tool deadline', async () => {
  // 附加信息的调用挂起时只能让 total 缺席，不能让本来能返回本页的检索超时。
  let seen
  const total = await countFiles({
    query: 'x',
    esPath: process.execPath,
    timeoutMs: 30000,
    runText: async (_args, options) => {
      seen = options.timeoutMs
      return '7'
    },
  })
  assert.equal(total, 7)
  assert.equal(seen, SAMPLE_TIMEOUT_MS)
})

test('an offset page is passed to es.exe and accounted for in truncated', async () => {
  const calls = []
  const result = await searchFiles({
    query: 'x',
    limit: 2,
    offset: 1,
    esPath: process.execPath,
    runText: async (args) => {
      calls.push(args)
      return esRows(2)
    },
    count: async () => 4,
  })
  assert.ok(calls[0].includes('-viewport-offset'))
  assert.equal(calls[0][calls[0].indexOf('-viewport-offset') + 1], '1')
  // 总数 4 条、从第 1 条起取 2 条：后面还有一条，下一页从原始第 3 条开始。
  assert.equal(result.truncated, true)
  assert.equal(result.nextOffset, 3)
})

test('an offset past the end answers an empty page that is not truncated', async () => {
  const result = await searchFiles({
    query: 'x',
    limit: 2,
    offset: 10,
    esPath: process.execPath,
    runText: async () => '[]',
    count: async () => 3,
  })
  assert.deepEqual(result, { items: [], truncated: false })
})

test('an offset beyond the paging ceiling is refused before es.exe runs', () => {
  // offset 会直接进 `-n`，没有上限时一个手滑的 1e9 会让 es.exe 去物化十亿级结果。
  assert.throws(() => buildEsArgs({ query: 'x', offset: 10001 }), /at most 10000/)
  assert.doesNotThrow(() => buildEsArgs({ query: 'x', offset: 10000 }))
})

test('a page that comes back longer than requested is an error, not a mis-page', async () => {
  // 旧版 / 异常 es.exe 可能把 `-n` 解释成「从起点数几行」，于是这一页会多出行来。
  await assert.rejects(
    searchFiles({ query: 'x', limit: 2, esPath: process.execPath, runText: async () => esRows(3), count: async () => 10 }),
    /returned 3 rows for a page of 2/,
  )
})

test('parseEsJson maps every row and leaves the exclusion filter to its caller', () => {
  const json = JSON.stringify([
    { filename: 'D:\\docs\\a.pdf', size: 10, date_modified: 134368593493822223 },
    { filename: 'D:\\$RECYCLE.BIN\\x.pdf', size: 1, date_modified: 1 },
    { filename: 'D:\\System Volume Information\\y.pdf', size: 1, date_modified: 1 },
  ])
  const rows = parseEsJson(json)
  // 上限在过滤之前就量过了，所以解析这一层必须原样留下全部行。
  assert.equal(rows.length, 3)
  assert.equal(rows[0].path, 'D:\\docs\\a.pdf')
  assert.equal(rows[0].size, 10)
  assert.match(rows[0].modified, /^\d{4}-\d{2}-\d{2}T/)
  assert.deepEqual(withoutExcludedPaths(rows).map((row) => row.path), ['D:\\docs\\a.pdf'])
})

test('parseEsJson refuses a row without a filename instead of dropping it', () => {
  // 丢掉没有名字的行会让这一页比 es.exe 实际返回的少：翻页位置和「还有下一页」都会算错，
  // 而且那个文件再也翻不到。所以这里必须整条报错。
  assert.throws(() => parseEsJson('[{"filename":"D:\\\\docs\\\\a.txt"},{}]'), /row 2 has no filename/)
  assert.throws(() => parseEsJson('[null]'), /has no filename/)
  assert.throws(() => parseEsJson('[{"filename":42}]'), /has no filename/)
  // 全是合法行时照旧原样通过。
  assert.equal(parseEsJson('[{"filename":"D:\\\\a.txt"}]').length, 1)
})

test('an empty stdout makes exit 1 a failure, a real answer keeps it a result', () => {
  // es.exe 在「没有命中」和「连不上 Everything」时都退 1，只能靠 stdout 分辨。
  assert.equal(isFailedExit(0, ''), false)
  assert.equal(isFailedExit(1, '[]'), false)
  assert.equal(isFailedExit(1, ''), true)
  assert.equal(isFailedExit(2, '[]'), true)
})

test('everythingCandidates names both Program Files locations', () => {
  const candidates = everythingCandidates()
  assert.equal(candidates.length, 2)
  assert.ok(candidates.every((path) => path.endsWith('Everything\\Everything.exe')))
})

test('parseEsJson handles empty output and rejects non-arrays', () => {
  assert.deepEqual(parseEsJson(''), [])
  assert.throws(() => parseEsJson('{"x":1}'), /not an array/)
  assert.throws(() => parseEsJson('not json'), /unparsable/)
})

test('decodeEs decodes GBK output when the runtime supports it', { skip: !supportsGbk() }, () => {
  const bytes = Buffer.from([0xb7, 0xbd, 0xb0, 0xb8, 0xc9, 0xe8, 0xbc, 0xc6])
  assert.equal(decodeEs(bytes, 'gbk'), '方案设计')
})

test('esCandidates points at common install locations', () => {
  const candidates = esCandidates()
  assert.ok(candidates.some((path) => path.endsWith('Everything\\es.exe')))
})

test('a missing es.exe is missing-tool, and the install evidence picks the fix', () => {
  assert.deepEqual(classifyEverything('EVERYTHING_ES_NOT_FOUND', { installed: true, known: true }), {
    state: 'missing-tool',
    detail: 'es-missing',
  })
  assert.deepEqual(classifyEverything('EVERYTHING_ES_NOT_FOUND', { installed: false, known: true }), {
    state: 'missing-tool',
    detail: 'not-installed',
  })
  // 让一个已经装了的人去安装，比给一句含糊的提示更糟。
  assert.deepEqual(classifyEverything('EVERYTHING_ES_NOT_FOUND', { installed: false, known: false }), {
    state: 'missing-tool',
    detail: 'unknown',
  })
})

test('everything else es.exe does is down, whatever is installed', () => {
  for (const code of ['EVERYTHING_DOWN', 'EVERYTHING_BAD_OUTPUT', 'EVERYTHING_TOO_LARGE']) {
    assert.deepEqual(classifyEverything(code, { installed: true, known: true }), { state: 'down', detail: 'not-running' }, code)
  }
  // 超时与取消都没有「哪一环坏了」可说：报 not-running 会让人去查一个没坏的东西。
  for (const code of ['EVERYTHING_TIMEOUT', 'EVERYTHING_ABORTED']) {
    assert.deepEqual(classifyEverything(code, { installed: true, known: true }), {
      state: 'down',
      detail: 'unknown',
    }, code)
  }
})

test('probe answers ready with the version es.exe reported and the path it resolved', async () => {
  const result = await probe({ esPath: process.execPath, versionProbe: async () => '1.4.1.1026' })
  assert.deepEqual(result, { state: 'ready', version: '1.4.1.1026', path: process.execPath })
})

test('probe reports a missing es.exe without leaking the hint', async () => {
  const missing = process.platform === 'win32' ? 'C:\\no-such-dir-xyz\\es.exe' : '/no-such-dir-xyz/es.exe'
  const result = await probe({ esPath: missing, presence: () => ({ installed: true, via: 'exe', known: true }) })
  assert.equal(result.state, 'missing-tool')
  assert.equal(result.detail, 'es-missing')
  assert.equal(result.code, 'EVERYTHING_ES_NOT_FOUND')
  assert.match(result.message, /es\.exe/)
  // `EngineError.hint` 不进工具返回，所以也不能从探针里漏出来。
  assert.equal('hint' in result, false)
})

test('probe reports a broken es.exe run as down and keeps a cancellation its own code', async () => {
  const broken = await probe({
    esPath: process.execPath,
    versionProbe: async () => {
      throw new EngineError('Everything version probe returned nothing', 'EVERYTHING_DOWN')
    },
  })
  assert.deepEqual(broken, {
    state: 'down',
    detail: 'not-running',
    code: 'EVERYTHING_DOWN',
    message: 'Everything version probe returned nothing',
  })

  const cancelled = await probe({
    esPath: process.execPath,
    versionProbe: async () => {
      throw new EngineError('Everything search was aborted', 'EVERYTHING_ABORTED')
    },
  })
  assert.deepEqual(cancelled, {
    state: 'down',
    detail: 'unknown',
    code: 'EVERYTHING_ABORTED',
    message: 'Everything search was aborted',
  })
})

test('resolves a hand-written ~ in esPath through the platform home', () => {
  // 页面草稿校验会展开 `~`；工具侧不展开的话，手写 profile 能过校验、每次检索却都找不到文件。
  const dir = mkdtempSync(join(tmpdir(), 'dsh-es-'))
  try {
    const file = join(dir, 'es.exe')
    writeFileSync(file, '')
    const platform = { pathStyle: process.platform === 'win32' ? 'windows' : 'posix', home: dir }
    assert.equal(resolveEsPath({ esPath: '~/es.exe' }, platform), file)
    assert.throws(
      () => resolveEsPath({ esPath: '~/missing.exe' }, platform),
      (error) => error instanceof EngineError && error.code === 'EVERYTHING_ES_NOT_FOUND',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

function supportsGbk() {
  try {
    new TextDecoder('gbk')
    return true
  } catch {
    return false
  }
}
