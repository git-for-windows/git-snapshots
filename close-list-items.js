#!/usr/bin/env node

const fs = require('fs')

const html = fs.readFileSync('index.html', 'utf8')
const result = html.replace(/^<li>(?!.*<\/li>).*$/gm, '$&</li>')
if (result !== html) fs.writeFileSync('index.html', result)
