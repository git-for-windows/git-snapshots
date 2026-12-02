const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')

const script = path.join(__dirname, 'add-entry.js')
const root = path.join(__dirname, 'add-entry-test-work')
const git = (dir, args, options = {}) => execFileSync('git', [
  '-C', dir, '-c', 'commit.gpgSign=false', ...args
], {
  encoding: 'utf8',
  env: {
    ...process.env,
    TZ: 'UTC',
    GIT_AUTHOR_NAME: 'Snapshot Test',
    GIT_AUTHOR_EMAIL: 'snapshot@example.com',
    GIT_AUTHOR_DATE: '2026-11-28T00:30:00+02:00',
    GIT_COMMITTER_NAME: 'Snapshot Test',
    GIT_COMMITTER_EMAIL: 'snapshot@example.com',
    GIT_COMMITTER_DATE: '2026-11-28T01:15:00+02:00'
  },
  ...options
}).trimEnd()
fs.mkdirSync(root, { recursive: true })
if (!fs.existsSync(path.join(root, '.git'))) git(root, ['init', '--quiet'])
const tree = git(root, ['hash-object', '-w', '-t', 'tree', '--stdin'], {
  input: ''
})
const commit = git(root, ['commit-tree', tree], {
  input: 'Snapshot <subject> & metadata\n\nDetails\n'
})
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
  assert(html.includes(`<h2 id="${date}">${version}<a class="anchor"`))
  assert(html.includes(`href="#${date}">&#128279;</a></h2>`))
  for (const file of files) assert(html.includes(`href="${url(file)}"`))
  assert(html.endsWith(original.slice(original.indexOf('<h2'))))
})

test('fall back to another installer when x64 is absent', () => {
  const html = generate('arm64-title', [`Git-${version}-arm64.exe`])
  assert(html.includes(`>${version}<a class="anchor"`))
})

test('support portable-only and MinGit-only snapshots', () => {
  for (const [name, file] of [
    ['portable', `PortableGit-${version}-64-bit.7z.exe`],
    ['mingit', `MinGit-${version}-32-bit.zip`],
    ['busybox', `MinGit-${version}-busybox-64-bit.zip`]
  ]) {
    const html = generate(name, [file])
    assert(html.includes(`>${version}<a class="anchor"`))
  }
})

test('escape version text in the heading', () => {
  const html = generate('escaped-title', ['Git-version<&>-64-bit.exe'])
  assert(html.includes('>version&lt;&amp;&gt;<a class="anchor"'))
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

test('link the Git reference and show dates in UTC without fetching', () => {
  const html = generate('commit-reference', [`Git-${version}-64-bit.exe`])
  const reference = git(root, [
    'log', '-1', '--format=reference', '--date=format-local:%Y-%m-%d',
    commit
  ]).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  assert(html.includes(`/commit/${commit}">${reference}</a>`))
  assert(html.includes('datetime="2026-11-27T23:15:00.000Z"'))
  assert(html.includes('27 Nov 2026, 23:15:00 UTC'))
  assert(reference.endsWith(', 2026-11-27)'))
  assert.equal(git(root, ['remote']), '')
})

test('keep styled entries intact when inserting among legacy entries', () => {
  const file = `Git-${version}-64-bit.exe`
  const first = generate('styled-first', [file])
  const newer = first.replaceAll(date, '2026-11-28T03:41:21.000Z')
  const html = generate('styled-insert', [file], ['--insert-by-date'], newer)
  assert.equal((html.match(/<section class="snapshot">/g) || []).length, 2)
  assert.equal((html.match(/<\/section>/g) || []).length, 2)
  assert(html.indexOf('id="2026-11-28T03:41:21.000Z"') <
    html.indexOf(`id="${date}"`))
  assert(html.indexOf(`id="${date}"`) <
    html.indexOf('id="2026-11-26T05:02:41.000Z"'))
  assert(html.endsWith(original.slice(original.indexOf('<h2'))))
  assert(html.includes('<table aria-label="Snapshot downloads">'))
  assert(html.includes('<th scope="row">Git for Windows installer</th>'))
  assert(html.includes('class="commit-reference" href='))
})

test('backfill legacy headings without changing anchors or downloads', () => {
  const dir = path.join(root, 'backfill')
  fs.mkdirSync(dir, { recursive: true })
  const downloads = '<ul>\n' +
    `<li>Installer: <a href="${url(`Git-${version}-arm64.exe`)}">` +
    'ARM64</a>.</li>\n</ul>'
  const legacy = '<html><body>\n' + [date, `${date}-2`].map(id =>
    `<h2 id="${id}"><a class="anchor" href="#${id}">&#128279;</a>` +
    `Old date<br />(commit <a href="https://github.com/` +
    `git-for-windows/git/commit/${commit}">${commit}</a>)</h2>\n\n` +
    downloads).join('\n\n') + '\n</body></html>\n'
  fs.writeFileSync(path.join(dir, 'index.html'), legacy)
  const backfill = () => execFileSync(process.execPath, [
    path.join(__dirname, 'backfill.js')
  ], { cwd: dir })
  backfill()
  const result = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  const attributes = (html, name) =>
    [...html.matchAll(new RegExp(`\\b${name}="([^"]+)"`, 'g'))]
      .map(match => match[1])
  assert.deepEqual(attributes(result, 'id'), attributes(legacy, 'id'))
  assert.deepEqual(attributes(result, 'href'), attributes(legacy, 'href'))
  assert.equal(result.split(downloads).length, 3)
  assert.equal(result.split(`</a>${version}</h2>`).length, 3)
  assert(result.includes('Snapshot &lt;subject&gt; &amp; metadata'))
  assert(result.includes('datetime="2026-11-27T23:15:00.000Z"'))
  backfill()
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), result)
})

