const { Events } = require('discord.js')
const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const { categories, xpChannels, thematicXp, callChatXp, otherChatXp } = require('../../config')
const { applyBoosts } = require('../../lib/xp')

/** Works out which XP bucket a channel belongs to and its base XP. */
function channelXp(channel) {
    const config = xpChannels[channel.id]
    const inCallChat = channel.parentId === categories.calls

    const base = config?.xp ?? (channel.parentId === categories.thematicChats ? thematicXp : inCallChat ? callChatXp : otherChatXp)
    const key = config?.key ?? (inCallChat ? 'callChat' : 'others')
    return { key, base }
}

module.exports = (client) => {
    client.on(Events.MessageCreate, async (message) => {
        if (message.author.bot || !message.guild) return

        const userDb = await User.findOne({ discordId: message.author.id })
        if (!userDb) return // hasn't done the welcome survey

        const userXp = (await UserXp.findOne({ discordId: message.author.id })) ?? {}
        const { key, base } = channelXp(message.channel)

        let xp = applyBoosts(base, userDb, userXp)
        if (xp === null) return

        // Anti-spam: messages sent shortly after the previous one in the same bucket give less XP
        const last = userXp[`${key}Last`]
        if (last) {
            const factor = 0.01 * (0.00005 * (Date.now() - last) + 10)
            if (factor < 1) xp *= factor
        }

        await UserXp.updateOne(
            { discordId: message.author.id },
            { $inc: { [`${key}Xp`]: xp, [`${key}N`]: 1 }, $set: { [`${key}Last`]: new Date() } },
            { upsert: true },
        )
        console.log(`XP: ${message.author.tag} +${xp.toFixed(1)} chat XP (${key})`)
    })
}
