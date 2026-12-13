#!/usr/bin/env node
/**
 * 发布前的本地自检：版本号、发布说明、两份 CHANGELOG、归档窗口、打包白名单。
 *
 * 这些事实发布工作流在 tag 推上去之后才校验，错了就是一次失败发布加一次删 tag 重推；
 * 这里把它们提前到本机说清。只读，不改任何文件。
 */
import { existsSync, readFileSync } from 'node:fs'
import { TARGETS, inspect } from './changelog-archive.mjs'

const ROOT = new URL('../', import.meta.url)

/** 包里不该出现的东西：本地记录、用例、构建脚本、检索缓存。 */
const LOCAL_ONLY = ['notes', 'test', 'scripts', '.github', '.dsh-code-index']

/**
 * 读仓库里的一个文件。
 * @param name - 相对仓库根的路径
 * @returns 文件内容
 */
function read(name) {
  return readFileSync(new URL(name, ROOT), 'utf8')
}

/**
 * 本机今天的日期：CHANGELOG 顶部那条的日期要跟发版当天一致。
 * @returns `YYYY-MM-DD`
 */
function today() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * 转义正则里的字面量：版本号里的点不能当通配符。
 * @param text - 要嵌入正则的文本
 * @returns 转义后的文本
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function main() {
  const manifest = JSON.parse(read('package.json'))
  const version = manifest.version
  const tag = `v${version}`
  const notesPath = `docs/releases/${tag}.md`
  const problems = []
  const warnings = []

  if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`package.json 的 version 不是 X.Y.Z：${version}`)

  if (!existsSync(new URL(notesPath, ROOT))) {
    problems.push(`缺 ${notesPath}：从 docs/releases/TEMPLATE.md 复制一份并写中英两半`)
  } else {
    const notes = read(notesPath)
    if (!notes.includes('](../../CHANGELOG.md)')) problems.push(`${notesPath}：中文半边要链 ../../CHANGELOG.md`)
    if (!notes.includes('](../../CHANGELOG.en.md)')) problems.push(`${notesPath}：英文半边要链 ../../CHANGELOG.en.md`)
    if (notes.includes('/blob/main/')) problems.push(`${notesPath}：链接要指向本版 tag，不能手写 blob/main`)
  }

  const heading = new RegExp(`^## ${escapeRegExp(version)} — (\\d{4}-\\d{2}-\\d{2})$`, 'm')
  for (const file of ['CHANGELOG.md', 'CHANGELOG.en.md']) {
    const match = heading.exec(read(file))
    if (match === null) problems.push(`${file}：没有「## ${version} — <日期>」这一条`)
    else if (match[1] !== today()) warnings.push(`${file}：这一版写的是 ${match[1]}，今天是 ${today()}`)
  }

  for (const target of TARGETS) {
    const decision = inspect(target)
    if (decision.moving.length > 0) {
      problems.push(`${target.source}：${decision.moving.length} 节该归档了，跑 npm run changelog:archive`)
    }
  }

  for (const entry of manifest.files ?? []) {
    if (LOCAL_ONLY.includes(entry)) problems.push(`package.json 的 files 里不能有 ${entry}`)
  }

  for (const warning of warnings) console.log(`! ${warning}`)
  for (const problem of problems) console.log(`✖ ${problem}`)
  if (problems.length > 0) {
    console.log(`\n发布自检未通过：${problems.length} 项要修。`)
    return 1
  }
  console.log(`发布自检通过：${version}（tag ${tag}，${notesPath}）`)
  console.log('下一步：提交后在发版当天打 tag 并推送；工作流会再校验一遍。')
  return 0
}

process.exitCode = main()
