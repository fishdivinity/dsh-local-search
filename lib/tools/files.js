import { defineTool } from '@deepseek-ai/dsh-tools'
import { readConfig } from '../config.js'
import { resolveFilesEngine } from '../engines.js'
import { formatFiles } from '../format.js'
import { MAX_LIMIT, MAX_OFFSET } from '../limits.js'
import { rootsFor } from '../roots.js'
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
 * 文件名检索（Everything）。
 * @param {import('./shared.js').ToolDeps} deps - 运行时上下文与注册时固定的快照
 * @returns {import('@deepseek-ai/dsh-tools').ToolDefinition} 文件名工具
 */
export function createFilesTool({ ctx, config, initial, names }) {
  return defineTool({
    name: 'local_search_files',
    description:
      'Use this when the user asks for files or folders by name/path, especially outside the current workspace or across drives. ' +
      'It queries the Everything index (NTFS metadata only: names, paths, size, dates; it does NOT search file contents). ' +
      'Do not use it for text inside PDF/Office documents (use local_search_content) or for source-code content search (use grep). ' +
      'Default scope is configured (all available roots unless changed); pass scope or path to narrow.',
    parameters: {
      query: {
        type: 'string',
        required: true,
        description: 'Everything search text: wildcards, ext:, size:, dm:, path:, | and ! operators.',
      },
      scope: {
        type: 'string',
        description: 'all, workspace, work, personal; omit to use scopes.defaultScope.',
      },
      path: {
        type: 'string',
        description: 'Optional absolute directory; overrides scope.',
      },
      engine: {
        type: 'string',
        description: `auto (default) follows the configured files backend; ${names.files.join(', ')} otherwise. Name one only when the user asks for a specific engine.`,
      },
      limit: {
        type: 'number',
        description: `Max results (default ${initial.limits.maxResults}; max ${MAX_LIMIT}).`,
      },
      offset: {
        type: 'number',
        description: `Skip this many results (0-based, default 0; max ${MAX_OFFSET}) to read a later page; keep limit as the page size.`,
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
                path: { type: 'string', required: true },
                size: { type: 'number' },
                modified: { type: 'string' },
              },
            },
          },
          truncated: { type: 'boolean', required: true },
          // 只在 Everything 数得出总数时出现；数不出来时这个键不出现，旧调用不受影响。
          total: { type: 'number' },
          // 下一页要传的 offset；只有确实还有下一页时才给，模型原样传回来即可。
          nextOffset: { type: 'number' },
        },
      },
      render: (args, value) => [{ type: 'text', text: formatFiles(value, args.offset) }],
      presentationMeta: (_args, value) => ({
        paths: value.items.map((item) => item.path),
        truncated: value.truncated,
        // 卡片要一个总数，但宿主类型不允许「未知」，所以数不出来时只报本页条数；
        // 同时带上 `truncated`，界面据此知道这不是完整结果。
        total: typeof value.total === 'number' ? value.total : value.items.length,
      }),
    },
    async execute(args, exec) {
      return guard(async () => {
        const cfg = readConfig(config)
        const query = requireQuery(args.query)
        const engine = resolveFilesEngine(engineFor(args.engine, cfg.files.backend))
        const scope = args.scope || cfg.scopes.defaultScope
        const workspace = await resolveWorkspace(ctx, exec, cfg)
        let dir
        if (scope === 'all' && !args.path) {
          dir = undefined
        } else {
          dir = rootsFor(scope, args.path, cfg, workspace, PLATFORM)[0]
        }
        // 同一类后端共享第一份 transport 配置（0.5.0 描述符化前的已知边界，见 probe.js 的说明）。
        return await engine.search({
          query,
          dir,
          limit: clampLimit(args.limit, cfg.limits.maxResults),
          offset: args.offset,
          esPath: cfg.files.everything.esPath,
          timeoutMs: initial.timeoutMs,
          signal: exec.signal,
          encoding: cfg.files.everything.esEncoding,
        })
      })
    },
    presentCall: presentSearchCall('Everything search'),
    presentResult: presentSearchResult,
  })
}
