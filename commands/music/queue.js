const musicCommand = require('../../lib/musicCommand')
const { status } = require('../../lib/music')

module.exports = musicCommand({
    description: 'Shows the queue',
    aliases: ['q', 'lista', 'listar', 'fila'],
    texts: { title: 'Current queue:', more: '...and {count} more' },
    run: ({ message, queue, t }) => {
        const songs = queue.songs.slice(0, 10).map((song, i) => `**${i + 1}**. ${song.name} - \`${song.formattedDuration}\``)
        const more = queue.songs.length > 10 ? `\n${t('more', { count: queue.songs.length - 10 })}` : ''
        return message.channel.send(`${t('title')}\n${songs.join('\n')}${more}\n${status(queue)}`)
    },
})
