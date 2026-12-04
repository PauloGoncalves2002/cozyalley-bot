const Genius = require('genius-lyrics')
const musicCommand = require('../../lib/musicCommand')

const genius = new Genius.Client()

module.exports = musicCommand({
    description: 'Shows the lyrics of the current song',
    aliases: ['letra'],
    run: async ({ message, queue }) => {
        const [result] = await genius.songs.search(queue.songs[0].name).catch(() => [])
        const lyrics = await result?.lyrics().catch(() => null)
        if (!lyrics) return message.reply('Lyrics not found!')

        // Discord messages are limited to 2000 characters
        for (let i = 0; i < lyrics.length; i += 2000) await message.channel.send(lyrics.slice(i, i + 2000))
    },
})
