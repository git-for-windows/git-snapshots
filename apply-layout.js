#!/usr/bin/env node

const fs = require('fs')

const viewport =
  '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
const html = fs.readFileSync('index.html', 'utf8')
const result = (html.includes(viewport) ? html
  : html.replace('<meta http-equiv=', `${viewport}<meta http-equiv=`))
  .replace('<body class="details">', '<body class="details snapshots">')
  .replace(new RegExp('(<h2 id="[^"]+">)(<a class="anchor"[^>]+>[^<]+</a>)' +
    '(.*?)</h2>([\\s\\S]*?)<ul>\\n([\\s\\S]*?)</ul>', 'g'),
  (entry, heading, anchor, title, metadata, list) => [
    '<section class="snapshot">\n',
    `${heading}${title}${anchor}</h2>`,
    metadata.replace('<p><a href=', '<p><a class="commit-reference" href='),
    '<table aria-label="Snapshot downloads">\n<tbody>\n',
    ...[...list.matchAll(/^<li>(.*?): (.*)<\/li>$/gm)]
      .map(([, label, links]) =>
        `<tr><th scope="row">${label}</th><td>${links}</td></tr>\n`),
    '</tbody>\n</table>\n</section>'
  ].join(''))
if (result !== html) fs.writeFileSync('index.html', result)
