const musicCommand = require('../../lib/musicCommand')

// LRCLIB is a free lyrics API that needs no key: https://lrclib.net/docs
async function findLyrics(song) {
    // YouTube titles often carry "(Official Video)", "[4K]", "| Lyrics"... which spoil the search
    const query = song.name.replace(/\(.*?\)|\[.*?\]|\|.*$/g, '').trim() || song.name
    const params = new URLSearchParams({ q: query })
    const res = await fetch(`https://lrclib.net/api/search?${params}`, {
        headers: { 'User-Agent': 'cozyalley-bot (https://github.com/PauloGoncalves2002/cozyalley-bot)' },
        signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`LRCLIB answered ${res.status}`)
    return (await res.json()).find((r) => r.plainLyrics)
}

module.exports = musicCommand({
    description: 'Shows the lyrics of the current song',
    aliases: ['letra'],
    texts: { notFound: 'Lyrics not found!' },
    run: async ({ message, queue, t }) => {
        const result = await findLyrics(queue.songs[0]).catch((err) => console.error('lyrics:', err.message))
        if (!result) return message.reply(t('notFound'))

        const text = `**${result.artistName} - ${result.trackName}**\n\n${result.plainLyrics}`
        // Discord messages are limited to 2000 characters
        for (let i = 0; i < text.length; i += 2000) await message.channel.send(text.slice(i, i + 2000))
    },
})
