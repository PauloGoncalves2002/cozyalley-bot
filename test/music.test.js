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
  stream) echo "WARNING: [youtube] abc: Some formats may be missing, see https://example.com/x" >&2
          echo '{"format_id":"251","format_note":"medium","ext":"webm","id":"abc","url":"https://media.example/a","http_headers":{"User-Agent":"UA/1.0","Accept":"*/*"}}' ;;
  list) case "$*" in
          *--flat-playlist*) echo '{"id":"PL1","title":"Mix","extractor":"youtube:tab","entries":[{"id":"aaa","title":"One","duration":61,"ie_key":"Youtube","url":"https://www.youtube.com/watch?v=aaa"},{"id":"bbb","title":"Two","duration":62}]}' ;;
          *) echo "ERROR: rate-limited by YouTube" >&2; exit 1 ;;
        esac ;;
  *) echo "ERROR: Unsupported URL" >&2; exit 1 ;;
esac
`,
    { mode: 0o755 },
)
process.env.YTDLP_DIR = dir
process.env.YTDLP_FILENAME = 'yt-dlp'
const { ytDlpJson, entryUrl, isYouTubeRateLimit, ffmpegHeaders, SafeYtDlpPlugin } = require('../lib/music')

test('ignores stderr notices when parsing yt-dlp output', async () => {
    assert.deepStrictEqual(await ytDlpJson('ok', { dumpSingleJson: true }), { id: 'abc', title: 'Song' })
})

test('rejects instead of crashing on invalid JSON', async () => {
    await assert.rejects(ytDlpJson('junk', {}), /invalid JSON/)
})

test('rejects with stderr when yt-dlp fails', async () => {
    await assert.rejects(ytDlpJson('bad', {}), /Unsupported URL/)
})

test('reads playlists flat, in one request', async () => {
    const plugin = Object.create(SafeYtDlpPlugin.prototype)
    const playlist = await plugin.resolve('list', {})
    assert.strictEqual(playlist.name, 'Mix')
    assert.deepStrictEqual(
        playlist.songs.map((s) => [s.name, s.url, s.duration]),
        [
            ['One', 'https://www.youtube.com/watch?v=aaa', 61],
            ['Two', 'https://www.youtube.com/watch?v=bbb', 62],
        ],
    )
})

test('sends the headers yt-dlp used to ffmpeg, for the queue playing the song', async () => {
    const song = { url: 'stream' }
    const queue = { songs: [song], ffmpegArgs: { input: {} } }
    const other = { songs: [{ url: 'x' }], ffmpegArgs: { input: {} } }
    const plugin = Object.create(SafeYtDlpPlugin.prototype)
    plugin.distube = { queues: { collection: new Map([['1', other], ['2', queue]]) } }
    assert.equal(await plugin.getStreamURL(song), 'https://media.example/a')
    assert.equal(queue.ffmpegArgs.input.headers, 'User-Agent: UA/1.0\r\nAccept: */*\r\n')
    assert.equal(other.ffmpegArgs.input.headers, undefined)
    assert.deepEqual(song.streamInfo, {
        format: '251 medium webm',
        warnings: ['WARNING: [youtube] abc: Some formats may be missing, see <url>'],
    })
})

test('formats ffmpeg headers and skips unsafe ones', () => {
    assert.equal(ffmpegHeaders(undefined), undefined)
    assert.equal(ffmpegHeaders({ A: '1', B: 'x\r\nEvil: 1' }), 'A: 1\r\n')
})

test('builds song URLs from flat playlist entries', () => {
    assert.strictEqual(entryUrl({ webpage_url: 'https://x/y' }), 'https://x/y')
    assert.strictEqual(entryUrl({ id: 'abc', url: 'abc' }), 'https://www.youtube.com/watch?v=abc')
})

test('tells YouTube rate limits apart from other errors', () => {
    assert.ok(isYouTubeRateLimit(new Error('ERROR: [youtube] x: The current session has been rate-limited by YouTube for up to an hour')))
    assert.ok(!isYouTubeRateLimit(new Error('ERROR: Unsupported URL')))
})

test('keeps the last ffmpeg lines of the current stream, without URLs', () => {
    const { FfmpegLog } = require('../lib/music')
    const log = new FfmpegLog(2)
    log.add('[123] [process] spawn: ffmpeg -i https://old.example/x pipe:1')
    log.add('[123] [ffmpeg] log: old line')
    log.add('[123] [process] spawn: ffmpeg -i https://new.example/y pipe:1') // new stream: old lines dropped
    log.add('[123] [ffmpeg] log: Opening https://rr1.googlevideo.com/videoplayback?sig=abc for reading')
    log.add('[123] [ffmpeg] log: HTTP error 403 Forbidden')
    log.add('[123] [process] exit: code=1 signal=unknown')
    log.add('[999] something else')
    assert.deepStrictEqual(log.get(123), ['HTTP error 403 Forbidden', 'exit: code=1 signal=unknown'])
    log.add('[123] [ffmpeg] log: Opening https://x.example/a')
    assert.ok(!log.get('123').join().includes('https'))
})
