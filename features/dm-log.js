const { Events } = require('discord.js')
const { logDm, serverOf } = require('../lib/dmLog')
const { logging } = require('../config')

// DMs members send to the bot are copied to the DM log channel, next to the ones the bot sends
// (lib/memberDms.js), so mods can see the whole conversation.

module.exports = (client) => {
    client.on(Events.MessageCreate, (message) => {
        if (message.guild || message.author.bot) return
        if (logging.consoleDms) console.log(`DM from ${message.author.tag} (${message.author.id}): ${message.content.slice(0, 200)}`)
        logDm(serverOf(client), {
            user: message.author,
            direction: 'in',
            content: message.content,
            attachments: [...message.attachments.values()].map((a) => a.url),
        }).catch((err) => console.error('dm-log: failed:', err))
    })
}
