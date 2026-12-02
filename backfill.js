#!/usr/bin/env node

const fs = require('fs')
const { execFileSync } = require('child_process')

const html = fs.readFileSync('index.html', 'utf8')
const entryRegex = new RegExp(
  '<h2 id="([^"]+)">[^\\n]*?/commit/([0-9a-f]+)"[^\\n]*?</h2>' +
  '(\\s*<ul>[\\s\\S]*?</ul>)', 'g')
const commits = [...new Set([...html.matchAll(entryRegex)]
  .map(entry => entry[2]))]
const metadata = new Map()
if (commits.length) {
  const fields = execFileSync('git', [
    'log', '--no-walk=unsorted', '--date=format-local:%Y-%m-%d',
    '--format=%H%x00%ct%x00%h (%s, %ad)%x00', '--stdin'
  ], {
    input: commits.join('\n') + '\n',
    encoding: 'utf8',
    env: { ...process.env, TZ: 'UTC', GIT_NO_LAZY_FETCH: '1' }
  }).trimEnd().split('\0')
  for (let i = 0; i + 2 < fields.length; i += 3) {
    metadata.set(fields[i].trim(), {
      date: new Date(Number(fields[i + 1]) * 1000),
      reference: fields[i + 2]
    })
  }
}

const escapeHTML = text => text.replace(/&/g, '&amp;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;')
const result = html.replace(entryRegex, (entry, id, commit, downloads) => {
  const installers = [...downloads.matchAll(
    /href="[^"]*\/Git-(.*?)-(64-bit|arm64|32-bit|ucrt64|mingw64)\.exe"/gi
  )]
  const installer = installers.find(match => match[2] === '64-bit') ||
    installers[0]
  if (!installer) throw new Error(`No installer found for '${id}'`)
  const { date, reference } = metadata.get(commit)
  const displayDate = date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC'
  })
  return [
    `<h2 id="${id}">`,
    `<a class="anchor" href="#${id}">&#128279;</a>`,
    `${escapeHTML(installer[1])}</h2>\n\n`,
    `<p><a href="https://github.com/git-for-windows/git/commit/${commit}">`,
    `${escapeHTML(reference)}</a></p>\n`,
    `<p>Commit: <time datetime="${date.toISOString()}">`,
    `${displayDate} UTC</time></p>`,
    downloads
  ].join('')
})
if (result !== html) fs.writeFileSync('index.html', result)
