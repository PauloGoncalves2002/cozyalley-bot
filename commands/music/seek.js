const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Seeks into a timestamp on the audio (in milliseconds)',
    callback: (message, args, text, client) => {

        //todo: time to ms

        client.distube.seek(message, args[0]);

    }
}