const DiscordJS = require('discord.js')
const DisTube = require('distube')
const WOKCommands = require('wokcommands')
const { init } = require('wokcommands/models/cooldown')
require('dotenv').config()

const client = new DiscordJS.Client();

client.distube = new DisTube(client, { searchSongs: false, emitNewSongOnly: true })

client.on('ready', () => {
    console.log('Bot Ready')
    new WOKCommands(client, 'commands', 'features')
        .setMongoPath(process.env.MONGO_URI)
        .setDefaultPrefix('?')
})

// DisTube event listeners
client.distube
    .on("playSong", (message, queue, song) => message.channel.send(
        `Playing \`${song.name}\` - \`${song.formattedDuration}\`\nRequested by: ${song.user}`
    ))
    .on("addSong", (message, queue, song) => message.channel.send(
        `Added ${song.name} - \`${song.formattedDuration}\` to the queue by ${song.user}`
    ))
    .on("playList", (message, queue, playlist, song) => message.channel.send(
        `Play \`${playlist.name}\` playlist (${playlist.songs.length} songs).\nRequested by: ${song.user}\nNow playing \`${song.name}\` - \`${song.formattedDuration}\`\n${status(queue)}`
    ))
    .on("addList", (message, queue, playlist) => message.channel.send(
        `Added \`${playlist.name}\` playlist (${playlist.songs.length} songs) to queue\n${status(queue)}`
    ))

client.login(process.env.TOKEN)