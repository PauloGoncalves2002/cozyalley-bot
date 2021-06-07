const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Shuffles teh queue',
    callback: ({message, args, text, client}) => {

        client.distube.shuffle(message, args[0]);

    }
}