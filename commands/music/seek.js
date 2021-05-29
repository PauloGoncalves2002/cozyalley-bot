const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Seeks into a timestamp on the audio (in milliseconds)',
    callback: (message, args, text, client) => {

        //no music
        if (client.distube.getQueue(message) = undefined) return message.reply(`Nothing playing!`)

        //nan
        function isNumber(n) { return !isNaN(parseFloat(n)) && !isNaN(n - 0) }
        if (!isNumber(args[0])) return message.reply(`"${args[0]}" is not a number!`)

        //time to ms
        let ms = args[0] * 1000

        //time < music time
        let queue = client.distube.getQueue(message);
        let song = queue.songs[0]
        songTime = song.duration

        if (args[0] > songTime) return message.reply(`The song does not have ${args[0]} seconds!`)

        //seek
        client.distube.seek(message, ms);
        message.channel.send(`Skiped to ${args[0]} seconds!`)
    }
}