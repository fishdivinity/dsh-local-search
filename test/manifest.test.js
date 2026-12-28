import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
const manifest = JSON.parse(read('package.json'))

/** 同一区间要出现在这几个 DSH peer 上：改一处就得全部一起改，否则安装器与文档会各说各话。 */
const DSH_PEERS = [
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-timeout',
  '@deepseek-ai/dsh-tools',
  '@deepseek-ai/dsh-working-directory',
]

/** 滚动支持几条 DSH minor 线：当前线加前两条。 */
const SUPPORTED_MINOR_LINES = 3

/** 本插件跟上的 DSH minor 线；升到新线时改这里，并同步区间与两份 README。 */
const CURRENT_DSH_LINE = '0.4'

/**
 * 区间里的一条并列子句，例如 `>=0.2.1-0 <0.3.0-0`。
 *
 * `-0` 的两头都是必须的：下界的预发布标记让同补丁号的预发布进入匹配，上界的 `-0`
 * 让下一条 minor 的预发布（例如挡 0.4 时的 `0.4.0-alpha`）落在外面。
 */
const CLAUSE = /^>=(\d+)\.(\d+)\.(\d+)-0 <(\d+)\.(\d+)\.(\d+)-0$/

/**
 * 把 `||` 区间拆成子句，逐个校验形状，返回去重后的「下界 minor 线」。
 *
 * 一条线可能有多个子句（每个要用预发布的补丁号各一条），所以这里按 minor 去重，
 * 数的是「支持几条线」，不是「写了几条子句」。
 */
function minorLines(range) {
  const lines = range.split('||').map((part) => {
    const clause = part.trim()
    const match = CLAUSE.exec(clause)
    assert.ok(match !== null, `malformed clause (needs two -0 bounds): ${clause}`)
    const [major, minor, , upperMajor, upperMinor, upperPatch] = match.slice(1)
    assert.equal(`${upperMajor}.${upperMinor}.${upperPatch}`, `${major}.${Number(minor) + 1}.0`,
      `clause ${clause} must end at the next minor line`)
    return `${major}.${minor}`
  })
  return [...new Set(lines)]
}

test('the DSH range is one value in the manifest, its peers and both READMEs', () => {
  const range = manifest.engines.dsh
  // 下界是承诺：0.2.1 的用户要能装。改它等于抬下限，得先有「旧 DSH 的最后可用版本」。
  assert.match(range, /^>=0\.2\.1-0 </)
  const lines = minorLines(range)
  // 预发布要求同版本的比较器：0.2.3 的预发布不会被 0.2.1 的子句收下，所以每个要用预发布的
  // 补丁号都得自己一条。0.2.4 出现时照同样方式补一条。
  assert.ok(range.includes('>=0.2.3-0 <0.3.0-0'), 'the 0.2.3 line needs its own clause')
  assert.ok(range.includes('>=0.3.0-0 <0.4.0-0'), 'the 0.3 line needs its own clause')
  assert.ok(range.includes('>=0.4.0-0 <0.5.0-0'), 'the 0.4 line needs its own clause')
  // 滚动窗口：只留最近几条 minor 线，最新的那条必须是插件已跟上的线。
  const newest = [...lines].sort().at(-1)
  assert.equal(newest, CURRENT_DSH_LINE, 'the newest clause must be the DSH line the plugin follows')
  assert.ok(lines.includes(CURRENT_DSH_LINE), `the range must still accept DSH ${CURRENT_DSH_LINE}`)
  assert.ok(lines.length <= SUPPORTED_MINOR_LINES,
    `at most ${SUPPORTED_MINOR_LINES} DSH minor lines may stay supported: ${lines.join(', ')}`)
  for (const peer of DSH_PEERS) {
    assert.equal(manifest.peerDependencies[peer], range, `${peer} must carry the same range`)
  }
  for (const file of ['README.md', 'README-zh.md']) {
    const text = read(file)
    // 支持窗口与上界都写给人看：上界由 badge 直接反射，避免文档与区间各说各话。
    assert.ok(text.includes('0.2.x') && text.includes('0.3.x') && text.includes('0.4.x'),
      `${file} must state the supported DSH lines`)
    assert.ok(text.includes('%3C0.5.0--0'), `${file} badge must show the range's upper bound`)
  }
})

