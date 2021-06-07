const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Skips an audio',
    aliases: ['s', 'pula', 'pular'],
    callback: ({message, args, text, client}) => {

        client.distube.skip(message);

    }
}
