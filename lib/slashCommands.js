const { ApplicationCommandOptionType, Collection, Events, MessageFlags, PermissionFlagsBits, PermissionsBitField } = require('discord.js')
const { adminsOnly, roles } = require('../config')
const { execute } = require('./commandHandler')
const { logError } = require('./utils')
const log = require('./logRoutes')
const settings = require('./settings')
const { isCommandEnabled } = require('./commandSettings')

// Every prefix command also works as a slash command (/play, /profile...). The interaction is
// wrapped in an object that looks like a message, so commands don't need to know where they
// came from. A command can describe its options with `slash: { options, ephemeral }`; otherwise
// it gets a single text option built from its `usage`.

const TYPES = {
    string: ApplicationCommandOptionType.String,
    integer: ApplicationCommandOptionType.Integer,
    user: ApplicationCommandOptionType.User,
}
const NAME = /^[a-z0-9_-]{1,32}$/

const clip = (text, max = 100) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** The options of a command: its own `slash.options`, or one "args" text option from its usage. */
function optionsOf(command) {
    if (command.slash?.options) return command.slash.options
    if (!command.usage) return []
    return [{ type: 'string', name: 'args', description: command.usage, required: command.usage.startsWith('<') }]
}

/** The data Discord needs to register the commands. Commands switched off in the panel are left out. */
function buildCommandData(commands) {
    const data = []
    for (const command of new Set(commands.values())) {
        if (!NAME.test(command.name) || !isCommandEnabled(command)) continue
        const permissions = adminsOnly ? [PermissionFlagsBits.Administrator] : command.permissions
        data.push({
            name: command.name,
            description: clip(command.description),
            // Hidden from members without the permission (the dev bot only shows them to admins)
            default_member_permissions: permissions ? new PermissionsBitField(permissions).bitfield.toString() : null,
            options: optionsOf(command).map((o) => ({
                type: TYPES[o.type],
                name: o.name,
                description: clip(o.description),
                required: Boolean(o.required),
                ...(o.choices && { choices: o.choices.map((c) => ({ name: c, value: c })) }),
                ...(o.type === 'integer' && o.min !== undefined && { min_value: o.min }),
                ...(o.type === 'integer' && o.max !== undefined && { max_value: o.max }),
            })),
        })
    }
    return data
}

/** The words the command would have received after "!name", built from the options in order. */
function argsFrom(command, interaction) {
    const args = []
    for (const option of optionsOf(command)) {
        const value = interaction.options.get(option.name)?.value
        if (value === undefined || value === null || value === '') continue
        if (option.type === 'user') args.push(`<@${value}>`)
        else args.push(...String(value).trim().split(/\s+/))
    }
    return args
}

/**
 * A message-like object for an interaction. The first answer (reply, react or send) becomes the
 * interaction's reply; anything after that goes to the channel as usual. With `ephemeral`, only
 * replies go to the (private) interaction reply and channel.send still posts publicly.
 */
function messageFromInteraction(interaction, command, args) {
    const { channel } = interaction
    const ephemeral = Boolean(command.slash?.ephemeral)
    const state = { answered: false }

    async function answer(content) {
        const payload = typeof content === 'string' ? { content } : content
        if (state.answered) return channel.send(payload)
        state.answered = true
        await interaction.editReply(payload)
        const reply = await interaction.fetchReply()
        reply.delete = () => interaction.deleteReply() // works for private (ephemeral) replies too
        // Editing through the interaction also works when the channel isn't cached (Message#edit
        // then throws ChannelNotCached); after 15 minutes the interaction expires, so fall back.
        const edit = reply.edit?.bind(reply)
        reply.edit = (content) => interaction.editReply(content).catch((err) => (edit ? edit(content) : Promise.reject(err)))
        return reply
    }

    const channelProxy = new Proxy(channel, {
        get(target, prop) {
            if (prop === 'send' && !ephemeral) return answer
            const value = Reflect.get(target, prop, target)
            return typeof value === 'function' ? value.bind(target) : value
        },
    })

    // Members picked in user options, plus any <@id> written in a text option
    const mentioned = new Collection()
    for (const option of optionsOf(command).filter((o) => o.type === 'user')) {
        const member = interaction.options.getMember(option.name)
        if (member) mentioned.set(member.id, member)
    }
    for (const word of args) {
        const id = word.match(/^<@!?(\d{17,20})>$/)?.[1]
        const member = id && interaction.guild.members.cache.get(id)
        if (member) mentioned.set(id, member)
    }

    return {
        state,
        isInteraction: true,
        id: interaction.id,
        content: `/${command.name}${args.length ? ` ${args.join(' ')}` : ''}`,
        author: interaction.user,
        member: interaction.member,
        guild: interaction.guild,
        channel: channelProxy,
        createdTimestamp: interaction.createdTimestamp,
        mentions: { members: mentioned, users: mentioned.mapValues((m) => m.user) },
        deletable: false,
        delete: async () => {},
        reply: answer,
        react: (emoji) => answer(emoji),
    }
}

async function handleInteraction(client, interaction) {
    if (!interaction.isChatInputCommand() || !interaction.inGuild()) return
    const command = client.commands.get(interaction.commandName)
    if (!command) return interaction.reply({ content: 'Unknown command.', flags: MessageFlags.Ephemeral })

    // Acknowledge at once: Discord only waits 3 seconds, and searches or big lists can take longer
    await interaction.deferReply(command.slash?.ephemeral ? { flags: MessageFlags.Ephemeral } : {})
    const args = argsFrom(command, interaction)
    const message = messageFromInteraction(interaction, command, args)
    await execute({ client, command, message, args })

    // The command answered somewhere else (e.g. a log channel) or not at all: close the "thinking..."
    if (!message.state.answered) {
        await (command.slash?.ephemeral ? interaction.editReply('Done.') : interaction.deleteReply()).catch(
            logError(`Slash command /${command.name}: couldn't close the reply`, { ignoreGone: true }),
        )
    }
}

/** Registers the commands in the bot's server (server commands update at once, global ones can take an hour). */
async function register(client) {
    const guild = client.guilds.cache.get(roles.everyone)
    if (!guild) return console.error('Slash commands: server not found, not registered')
    const data = buildCommandData(client.commands)
    try {
        await guild.commands.set(data)
        log('system', `Slash commands: ${data.length} registered in ${guild.name}`)
    } catch (err) {
        if (err.code === 50001) {
            return console.error(
                'Slash commands: no access to register them. Invite the bot again with the "applications.commands" scope ' +
                    '(Developer Portal → OAuth2 → URL Generator: "bot" + "applications.commands").',
            )
        }
        console.error('Slash commands: registering failed:', err)
    }
}

module.exports = (client) => {
    client.once(Events.ClientReady, () => register(client))
    // A command switched on/off in the panel appears in/leaves the / menu (a few seconds later,
    // so several changes saved together register once)
    let timer = null
    settings.events.on('change', (section) => {
        if (section !== 'commands' || !client.isReady()) return
        clearTimeout(timer)
        timer = setTimeout(() => register(client), 3000)
    })
    client.on(Events.InteractionCreate, (interaction) =>
        handleInteraction(client, interaction).catch((err) => console.error(`Slash command /${interaction.commandName} failed:`, err)),
    )
}

Object.assign(module.exports, { buildCommandData, argsFrom, messageFromInteraction, optionsOf })
