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

test('the DSH range is one value in the manifest, its peers and both READMEs', () => {
  const range = manifest.engines.dsh
  // 下界是承诺：0.2.1 的用户要能装。改它等于抬下限，得先有「旧 DSH 的最后可用版本」。
  assert.match(range, /^>=0\.2\.1-0 </)
  // 每个并列区间都要挡 0.3 的预发布：`<0.3.0` 挡不住 `0.3.0-alpha`。
  for (const clause of range.split('||').map((part) => part.trim())) {
    assert.ok(clause.endsWith('-0'), `every clause needs a prerelease upper bound: ${clause}`)
  }
  // 0.2.3 的预发布在默认 semver 下不会被 0.2.1 的区间收下（预发布要求同版本的比较器），
  // 所以这一条线必须显式列出；0.2.4 出现时照同样方式补一条。
  assert.ok(range.includes('>=0.2.3-0 <0.3.0-0'), 'the 0.2.3 line needs its own clause')
  for (const peer of DSH_PEERS) {
    assert.equal(manifest.peerDependencies[peer], range, `${peer} must carry the same range`)
  }
  for (const file of ['README.md', 'README-zh.md']) {
    const text = read(file)
    assert.ok(text.includes('0.2.x'), `${file} must state the supported DSH line`)
    assert.ok(text.includes('0.3'), `${file} must state which line is refused`)
  }
})

test('the Node floor stays below the newest DSH floor so older hosts keep installing', () => {
  // 插件跑在 DSH 的 Node 里。DSH 0.2.3 把自己的下限提到 ^24.22.3 || >=26.13.1；我们保留更低
  // 的下限，否则 DSH 0.2.1/0.2.2 的宿主（Node 24.9 起）会被一起拒掉。这里同时钉住「新的两个
  // 版本仍然满足我们的下限」，免得有人把下限改高。
  assert.equal(manifest.engines.node, '>=24.9.0')
  for (const file of ['README.md', 'README-zh.md']) {
    const text = read(file)
    assert.ok(text.includes('>=24.9.0'), `${file} must name the plugin's own Node floor`)
    assert.ok(text.includes('24.22.3') && text.includes('26.13.1'), `${file} must name the DSH 0.2.3 floor`)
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
