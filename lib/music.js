const path = require('node:path')
const { spawn } = require('node:child_process')
const { DisTube, DisTubeError, ExtractorPlugin, Events, Playlist, Song } = require('distube')
const { YtDlpPlugin } = require('@distube/yt-dlp')
const { logError } = require('./utils')
const log = require('./logRoutes')

// Same binary location @distube/yt-dlp downloads to (it does not export this).
const YTDLP_PATH = path.join(
    process.env.YTDLP_DIR || path.join(path.dirname(require.resolve('@distube/yt-dlp')), '..', 'bin'),
    process.env.YTDLP_FILENAME || `yt-dlp${process.platform === 'win32' ? '.exe' : ''}`,
)

const toArgs = (flags) =>
    Object.entries(flags).flatMap(([key, value]) => {
        if (value === false || value == null) return []
        const flag = `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
        return value === true ? [flag] : [flag, String(value)]
    })

/**
 * Runs yt-dlp and parses its JSON output. Unlike the json() in @distube/yt-dlp, it keeps
 * stderr out of the parsed text (yt-dlp prints notices such as "Deprecated Feature: ..."
 * there) and rejects on bad output instead of throwing an exception that kills the bot.
 */
function ytDlpJson(url, flags) {
    return ytDlpRun(url, flags).then(({ info }) => info)
}

/** Like ytDlpJson, but also gives the WARNING lines yt-dlp printed. */
function ytDlpRun(url, flags) {
    return new Promise((resolve, reject) => {
        const child = spawn(YTDLP_PATH, [url, ...toArgs(flags)])
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (chunk) => (stdout += chunk))
        child.stderr.on('data', (chunk) => (stderr += chunk))
        child.on('error', reject)
        child.on('close', (code) => {
            if (code !== 0) return reject(new DisTubeError('YTDLP_ERROR', stderr.trim() || `yt-dlp exited with code ${code}`))
            try {
                const info = JSON.parse(stdout)
                const warnings = stderr
                    .split('\n')
                    .filter((line) => line.startsWith('WARNING'))
                    .map((line) => line.replace(/https?:\/\/\S+/g, '<url>'))
                resolve({ info, warnings })
            } catch {
                reject(new DisTubeError('YTDLP_ERROR', `yt-dlp returned invalid JSON: ${(stderr || stdout).trim().slice(0, 500)}`))
            }
        })
    })
}

const INFO_FLAGS = { dumpSingleJson: true, noWarnings: true, preferFreeFormats: true, skipDownload: true, simulate: true }
// Playlists are read flat (one request for the list, not one per video, which gets the bot
// rate-limited by YouTube); each song's details and stream come when it is about to play.
const RESOLVE_FLAGS = { ...INFO_FLAGS, flatPlaylist: true }
// A playlist's songs only have an ID or a relative URL when read flat
const entryUrl = (entry) =>
    entry.webpage_url || (/^https?:/.test(entry.url ?? '') ? entry.url : entry.id && `https://www.youtube.com/watch?v=${entry.id}`)

/** True when yt-dlp failed because YouTube is rate-limiting the bot (nothing to fix in the code). */
const isYouTubeRateLimit = (err) => /rate-limited by YouTube|Sign in to confirm you.re not a bot/i.test(err?.message ?? '')

class YtDlpSong extends Song {
    constructor(plugin, info, options = {}) {
        super(
            {
                plugin,
                source: info.extractor || info.ie_key?.toLowerCase() || 'youtube',
                playFromSource: true,
                id: info.id,
                name: info.title || info.fulltitle,
                url: entryUrl(info) || info.original_url,
                isLive: info.is_live,
                thumbnail: info.thumbnail || info.thumbnails?.[0]?.url,
                duration: info.is_live ? 0 : info.duration,
                uploader: { name: info.uploader, url: info.uploader_url },
                views: info.view_count,
                likes: info.like_count,
                ageRestricted: Boolean(info.age_limit) && info.age_limit >= 18,
            },
            options,
        )
    }
}

/** @distube/yt-dlp's plugin (kept for its auto-update), but with the safe ytDlpJson above. */
class SafeYtDlpPlugin extends YtDlpPlugin {
    async resolve(url, options) {
        const info = await ytDlpJson(url, RESOLVE_FLAGS)
        if (Array.isArray(info.entries)) {
            if (info.entries.length === 0) throw new DisTubeError('YTDLP_ERROR', 'The playlist is empty')
            return new Playlist(
                {
                    source: info.extractor,
                    songs: info.entries.map((entry) => new YtDlpSong(this, entry, options)),
                    id: String(info.id),
                    name: info.title,
                    url: info.webpage_url,
                    thumbnail: info.thumbnails?.[0]?.url,
                },
                options,
            )
        }
        return new YtDlpSong(this, info, options)
    }
    async getStreamURL(song) {
        if (!song.url) throw new DisTubeError('YTDLP_PLUGIN_INVALID_SONG', 'Cannot get stream url from invalid song.')
        // Warnings are kept (not --no-warnings) so a stream YouTube refuses comes with yt-dlp's reason.
        const { info, warnings } = await ytDlpRun(song.url, { ...INFO_FLAGS, noWarnings: false, noPlaylist: true, format: 'ba/ba*' })
        if (Array.isArray(info.entries)) throw new DisTubeError('YTDLP_ERROR', 'Cannot get stream URL of a entire playlist')
        // YouTube answers 403 Forbidden when the stream is fetched without the headers (mainly the
        // User-Agent) of the client yt-dlp got the URL with, so ffmpeg has to send them too.
        const queue = findQueue(this.distube, song)
        if (queue) {
            const headers = ffmpegHeaders(info.http_headers)
            if (headers) queue.ffmpegArgs.input.headers = headers
            else delete queue.ffmpegArgs.input.headers
        }
        song.streamInfo = { format: [info.format_id, info.format_note, info.ext].filter(Boolean).join(' '), warnings }
        return info.url
    }
}

/** Formats yt-dlp's http_headers for ffmpeg's -headers option ("Name: value" lines ending in CRLF). */
function ffmpegHeaders(headers) {
    const lines = Object.entries(headers || {})
        .filter(([name, value]) => value != null && !/[\r\n]/.test(`${name}${value}`))
        .map(([name, value]) => `${name}: ${value}\r\n`)
    return lines.join('') || undefined
}

/** The queue that is about to play `song` (DisTube asks for the stream URL right before playing it). */
function findQueue(distube, song) {
    for (const queue of distube?.queues?.collection?.values() ?? []) {
        if (queue.songs.some((s) => s === song || s.stream?.song === song)) return queue
    }
    return undefined
}

/** Lets `!play <song name>` search YouTube through yt-dlp. */
class YouTubeSearchPlugin extends ExtractorPlugin {
    constructor(ytDlp) {
        super()
        this.ytDlp = ytDlp
    }
    validate() {
        return false // only used for searches, URLs go straight to yt-dlp
    }
    async searchSong(query, options) {
        const result = await ytDlpJson(`ytsearch1:${query}`, { dumpSingleJson: true, flatPlaylist: true, noWarnings: true })
        const entry = result.entries?.[0]
        if (!entry) return null
        return this.ytDlp.resolve(entry.url || `https://www.youtube.com/watch?v=${entry.id}`, options)
    }
    resolve() {
        throw new Error('Not supported')
    }
    getStreamURL() {
        throw new Error('Not supported')
    }
}

/**
 * Keeps the last lines ffmpeg printed for each queue, so an "ffmpeg exited with code 1" error can
 * say why (e.g. "HTTP error 403 Forbidden"). Stream URLs are left out: they are long and signed.
 */
class FfmpegLog {
    constructor(max = 15) {
        this.max = max
        this.lines = new Map() // queue ID -> lines of the current stream
    }
    add(debug) {
        const match = /^\[(\d+)\] \[(ffmpeg|process)\] (?:log: )?(.*)$/s.exec(debug)
        if (!match) return
        const [, id, source, text] = match
        if (source === 'process' && text.startsWith('spawn:')) return this.lines.set(id, []) // a new stream starts
        const lines = this.lines.get(id) ?? []
        lines.push(text.replace(/https?:\/\/\S+/g, '<url>').slice(0, 300))
        if (lines.length > this.max) lines.shift()
        this.lines.set(id, lines)
    }
    get(id) {
        return this.lines.get(String(id)) ?? []
    }
    delete(id) {
        this.lines.delete(String(id))
    }
}

const status = (queue) =>
    `Volume: \`${queue.volume}%\` | Filter: \`${queue.filters.names.join(', ') || 'Off'}\` | Loop: \`${
        ['Off', 'Song', 'Queue'][queue.repeatMode]
    }\``

function createDisTube(client) {
    const ytDlp = new SafeYtDlpPlugin({ update: true }) // keeps yt-dlp current on every start
    const distube = new DisTube(client, {
        emitNewSongOnly: true,
        ffmpeg: { path: process.env.FFMPEG_PATH || 'ffmpeg' }, // installed in the Docker image
        plugins: [new YouTubeSearchPlugin(ytDlp), ytDlp],
    })

    const send = (queue, content) => queue?.textChannel?.send(content).catch(logError("Music: couldn't send a message"))

    const ffmpegLog = new FfmpegLog()
    const where = (queue) => `#${queue.voiceChannel?.name ?? '?'}`
    const song = (s) => `"${s.name}" (${s.formattedDuration}, ${s.url}) requested by ${s.user?.tag ?? 'unknown'}`

    distube
        .on(Events.PLAY_SONG, (queue, s) => {
            log('music', `Music: playing ${song(s)} in ${where(queue)}`)
            send(queue, `Playing \`${s.name}\` - \`${s.formattedDuration}\`\nRequested by: ${s.user}`)
        })
        .on(Events.ADD_SONG, (queue, s) => {
            log('music', `Music: queued ${song(s)} (${queue.songs.length} in queue)`)
            send(queue, `Added ${s.name} - \`${s.formattedDuration}\` to the queue by ${s.user}`)
        })
        .on(Events.ADD_LIST, (queue, playlist) => {
            log('music', `Music: queued playlist "${playlist.name}" (${playlist.songs.length} songs) requested by ${playlist.user?.tag ?? 'unknown'}`)
            send(queue, `Added \`${playlist.name}\` playlist (${playlist.songs.length} songs) to queue\n${status(queue)}`)
        })
        .on(Events.FINISH_SONG, (queue, s) => log('music', `Music: finished "${s.name}" in ${where(queue)}`))
        .on(Events.FINISH, (queue) => log('music', `Music: queue finished in ${where(queue)}`))
        .on(Events.DISCONNECT, (queue) => log('music', `Music: left ${where(queue)}`))
        .on(Events.DELETE_QUEUE, (queue) => {
            ffmpegLog.delete(queue.id)
            log('music', `Music: queue removed in ${where(queue)}`)
        })
        .on(Events.FFMPEG_DEBUG, (debug) => ffmpegLog.add(debug))
        .on(Events.ERROR, (error, queue, failed) => {
            if (isYouTubeRateLimit(error)) {
                console.error(`Music: YouTube is rate-limiting the bot in ${queue ? where(queue) : '?'}`)
                return send(queue, 'YouTube is limiting the bot right now. Try again in a while (up to an hour).')
            }
            // DisTube takes a song that failed to play off the queue before reporting it.
            const playing = failed ?? queue?.songs?.[0]
            const lines = queue ? ffmpegLog.get(queue.id) : []
            const info = playing?.streamInfo
            const details = [
                playing && `Song: ${song(playing)}`,
                info?.format && `Stream format: ${info.format}`,
                info?.warnings.length && `yt-dlp warnings:\n${info.warnings.join('\n')}`,
                lines.length && `Last ffmpeg output:\n${lines.join('\n')}`,
            ]
            console.error(`Music error in ${queue ? where(queue) : '?'}:`, error, ...details.filter(Boolean).map((d) => `\n${d}`))
            send(queue, `Music error: ${error.message.slice(0, 1800)}`)
        })

    return distube
}

module.exports = { createDisTube, status, ytDlpJson, toArgs, entryUrl, isYouTubeRateLimit, ffmpegHeaders, SafeYtDlpPlugin, FfmpegLog }
