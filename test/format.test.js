import test from 'node:test'
import assert from 'node:assert/strict'
import { engineEntries, engineNames } from '../lib/engines.js'
import { formatContent, formatFiles, formatFragments, formatRead, formatStatus } from '../lib/format.js'

/** 状态文本要注册表视图：格式化器不再 import 注册表（否则与 `everything.js` 成环）。 */
const REGISTRIES = { entries: engineEntries(), names: engineNames() }
const statusText = (value) => formatStatus(value, REGISTRIES)

test('formatFiles renders items, sizes, dates, and the capped header', () => {
  const value = {
    items: [{ path: 'D:\\docs\\a.pdf', size: 12, modified: '2026-01-01T00:00:00.000Z' }],
    truncated: true,
  }
  const text = formatFiles(value)
  assert.match(text, /Found 1 path\(s\) \(capped\)/)
  assert.match(text, /D:\\docs\\a\.pdf\t12 B\t2026-01-01T00:00:00\.000Z/)
  assert.match(text, /raise limit/)
})

test('formatFiles upgrades the boolean cap into N of M once the total is known', () => {
  const value = {
    items: [{ path: 'D:\\docs\\a.pdf' }, { path: 'D:\\docs\\b.pdf' }],
    truncated: true,
    total: 9,
    nextOffset: 2,
  }
  const text = formatFiles(value)
  assert.match(text, /^Found 2 of 9 path\(s\)$/m)
  assert.doesNotMatch(text, /capped/)
  // 总数已知时给出下一页的 offset，模型才知道怎么翻页。
  assert.match(text, /7 more; raise limit, narrow query, or pass offset 2 for the next page\./)
})

test('formatFiles reads N of M as a page once an offset is given', () => {
  const text = formatFiles({
    items: [{ path: 'D:\\docs\\c.pdf' }],
    truncated: true,
    total: 9,
    nextOffset: 5,
  }, 4)
  assert.match(text, /^Found 1 of 9 path\(s\) starting at offset 4$/m)
  assert.match(text, /4 more; .*pass offset 5 for the next page\./)
})

test('formatFiles takes the next page from nextOffset, not from the filtered count', () => {
  // 回归：排除行让 items 比原始页小；页脚若用 offset + items.length 会指向重复页。
  const text = formatFiles({
    items: [{ path: 'D:\\docs\\a.pdf' }],
    truncated: true,
    total: 5,
    nextOffset: 3,
  })
  assert.match(text, /2 more; .*pass offset 3 for the next page\./)
  // 总数未知时也能给下一页起点：那是原始窗口的末尾。
  assert.match(formatFiles({ items: [{ path: 'D:\\docs\\a.pdf' }], truncated: true, nextOffset: 3 }), /pass offset 3 for another page/)
})

test('formatFiles says an offset page is empty instead of claiming no files', () => {
  assert.equal(formatFiles({ items: [], truncated: false }, 40), 'No files found at offset 40.')
  // 首页仍是最短那句。
  assert.equal(formatFiles({ items: [], truncated: false }), 'No files found.')
})

test('formatFiles handles an empty result', () => {
  assert.equal(formatFiles({ items: [], truncated: false }), 'No files found.')
  // Everything 在索引过滤之前就截断了，所以命中存在时窗口也可能是空的：
  // 这种时候要说明，而不是断言没有文件；有下一页起点时一并给出。
  const text = formatFiles({ items: [], truncated: true })
  assert.match(text, /No files found in the returned window/)
  assert.match(text, /raise limit/)
  assert.match(formatFiles({ items: [], truncated: true, nextOffset: 4 }), /continue at offset 4/)
})

test('formatContent renders refs and total', () => {
  const text = formatContent({
    items: [{ ref: 'fid-1', path: 'D:\\docs\\a.pdf' }],
    total: 7,
    truncated: true,
  })
  assert.match(text, /1 of 7 matching file\(s\)/)
  assert.match(text, /fid-1\tD:\\docs\\a\.pdf/)
  assert.doesNotMatch(text, /max 100/)
  assert.doesNotMatch(text, /narrow/)
})

test('formatContent says the cap once it is reached', () => {
  const items = Array.from({ length: 100 }, (_, index) => ({ ref: `fid-${index}`, path: `D:\\docs\\${index}.pdf` }))
  const text = formatContent({ items, total: 205, truncated: true })
  assert.match(text, /100 of 205 matching file\(s\)/)
  assert.match(text, /max 100 shown/)
  assert.doesNotMatch(text, /for more/)
})

test('formatContent says when allRoots fell back to the workspace', () => {
  assert.match(
    formatContent({ items: [], total: 0, scopeFallback: true }),
    /scope=all found no available root; searched the workspace instead\./,
  )
})

test('formatContent lists configured roots that were skipped', () => {
  assert.match(
    formatContent({ items: [], total: 0, scopeMissing: ['D:\\Projects'] }),
    /skipped configured root\(s\) that do not exist: D:\\Projects/,
  )
})

test('an empty content result says the index may not cover the file', () => {
  // 0 是这次查询的命中数，不是索引里的文档总数；也不能让读者认为「这份文档里没有这段文字」——
  // 没进索引的文档同样一条都不返回。
  assert.equal(formatContent({ items: [], total: 0 }), 'No content matches (not every file is indexed).')
  // 退回 workspace / 跳过缺失根的那几行仍然接在后面。
  assert.equal(
    formatContent({ items: [], total: 0, scopeFallback: true }),
    'No content matches (not every file is indexed).\n\n(scope=all found no available root; searched the workspace instead.)',
  )
})

