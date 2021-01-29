const DiscordJS = require('discord.js')
const WOKCommands = require('wokcommands')
const { init } = require('wokcommands/models/cooldown')
require('dotenv').config()

const client = new DiscordJS.Client()

client.on('ready', () => {
    console.log('Bot Ready')
    new WOKCommands(client, 'commands', 'features')
        .setMongoPath(process.env.MONGO_URI)
        .setDefaultPrefix('!')
})

client.login(process.env.TOKEN)