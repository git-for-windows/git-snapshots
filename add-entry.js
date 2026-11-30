#!/usr/bin/env node

const escapeHTML = text => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const getCommitMetadata = commit => {
  const { execFileSync } = require('child_process')
  const git = (args, options = {}) => execFileSync('git', args, {
    encoding: 'utf8',
    env: { ...process.env, TZ: 'UTC', GIT_NO_LAZY_FETCH: '1' },
    ...options
  }).trimEnd()

  if (git(['cat-file', '--batch-check=%(objecttype)'], {
    input: `${commit}\n`
  }) !== 'commit') {
    const remote = 'git-snapshot-metadata'
    const origin = git(['remote', 'get-url', 'origin'])
    if (git(['remote']).split('\n').includes(remote)) {
      if (git(['remote', 'get-url', remote]) !== origin) {
        throw new Error(`Remote '${remote}' does not point at origin`)
      }
    } else {
      git(['remote', 'add', remote, origin])
    }
    git(['config', `remote.${remote}.promisor`, 'true'])
    git(['config', `remote.${remote}.partialclonefilter`, 'tree:0'])
    git([
      'fetch', '--depth=1', '--no-tags', '--no-write-fetch-head',
      '--no-auto-maintenance', '--', remote, commit
    ])
  }

  // log avoids fetching trees just to produce a commit reference.
  const [timestamp, reference] = git([
    'log', '-1', '--format=%ct%x00%h (%s, %ad)',
    '--date=format-local:%Y-%m-%d', commit, '--'
  ]).split('\0')
  return { reference, date: new Date(Number(timestamp) * 1000) }
}

