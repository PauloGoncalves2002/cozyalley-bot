const UserXp = require('../../models/userXp-schema')
const { getOrCreateUserXp } = require('../../lib/xp')
const { msToTime } = require('../../lib/utils')

const ONE_DAY = 86_400_000
const DAILY_XP = 100

module.exports = {
    description: 'Get your daily xp',
    aliases: ['dly', 'daili', 'dayly', 'dayli'],
    run: async ({ message }) => {
        const userXp = await getOrCreateUserXp(message.author.id)

        const waitMs = userXp.lastDaily ? ONE_DAY - (Date.now() - userXp.lastDaily) : 0
        if (waitMs > 0) return message.reply(`You already got your daily xp. Come back in ${msToTime(waitMs)}.`)

        await UserXp.updateOne({ discordId: message.author.id }, { $inc: { dailyXp: DAILY_XP }, lastDaily: new Date() })
        return message.reply(`Added ${DAILY_XP} xp!`)
    },
}
