const { Events, PermissionFlagsBits } = require('discord.js')
const { prefix, adminsOnly } = require('../config')

module.exports = (client) => {
    client.on(Events.MessageCreate, async (message) => {
        if (message.author.bot || !message.guild || !message.content.startsWith(prefix)) return

        const args = message.content.slice(prefix.length).trim().split(/\s+/)
        const name = args.shift()?.toLowerCase()
        const command = name && client.commands.get(name)
        if (!command) return
        // Dev bot: ignore everyone but admins, silently, so members never notice it
        if (adminsOnly && !message.member.permissions.has(PermissionFlagsBits.Administrator)) return

        console.log(`Command from ${message.author.tag} in #${message.channel.name}: ${message.content.slice(0, 200)}`)

        if (command.permissions && !message.member.permissions.has(command.permissions)) {
            return message.reply("You don't have permission to use this command.")
        }

        try {
            await command.run({ client, message, args, text: args.join(' ') })
        } catch (err) {
            console.error(`Command "${command.name}" failed:`, err)
            message.reply('Something went wrong while running that command.').catch(() => {})
        }
    })
}
