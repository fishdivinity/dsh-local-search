/**
 * 客户端半边的 React 边界。
 *
 * 宿主的 Web/桌面外壳从 DSH 0.2.3 起只提供 React 19，不再支持 React 18；这一半是 classic
 * script，`react` 只能从宿主模块表拿。这里钉住四件事：只 require react、只用 React 19 仍在
 * 的成员、不碰它移除的 API、manifest 也不自带 React 副本。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

/** 从 `const { ... } = require('react')` 里取出成员名；别名只留冒号左边。 */
function reactMembers() {
  const match = source.match(/const\s*\{([^}]+)\}\s*=\s*require\(\s*['"]react['"]\s*\)/)
  assert.ok(match, 'the bundle must destructure its React imports in one place')
  return match[1]
    .split(',')
    .map((part) => part.split(':')[0].trim())
    .filter(Boolean)
    .sort()
}

test('the client bundle requires react and nothing else', () => {
  const specifiers = [...source.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1])
  // react-dom 会把第二个运行时拖进来；页面自己画控件，不需要它。
  assert.deepEqual(specifiers, ['react'])
})

test('the client bundle stays inside the React members the shell provides', () => {
  // 加成员之前先确认它没被 React 19 移除（useRef 现在必须传参，回调 ref 只能返回清理函数）。
  assert.deepEqual(reactMembers(), ['createElement', 'useEffect', 'useState'])
})

test('the client bundle keeps off the APIs React 19 removed', () => {
  // 字符串 ref、旧版 context、函数组件上的 defaultProps/propTypes 都在移除清单里；
  // 匹配标识符而不是子串，中文注释里出现这几个词不会误伤。
  const banned = ['ReactDOM', 'findDOMNode', 'unmountComponentAtNode', 'defaultProps', 'propTypes']
  for (const token of banned) {
    assert.doesNotMatch(source, new RegExp(`\\b${token}\\b`), `client.js must not use ${token}`)
  }
  // 注释里提到 react-dom 不算用；真正的引用由「只 require react」那条钉住。
  assert.doesNotMatch(source, /\bclass\s+\w+\s+extends\b/, 'components are functions, not classes')
})

test('the manifest lets the shell provide React 19 without shipping our own', () => {
  const peer = manifest.peerDependencies.react
  // ^18 是留给 DSH 0.2.1/0.2.2 的宿主；engines.dsh 抬到 0.2.3 以上时，这一半再收窄成 ^19。
  assert.ok(peer.includes('^18'), 'earlier DSH hosts still provide React 18')
  assert.ok(peer.includes('^19'), 'DSH 0.2.3 and later provide React 19')
  assert.equal(manifest.peerDependenciesMeta.react.optional, true)
  assert.equal(manifest.dependencies?.react, undefined, 'the host provides react; never bundle a copy')
})
