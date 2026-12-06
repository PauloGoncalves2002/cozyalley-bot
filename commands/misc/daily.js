const UserXp = require('../../models/userXp-schema')
const { getOrCreateUserXp } = require('../../lib/xp')
const { msToTime } = require('../../lib/utils')

const ONE_DAY = 86_400_000
const DAILY_XP = 100

module.exports = {
    description: 'Get your daily xp',
    aliases: ['dly', 'daili', 'dayly', 'dayli'],
    run: async ({ message }) => {
        const discordId = message.author.id
        await getOrCreateUserXp(discordId)

        // Check and update in one operation, so two !daily sent at the same time can't both pass
        const now = new Date()
        const claimed = await UserXp.findOneAndUpdate(
            { discordId, $or: [{ lastDaily: null }, { lastDaily: { $lte: new Date(now - ONE_DAY) } }] },
            { $inc: { dailyXp: DAILY_XP }, $set: { lastDaily: now } },
        )
        if (claimed) return message.reply(`Added ${DAILY_XP} xp!`)

        const { lastDaily } = await UserXp.findOne({ discordId })
        return message.reply(`You already got your daily xp. Come back in ${msToTime(Math.max(ONE_DAY - (Date.now() - lastDaily), 0))}.`)
    },
}