test('the peer ranges accept the libraries shipped by DSH 0.4 previews', () => {
  // npm 会先校验这两个非 dsh-* peer；范围只写到稳定版时，0.4 预览的运行时依赖会让干净安装失败。
  assert.ok(manifest.peerDependencies['@deepseek-ai/cordis'].includes('~4.2.2-alpha.3'))
  assert.ok(manifest.peerDependencies['@deepseek-ai/schemastery'].includes('~3.20.2-alpha.3'))
  // 追加子句不能把手上的旧版本线挤掉：旧 DSH 宿主仍走同一条 peer 声明。
  // 0.4.0-rc.1 随带的 cordis 4.3.0 / schemastery 3.21.0 由这两条稳定范围收下。
  assert.ok(manifest.peerDependencies['@deepseek-ai/cordis'].includes('^4.0.5'))
  assert.ok(manifest.peerDependencies['@deepseek-ai/schemastery'].includes('^3.18.5'))
})

test('the Node floor stays below the newest DSH floor so older hosts keep installing', () => {
  // 插件跑在 DSH 的 Node 里。DSH 从 0.2.3 起把自己的下限提到 ^24.22.3 || >=26.13.1；我们保留
  // 更低的下限，否则 DSH 0.2.1/0.2.2 的宿主（Node 24.9 起）会被一起拒掉。0.3 / 0.4 线要接受它，
  // 所以这两条边界仍然必须同时出现在文档里。
  assert.equal(manifest.engines.node, '>=24.9.0')
  for (const file of ['README.md', 'README-zh.md']) {
    const text = read(file)
    assert.ok(text.includes('>=24.9.0'), `${file} must name the plugin's own Node floor`)
    assert.ok(text.includes('24.22.3') && text.includes('26.13.1'), `${file} must name the DSH floor`)
  }
})

test('the README states the dependency policy the toolchain now assumes', () => {
  // 「零依赖」收窄成「运行时零依赖」之后，这句话是 P1-4 的前提：CI 会装 devDependencies。
  // 改回去（或删掉后半句）这里就红，免得下一个人以为仓库还是零安装。
  const readme = read('README.md')
  assert.ok(readme.includes('No runtime dependencies'), 'README must keep the runtime-only promise')
  assert.ok(readme.includes('development-only dependencies'), 'README must allow development dependencies')
  assert.ok(readme.includes('docs/troubleshooting.md'), 'README must keep the pointer to the code table')
})

test('the troubleshooting page keeps the recovery path out of safe mode', () => {
  // 桌面端的「禁用所有插件」会把整个 profile patch 改名备份；恢复步骤只写在这一页，
  // 删掉它等于让用户自己从备份里猜。
  const page = read('docs/troubleshooting.md')
  assert.match(page, /^## The plugin row is gone after safe mode$/m)
  assert.ok(page.includes('cordis.patch.yml.bak-'), 'the recovery must name the backup file')
})

test('the docs spell out the result-trust fields the tools now return', () => {
  // 模型可见面的另一半在这几处：README 讲怎么用，docs 讲为什么，llms.txt 是给外部模型读的
  // 简短副本。任何一处漏了，读者就不知道能翻页、能看抽检。
  for (const file of ['README.md', 'README-zh.md']) {
    const text = read(file)
    for (const needle of ['`offset`', 'N of M path(s)', 'nextOffset', 'verified 2/3', 'none verified', 'not verified']) {
      assert.ok(text.includes(needle), `${file} must mention ${needle}`)
    }
  }
  const troubleshooting = read('docs/troubleshooting.md')
  for (const needle of ['N of M path(s)', 'nextOffset', 'verified X/Y', 'none verified', 'not verified']) {
    assert.ok(troubleshooting.includes(needle), `troubleshooting must mention ${needle}`)
  }
  const architecture = read('docs/architecture.md')
  for (const needle of ['total?', 'nextOffset?', 'verified?', 'checked?']) {
    assert.ok(architecture.includes(needle), `architecture must mention ${needle}`)
  }
  assert.ok(read('docs/extending-engines.md').includes('not verified'), 'adapters must know what a missing pair means')
  // llms.txt 是独立的一份，不会跟着 README 漂；它说的字段必须和工具一致。
  const llms = read('llms.txt')
  for (const needle of ['`offset`', 'nextOffset', 'verified X/Y', 'none verified', 'not every file is indexed']) {
    assert.ok(llms.includes(needle), `llms.txt must mention ${needle}`)
  }
})
