const distube = require('distube')
const lyricsFinder = require('lyrics-finder');

module.exports = {
    category: 'Music',
    description: 'Jumps to a track on the queue',
    callback: async (message, args, text, client) => {
        
        //no music
        if (client.distube.getQueue(message) = undefined) return message.reply(`Nothing playing!`)

        //find song name
        let queue = client.distube.getQueue(message);
        let song = queue.songs[0]
        song = await song.name
        
        //search for lyrics
        let lyrics = await lyricsFinder(song) || "Not Found!";

        //send lyrics
        message.channel.send(lyrics, {
            split: {
              prepend: '',
              append: ''
            }
        }

    );

    }
}