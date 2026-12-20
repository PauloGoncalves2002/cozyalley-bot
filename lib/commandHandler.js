const { Events, PermissionFlagsBits } = require('discord.js')
const { prefix, adminsOnly } = require('../config')
const { logError } = require('./utils')
const log = require('./logRoutes')
const { checkUse } = require('./commandSettings')
const { textsFor } = require('./commandTexts')

/**
 * Checks permissions and runs a command. Shared by prefix commands and slash commands (which
 * pass a message-like object, see lib/slashCommands.js), so both behave the same.
 */
async function execute({ client, command, message, args }) {
    const from = `${message.author.tag} (${message.author.id}) in #${message.channel.name}`
    // Dev bot: ignore everyone but admins, silently, so members never notice it
    if (adminsOnly && !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return log('commands', `Command ignored (admins only): ${command.name} from ${from}`)
    }

    log('commands', `Command from ${from}: ${message.content.slice(0, 200)}`)

    if (command.permissions && !message.member.permissions.has(command.permissions)) {
        log.warn('commandDenied', `Command denied: ${message.author.tag} has no permission for ${command.name}`)
        return message.reply("You don't have permission to use this command.")
    }

    // Settings from the web panel (Configurações → Comandos): on/off, mods only, channels, wait
    const refused = checkUse(command, message)
    if (refused) {
        log('commandDenied', `Command refused by its settings: ${command.name} for ${message.author.tag}: ${refused}`)
        return message.reply({ content: refused, allowedMentions: { parse: [] } })
    }

    const started = Date.now()
    try {
        await command.run({ client, message, args, text: args.join(' '), t: textsFor(command.id ?? command.name, command.texts) })
        log('commands', `Command done: ${command.name} for ${message.author.tag} (${Date.now() - started} ms)`)
    } catch (err) {
        console.error(`Command "${command.name}" failed for ${message.author.tag} after ${Date.now() - started} ms (${message.content.slice(0, 200)}):`, err)
        await message.reply('Something went wrong while running that command.').catch(logError(`Command "${command.name}": couldn't send the error reply`))
    }
}

module.exports = (client) => {
    client.on(Events.MessageCreate, async (message) => {
        if (message.author.bot || !message.guild || !message.content.startsWith(prefix)) return

        const args = message.content.slice(prefix.length).trim().split(/\s+/)
        const name = args.shift()?.toLowerCase()
        const command = name && client.commands.get(name)
        if (!command) return
        await execute({ client, command, message, args })
    })
}

module.exports.execute = execute
