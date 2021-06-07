const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Shows the queue',
    aliases: ['q', 'lista', 'listar', 'fila'],
    callback: ({message, args, text, client}) => {

        let queue = client.distube.getQueue(message);
        message.channel.send('Current queue:\n' + queue.songs.map((song, id) =>
            `**${id + 1}**. ${song.name} - \`${song.formattedDuration}\``
        ).slice(0, 10).join("\n"));

    }
}
