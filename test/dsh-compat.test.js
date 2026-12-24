/**
 * DSH 0.3 / 0.4 的工具定义面与本机执行边界。
 *
 * 0.2.3 把工具执行器改成 Native/PTC 根注册表：`register(tool)` 与 `defineTool` 保留，
 * `setExecutor` / `ToolExecutor` / `resolve()` / `definitions()` 等移除。0.2.3-alpha.4 又把
 * `ToolDefinition.environment` 改名为 `host`：不声明就是「只在本机跑」，目标为远端执行主机的
 * 调用以 `HOST_UNSUPPORTED` 拒绝。这三点是插件与宿主之间唯一需要钉住的形状。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createTools } from '../lib/tools.js'

const tools = createTools({}, {})

/** 递归读出 `lib/` 下的每个模块，供「不碰已移除 API」的静态检查用。 */
function libSources() {
  const root = new URL('../lib/', import.meta.url)
  return readdirSync(root, { recursive: true })
    .filter((name) => name.endsWith('.js'))
    .map((name) => ({ name, text: readFileSync(new URL(name, root), 'utf8') }))
}

test('every tool carries the definition surface the 0.3 registry dispatches', () => {
  assert.equal(tools.length, 5)
  for (const tool of tools) {
    assert.equal(typeof tool.name, 'string', 'a tool needs its model-facing name')
    assert.equal(typeof tool.description, 'string')
    assert.equal(typeof tool.parameters, 'object')
    // 0.3 的 ToolDefinition 要求 output 带 schema 与 render，execute 只回规范值。
    assert.equal(typeof tool.output?.schema, 'object', `${tool.name} needs its output schema`)
    assert.equal(typeof tool.output?.render, 'function', `${tool.name} needs its renderer`)
    assert.equal(typeof tool.execute, 'function', `${tool.name} needs execute`)
  }
})

test('the tools stay host-local so DSH refuses a call targeting another host', () => {
  // 不声明 host 就是「只在本机跑」：目标为远端执行主机的调用会在策略前被拒（HOST_UNSUPPORTED）。
  // 声明 independent 会在远端会话里静默搜本机；声明 bound 又要把 exec.host 交给 es.exe 与
  // Anytxt，而它们只认这台机器。
  for (const tool of tools) {
    assert.equal(tool.host, undefined, `${tool.name} must stay local-only`)
  }
})

test('lib does not depend on registry packages or APIs DSH removed', () => {
  const removed = [
    'setExecutor', 'ToolExecutor', 'ToolActivationContext', 'ResolvedToolSet', 'createRunCodeTool',
    '@deepseek-ai/dsh-agent-tool-presentation',
  ]
  for (const { name, text } of libSources()) {
    for (const token of removed) {
      assert.equal(text.includes(token), false, `${name} must not use ${token}`)
    }
  }
})