const main = async (...args) => {
  const cpus = {
    '64-bit': { label: 'x64 (64-bit)', rank: 3 },
    'arm64': { label: 'ARM64', rank: 2 },
    '32-bit': { label: 'x86 (32-bit)', rank: 1 },
    'ucrt64': { label: 'UCRT64', rank: 0 },
    'mingw64': { label: 'MINGW64', rank: 0 },
  }
  const urls = {
    installers: [],
    portableGits: [],
    minGits: [],
    busyBoxMinGits: []
  }
  const cpuRE = `(${Object.keys(cpus).join('|')})`
  const fileNameRegex = new RegExp(`^(?:${[
    ['Git', 'exe'],
    ['PortableGit', '7z\\.exe'],
    ['MinGit', 'zip', '-BusyBox'],
    ['MinGit', 'zip'],
  ].map(a => `(${a[0]}-(.*?)${a[2] || ''}-${cpuRE}\\.${a[1]})`)
    .join('|')})$`, 'i')
  const addURL = url => {
    const fileName = url.replace(/.*\//, '')
    const match = fileName.match(fileNameRegex)
    if (!match) throw new Error(`Cannot parse URL: ${url} (fileName: ${fileName})`)
    else if (match[1]) urls.installers.push({
      url, version: match[2], cpu: cpus[match[3]]
    })
    else if (match[4]) urls.portableGits.push({
      url, version: match[5], cpu: cpus[match[6]]
    })
    else if (match[7]) urls.busyBoxMinGits.push({
      url, version: match[8], cpu: cpus[match[9]]
    })
    else if (match[10]) urls.minGits.push({
      url, version: match[11], cpu: cpus[match[12]]
    })
    else throw new Error(`Cannot parse URL: ${url}`)
  }

  let mode = 'append-to-top'
  let date
  let commit
  while (args.length > 0) {
    const arg = args.shift()
    if (arg.startsWith('--date=')) date = arg.replace(/.*?=/, '')
    else if (arg.startsWith('--commit=')) commit = arg.replace(/.*?=/, '')
    else if (arg.startsWith('https://')) addURL(arg)
    else if (arg === '--insert-by-date') mode = 'insert-by-date'
    else if (arg.startsWith('--backfill-release=')) {
      if (args.length) throw new Error(`--backfill-release cannot be combined with other arguments!`)
      const tagName = arg.replace(/.*?=/, '')
        .replace(/^https:\/\/github\.com\/git-for-windows\/git\/releases\/tag\//, '')
      if (!tagName.match(/^v[1-9][0-9]*(\.\d+){2}(-rc\d+)?\.windows\.\d+$/)) {
        throw new Error(`Unexpected tag format: '${tagName}'!`)
      }

      const gh = async (path) =>
        (await fetch(`https://api.github.com/repos/git-for-windows/git/${path}`)).json()
      const { object: { sha: tagSHA } } = await gh(`git/ref/tags/${tagName}`)
      const { object: { sha: commitSHA } } = await gh(`git/tags/${tagSHA}`)
      commit = commitSHA
      const { committer: { date: commitDate } } = await gh(`git/commits/${commitSHA}`)
      date = (new Date(commitDate)).toLocaleString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        hourCycle: "h24",
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'longOffset',
        timeZone: "Etc/UTC"
      })

      const { assets } = await gh(`releases/tags/${tagName}`)
      assets.forEach(asset => {
        if (!asset.name.endsWith('.tar.bz2') && !asset.name.startsWith('pdbs')) addURL(asset.browser_download_url)
      })

      mode = 'insert-by-date'
    } else {
      throw new Error(`Unhandled argument '${arg}`)
    }
  }

  if (!date) throw new Error('Need a date!')
  if (!commit) throw new Error('Need a commit!')
  if (Object.values(urls).reduce((a, e) => e.length + a, 0) === 0) throw new Error('Need at least one URL!')

  const { version } = urls.installers
    .find(e => e.cpu === cpus['64-bit']) ||
    urls.installers[0] || urls.portableGits[0] ||
    urls.minGits[0] || urls.busyBoxMinGits[0]

  const listURLs = array => array
    .sort((a, b) => b.cpu.rank - a.cpu.rank)
    .map((e, i) => `${i < 1 ? '' : array[i + 1] ? ', ' : ' and '}<a href="${e.url}">${e.cpu.label}</a>`)
    .join('')

  const fs = require('fs')
  const sections = fs
    .readFileSync('index.html', 'utf-8')
    .split(/(<section class="snapshot">[\s\S]*?<\/section>|<h2 .+<\/h2>)/)
  if (sections.length < 3) throw new Error(`'index.html' is not in the expected format`)

  const sectionID = section => section.match(/<h2 id="([^"]+)"/)[1]
  const existingIDs = new Set(
    sections
      .filter((e, i) => (i % 2) === 1)
      .map(sectionID)
  );
  const id = (() => {
    const stamp = new Date(date).toISOString()
    if (!existingIDs.has(stamp)) return stamp
    for (let i = 2; ; i++) {
      if (!existingIDs.has(`${stamp}-${i}`)) return `${stamp}-${i}`
    }
  })()

  const metadata = getCommitMetadata(commit)
  const commitDate = metadata.date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC'
  })
  const insert = [
    '<section class="snapshot">\n',
    `<h2 id="${id}">`,
    escapeHTML(version),
    `<a class="anchor" href="#${id}">&#128279;</a>`,
    '</h2>\n\n',
    '<p><a class="commit-reference" ',
    `href="https://github.com/git-for-windows/git/commit/${commit}">`,
    `${escapeHTML(metadata.reference)}</a></p>\n`,
    `<p>Commit: <time datetime="${metadata.date.toISOString()}">`,
    `${commitDate} UTC</time></p>\n`,
    '\n',
    '<table aria-label="Snapshot downloads">\n<tbody>\n', ...[
      { label: 'Git for Windows installer', urls: urls.installers },
      { label: 'Portable Git (self-extracting <tt>.7z</tt> archive)', urls: urls.portableGits },
      { label: 'MinGit', urls: urls.minGits },
      { label: 'MinGit (BusyBox)', urls: urls.busyBoxMinGits },
    ].filter(e => e.urls.length > 0).map(e =>
      `<tr><th scope="row">${e.label}</th>` +
      `<td>${listURLs(e.urls)}.</td></tr>\n`),
    '</tbody>\n</table>\n</section>'
  ].join('')

  let index = 1
  if (mode === 'insert-by-date') {
    while (index + 2 < sections.length &&
      `${id}"`.localeCompare(`${sectionID(sections[index])}"`) < 0) index += 2
  } else if (mode !== 'append-to-top') throw new Error(`Unhandled mode: '${mode}'`)
  sections[index] = `${insert}\n\n${sections[index]}`

  fs.writeFileSync('index.html', sections.join(''))
}

module.exports = main

if (require.main === module) main(...process.argv.slice(2)).catch(e => {
  console.error(e)
  process.exit(1)
})
