const DiscordJS = require('discord.js')
const WOKCommands = require('wokcommands')
const DisTube = require('distube')

require('dotenv').config()

// Prefix every log line with a timestamp so `docker logs` / the Unraid log
// viewer show when things happened.
for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console)
    console[level] = (...args) => original(`[${new Date().toISOString()}] [${level.toUpperCase()}]`, ...args)
}

process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err))
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception, exiting:', err)
    process.exit(1) // Docker restarts the container
})

console.log('Starting bot...')

const client = new DiscordJS.Client({
    // Use recommended partials for the built-in help menu
    partials: ['MESSAGE', 'REACTION']
})

client.distube = new DisTube(client, { searchSongs: false, emitNewSongOnly: true })

client.on('ready', () => {
    console.log(`Logged in as ${client.user.tag} - serving ${client.guilds.cache.size} server(s)`)

    // The client object is required as the first argument.
    // The second argument is the options object.
    // All properties of this object are optional.

    new WOKCommands(client, {
        // The name of the local folder for your command files
        commandsDir: 'commands',
        
        // The name of the local folder for your feature files
        featuresDir: 'features',
        
        // The name of the local file for your message text and translations
        // Omitting this will use the built-in message path
        messagesPath: '',
        
        // If WOKCommands warning should be shown or not, default true
        showWarns: true,
        
        // How many seconds to keep error messages before deleting them
        // -1 means do not delete, defaults to -1
        del: -1,
        
        // What language your bot should use
        // Must be supported in your messages.json file
        defaultLangauge: "english",
        
        // If your commands should not be ran by a bot, default false
        ignoreBots: false,
        
        // Various options for your MongoDB database connection
        dbOptions: {
            // These 4 are the default options
            keepAlive: true,
            useNewUrlParser: true,
            useUnifiedTopology: true,
            useFindAndModify: false,
        },
        
        // What server/guild IDs are used for testing only commands & features
        // Can be a single string if there is only 1 ID
        //testServers: ['ID1', 'ID2', 'ID3'],
        
        // What built-in commands should be disabled.
        // Note that you can overwrite a command as well by using
        // the same name as the command file name.
        disabledDefaultCommands: [
            // 'help',
            // 'command',
            // 'language',
            // 'prefix',
            // 'requiredrole'
        ]
    })
        // Here are some additional methods that you can chain
        // onto the contrustor call. These will eventually be
        // merged into the above object, but for now you can
        // use them:
        
        // The default is !
        .setDefaultPrefix('!')
        
        // Used for the color of embeds sent by WOKCommands
        .setColor(0xffb3eb)
        
        // When connecting to a Mongo database.
        // For more infomration view the "DATABASES" section
        // of this documentation.
        .setMongoPath(process.env.MONGO_URI)
        .on('databaseConnected', (connection, state) => console.log(`MongoDB: ${state}`))
})

// Discord client diagnostics
client.on('error', (err) => console.error('Discord client error:', err))
client.on('warn', (info) => console.warn('Discord client warning:', info))
client.on('shardDisconnect', (event) => console.warn(`Disconnected from Discord (code ${event.code})`))
client.on('shardReconnecting', () => console.log('Reconnecting to Discord...'))
client.on('shardResume', () => console.log('Reconnected to Discord'))
client.on('guildCreate', (guild) => console.log(`Joined server: ${guild.name} (${guild.id})`))
client.on('guildDelete', (guild) => console.log(`Left server: ${guild.name} (${guild.id})`))

// Log every prefixed command that is used
client.on('message', (message) => {
    if (message.author.bot || !message.content.startsWith('!')) return
    const where = message.guild ? `${message.guild.name} #${message.channel.name}` : 'DM'
    console.log(`Command from ${message.author.tag} in ${where}: ${message.content.slice(0, 200)}`)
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
    .on("error", (message, err) => console.error('Music (DisTube) error:', err))
    .on("addList", (message, queue, playlist) => message.channel.send(
        `Added \`${playlist.name}\` playlist (${playlist.songs.length} songs) to queue\n${status(queue)}`
    ))

if (!process.env.TOKEN) console.error('TOKEN environment variable is not set!')
if (!process.env.MONGO_URI) console.warn('MONGO_URI environment variable is not set - database features will not work')

client.login(process.env.TOKEN)
    .catch((err) => {
        console.error('Failed to log in to Discord:', err.message)
        process.exit(1)
    })
