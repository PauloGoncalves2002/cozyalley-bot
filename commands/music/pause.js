const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Pauses teh audio',
    callback: ({message, args, text, client}) => {

        client.distube.pause(message);

    }
}
