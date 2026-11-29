/**
 * 两个后端返回值的那一份契约：adapter 只交 raw，形状在这里定。
 *
 * 为什么要有这一层：工具的输出 schema、`presentationMeta`、页面上的「共多少条」与测试都从它派生。
 * 后端各写各的时，加一个后端就会悄悄少字段（日期不是 ISO 就是没日期，`ref` 忘了盖章），而那种错
 * 在模型那边只表现成「少一列」——不会报错。
 *
 * 它不查索引、不读配置、不认识任何引擎：只把调用方交来的 raw 变成工具能直接返回的形状。日期由各
 * adapter 自己转成 ISO（这里只校验结果），因为两个索引的时间字段来源不同。
 */

import { formatRef } from './ref.js'

/** 文件名结果的键集合。`total` / `nextOffset` 只在后端真的知道时出现。 */
const FILES_KEYS = ['items', 'truncated', 'total', 'nextOffset']

/** 内容结果的键集合。`verified` / `checked` 可选，但必须成对。 */
const CONTENT_KEYS = ['items', 'total', 'truncated', 'verified', 'checked']

/**
 * 契约被破坏时抛的错。
 *
 * 故意不是 `EngineError`：这不是引擎的失败，是我们自己 adapter 的 bug，不该让模型看到「引擎坏了」；
 * 由 `guard` 包成 `LOCAL_SEARCH_ERROR`，同时测试里能被直接钉住。
 * @param {string} message - 哪一条不满足
 */
function contractError(message) {
  return new Error(`local_search_contract: ${message}`)
}

/**
 * 只保留契约里的键，并校验类型。
 *
 * 多余的键直接丢掉而不是透传：透传等于让后端偷偷扩大模型看到的形状，而 schema 会拒收。
 * @param {Record<string, unknown>} raw - adapter 交来的一条
 * @param {string} kind - `files` 或 `content`
 * @returns {{path: string, size?: number, modified?: string}} 干净的条目
 */
function normalizeItem(raw, kind) {
  if (raw === null || typeof raw !== 'object') throw contractError(`${kind} item is not an object`)
  const item = {}
  if (typeof raw.path !== 'string' || raw.path === '') throw contractError(`${kind} item has no path`)
  item.path = raw.path
  if (raw.size !== undefined) {
    if (typeof raw.size !== 'number' || !Number.isFinite(raw.size)) throw contractError('size is not a number')
    item.size = raw.size
  }
  if (raw.modified !== undefined) {
    if (typeof raw.modified !== 'string' || Number.isNaN(Date.parse(raw.modified))) {
      throw contractError('modified is not an ISO date')
    }
    item.modified = raw.modified
  }
  return item
}

/**
 * 内容条目 = 公共字段 + 后端给的 `ref`（还没带引擎前缀，前缀由 {@link contentResult} 盖）。
 * @param {Record<string, unknown>} raw - adapter 交来的一条
 * @returns {{path: string, ref: string, size?: number, modified?: string}} 干净的条目
 */
function normalizeContentItem(raw) {
  const item = normalizeItem(raw, 'content')
  if (typeof raw.ref !== 'string' || raw.ref === '') throw contractError('content item has no ref')
  return { ...item, ref: raw.ref }
}

/**
 * adapter 交来的 raw：顶层字段缺了或类型不对就抛。
 *
 * 这是「坏 raw 直接抛」真正成立的地方。早先的版本在这里静默吸收：`items` 不是数组就当空、
 * `total` 缺失就回落、`truncated` 不是 `true` 就当 false——而这三类恰恰是「换个后端少字段」
 * 的表现，静默吸收等于把契约测试本该挡的故障放到模型面前。
 * @param {unknown} raw - adapter 的返回
 * @param {string} kind - `files` 或 `content`
 * @returns {Record<string, unknown>} 通过顶层检查的 raw
 */
