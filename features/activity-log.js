const { Events } = require('discord.js')
const { logging } = require('../config')

// Writes what happens in the server to the console (and so to the web panel's logs): members
// joining, leaving and changing, messages sent, edited and deleted, voice activity, channels,
// roles, invites and bans. Bots' own messages are left out.

const who = (user) => (user ? `${user.tag} (${user.id})` : 'unknown user')
const where = (channel) => (channel ? `#${channel.name}` : 'unknown channel')

/** One line of text, at most `max` characters, so a message stays one log line. */
function short(text = '', max = 300) {
    const line = text.replace(/\s*\n\s*/g, ' ⏎ ')
    return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** What a message holds besides text: attachments, embeds, stickers. */
function extras(message) {
    const parts = []
    if (message.attachments?.size) parts.push(`${message.attachments.size} attachment(s)`)
    if (message.stickers?.size) parts.push(`sticker ${message.stickers.map((s) => s.name).join(', ')}`)
    if (message.embeds?.length && !message.content) parts.push(`${message.embeds.length} embed(s)`)
    return parts.length ? ` [${parts.join(', ')}]` : ''
}

/** Describes a voice state change, or returns null when nothing worth logging changed. */
function voiceChange(oldState, newState) {
    const user = who(newState.member?.user)
    const from = oldState.channel
    const to = newState.channel
    if (!from && to) return `Voice: ${user} joined ${where(to)}`
    if (from && !to) return `Voice: ${user} left ${where(from)}`
    if (from && to && from.id !== to.id) return `Voice: ${user} moved ${where(from)} -> ${where(to)}`

    const changes = []
    const toggle = (key, on, off) => oldState[key] !== newState[key] && changes.push(newState[key] ? on : off)
    toggle('selfMute', 'muted', 'unmuted')
    toggle('selfDeaf', 'deafened', 'undeafened')
    toggle('serverMute', 'server-muted', 'server-unmuted')
    toggle('serverDeaf', 'server-deafened', 'server-undeafened')
    toggle('streaming', 'started streaming', 'stopped streaming')
    toggle('selfVideo', 'turned the camera on', 'turned the camera off')
    return changes.length ? `Voice: ${user} ${changes.join(', ')} in ${where(to)}` : null
}

// Each group of lines can be switched off in the web panel (Configurações → Logs)
const log = (kind) => (...args) => {
    if (logging[kind] !== false) console.log(...args)
}
const members = log('consoleMembers')
const messages = log('consoleMessages')
const voice = log('consoleVoice')
const server = log('consoleServer')

module.exports = (client) => {
    // ---- Members
    client.on(Events.GuildMemberAdd, (member) => {
        const age = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000)
        members(`Member joined: ${who(member.user)}${member.user.bot ? ' [bot]' : ''}, account ${age} day(s) old`)
    })
    client.on(Events.GuildMemberRemove, (member) => {
        const since = member.joinedAt ? `, member since ${member.joinedAt.toISOString().slice(0, 10)}` : ''
        members(`Member left: ${who(member.user)}${since}`)
    })
    client.on(Events.GuildMemberUpdate, (before, after) => {
        const user = who(after.user)
        if (before.partial) return
        if (before.nickname !== after.nickname) {
            members(`Member: ${user} nickname "${before.nickname ?? ''}" -> "${after.nickname ?? ''}"`)
        }
        const added = after.roles.cache.filter((r) => !before.roles.cache.has(r.id))
        const removed = before.roles.cache.filter((r) => !after.roles.cache.has(r.id))
        if (added.size) members(`Member: ${user} got role(s) ${added.map((r) => r.name).join(', ')}`)
        if (removed.size) members(`Member: ${user} lost role(s) ${removed.map((r) => r.name).join(', ')}`)
        if (before.communicationDisabledUntilTimestamp !== after.communicationDisabledUntilTimestamp) {
            const until = after.communicationDisabledUntil
            members(`Member: ${user} ${until && until > new Date() ? `timed out until ${until.toISOString()}` : 'timeout removed'}`)
        }
    })
    client.on(Events.GuildBanAdd, (ban) => members(`Member banned: ${who(ban.user)}${ban.reason ? ` - ${short(ban.reason)}` : ''}`))
    client.on(Events.GuildBanRemove, (ban) => members(`Member unbanned: ${who(ban.user)}`))

    // ---- Messages
    client.on(Events.MessageCreate, (message) => {
        if (message.author.bot || !message.guild) return
        messages(`Message in ${where(message.channel)} from ${who(message.author)}: ${short(message.content)}${extras(message)}`)
    })
    client.on(Events.MessageUpdate, (before, after) => {
        if (!after.guild || after.author?.bot || before.partial || before.content === after.content) return
        messages(`Message edited in ${where(after.channel)} by ${who(after.author)}: "${short(before.content, 200)}" -> "${short(after.content, 200)}"`)
    })
    client.on(Events.MessageDelete, (message) => {
        if (!message.guild || message.author?.bot) return
        const content = message.partial ? '(not cached, content unknown)' : `${short(message.content)}${extras(message)}`
        messages(`Message deleted in ${where(message.channel)} from ${who(message.author)}: ${content}`)
    })
    client.on(Events.MessageBulkDelete, (deleted, channel) => messages(`Messages deleted: ${deleted.size} in ${where(channel)}`))

    // ---- Voice
    client.on(Events.VoiceStateUpdate, (oldState, newState) => {
        const line = voiceChange(oldState, newState)
        if (line) voice(line)
    })

    // ---- Channels, roles, invites
    client.on(Events.ChannelCreate, (channel) => server(`Channel created: ${where(channel)} (${channel.id})`))
    client.on(Events.ChannelDelete, (channel) => server(`Channel deleted: ${where(channel)} (${channel.id})`))
    client.on(Events.ChannelUpdate, (before, after) => {
        if (before.name !== after.name) server(`Channel renamed: #${before.name} -> #${after.name} (${after.id})`)
    })
    client.on(Events.ThreadCreate, (thread, isNew) => {
        if (isNew) server(`Thread created: ${where(thread)} in ${where(thread.parent)}`)
    })
    client.on(Events.GuildRoleCreate, (role) => server(`Role created: ${role.name} (${role.id})`))
    client.on(Events.GuildRoleDelete, (role) => server(`Role deleted: ${role.name} (${role.id})`))
    client.on(Events.InviteCreate, (invite) => {
        const uses = invite.maxUses ? `, max ${invite.maxUses} use(s)` : ''
        server(`Invite created: ${invite.code} by ${who(invite.inviter)} for ${where(invite.channel)}${uses}`)
    })
    client.on(Events.InviteDelete, (invite) => server(`Invite deleted: ${invite.code}`))
}

module.exports.voiceChange = voiceChange
module.exports.short = short
