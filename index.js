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

//git init
//git add *
//git commit -m ""
//git branch -M main
//git remote add origin https://github.com/PauloGoncalves2002/cozyalley-bot.git
//git push -u origin main

//git status

// git add .
// git commit  -m ""
// git push -u origin main