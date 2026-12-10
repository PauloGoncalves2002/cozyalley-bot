const { AttachmentBuilder, ChannelType, PermissionFlagsBits } = require('discord.js')
const { roles } = require('../config')

// Text channels the bot deletes (finished welcome surveys, call chats) are first saved as
// text files in a mods-only backup channel.

const creating = new Map() // backup channel name -> promise of it being created

/**
 * The channel transcripts go to: `id` when set, else a mods-only channel called `name`,
 * found or created.
 */
async function backupChannel(guild, { id, name, topic }) {
    if (id) return guild.channels.fetch(id)
    const existing = guild.channels.cache.find((c) => c.name === name && c.type === ChannelType.GuildText)
    if (existing) return existing
    // Two channels being archived at once must not create two backup channels
    if (!creating.has(name)) {
        const promise = guild.channels.create({
            name,
            type: ChannelType.GuildText,
            topic,
            permissionOverwrites: [
                { id: roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
                { id: roles.mod, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
            ],
        }).finally(() => creating.delete(name))
        creating.set(name, promise)
    }
    return creating.get(name)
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

/** One line per message: time, author and text, plus attachment links and embed counts. */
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

/** A .txt attachment with the transcript of `messages`. */
const transcriptFile = (messages, fileName) => new AttachmentBuilder(Buffer.from(transcript(messages), 'utf8'), { name: fileName })

module.exports = { backupChannel, fetchAllMessages, transcript, transcriptFile }
