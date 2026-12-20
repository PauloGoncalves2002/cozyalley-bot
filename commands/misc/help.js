const { EmbedBuilder } = require('discord.js')
const { prefix, color, slashCommands } = require('../../config')
const { isCommandAvailable } = require('../../lib/commandSettings')

module.exports = {
    description: 'Lists all commands',
    aliases: ['ajuda', 'commands'],
    run: async ({ client, message }) => {
        const byCategory = {}
        for (const command of new Set(client.commands.values())) {
            if (command.permissions && !message.member.permissions.has(command.permissions)) continue
            if (!isCommandAvailable(command, message.member)) continue // off, or mods only, in the panel
            const usage = command.usage ? ` ${command.usage}` : ''
            ;(byCategory[command.category] ??= []).push(`\`${prefix}${command.name}${usage}\` - ${command.description}`)
        }

        const embed = new EmbedBuilder().setColor(color).setTitle('Commands')
        if (slashCommands) embed.setFooter({ text: `Every command also works with / instead of ${prefix}` })
        for (const [category, lines] of Object.entries(byCategory)) {
            embed.addFields({ name: category[0].toUpperCase() + category.slice(1), value: lines.join('\n').slice(0, 1024) })
        }
        return message.channel.send({ embeds: [embed] })
    },
}
