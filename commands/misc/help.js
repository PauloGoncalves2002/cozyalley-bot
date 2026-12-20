const { EmbedBuilder } = require('discord.js')
const { prefix, color, slashCommands } = require('../../config')
const { isCommandAvailable } = require('../../lib/commandSettings')

module.exports = {
    description: 'Lists all commands',
    aliases: ['ajuda', 'commands'],
    texts: {
        title: 'Commands',
        footer: 'Every command also works with / instead of {prefix}',
    },
    run: async ({ client, message, t }) => {
        const byCategory = {}
        for (const command of new Set(client.commands.values())) {
            if (command.permissions && !message.member.permissions.has(command.permissions)) continue
            if (!isCommandAvailable(command, message.member)) continue // off, or mods only, in the panel
            const usage = command.usage ? ` ${command.usage}` : ''
            ;(byCategory[command.category] ??= []).push(`\`${prefix}${command.name}${usage}\` - ${command.description}`)
        }

        const embed = new EmbedBuilder().setColor(color).setTitle(t('title'))
        if (slashCommands) embed.setFooter({ text: t('footer', { prefix }) })
        for (const [category, lines] of Object.entries(byCategory)) {
            embed.addFields({ name: category[0].toUpperCase() + category.slice(1), value: lines.join('\n').slice(0, 1024) })
        }
        return message.channel.send({ embeds: [embed] })
    },
}
