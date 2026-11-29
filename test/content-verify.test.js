/**
 * 内容结果抽检的单元测试。
 *
 * `verifySample` 只回答「索引现在还能为这个 query 产出片段吗」：它不写索引、不判断文档是否
 * 改过，RPC 失败也只能算「没问出来」。这里钉住取样条数、并发、以及失败时计数的口径。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { SAMPLE_TIMEOUT_MS } from '../lib/limits.js'
import { VERIFY_SAMPLE, verifySample } from '../lib/tools/content.js'

/** 一批带 `anytxt:` 前缀的命中，与工具真实拿到的形状一致。 */
const items = (count) => Array.from({ length: count }, (_, index) => ({
  ref: `anytxt:${index + 1}`,
  engine: 'anytxt',
  path: `D:\\docs\\${index + 1}.pdf`,
}))

test('a fixed three hits are sampled, no more', async () => {
  const asked = []
  const result = await verifySample({
    items: items(5),
    query: '方案',
    fragments: async (request) => {
      asked.push(request.ref)
      return ['hit']
    },
  })
  assert.equal(VERIFY_SAMPLE, 3)
  assert.deepEqual(asked, ['anytxt:1', 'anytxt:2', 'anytxt:3'])
  assert.deepEqual(result, { verified: 3, checked: 3 })
})

test('one or two hits are sampled as they are, zero is not sampled at all', async () => {
  let calls = 0
  const fragments = async () => {
    calls += 1
    return ['hit']
  }
  assert.deepEqual(await verifySample({ items: items(1), query: 'q', fragments }), { verified: 1, checked: 1 })
  assert.deepEqual(await verifySample({ items: items(2), query: 'q', fragments }), { verified: 2, checked: 2 })
  assert.equal(await verifySample({ items: [], query: 'q', fragments }), undefined)
  assert.equal(calls, 3)
})

test('the sampled lookups are in flight together', async () => {
  const pending = []
  const promise = verifySample({
    items: items(4),
    query: 'q',
    fragments: () => new Promise((resolve) => { pending.push(resolve) }),
  })
  // Promise.all 的三个片段请求在第一个 await 之前就都发出了。
  assert.equal(pending.length, 3)
  for (const resolve of pending) resolve(['hit'])
  assert.deepEqual(await promise, { verified: 3, checked: 3 })
})

test('an empty fragment list lowers verified, a throw lowers checked', async () => {
  const empty = await verifySample({
    items: items(3),
    query: 'q',
    fragments: async () => [],
  })
  // 明确返回空片段才是「索引里找不到这段文本」；文案用 none verified，不下 stale 的结论。
  assert.deepEqual(empty, { verified: 0, checked: 3 })

  const broken = await verifySample({
    items: items(3),
    query: 'q',
    fragments: async ({ ref }) => {
      if (ref === 'anytxt:2') throw new Error('RPC failed')
      return ['hit']
    },
  })
  // 抛错的那条证明不了索引里没有，只从分母里减掉，不算未命中。
  assert.deepEqual(broken, { verified: 2, checked: 2 })
})

test('when no lookup answers, the result carries no verification at all', async () => {
  // checked 为 0 时工具层把两个字段都省略；页面文案退回 not verified。
  const result = await verifySample({
    items: items(3),
    query: 'q',
    fragments: async () => {
      throw new Error('Anytxt is down')
    },
  })
  assert.equal(result, undefined)
})

test('the transport options are forwarded to every lookup', async () => {
  const seen = []
  const controller = new AbortController()
  await verifySample({
    items: items(1),
    query: 'exact phrase',
    url: 'http://127.0.0.1:9920',
    timeoutMs: 1234,
    signal: controller.signal,
    fragments: async (request) => {
      seen.push(request)
      return ['hit']
    },
  })
  assert.deepEqual(seen, [{
    ref: 'anytxt:1',
    query: 'exact phrase',
    url: 'http://127.0.0.1:9920',
    timeoutMs: 1234,
    signal: controller.signal,
  }])
})

test('a sampled lookup never inherits the tool deadline', async () => {
  // 挂起的 GetFragmentAll 只能让这次回读失败，不能把整次内容检索拖到工具超时。
  let seen
  await verifySample({
    items: items(1),
    query: 'q',
    url: 'http://127.0.0.1:9920',
    timeoutMs: 30000,
    fragments: async (request) => {
      seen = request.timeoutMs
      return ['hit']
    },
  })
  assert.equal(seen, SAMPLE_TIMEOUT_MS)
})
