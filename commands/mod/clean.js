const { EmbedBuilder, PermissionFlagsBits } = require('discord.js')
const { color } = require('../../config')
const { replyTemp } = require('../../lib/utils')

module.exports = {
    description: 'Deletes the last messages in this channel (max 50)',
    usage: '<amount>',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const amount = Number.parseInt(args[0], 10)
        if (!args[0]) return message.reply('How many messages do I have to clean?')
        if (Number.isNaN(amount) || amount < 1) return message.reply(`"${args[0]}" is not a valid number!`)
        if (amount > 50) return message.reply(`\`${amount}\` is too much, please say a number up to 50!`)

        // +1 to also delete the command message; messages older than 14 days are skipped by Discord
        const deleted = await message.channel.bulkDelete(amount + 1, true)

        const embed = new EmbedBuilder()
            .setColor(color)
            .setDescription(`\`${Math.max(deleted.size - 1, 0)}\` messages deleted!`)
            .setFooter({ text: `By: ${message.author.tag}` })
        return replyTemp(message, { embeds: [embed] })
    },
}
