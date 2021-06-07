const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Jumps to a track on the queue',
    callback: ({message, args, text, client}) => {

        if (!args[0].isInteger) return message.reply(' please insert a valid number')

        client.distube.jump(message, args[0]);

    }
}
