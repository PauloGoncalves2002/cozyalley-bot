const { EmbedBuilder, PermissionFlagsBits } = require('discord.js')
const { color } = require('../../config')
const { replyTemp } = require('../../lib/utils')

module.exports = {
    description: 'Deletes the last messages in this channel (max 50)',
    usage: '<amount>',
    slash: { ephemeral: true, options: [{ type: 'integer', name: 'amount', description: 'How many messages (1-50)', required: true, min: 1, max: 50 }] },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const amount = Number.parseInt(args[0], 10)
        if (!args[0]) return message.reply('How many messages do I have to clean?')
        if (Number.isNaN(amount) || amount < 1) return message.reply(`"${args[0]}" is not a valid number!`)
        if (amount > 50) return message.reply(`\`${amount}\` is too much, please say a number up to 50!`)

        // +1 to also delete the command message (a slash command leaves none); messages older than 14 days are skipped by Discord
        const extra = message.isInteraction ? 0 : 1
        const deleted = await message.channel.bulkDelete(amount + extra, true)

        const embed = new EmbedBuilder()
            .setColor(color)
            .setDescription(`\`${Math.max(deleted.size - extra, 0)}\` messages deleted!`)
            .setFooter({ text: `By: ${message.author.tag}` })
        return replyTemp(message, { embeds: [embed] })
    },
}
