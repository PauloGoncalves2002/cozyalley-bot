const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Plays an audio',
    aliases: ['p', 'toca', 'tocar'],
    callback: ({message, args, text, client}) => {

        client.distube.play(message, args.join(" "));

    }
}
