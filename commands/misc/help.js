const { EmbedBuilder } = require('discord.js')
const { prefix, color, slashCommands } = require('../../config')
const { isCommandAvailable, currentName, settingsOf, channelText } = require('../../lib/commandSettings')
const commandHelp = require('../../lib/commandHelp')

// The groups, in order: a command's group is its folder in commands/
const CATEGORIES = {
    misc: 'General',
    profile: 'Profile and XP',
    fun: 'Games',
    music: 'Music',
    call: 'Calls',
    mod: 'Moderation',
    members: 'Manage XP and members',
    bot: 'Bot',
    dev: 'Testing',
}
const FIELD_MAX = 1024 // Discord's limit for an embed field

/** The lines joined into as few texts as fit a field, never cutting a line in two. */
function fieldTexts(lines) {
    const texts = []
    for (const line of lines.map((l) => l.slice(0, FIELD_MAX))) {
        const last = texts.at(-1)
        if (last !== undefined && last.length + 1 + line.length <= FIELD_MAX) texts[texts.length - 1] = `${last}\n${line}`
        else texts.push(line)
    }
    return texts
}

/** Whether `member` can use the command: its Discord permission, and on and for them in the panel. */
const canSee = (command, member) => (!command.permissions || member.permissions.has(command.permissions)) && isCommandAvailable(command, member)

/** Everything about one command: what it does, how to write it, examples, aliases and limits. */
function commandEmbed(command, t) {
    const call = `${prefix}${command.name}`
    const { details, examples = [] } = commandHelp[command.id] ?? {}
    const s = settingsOf(command)
    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(call)
        .setDescription([command.description, details].filter(Boolean).join('\n\n'))
        .addFields({ name: t('usage'), value: `\`${call}${command.usage ? ` ${command.usage}` : ''}\`` })
    if (examples.length) embed.addFields({ name: t('examples'), value: examples.map((e) => `\`${`${call} ${e}`.trim()}\``).join('\n') })
    if (command.aliases?.length) embed.addFields({ name: t('aliases'), value: command.aliases.map((a) => `\`${prefix}${a}\``).join(', ').slice(0, FIELD_MAX) })

    const limits = []
    if (command.permissions) limits.push(t('admins'))
    if (s.access === 'mods') limits.push(t('mods'))
    if (s.access === 'roles') limits.push(t('roles', { roles: s.roles.map((id) => `<@&${id}>`).join(', ') }))
    if (s.channels.length) limits.push(t('channels', { channels: channelText(s.channels) }))
    if (s.cooldownSeconds) limits.push(t('wait', { seconds: s.cooldownSeconds }))
    if (limits.length) embed.addFields({ name: t('limits'), value: limits.join('\n').slice(0, FIELD_MAX) })
    if (/[<[]/.test(command.usage ?? '')) embed.setFooter({ text: t('legend') })
    return embed
}

module.exports = {
    CATEGORIES, // exported for tests
    fieldTexts,
    description: 'Lists all commands, or explains one',
    usage: '[command]',
    aliases: ['ajuda', 'commands'],
    slash: { options: [{ type: 'string', name: 'command', description: 'The command to explain (all of them, if empty)' }] },
    texts: {
        title: 'Commands',
        footer: 'Every command also works with / instead of {prefix}',
        more: 'Write `{command} <command>` to see how one works, e.g. `{command} rank`.',
        unknown: 'There is no command called "{name}" that you can use. See them all with `{command}`.',
        usage: 'How to write it',
        examples: 'Examples',
        aliases: 'Other names',
        limits: 'Limits',
        admins: 'Admins only',
        mods: 'Mods only',
        roles: 'Only for {roles} (and mods)',
        channels: 'Only in {channels}',
        wait: 'Wait {seconds} s between uses',
        legend: '<this> is needed, [this] is optional, | means "or"',
    },
    run: async ({ client, message, args, t }) => {
        const help = `${prefix}${currentName('help')}`
        // "!help rank", "!help !rank" and "!help /rank" are the same
        const asked = args[0]?.toLowerCase()
        if (asked) {
            const command = client.commands.get(asked) ?? client.commands.get(asked.startsWith(prefix) ? asked.slice(prefix.length) : asked.replace(/^\//, ''))
            if (!command || !canSee(command, message.member)) {
                return message.reply({ content: t('unknown', { name: args[0].slice(0, 50), command: help }), allowedMentions: { parse: [] } })
            }
            return message.channel.send({ embeds: [commandEmbed(command, t)] })
        }

        const byCategory = {}
        for (const command of new Set(client.commands.values())) {
            if (!canSee(command, message.member)) continue
            const usage = command.usage ? ` ${command.usage}` : ''
            ;(byCategory[command.category] ??= []).push(`\`${prefix}${command.name}${usage}\` - ${command.description}`)
        }

        const embed = new EmbedBuilder().setColor(color).setTitle(t('title')).setDescription(t('more', { command: help }))
        if (slashCommands) embed.setFooter({ text: t('footer', { prefix }) })
        for (const category of new Set([...Object.keys(CATEGORIES), ...Object.keys(byCategory)])) {
            fieldTexts(byCategory[category] ?? []).forEach((value, i) => embed.addFields({ name: i ? '\u200b' : CATEGORIES[category] ?? category, value }))
        }
        return message.channel.send({ embeds: [embed] })
    },
}
