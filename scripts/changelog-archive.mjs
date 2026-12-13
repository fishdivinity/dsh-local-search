#!/usr/bin/env node
/**
 * 按滚动窗口把过老的版本从根 CHANGELOG 挪进 docs/ 的归档文件。
 *
 * 根文件保留最近五个版本（minor / patch 一样算）；出现第六个就把最老的挪走，
 * 一次到位，免得「该裁了」靠人记。
 * 挪走的条目把相对链接钉到那一版的 tag：归档要一直读得到，而仓库里的文件会改名。
 *
 * 发布前在本机跑一次；`--check` 只判断，不改盘。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LINK, isAbsoluteTarget } from './expand-release-links.mjs'

/** 根文件保留最近几个版本；minor 与 patch 都算一个。 */
const KEEP = 5

/**
 * 两份日志与它们各自的归档：标题与根文件的指针文案跟语言走，规则共用。
 *
 * `pointer` 里的版本是「归档里最新的一版」，根文件末尾那句要跟着它变。
 */
export const TARGETS = [
  {
    source: 'CHANGELOG.md',
    archive: 'docs/CHANGELOG-archive.md',
    title: (range) => `# CHANGELOG 归档（${range}）`,
    pointer: (version) => `更早的版本（${version} 及以前）在 [docs/CHANGELOG-archive.md](docs/CHANGELOG-archive.md)。`,
  },
  {
    source: 'CHANGELOG.en.md',
    archive: 'docs/CHANGELOG-archive.en.md',
    title: (range) => `# Changelog archive (${range})`,
    pointer: (version) => `Versions up to ${version} live in [docs/CHANGELOG-archive.en.md](docs/CHANGELOG-archive.en.md).`,
  },
]

/** 一个版本节的标题，例如 `## 0.5.1 — 2026-12-10`。 */
const SECTION = /^## (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s+—\s+/

const ROOT = new URL('../', import.meta.url)

/**
 * 读仓库里的一个文件。
 * @param name - 相对仓库根的路径
 * @returns 文件内容
 */
function read(name) {
  return readFileSync(new URL(name, ROOT), 'utf8')
}

/**
 * 从 `package.json` 的 repository 取 `owner/repo`：仓库地址只有这一处定义。
 * @returns `owner/repo`
 */
function repositorySlug() {
  const manifest = JSON.parse(read('package.json'))
  const match = /github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(manifest.repository.url)
  if (match === null) throw new Error(`not a GitHub repository URL: ${manifest.repository.url}`)
  return match[1]
}

/**
 * 拆成「第一个版本节之前的头部」和「每个版本节」。
 * @param text - 一份更新日志
 * @returns 头部行与版本节（保持文件里的顺序）
 */
function split(text) {
  const head = []
  const sections = []
  for (const line of text.split('\n')) {
    const match = SECTION.exec(line)
    if (match !== null) sections.push({ version: match[1], lines: [line] })
    else if (sections.length === 0) head.push(line)
    else sections.at(-1).lines.push(line)
  }
  return { head, sections }
}

/**
 * 去掉末尾空行后拼接：块与块之间恒定一个空行，末尾留一个换行。
 * @param head - 头部行
 * @param sections - 版本节
 * @returns 文件内容
 */
function render(head, sections) {
  const blocks = [head, ...sections.map((section) => section.lines)]
    .map((lines) => {
      const copy = [...lines]
      while (copy.length > 0 && copy.at(-1).trim() === '') copy.pop()
      return copy
    })
    .filter((lines) => lines.length > 0)
  return `${blocks.map((lines) => lines.join('\n')).join('\n\n')}\n`
}

/**
 * 把根文件末尾那句「更早的版本见归档」摘出来。
 *
 * 它在最后一个版本节之后，直接 `split()` 会被算进那一节——归档时就连指针一起搬走了。
 * @param text - 根文件内容
 * @param archiveName - 归档文件名，用来认出那句指针
 * @returns 摘掉指针后的内容与原指针
 */
function detachPointer(text, archiveName) {
  const lines = text.split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].includes(archiveName)) {
      const [pointer] = lines.splice(index, 1)
      return { text: lines.join('\n'), pointer }
    }
  }
  return { text, pointer: undefined }
}

/**
 * 判断一份日志该不该裁、裁哪几节。
 * @param target - 日志与归档的配对
 * @returns 拆分结果与要挪走的版本节
 */
export function inspect(target) {
  const raw = read(target.source)
  const { text, pointer } = detachPointer(raw, target.archive)
  const { head, sections } = split(text)
  const moving = sections.length > KEEP ? sections.slice(KEEP) : []
  return { head, sections, pointer, moving }
}

