import { defineTool } from '@deepseek-ai/dsh-tools'
import { readConfig } from '../config.js'
import { resolveContentEngine } from '../engines.js'
import { formatContent } from '../format.js'
import { MAX_LIMIT, SAMPLE_TIMEOUT_MS } from '../limits.js'
import { detect } from '../platform.js'
import { withVerification } from '../result.js'
import { allRootsFor, parseAllRoots, rootsFor } from '../roots.js'
import {
  PLATFORM,
  clampLimit,
  engineFor,
  guard,
  presentSearchCall,
  presentSearchResult,
  requireQuery,
  resolveWorkspace,
} from './shared.js'

/**
 * 一次检索最多回读校验几条。
 *
 * 固定 3 条而不是做成参数：它只是抽检，把成本固定下来比让模型自己调更有用。要调再加参数，
 * 那会再改一次模型可见的形状。回读用的是 `fragments`（按 query 取命中处的片段），只有它明确
 * 返回空，才说明索引里已经找不到这段文字。
 */
export const VERIFY_SAMPLE = 3

/**
 * 回读前几条命中，回答「索引现在还能为这个 query 产出片段吗」。
 *
 * 只读：不写索引、不触发同步、不解析新格式。某一条失败或超时按「无法校验」算——它证明不了
 * 索引里没有这段文字，所以不算未命中，也不该让整次检索报错。每次回读最多等 2 秒，免得
 * `GetFragmentAll` 卡住时把整次内容检索一起拖到超时。
 * @param {object} options - 命中条目、片段读取函数与传输参数
 * @returns {Promise<{verified: number, checked: number}|undefined>} 命中条数与实际校验条数；一条都没问到时为 undefined
 */
export async function verifySample({ items, fragments, query, url, timeoutMs, signal }) {
  const sample = items.slice(0, VERIFY_SAMPLE)
  if (sample.length === 0) return undefined
  const budget = Math.min(timeoutMs ?? SAMPLE_TIMEOUT_MS, SAMPLE_TIMEOUT_MS)
  const checks = await Promise.all(sample.map(async (item) => {
    try {
      const found = await fragments({ ref: item.ref, query, url, timeoutMs: budget, signal })
      return { checked: true, hit: Array.isArray(found) && found.length > 0 }
    } catch {
      // 失败只说明「没问出来」，不能读成「索引里没有」。
      return { checked: false, hit: false }
    }
  }))
  const checked = checks.filter((check) => check.checked).length
  if (checked === 0) return undefined
  return { verified: checks.filter((check) => check.checked && check.hit).length, checked }
}

/**
 * 内容检索（Anytxt）：返回 ref，后续片段与全文读取靠它。
 * @param {import('./shared.js').ToolDeps} deps - 运行时上下文与注册时固定的快照
 * @returns {import('@deepseek-ai/dsh-tools').ToolDefinition} 内容工具
 */
export function createContentTool({ ctx, config, initial, names }) {
  return defineTool({
    name: 'local_search_content',
    description:
      'Use this when the user asks for text inside PDF, DOCX, XLSX, PPTX, EPUB, RTF, TXT or MD documents, or for a whole-disk content search. ' +
      'It queries the Anytxt index and returns refs for local_search_fragments/local_search_read. ' +
      'Do not use it for source-code search in the workspace (use grep; the index can be stale). ' +
      'Default scope is configured (all available roots unless changed); pass scope or path to narrow.',
    parameters: {
      query: {
        type: 'string',
        required: true,
        description: 'Keywords; use | for OR, & for AND, ! to exclude; "exact phrase". OR/AND are literal text.',
      },
      scope: {
        type: 'string',
        description: 'all, workspace, work, personal; omit to use scopes.defaultScope.',
      },
      path: {
        type: 'string',
        description: 'Optional absolute directory; overrides scope.',
      },
      ext: {
        type: 'string',
        description: 'Optional extension filter, e.g. "pdf;docx".',
      },
      engine: {
        type: 'string',
        description: `auto (default) follows the configured content backend; ${names.content.join(', ')} otherwise. Name one only when the user asks for a specific engine.`,
      },
      limit: {
        type: 'number',
        description: `Max files (default ${initial.limits.maxResults}; max ${MAX_LIMIT}).`,
      },
    },
    timeoutMs: initial.timeoutMs,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                ref: { type: 'string', required: true },
                engine: { type: 'string', required: true },
                path: { type: 'string', required: true },
                size: { type: 'number' },
                modified: { type: 'string' },
              },
            },
          },
          total: { type: 'number', required: true },
          truncated: { type: 'boolean', required: true },
          // 抽检前几条的回读结论：只在真的问到时成对出现，问不到就都不给。
          verified: { type: 'number' },
          checked: { type: 'number' },
          // 退回 workspace / 跳过失配根时 execute 会拼上这两个键；不声明它们，执行器会在 render 之前拒收。
          scopeFallback: { type: 'boolean' },
          scopeMissing: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{ type: 'text', text: formatContent(value) }],
      presentationMeta: (_args, value) => ({
        paths: value.items.map((item) => item.path),
        truncated: value.truncated,
        total: value.total,
      }),
    },
    async execute(args, exec) {
      return guard(async () => {
        const cfg = readConfig(config)
        const query = requireQuery(args.query)
        const engine = resolveContentEngine(engineFor(args.engine, cfg.content.backend))
        const workspace = await resolveWorkspace(ctx, exec, cfg)
        const scope = args.scope || cfg.scopes.defaultScope
        // 根会变：`all` 且没配 allRoots 时每次现算；显式 path 与其它范围都不需要扫盘。
        const configuredAll = parseAllRoots(cfg.scopes.allRoots).length > 0
        const platform = scope === 'all' && !args.path && !configuredAll ? detect() : PLATFORM
        let roots
        let scopeFallback = false
        let scopeMissing = []
        if (scope === 'all' && !args.path) {
          // 配置的根全不在时退回 workspace，并把这件事写进结果：整机检索变成单目录检索要能被看见。
          const resolved = allRootsFor(cfg, workspace, platform)
          roots = resolved.roots
          scopeFallback = resolved.fellBack
          // 只有一部分根不在时结果会静默变少，同样要在结果里说一句。
          scopeMissing = resolved.fellBack ? [] : resolved.missing
        } else {
          roots = rootsFor(scope, args.path, cfg, workspace, platform)
        }
        const result = await engine.search({
          query,
          roots,
          ext: args.ext,
          limit: clampLimit(args.limit, cfg.limits.maxResults),
          url: cfg.content.anytxt.url,
          timeoutMs: initial.timeoutMs,
          signal: exec.signal,
        })
        // 抽检合并后的前几条：多根时也只查最终结果，成本与收益都可控。
        const verification = await verifySample({
          items: result.items,
          fragments: (request) => engine.fragments(request),
          query,
          url: cfg.content.anytxt.url,
          timeoutMs: initial.timeoutMs,
          signal: exec.signal,
        })
        const annotated = withVerification(result, verification)
        return scopeFallback || scopeMissing.length > 0 ? { ...annotated, scopeFallback, scopeMissing } : annotated
      })
    },
    presentCall: presentSearchCall('Anytxt content search'),
    presentResult: presentSearchResult,
  })
}
