const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Repeats the current audio',
    aliases: ['loop', 'repete', 'repetir'],
    callback: ({message, args, text, client}) => {

        client.distube.setRepeatMode(message, parseInt(args[0]));

    }
}
