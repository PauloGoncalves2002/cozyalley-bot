const musicCommand = require('../../lib/musicCommand')
const { status } = require('../../lib/music')

module.exports = musicCommand({
    description: 'Shows the queue',
    aliases: ['q', 'lista', 'listar', 'fila'],
    run: ({ message, queue }) => {
        const songs = queue.songs.slice(0, 10).map((song, i) => `**${i + 1}**. ${song.name} - \`${song.formattedDuration}\``)
        const more = queue.songs.length > 10 ? `\n...and ${queue.songs.length - 10} more` : ''
        return message.channel.send(`Current queue:\n${songs.join('\n')}${more}\n${status(queue)}`)
    },
})
