const { ChannelType, Events, PermissionFlagsBits, SnowflakeUtil } = require('discord.js')
const { categories, roles, prefix } = require('../config')
const { fetchAllMembers } = require('../lib/members')
const { archiveAndDeleteChat } = require('../lib/call-backup')
const log = require('../lib/logRoutes')
const { isCommandEnabled, currentName } = require('../lib/commandSettings')

// Joining a channel in the "create call" category creates a personal voice call,
// plus a private text chat that only people in that call (role named after the
// call ID) can see. Everything is deleted when the last person leaves; the chat's messages are
// first saved as a text file in a backup channel (lib/call-backup.js).

const CHAT_PERMS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]

const callRole = (guild, channelId) => guild.roles.cache.find((r) => r.name === channelId)

// Calls currently being torn down, so overlapping leave events don't delete twice
const deleting = new Set()

// Unknown Channel / Unknown Role: already gone (deleted manually or by a racing event)
const ALREADY_GONE = new Set([10003, 10011])

async function safeDelete(thing) {
    try {
        await thing?.delete()
    } catch (err) {
        if (!ALREADY_GONE.has(err.code)) throw err
    }
}

// What the call help lists, one line per array. Each entry: [command name, example or usage, note].
const CALL_LINES = [
    [
        ['limit', 'limit 4', 'up to 4 people'],
        ['limit', 'limit auto', "lock at who's here"],
        ['limit', 'limit remove', 'no limit'],
    ],
    [['name', 'name Movie night', 'renames the call and this chat']],
]
const MUSIC_LINES = [
    [['play', 'play <song | link>'], ['pause'], ['resume'], ['stop'], ['skip']],
    [['queue'], ['jump', 'jump <n>'], ['seek', 'seek <sec>'], ['shuffle'], ['repeat']],
    [['volume', 'volume <0-100>'], ['effect'], ['lyrics']],
]

/** One section of the help, without the commands that are switched off; null if none are left. */
function section(title, lines, p, isEnabled, nameOf) {
    // A command renamed in the panel shows with its new name
    const shown = (name, text) => nameOf(name) + text.slice(name.length)
    const rows = lines
        .map((line) => line.filter(([name]) => isEnabled(name)).map(([name, text = name, note]) => `\`${p}${shown(name, text)}\`${note ? ` ${note}` : ''}`))
        .filter((row) => row.length)
        .map((row) => row.join(' · '))
    return rows.length ? [title, ...rows].join('\n') : null
}

/**
 * The first message in a new call's chat: the call and music commands, with examples. Commands for
 * which isEnabled(name) is false are left out; null when there is nothing to show.
 */
function callHelp(p = prefix, isEnabled = () => true, nameOf = (name) => name) {
    const parts = [
        section("**🔊 Call** (only while you're in it)", CALL_LINES, p, isEnabled, nameOf),
        section('**🎵 Music**', MUSIC_LINES, p, isEnabled, nameOf),
    ].filter(Boolean)
    return parts.length ? parts.join('\n\n') : null
}

async function createCall(member) {
    const { guild } = member
    const name = member.displayName

    const voice = await guild.channels.create({ name: `🔊│ ${name}'s call`, type: ChannelType.GuildVoice, parent: categories.calls })
    let role, chat
    try {
        role = await guild.roles.create({ name: voice.id })
        chat = await guild.channels.create({
            name: `💬│${name} call chat`,
            type: ChannelType.GuildText,
            parent: categories.calls,
            topic: voice.id,
            permissionOverwrites: [
                ...[roles.everyone, ...roles.ranks].map((id) => ({ id, deny: CHAT_PERMS })),
                { id: role.id, allow: [...CHAT_PERMS, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles] },
                { id: roles.mod, allow: CHAT_PERMS },
            ],
        })
        await member.voice.setChannel(voice) // triggers a join on the new call, which adds the role
    } catch (err) {
        // E.g. they left "create call" before being moved: nobody would ever join the new call, so it
        // would stay empty until the next restart. Delete it now.
        await Promise.all([voice, chat, role].map((thing) => safeDelete(thing).catch(() => {})))
        if (!member.voice.channelId) return log('dynamicCalls', `Dynamic call: ${member.user.tag} left before their call was ready, deleted it`)
        throw err
    }
    // A failed help message must not undo the call
    const help = callHelp(prefix, isCommandEnabled, currentName) // only commands switched on in the panel, by their current names
    if (help) await chat.send({ content: help, allowedMentions: { parse: [] } }).catch((err) => console.error('dynamic-calls: help message failed:', err))
    log('dynamicCalls', `Dynamic call created for ${member.user.tag}`)
}

