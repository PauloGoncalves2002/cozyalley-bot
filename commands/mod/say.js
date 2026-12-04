const { PermissionFlagsBits } = require('discord.js')
const { replyTemp } = require('../../lib/utils')

module.exports = {
    description: 'Says something as the bot',
    usage: '<text>',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, text }) => {
        if (!text) return replyTemp(message, 'Nothing to say?')
        await message.channel.send(text)
        return message.delete().catch(() => {})
    },
}
