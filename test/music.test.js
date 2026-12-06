const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// A fake yt-dlp: notices on stderr, JSON (or junk) on stdout, exit code from the URL.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-ytdlp-'))
fs.writeFileSync(
    path.join(dir, 'yt-dlp'),
    `#!/bin/sh
echo "Deprecated Feature: --no-call-home is deprecated" >&2
case "$1" in
  ok) echo '{"id":"abc","title":"Song"}' ;;
  junk) echo 'not json' ;;
  *) echo "ERROR: Unsupported URL" >&2; exit 1 ;;
esac
`,
    { mode: 0o755 },
)
process.env.YTDLP_DIR = dir
process.env.YTDLP_FILENAME = 'yt-dlp'
const { ytDlpJson } = require('../lib/music')

test('ignores stderr notices when parsing yt-dlp output', async () => {
    assert.deepStrictEqual(await ytDlpJson('ok', { dumpSingleJson: true }), { id: 'abc', title: 'Song' })
})

test('rejects instead of crashing on invalid JSON', async () => {
    await assert.rejects(ytDlpJson('junk', {}), /invalid JSON/)
})

test('rejects with stderr when yt-dlp fails', async () => {
    await assert.rejects(ytDlpJson('bad', {}), /Unsupported URL/)
})
