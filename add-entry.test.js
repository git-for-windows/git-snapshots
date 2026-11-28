const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')

const script = path.join(__dirname, 'add-entry.js')
const root = path.join(__dirname, 'add-entry-test-work')
const commit = 'a4254934167f5a3d8191f3ff7462851e1b896c5a'
const date = '2026-11-27T03:41:21.000Z'
const version = 'prerelease-2.56.1.windows.1-34-ga425493416-20261127154214'
const url = name => `https://example.com/${name}`
const original = [
  '<!DOCTYPE html><html><body>\n',
  '<h2 id="2026-11-26T05:02:41.000Z">Older snapshot</h2>\n',
  '<ul><li><a href="https://example.com/older.exe">Older</a></li></ul>\n',
  '</body></html>\n'
].join('')

const generate = (name, files, options = [], input = original) => {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'index.html'), input)
  execFileSync(process.execPath, [
    script, `--date=${date}`, `--commit=${commit}`, ...options,
    ...files.map(url)
  ], { cwd: dir })
  return fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
}

test('prefer x64 installer versions, preserving anchors and links', () => {
  const files = [
    'Git-other-version-arm64.exe',
    `Git-${version}-64-bit.exe`
  ]
  const html = generate('x64-title', files)
  assert(html.includes(`href="#${date}">&#128279;</a>${version}<br />`))
  for (const file of files) assert(html.includes(`href="${url(file)}"`))
  assert(html.endsWith(original.slice(original.indexOf('<h2'))))
})

test('fall back to another installer when x64 is absent', () => {
  const html = generate('arm64-title', [`Git-${version}-arm64.exe`])
  assert(html.includes(`</a>${version}<br />`))
})

test('support portable-only and MinGit-only snapshots', () => {
  for (const [name, file] of [
    ['portable', `PortableGit-${version}-64-bit.7z.exe`],
    ['mingit', `MinGit-${version}-32-bit.zip`],
    ['busybox', `MinGit-${version}-busybox-64-bit.zip`]
  ]) {
    const html = generate(name, [file])
    assert(html.includes(`</a>${version}<br />`))
  }
})

test('escape version text in the heading', () => {
  const html = generate('escaped-title', ['Git-version<&>-64-bit.exe'])
  assert(html.includes('</a>version&lt;&amp;&gt;<br />'))
})

test('preserve date insertion and duplicate-anchor suffixes', () => {
  const file = `Git-${version}-64-bit.exe`
  const first = generate('first-entry', [file])
  const second = generate('duplicate-entry', [file],
    ['--insert-by-date'], first)
  assert(second.includes(`id="${date}"`))
  assert(second.includes(`id="${date}-2"`))
  assert(second.indexOf(`id="${date}"`) < second.indexOf(`id="${date}-2"`))
  assert(second.indexOf(`id="${date}-2"`) <
    second.indexOf('id="2026-11-26T05:02:41.000Z"'))
})