/**
 * 把一节里的相对链接钉到那一版的 tag 上。
 * @param lines - 版本节的行
 * @param version - 这一版的版本号
 * @param slug - `owner/repo`
 * @returns 改写后的行
 */
function pin(lines, version, slug) {
  const prefix = `https://github.com/${slug}/blob/v${version}/`
  return lines.map((line) => line.replace(LINK, (match, open, target, close) => {
    if (isAbsoluteTarget(target)) return match
    const [path, fragment] = target.split('#')
    const resolved = posix.normpath(path)
    if (resolved.startsWith('..')) throw new Error(`archive link escapes the repository: ${target}`)
    const suffix = fragment === undefined ? '' : `#${fragment}`
    return `${open}${prefix}${resolved}${suffix}${close}`
  }))
}

/**
 * 改写归档的标题、把新的版本节接在已有的前面。
 * @param target - 日志与归档的配对
 * @param decision - `inspect()` 的结果
 * @param slug - `owner/repo`
 * @returns 归档的新内容，以及这次挪走的版本号
 */
function rewriteArchive(target, decision, slug) {
  const existingText = existsSync(new URL(target.archive, ROOT)) ? read(target.archive) : ''
  const existing = split(existingText)
  const moved = decision.moving.map((section) => ({
    version: section.version,
    lines: pin(section.lines, section.version, slug),
  }))
  const sections = [...moved, ...existing.sections]
  const head = existingText === '' ? [] : [...existing.head]
  if (sections.length > 0) {
    const range = `${sections.at(-1).version} – ${sections[0].version}`
    const title = target.title(range)
    if (head[0]?.startsWith('# ')) head[0] = title
    else head.unshift(title, '')
  }
  return { text: render(head, sections), moved: moved.map((section) => section.version) }
}

/**
 * 生成根文件的新内容：去掉挪走的节，末尾换上指向归档的新指针。
 * @param target - 日志与归档的配对
 * @param decision - `inspect()` 的结果
 * @param newestArchived - 归档里最新的一版；没有归档过任何节时为 undefined
 * @returns 根文件的新内容
 */
function rewriteSource(target, decision, newestArchived) {
  const kept = decision.sections.filter((section) => !decision.moving.includes(section))
  const body = render(decision.head, kept).trimEnd()
  if (newestArchived === undefined) return `${body}\n`
  return `${body}\n\n${target.pointer(newestArchived)}\n`
}

/**
 * 处理一份日志，并按需落盘。
 * @param target - 日志与归档的配对
 * @param options.write - false 时只算结果
 * @returns 这次的结果，用来决定退出码与打印什么
 */
function archiveOne(target, { write }) {
  const decision = inspect(target)
  const archived = existsSync(new URL(target.archive, ROOT)) ? split(read(target.archive)).sections : []
  const newestArchived = decision.moving[0]?.version ?? archived[0]?.version
  const result = { target, decision, archived: [] }

  if (decision.moving.length === 0) return result

  const archive = rewriteArchive(target, decision, repositorySlug())
  const source = rewriteSource(target, decision, newestArchived)
  result.archived = archive.moved
  if (write) {
    writeFileSync(new URL(target.source, ROOT), source, 'utf8')
    writeFileSync(new URL(target.archive, ROOT), archive.text, 'utf8')
  }
  return result
}

/**
 * 每个文件一行，说清「几个版本、动了什么」或「要动什么」。
 * @param result - `archiveOne()` 的结果
 * @param check - 只判断模式
 */
function report(result, check) {
  const { decision } = result
  const count = decision.sections.length
  if (decision.moving.length === 0) {
    console.log(`${result.target.source}: ${count} 个版本，无需归档（上限 ${KEEP} 个）`)
    return
  }
  const moved = result.archived.join(', ')
  const verb = check ? `需归档 ${moved}` : `已归档 ${moved}`
  console.log(`${result.target.source}: ${count} 个版本，超过 ${KEEP} 个，${verb} → ${result.target.archive}`)
}

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter((arg) => arg !== '--check')
  if (unknown.length > 0) throw new Error(`unknown arguments: ${unknown.join(', ')}; usage: node scripts/changelog-archive.mjs [--check]`)
  const check = args.includes('--check')

  const results = TARGETS.map((target) => archiveOne(target, { write: !check }))
  for (const result of results) report(result, check)

  if (check && results.some((result) => result.decision.moving.length > 0)) {
    console.log('\n运行 node scripts/changelog-archive.mjs 完成归档。')
    return 1
  }
  return 0
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main()
}