test('formatContent states how many sampled hits the index still answers for', () => {
  const items = [
    { ref: 'anytxt:1', path: 'D:\\docs\\a.pdf' },
    { ref: 'anytxt:2', path: 'D:\\docs\\b.pdf' },
    { ref: 'anytxt:3', path: 'D:\\docs\\c.pdf' },
  ]
  const verified = formatContent({ items, total: 3, truncated: false, verified: 2, checked: 3 })
  assert.match(verified, /^3 of 3 matching file\(s\) · verified 2\/3$/m)
  // 0 条对得上时用 `none verified` 下结论，不说 stale——抽检证明不了文档没变。
  const none = formatContent({ items, total: 3, truncated: false, verified: 0, checked: 3 })
  assert.match(none, /· none verified/m)
  assert.doesNotMatch(none, /stale/)
  // 没校验时也说清楚：分母是实际问到的条数，不是固定采样数。
  const unchecked = formatContent({ items, total: 3, truncated: false, verified: 1, checked: 1 })
  assert.match(unchecked, /· verified 1\/1$/m)
  assert.match(formatContent({ items, total: 3, truncated: false }), /· not verified$/m)
})

test('formatFragments joins snippets and handles empty', () => {
  assert.equal(formatFragments({ fragments: ['a', 'b'] }), 'a\n---\nb')
  assert.equal(formatFragments({ fragments: [] }), 'No fragments returned.')
})

test('formatRead reports the total and the shown window', () => {
  const text = formatRead({ text: 'hello', totalChars: 10, offset: 2, returned: 5 })
  // 终点是闭区间，所以从 2 起的 5 个字符读作 2..6，两个数可以直接相减。
  assert.match(text, /chars 10; showing 2\.\.6/)
  assert.match(text, /hello/)
})

test('formatRead says so when the window is past the end', () => {
  const text = formatRead({ text: '', totalChars: 10, offset: 10, returned: 0 })
  assert.match(text, /nothing to show at offset 10/)
})

test('formatStatus marks skipped probes and lists registered engines', () => {
  const text = statusText({
    engines: {
      everything: { ok: false, code: 'SKIPPED', message: 'not checked because engine=anytxt' },
      anytxt: { ok: true, url: 'http://127.0.0.1:9920' },
    },
    roots: { workspace: 'D:\\Projects' },
  })
  assert.match(text, /Everything: SKIPPED/)
  assert.match(text, /Anytxt: OK/)
  assert.match(text, /engines=files:everything content:anytxt/)
})

test('formatStatus shows both engines and roots', () => {
  const text = statusText({
    engines: {
      everything: { ok: true, version: '1.4.1.1030', path: 'C:\\Everything\\es.exe' },
      anytxt: { ok: false, code: 'ANYTXT_DOWN', message: 'not running' },
    },
    roots: { workspace: 'D:\\Projects', work: 'D:\\Projects', personal: 'D:\\Documents', all: ['C:\\', 'D:\\'], default: 'all' },
  })
  assert.match(text, /Everything: OK \(1\.4\.1\.1030\)/)
  assert.match(text, /Anytxt: DOWN — ANYTXT_DOWN: not running/)
  assert.match(text, /all=C:\\,D:\\/)
  assert.match(text, /default=all/)
})

test('formatStatus marks a scope=all fallback to the workspace', () => {
  const text = statusText({
    engines: { everything: { ok: true }, anytxt: { ok: true } },
    roots: { all: ['D:\\Projects'], allFallback: true, default: 'all' },
  })
  assert.match(text, /^allFallback=workspace$/m)
  // 全部缺失时由 allFallback 说清，不再重复列 missing。
  assert.doesNotMatch(text, /allMissing=/)
})

test('formatStatus lists configured roots that are missing', () => {
  const text = statusText({
    engines: { everything: { ok: true }, anytxt: { ok: true } },
    roots: { all: ['C:\\'], allMissing: ['D:\\Projects'], default: 'all' },
  })
  assert.match(text, /^allMissing=D:\\Projects$/m)
  assert.doesNotMatch(text, /allFallback=/)
})

test('a cancelled probe reads as ABORTED, not as a dead engine', () => {
  const text = statusText({
    engines: {
      everything: { ok: false, code: 'EVERYTHING_ABORTED', message: 'aborted' },
      anytxt: { ok: false, code: 'ANYTXT_ABORTED', message: 'aborted' },
    },
    roots: {},
  })
  assert.match(text, /Everything: ABORTED — EVERYTHING_ABORTED/)
  assert.match(text, /Anytxt: ABORTED — ANYTXT_ABORTED/)
  assert.doesNotMatch(text, /DOWN/)
})

test('the model-facing output never leaks the page-only fields', () => {
  // 给模型的输出只给「能不能用」：四态、修法、提示、插件版本、平台都不许进这一份输出，否则模型会把
  // 一次检索失败升级成一次环境排查（见 docs/architecture.md 的 two outputs 一节）。
  const text = statusText({
    engines: {
      everything: {
        ok: false,
        code: 'EVERYTHING_DOWN',
        message: 'the engine did not answer',
        state: 'down',
        detail: 'not-running',
        hint: 'start the Everything executable',
      },
      anytxt: {
        ok: true,
        url: 'http://127.0.0.1:9920',
        state: 'ready',
        detail: 'not-running-by-name-only',
        hint: 'a page-only hint',
      },
    },
    roots: { workspace: 'D:\\Alpha' },
    platform: 'win32',
    plugin: '0.4.0',
  })
  assert.doesNotMatch(text, /not-running|page-only hint|start the Everything executable/)
  assert.doesNotMatch(text, /state=|platform=|plugin=/)
  assert.match(text, /^Everything: DOWN — EVERYTHING_DOWN: the engine did not answer$/m)
  assert.match(text, /^Anytxt: OK at http:\/\/127\.0\.0\.1:9920$/m)
})
