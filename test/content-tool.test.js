/**
 * 内容工具的接线测试：走真实的 `createContentTool` + 注册表 + Anytxt 传输，只把 HTTP 换成桩。
 *
 * 抽检结论的检查（`withVerification`）只有接到 `execute` 上才算数——单测 `verifySample` 只能
 * 证明它返回了成对的值，证明不了工具把单边字段或越界计数挡在返回值之外。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'
import { createContentTool } from '../lib/tools/content.js'
import { assertShape } from '../lib/result.js'

/** 一份最小配置：`readConfig` 会补齐其余默认值。 */
const CONFIG = { content: { backend: 'anytxt' }, limits: { maxResults: 20 } }
const INITIAL = { limits: { maxResults: 20 }, timeoutMs: 3000 }
const NAMES = { files: ['everything'], content: ['anytxt'] }

function makeTool(config = CONFIG) {
  return createContentTool({
    ctx: { workingDirectory: { defaultDirectory: process.cwd() } },
    config,
    initial: INITIAL,
    names: NAMES,
  })
}

/** 一个按方法回答的 Anytxt JSON-RPC 桩；`fragment` 决定回读是答片段还是抛错。 */
function anytxtStub({ files, fragment }) {
  const calls = []
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push(body.method)
    let output
    if (body.method.endsWith('.Search')) {
      output = { count: files.length }
    } else if (body.method.endsWith('.GetResult')) {
      output = { count: files.length, files }
    } else if (body.method.endsWith('.GetFragmentAll')) {
      output = fragment(body.params.input.fid)
    } else {
      throw new Error(`unexpected method ${body.method}`)
    }
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: { data: { output } } }) }
  }
  return { fetchImpl, calls }
}

/** 跑一次 `execute`，返回工具值与渲染文本。 */
async function run(tool, args) {
  const value = await tool.execute(args, { signal: undefined })
  const rendered = tool.output.render(args, value).map((block) => block.text).join('')
  return { value, rendered }
}

test('the tool annotates the sampled verdict on its real return path', async () => {
  const { fetchImpl, calls } = anytxtStub({
    files: [
      ['fid-1', 1700000000, 100, 'D:\\docs\\a.pdf'],
      ['fid-2', 1700000100, 200, 'D:\\docs\\b.pdf'],
    ],
    fragment: () => ({ text: ['…命中…'] }),
  })
  const original = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    const { value, rendered } = await run(makeTool(), { query: '方案', path: process.cwd() })
    assertShape(value, 'content')
    assert.equal(value.items.length, 2)
    // 两条都问到、两条都还取得到片段。
    assert.deepEqual({ verified: value.verified, checked: value.checked }, { verified: 2, checked: 2 })
    assert.match(rendered, /verified 2\/2/)
    assert.equal(calls.filter((method) => method.endsWith('.GetFragmentAll')).length, 2)
  } finally {
    globalThis.fetch = original
  }
})

test('a failed lookup lowers the denominator instead of failing the search', async () => {
  const { fetchImpl } = anytxtStub({
    files: [
      ['fid-1', 1700000000, 100, 'D:\\docs\\a.pdf'],
      ['fid-2', 1700000100, 200, 'D:\\docs\\b.pdf'],
    ],
    fragment: (fid) => {
      if (fid === 'fid-2') throw new Error('GetFragmentAll hung up')
      return { text: ['…命中…'] }
    },
  })
  const original = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    const { value, rendered } = await run(makeTool(), { query: '方案', path: process.cwd() })
    assertShape(value, 'content')
    // 失败的那条只从分母里减掉：不是「未命中」，也不把整次检索变成错误。
    assert.deepEqual({ verified: value.verified, checked: value.checked }, { verified: 1, checked: 1 })
    assert.match(rendered, /verified 1\/1/)
    assert.doesNotMatch(rendered, /none verified/)
  } finally {
    globalThis.fetch = original
  }
})

test('when every lookup fails the pair is absent and the text says not verified', async () => {
  const { fetchImpl } = anytxtStub({
    files: [['fid-1', 1700000000, 100, 'D:\\docs\\a.pdf']],
    fragment: () => {
      throw new Error('Anytxt is down')
    },
  })
  const original = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    const { value, rendered } = await run(makeTool(), { query: '方案', path: process.cwd() })
    assertShape(value, 'content')
    assert.equal('verified' in value, false)
    assert.equal('checked' in value, false)
    assert.match(rendered, /not verified/)
  } finally {
    globalThis.fetch = original
  }
})

test('an empty result is never sampled', async () => {
  const { fetchImpl, calls } = anytxtStub({ files: [], fragment: () => ({ text: [] }) })
  const original = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    const { value, rendered } = await run(makeTool(), { query: 'nothing', path: process.cwd() })
    assertShape(value, 'content')
    assert.equal('verified' in value, false)
    assert.equal(rendered, 'No content matches (not every file is indexed).')
    assert.equal(calls.some((method) => method.endsWith('.GetFragmentAll')), false)
  } finally {
    globalThis.fetch = original
  }
})

test('the scope=all fallback keeps the verdict and still matches the output schema', async () => {
  // 回退到 workspace 时结果会多出 `scopeFallback` / `scopeMissing`，这已经超出 `result.js`
  // 的契约（那两个键是工具加的）。所以这里用执行器自己的 schema 校验真实返回值——那才是模型
  // 与执行器看到的形状，而不是拿内部断言去要求它接纳页面字段。
  const { fetchImpl } = anytxtStub({
    files: [['fid-1', 1700000000, 100, 'C:\\docs\\a.pdf']],
    fragment: () => ({ text: ['…命中…'] }),
  })
  const tool = makeTool({ content: { backend: 'anytxt' }, limits: { maxResults: 20 }, scopes: { allRoots: 'C:\\no-such-root-xyz' } })
  const original = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    const { value, rendered } = await run(tool, { query: '方案', scope: 'all' })
    assert.equal(value.scopeFallback, true)
    assert.deepEqual({ verified: value.verified, checked: value.checked }, { verified: 1, checked: 1 })
    assert.equal(rendered.includes('verified 1/1'), true)
    assert.deepEqual(validateJsonSchemaValue(tool.output.schema, value, 'value'), [])
  } finally {
    globalThis.fetch = original
  }
})
