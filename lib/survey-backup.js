const { AttachmentBuilder, ChannelType, PermissionFlagsBits } = require('discord.js')
const { channels, roles } = require('../config')
const { logError } = require('./utils')

// Finished welcome surveys are kept as text files in a backup channel instead of as channels,
// since a category holds at most 50 channels.

const BACKUP_CHANNEL_NAME = '📁│survey-backups'
let creating = null // promise of the backup channel being created

/** The channel survey transcripts are posted to: SURVEY_BACKUP_CHANNEL, or a mods-only one found/created by name. */
async function backupChannel(guild) {
    if (channels.surveyBackup) return guild.channels.fetch(channels.surveyBackup)
    const existing = guild.channels.cache.find((c) => c.name === BACKUP_CHANNEL_NAME && c.type === ChannelType.GuildText)
    if (existing) return existing
    // Two surveys finishing at once must not create two channels
    creating ??= guild.channels.create({
        name: BACKUP_CHANNEL_NAME,
        type: ChannelType.GuildText,
        topic: 'Transcripts of finished welcome surveys',
        permissionOverwrites: [
            { id: roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
            { id: roles.mod, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
        ],
    }).finally(() => (creating = null))
    return creating
}

/** Every message in the channel, oldest first. */
async function fetchAllMessages(channel) {
    const all = []
    let before
    for (;;) {
        const batch = await channel.messages.fetch({ limit: 100, before })
        all.push(...batch.values())
        if (batch.size < 100) break
        before = batch.last().id
    }
    return all.reverse()
}

function transcript(messages) {
    return messages
        .map((m) => {
            const extras = [...m.attachments.values()].map((a) => a.url)
            if (m.embeds.length) extras.push(`[${m.embeds.length} embed(s)]`)
            const text = [m.content, ...extras].filter(Boolean).join('\n')
            return `[${m.createdAt.toISOString()}] ${m.author.tag}: ${text}`
        })
        .join('\n')
}

/** Posts the survey channel's messages as a text file to the backup channel, then deletes the survey channel. */
async function archiveSurvey(channel, userId, status, date = new Date().toISOString().slice(0, 10)) {
    const messages = await fetchAllMessages(channel)
    // Survey channels start with the bot mentioning the member; else take the first member who wrote there
    userId ??= messages[0]?.mentions.users.first()?.id ?? messages.find((m) => !m.author.bot)?.author.id ?? null
    const user = userId ? await channel.client.users.fetch(userId).catch(logError(`Survey backup: couldn't fetch user ${userId}`, { ignoreGone: true })) : null
    const who = userId ? `<@${userId}> (${user?.tag ?? 'unknown user'}, ${userId})` : `unknown member (#${channel.name})`
    const backup = await backupChannel(channel.guild)
    await backup.send({
        content: `Welcome survey of ${who} - **${status}** - ${date}`,
        files: [new AttachmentBuilder(Buffer.from(transcript(messages), 'utf8'), { name: `${userId ?? channel.id}-${date}.txt` })],
        allowedMentions: { parse: [] },
    })
    await channel.delete(`Welcome survey ${status}, transcript saved in #${backup.name}`)
}

module.exports = { archiveSurvey }
