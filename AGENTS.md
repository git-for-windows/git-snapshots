# Snapshot page

`add-entry.js` generates entries in `index.html`; `GitForWindows.css`
styles them.

Published snapshot `h2` IDs and permalink fragment hrefs MUST remain
byte-for-byte unchanged, including historical non-ISO IDs and duplicate
suffixes. New IDs derive from the supplied `--date`, not metadata times.

Derive version titles from the x64 installer name, falling back to another
available artifact. Commit references use the local Git abbreviation,
subject, and UTC author day. Display commit timestamps in UTC.

Keep each `h2` on one line: the parser requires it. Long generated HTML
lines are intentional.

Migrate legacy entries by running, in this order, `node backfill.js`
(headings, using local commit metadata), `node close-list-items.js` and
`node apply-layout.js`. All three preserve anchors and download links and
are safe to rerun; the layout conversion drops list items lacking `</li>`.

Test with `node --test add-entry.test.js`.
