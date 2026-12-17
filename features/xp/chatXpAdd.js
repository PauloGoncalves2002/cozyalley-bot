const { Events } = require('discord.js')
const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const xpStore = require('../../lib/xpStore')
const { channelXp } = require('../../lib/xpRules')
const { isSupporter, rankStreakOf } = require('../../lib/xp')
const log = require('../../lib/logRoutes')

// Every message is saved as an XP event; what it is worth comes from lib/xpRules.js. A slash
// command is saved as a message too (`sl: true`): it counts in the statistics but gives no XP.

module.exports = (client) => {
    client.on(Events.MessageCreate, async (message) => {
        if (message.author.bot || !message.guild) return
        try {
            const userDb = await User.findOne({ discordId: message.author.id }, { firstJoin: 1, birthday: 1, rank: 1, rankChangedAt: 1, rankStreakSince: 1 }).lean()
            if (!userDb) return // hasn't started the welcome survey

            await xpStore.whenReady() // the switch to the event log reads the last message times
            const at = new Date()
            const { key } = channelXp(message.channel.id, message.channel.parentId)
            // When their previous message with the same key was (for the anti-spam rule), saving this one in the same step
            const before = await UserXp.findOneAndUpdate(
                { discordId: message.author.id },
                { $set: { [`${key}Last`]: at } },
                { upsert: true, projection: { [`${key}Last`]: 1 } },
            ).lean()

            const event = { u: message.author.id, t: 'msg', at, ch: message.channel.id, cat: message.channel.parentId ?? null, ...rankStreakOf(userDb, at) }
            if (isSupporter(message.member)) event.sup = true
            const xp = await xpStore.record(event, { firstJoin: userDb.firstJoin, birthday: userDb.birthday, last: before?.[`${key}Last`] })
            log('xpGain', `XP: ${message.author.tag} +${xp.toFixed(1)} chat XP (${key})`)
        } catch (err) {
            console.error(`chatXpAdd: ${message.author.tag}:`, err)
        }
    })

    client.on(Events.InteractionCreate, async (interaction) => {
        if (!interaction.isChatInputCommand() || !interaction.inGuild() || interaction.user.bot) return
        try {
            const userDb = await User.exists({ discordId: interaction.user.id })
            if (!userDb) return
            await xpStore.whenReady()
            const event = { u: interaction.user.id, t: 'msg', sl: true, at: new Date(), ch: interaction.channelId, cat: interaction.channel?.parentId ?? null }
            await xpStore.record(event)
        } catch (err) {
            console.error(`chatXpAdd: slash command from ${interaction.user.tag}:`, err)
        }
    })
}
