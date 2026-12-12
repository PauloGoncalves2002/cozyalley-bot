const { Events } = require('discord.js')
const { logDm, serverOf } = require('../lib/dmLog')

// DMs members send to the bot are logged like the ones the bot sends (lib/memberDms.js): a line
// for "DMs recebidas" and the whole DM in the DM archive, so mods can see the whole conversation.

module.exports = (client) => {
    client.on(Events.MessageCreate, (message) => {
        if (message.guild || message.author.bot) return
        logDm(serverOf(client), {
            user: message.author,
            direction: 'in',
            content: message.content,
            attachments: [...message.attachments.values()].map((a) => a.url),
        }).catch((err) => console.error('dm-log: failed:', err))
    })
}
