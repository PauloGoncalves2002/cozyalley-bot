const { ChannelType, Events, PermissionFlagsBits } = require('discord.js')
const { categories, roles } = require('../config')

// Joining a channel in the "create call" category creates a personal voice call,
// plus a private text chat that only people in that call (role named after the
// call ID) can see. Everything is deleted when the last person leaves.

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

async function createCall(member) {
    const { guild } = member
    const name = member.displayName

    const voice = await guild.channels.create({ name: `🔊│ ${name}'s call`, type: ChannelType.GuildVoice, parent: categories.calls })
    const role = await guild.roles.create({ name: voice.id })

    await guild.channels.create({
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
    console.log(`Dynamic call created for ${member.user.tag}`)
}

async function joinCall(member, channel) {
    const role = callRole(member.guild, channel.id)
    if (role) await member.roles.add(role)
    console.log(`Dynamic call: ${member.user.tag} joined ${channel.name}${role ? '' : ' (no call role found)'}`)
}

async function leaveCall(member, channel) {
    const { guild } = member
    const role = callRole(guild, channel.id)

    if (channel.members.size > 0) {
        if (role) await member.roles.remove(role)
        console.log(`Dynamic call: ${member.user.tag} left ${channel.name} (${channel.members.size} still in it)`)
        return
    }

    // Last person left: clean everything up
    if (deleting.has(channel.id)) return
    deleting.add(channel.id)
    try {
        await safeDelete(channel)
        await safeDelete(guild.channels.cache.find((c) => c.topic === channel.id))
        await safeDelete(role)
        console.log(`Dynamic call ${channel.name} deleted`)
    } finally {
        deleting.delete(channel.id)
    }
}

module.exports = (client) => {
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