test('fetch a missing commit shallowly without changing existing refs', () => {
  const dir = path.join(root, 'shallow-fetch')
  fs.mkdirSync(dir, { recursive: true })
  const source = `file://${root}`
  git(root, ['config', 'uploadpack.allowFilter', 'true'])
  const initial = git(root, ['commit-tree', tree], { input: 'Initial\n' })
  const blob = git(root, ['hash-object', '-w', '--stdin'], {
    input: `Not needed for metadata ${process.pid}\n`
  })
  const missingTree = git(root, ['mktree'], {
    input: `100644 blob ${blob}\tfixture.txt\n`
  })
  const missingCommit = git(root, ['commit-tree', missingTree], {
    input: `Missing commit ${process.pid}\n`
  })
  if (!fs.existsSync(path.join(dir, '.git'))) {
    git(dir, ['init', '--quiet'])
    git(dir, ['remote', 'add', 'origin', source])
    git(dir, [
      'fetch', '--depth=1', '--no-tags', '--no-write-fetch-head',
      'origin', initial
    ])
  }
  git(dir, ['update-ref', 'refs/heads/gh-pages', initial])
  git(dir, ['update-ref', 'refs/remotes/origin/gh-pages', initial])
  const refs = git(dir, ['for-each-ref'])
  const dataObjects = () => git(dir, [
    'cat-file', '--batch-all-objects', '--batch-check=%(objecttype)'
  ]).split('\n').filter(type => type === 'tree' || type === 'blob').sort()
  const existingData = dataObjects()
  const fetchHead = path.join(dir, '.git', 'FETCH_HEAD')
  const oldFetchHead = fs.existsSync(fetchHead)
    ? fs.readFileSync(fetchHead, 'utf8') : null
  fs.writeFileSync(path.join(dir, 'index.html'), original)
  execFileSync(process.execPath, [
    script, `--date=${date}`, `--commit=${missingCommit}`,
    url(`Git-${version}-64-bit.exe`)
  ], { cwd: dir })
  assert.equal(git(dir, ['for-each-ref']), refs)
  assert.deepEqual(dataObjects(), existingData)
  assert.equal(fs.existsSync(fetchHead)
    ? fs.readFileSync(fetchHead, 'utf8') : null, oldFetchHead)
  assert.equal(git(dir, [
    'config', 'remote.git-snapshot-metadata.promisor'
  ]), 'true')
  assert.equal(git(dir, [
    'config', 'remote.git-snapshot-metadata.partialclonefilter'
  ]), 'tree:0')
  assert.equal(git(dir, [
    'cat-file', '--batch-check=%(objecttype)'
  ], { input: `${missingCommit}\n` }), 'commit')
})

test('close omitted list items without touching closed ones', () => {
  const dir = path.join(root, 'close-list-items')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'index.html')
  const input = '<ul>\n<li>Open: <a href="x">x</a>.\n' +
    '<li>Closed: <a href="y">y</a>.</li></ul>\n'
  fs.writeFileSync(file, input)
  const run = () => execFileSync(process.execPath, [
    path.join(__dirname, 'close-list-items.js')
  ], { cwd: dir })
  run()
  const expected = input.replace('</a>.\n', '</a>.</li>\n')
  assert.equal(fs.readFileSync(file, 'utf8'), expected)
  run()
  assert.equal(fs.readFileSync(file, 'utf8'), expected)
})

test('convert legacy entries to panels, keeping anchors and links', () => {
  const dir = path.join(root, 'apply-layout')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'index.html')
  const legacy = '<meta http-equiv="x">\n<body class="details">\n' +
    [date, `${date}-2`].map(id =>
      `<h2 id="${id}"><a class="anchor" href="#${id}">&#128279;</a>` +
      `${version}</h2>\n\n<p><a href="${url(`c${id}`)}">ref</a></p>\n\n` +
      `<ul>\n<li>Installer: <a href="${url(`i${id}`)}">x64</a>.</li>\n` +
      `<li>MinGit: <a href="${url(`m${id}`)}">x86</a>.</li></ul>`
    ).join('\n\n') + '\n</body>\n'
  fs.writeFileSync(file, legacy)
  const run = () => execFileSync(process.execPath, [
    path.join(__dirname, 'apply-layout.js')
  ], { cwd: dir })
  run()
  const result = fs.readFileSync(file, 'utf8')
  const attributes = (html, name) =>
    [...html.matchAll(new RegExp(`\\b${name}="([^"]+)"`, 'g'))]
      .map(match => match[1])
  assert.deepEqual(attributes(result, 'id'), attributes(legacy, 'id'))
  assert.deepEqual(attributes(result, 'href'), attributes(legacy, 'href'))
  assert.equal(result.split('<section class="snapshot">').length, 3)
  assert(result.includes(`<h2 id="${date}">${version}<a class="anchor"`))
  assert(result.includes('class="commit-reference" href='))
  assert(result.includes('x86</a>.</td></tr>\n</tbody>'))
  assert(!result.includes('<li>') && !result.includes('</li>'))
  run()
  assert.equal(fs.readFileSync(file, 'utf8'), result)
})