async function joinCall(member, channel) {
    const role = callRole(member.guild, channel.id)
    if (role) await member.roles.add(role)
    log('dynamicCalls', `Dynamic call: ${member.user.tag} joined ${channel.name}${role ? '' : ' (no call role found)'}`)
}

async function leaveCall(member, channel) {
    const { guild } = member
    const role = callRole(guild, channel.id)

    if (channel.members.size > 0) {
        if (role) await member.roles.remove(role)
        log('dynamicCalls', `Dynamic call: ${member.user.tag} left ${channel.name} (${channel.members.size} still in it)`)
        return
    }

    // Last person left: clean everything up
    if (deleting.has(channel.id)) return
    deleting.add(channel.id)
    try {
        await safeDelete(channel)
        await safeDelete(role)
        await archiveAndDeleteChat(guild.channels.cache.find((c) => c.topic === channel.id), channel.name)
        log('dynamicCalls', `Dynamic call ${channel.name} deleted`)
    } finally {
        deleting.delete(channel.id)
    }
}

const SNOWFLAKE = /^\d{17,20}$/

/**
 * A call role is named after its voice channel's ID and created right after it. Checking the
 * timing too makes sure no other role that happens to have a number as name is touched.
 */
function isCallRole(role) {
    if (!SNOWFLAKE.test(role.name)) return false
    const gap = role.createdTimestamp - SnowflakeUtil.timestampFrom(role.name)
    return gap >= 0 && gap < 60_000
}

/**
 * Fixes what happened while the bot was offline: deletes calls everyone left (with their chat
 * and role), chats and roles whose call is gone, and gives/removes call roles to match who is in
 * each call now.
 */
async function recover(guild) {
    await fetchAllMembers(guild) // so every member holding a call role is known
    const inCategory = guild.channels.cache.filter((c) => c.parentId === categories.calls)
    const voices = inCategory.filter((c) => c.type === ChannelType.GuildVoice)
    const callRoles = guild.roles.cache.filter(isCallRole)
    const chats = inCategory.filter((c) => c.type === ChannelType.GuildText && SNOWFLAKE.test(c.topic ?? ''))
    // Only voice channels that have a call role or chat were made by the bot
    const calls = voices.filter((v) => callRoles.some((r) => r.name === v.id) || chats.some((c) => c.topic === v.id))
    let deleted = 0

    for (const voice of calls.values()) {
        const role = callRoles.find((r) => r.name === voice.id)
        if (voice.members.size === 0) {
            await safeDelete(voice)
            await safeDelete(role)
            await archiveAndDeleteChat(chats.find((c) => c.topic === voice.id), voice.name)
            deleted++
            continue
        }
        if (!role) continue
        for (const member of voice.members.values()) if (!member.roles.cache.has(role.id)) await member.roles.add(role)
        for (const member of role.members.values()) if (member.voice.channelId !== voice.id) await member.roles.remove(role)
    }
    // Leftovers of calls deleted by hand
    const leftovers = [...chats.values()].filter((chat) => guild.channels.cache.has(chat.id) && !guild.channels.cache.has(chat.topic))
    leftovers.push(...callRoles.filter((role) => guild.roles.cache.has(role.id) && !guild.channels.cache.has(role.name)).values())
    for (const thing of leftovers) await (thing.type === ChannelType.GuildText ? archiveAndDeleteChat(thing) : safeDelete(thing))
    deleted += leftovers.length

    // Someone waiting in "create call" while the bot was offline still gets their call
    for (const channel of guild.channels.cache.filter((c) => c.parentId === categories.createCall && c.isVoiceBased()).values()) {
        for (const member of channel.members.values()) if (!member.user.bot) await createCall(member)
    }

    log('dynamicCalls', `Dynamic calls: startup check done (${calls.size} call(s) found, ${deleted} leftover(s) deleted)`)
}

module.exports = (client) => {
    client.once(Events.ClientReady, async () => {
        const guild = client.guilds.cache.get(roles.everyone)
        if (guild) await recover(guild).catch((err) => console.error('dynamic-calls: startup check failed:', err))
    })

    client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
        if (oldState.channelId === newState.channelId) return

        try {
            if (oldState.channel?.parentId === categories.calls) await leaveCall(oldState.member, oldState.channel)

            if (newState.channel?.parentId === categories.createCall) await createCall(newState.member)
            else if (newState.channel?.parentId === categories.calls) await joinCall(newState.member, newState.channel)
        } catch (err) {
            console.error('dynamic-calls:', err)
        }
    })
}

module.exports.createCall = createCall
module.exports.callHelp = callHelp
