const { PermissionFlagsBits } = require('discord.js')
const { replyTemp, logError } = require('../../lib/utils')

module.exports = {
    description: 'Says something as the bot',
    usage: '<text>',
    slash: { ephemeral: true, options: [{ type: 'string', name: 'text', description: 'What the bot should say', required: true }] },
    permissions: [PermissionFlagsBits.Administrator],
    texts: { empty: 'Nothing to say?' },
    run: async ({ message, text, t }) => {
        if (!text) return replyTemp(message, t('empty'))
        await message.channel.send(text)
        return message.delete().catch(logError("say: couldn't delete the command", { ignoreGone: true }))
    },
}