function requireRaw(raw, kind) {
  if (raw === null || typeof raw !== 'object') throw contractError(`${kind} raw is not an object`)
  const value = /** @type {Record<string, unknown>} */ (raw)
  if (!Array.isArray(value.items)) throw contractError(`${kind} raw items is not an array`)
  if (typeof value.truncated !== 'boolean') throw contractError(`${kind} raw truncated is not a boolean`)
  return value
}

/**
 * 文件名总数：缺席合法，出现就必须是非负整数。
 * @param {Record<string, unknown>} value - adapter 交来的 raw
 * @returns {number|undefined} 总数
 */
function totalOf(value) {
  if (value.total === undefined) return undefined
  if (!Number.isInteger(value.total) || /** @type {number} */ (value.total) < 0) {
    throw contractError('files raw total is not a count')
  }
  return /** @type {number} */ (value.total)
}

/**
 * 下一页的起点：可以不出现；出现就必须是非负整数。
 *
 * 它按过滤前的行数算（`offset + 这一页实际取到几行`），不是按过滤后剩下的条数——`es.exe`
 * 的翻页位置数的就是过滤前的行。
 * @param {Record<string, unknown>} value - adapter 交来的 raw
 * @returns {number|undefined} 下一页起点
 */
function nextOffsetOf(value) {
  if (value.nextOffset === undefined) return undefined
  if (!Number.isInteger(value.nextOffset) || /** @type {number} */ (value.nextOffset) < 0) {
    throw contractError('files raw nextOffset is not a count')
  }
  return /** @type {number} */ (value.nextOffset)
}

/**
 * 抽检结论：两个字段要么都有、要么都没有，`verified` 不能超过 `checked`。
 *
 * 有 `checked` 时它至少是 1。一条都没问到就两个字段都不写，而不是写一对 0：那样才能把
 * 「没问到」和「问到了但一条都没对上」分开，文案也不一样。
 * @param {Record<string, unknown>} value - adapter 交来的 raw 或一份结果
 * @returns {{verified: number, checked: number}|undefined} 校验结论
 */
function verificationOf(value) {
  const hasVerified = value.verified !== undefined
  const hasChecked = value.checked !== undefined
  if (hasVerified !== hasChecked) throw contractError('verified and checked must come together')
  if (!hasChecked) return undefined
  if (!Number.isInteger(value.checked) || /** @type {number} */ (value.checked) < 1) {
    throw contractError('checked is not a positive count')
  }
  if (!Number.isInteger(value.verified) || /** @type {number} */ (value.verified) < 0) {
    throw contractError('verified is not a count')
  }
  if (/** @type {number} */ (value.verified) > /** @type {number} */ (value.checked)) {
    throw contractError('verified exceeds checked')
  }
  return { verified: /** @type {number} */ (value.verified), checked: /** @type {number} */ (value.checked) }
}

/**
 * 抽检条数不能超过这次返回的条目数：`checked` 数的是回读过的条目，不可能比结果本身还多。
 * @param {{verified: number, checked: number}|undefined} verification - 校验结论
 * @param {number} size - 结果条目数
 */
function withinResult(verification, size) {
  if (verification !== undefined && verification.checked > size) {
    throw contractError('checked exceeds the result size')
  }
}

/**
 * 文件名结果。
 * @param {object} raw - `{ items, truncated, total?, nextOffset? }`
 * @returns {{items: Array<{path: string, size?: number, modified?: string}>, truncated: boolean, total?: number, nextOffset?: number}} 工具可以直接返回的形状
 */
export function filesResult(raw) {
  const value = requireRaw(raw, 'files')
  const total = totalOf(value)
  const nextOffset = nextOffsetOf(value)
  const result = {
    items: /** @type {Array<object>} */ (value.items).map((item) => normalizeItem(item, 'files')),
    truncated: /** @type {boolean} */ (value.truncated),
  }
  if (total !== undefined) result.total = total
  if (nextOffset !== undefined) result.nextOffset = nextOffset
  return result
}

