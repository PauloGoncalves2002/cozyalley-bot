const { DisTube, ExtractorPlugin, Events } = require('distube')
const { YtDlpPlugin, json } = require('@distube/yt-dlp')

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
        const result = await json(`ytsearch1:${query}`, { dumpSingleJson: true, flatPlaylist: true, noWarnings: true })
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

const status = (queue) =>
    `Volume: \`${queue.volume}%\` | Filter: \`${queue.filters.names.join(', ') || 'Off'}\` | Loop: \`${
        ['Off', 'Song', 'Queue'][queue.repeatMode]
    }\``

function createDisTube(client) {
    const ytDlp = new YtDlpPlugin({ update: true }) // keeps yt-dlp current on every start
    const distube = new DisTube(client, {
        emitNewSongOnly: true,
        ffmpeg: { path: process.env.FFMPEG_PATH || 'ffmpeg' }, // installed in the Docker image
        plugins: [new YouTubeSearchPlugin(ytDlp), ytDlp],
    })

    const send = (queue, content) => queue.textChannel?.send(content).catch(() => {})

    distube
        .on(Events.PLAY_SONG, (queue, song) =>
            send(queue, `Playing \`${song.name}\` - \`${song.formattedDuration}\`\nRequested by: ${song.user}`),
        )
        .on(Events.ADD_SONG, (queue, song) =>
            send(queue, `Added ${song.name} - \`${song.formattedDuration}\` to the queue by ${song.user}`),
        )
        .on(Events.ADD_LIST, (queue, playlist) =>
            send(queue, `Added \`${playlist.name}\` playlist (${playlist.songs.length} songs) to queue\n${status(queue)}`),
        )
        .on(Events.ERROR, (error, queue) => {
            console.error('Music error:', error)
            send(queue, `Music error: ${error.message.slice(0, 1800)}`)
        })

    return distube
}

module.exports = { createDisTube, status }
