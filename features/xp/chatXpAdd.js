const { Events } = require('discord.js')
const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const xpStore = require('../../lib/xpStore')
const { channelXp } = require('../../lib/xpRules')
const { isSupporter, rankStreakOf } = require('../../lib/xp')
const log = require('../../lib/logRoutes')

// Every message is saved as an XP event; what it is worth comes from lib/xpRules.js. A slash
// command counts as a message too (saved with `sl: true`), with the same rules: XP by channel,
// the anti-spam time since the last message, and the statistics.

/** Saves a message (or slash command) of `user` in `channel` and gives its XP. */
async function recordMessage({ user, member, channel, slash = false }) {
    const userDb = await User.findOne({ discordId: user.id }, { firstJoin: 1, birthday: 1, rank: 1, rankChangedAt: 1, rankStreakSince: 1 }).lean()
    if (!userDb) return // hasn't started the welcome survey

    await xpStore.whenReady() // the switch to the event log reads the last message times
    const at = new Date()
    const parentId = channel?.parentId ?? null
    const { key } = channelXp(channel.id, parentId)
    // When their previous message with the same key was (for the anti-spam rule), saving this one in the same step
    const before = await UserXp.findOneAndUpdate(
        { discordId: user.id },
        { $set: { [`${key}Last`]: at } },
        { upsert: true, projection: { [`${key}Last`]: 1 } },
    ).lean()

    const event = { u: user.id, t: 'msg', at, ch: channel.id, cat: parentId, ...rankStreakOf(userDb, at) }
    if (slash) event.sl = true
    if (isSupporter(member)) event.sup = true
    const xp = await xpStore.record(event, { firstJoin: userDb.firstJoin, birthday: userDb.birthday, last: before?.[`${key}Last`] })
    log('xpGain', `XP: ${user.tag} +${xp.toFixed(1)} chat XP (${key}${slash ? ', slash command' : ''})`)
}

module.exports = (client) => {
    client.on(Events.MessageCreate, (message) => {
        if (message.author.bot || !message.guild) return
        return recordMessage({ user: message.author, member: message.member, channel: message.channel }).catch((err) => console.error(`chatXpAdd: ${message.author.tag}:`, err))
    })

    client.on(Events.InteractionCreate, (interaction) => {
        if (!interaction.isChatInputCommand() || !interaction.inGuild() || interaction.user.bot || !interaction.channel) return
        return recordMessage({ user: interaction.user, member: interaction.member, channel: interaction.channel, slash: true }).catch((err) =>
            console.error(`chatXpAdd: slash command from ${interaction.user.tag}:`, err),
        )
    })
}

module.exports.recordMessage = recordMessage