/**
 * 内容结果，并统一盖章 `engine` 与 `ref`。
 *
 * `ref` 带引擎前缀（`anytxt:123`）：模型把它传回来时，我们才知道该问哪个后端。
 * @param {object} raw - `{ items, total, truncated, verified?, checked? }`
 * @param {{engine?: string}} [options] - 这个 adapter 属于哪个后端；缺了在这里报契约错
 * @returns {{items: Array<{path: string, ref: string, size?: number, modified?: string}>, total: number, truncated: boolean, verified?: number, checked?: number}} 工具可以直接返回的形状
 */
export function contentResult(raw, { engine } = {}) {
  if (typeof engine !== 'string' || engine === '') throw contractError('content result needs an engine name')
  const value = requireRaw(raw, 'content')
  if (!Number.isInteger(value.total) || /** @type {number} */ (value.total) < 0) {
    throw contractError('content raw total is not a count')
  }
  const verification = verificationOf(value)
  withinResult(verification, /** @type {Array<unknown>} */ (value.items).length)
  const items = /** @type {Array<object>} */ (value.items).map(normalizeContentItem)
  const result = {
    items: items.map((item) => ({ ...item, engine, ref: formatRef(engine, item.ref) })),
    total: /** @type {number} */ (value.total),
    truncated: /** @type {boolean} */ (value.truncated),
  }
  return verification === undefined ? result : { ...result, ...verification }
}

/**
 * 把抽检结论加到一份已经构造好的内容结果上。
 *
 * 工具返回时不会再次经过 `contentResult`（注册表已经构造过一次），所以这里要按同一条规则
 * 再检查一遍，而不是依赖输出 schema 里两个各自可选的数字字段。
 * @param {object} value - `contentResult` 的返回
 * @param {{verified: number, checked: number}|undefined} verification - `verifySample` 的结论
 * @returns {object} 带可选 `verified` / `checked` 的结果
 */
export function withVerification(value, verification) {
  if (verification === undefined) return value
  if (value === null || typeof value !== 'object') throw contractError('content result is not an object')
  const pair = verificationOf(verification)
  if (pair === undefined) throw contractError('verification needs both verified and checked')
  if (!Array.isArray(value.items)) throw contractError('content result items is not an array')
  withinResult(pair, value.items.length)
  return { ...value, ...pair }
}

/**
 * 断言一份结果符合契约。构造器自己已经保证了形状，所以它只在测试（以及将来接手的构造器）里用。
 *
 * 它检查的是**这一层**产出的形状。工具之后还会拼上页面字段（`scopeFallback` / `scopeMissing`），
 * 那是工具输出 schema 的范围，由执行器校验；两者不要混用。
 * @param {object} value - 要检查的结果
 * @param {string} kind - `files` 或 `content`
 */
export function assertShape(value, kind) {
  if (value === null || typeof value !== 'object') throw contractError(`${kind} result is not an object`)
  const allowed = kind === 'content' ? CONTENT_KEYS : FILES_KEYS
  const required = kind === 'content' ? ['items', 'total', 'truncated'] : ['items', 'truncated']
  const extra = Object.keys(value).filter((key) => !allowed.includes(key))
  if (extra.length > 0) throw contractError(`${kind} result has extra keys: ${extra.join(', ')}`)
  for (const key of required) {
    if (!(key in value)) throw contractError(`${kind} result is missing ${key}`)
  }
  if (!Array.isArray(value.items)) throw contractError(`${kind} items is not an array`)
  if (typeof value.truncated !== 'boolean') throw contractError(`${kind} truncated is not a boolean`)
  if (kind === 'content') {
    if (!Number.isInteger(value.total) || value.total < 0) throw contractError('content total is not a count')
    const verification = verificationOf(value)
    withinResult(verification, value.items.length)
    for (const item of value.items) {
      if (typeof item.engine !== 'string' || item.engine === '') throw contractError('content item has no engine')
      if (typeof item.ref !== 'string' || !item.ref.startsWith(`${item.engine}:`)) {
        throw contractError('content item ref is not engine-prefixed')
      }
    }
  } else {
    totalOf(value)
    nextOffsetOf(value)
  }
}
