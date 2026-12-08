const UserXp = require('../../models/userXp-schema')
const xpStore = require('../../lib/xpStore')
const { msToTime } = require('../../lib/utils')

const ONE_DAY = 86_400_000

module.exports = {
    description: 'Get your daily xp',
    aliases: ['dly', 'daili', 'dayly', 'dayli'],
    run: async ({ message }) => {
        const discordId = message.author.id
        await UserXp.updateOne({ discordId }, { $setOnInsert: { discordId } }, { upsert: true })

        // Check and update in one operation, so two !daily sent at the same time can't both pass
        const now = new Date()
        const claimed = await UserXp.findOneAndUpdate(
            { discordId, $or: [{ lastDaily: null }, { lastDaily: { $lte: new Date(now - ONE_DAY) } }] },
            { $set: { lastDaily: now } },
        )
        if (claimed) {
            const xp = await xpStore.record({ u: discordId, t: 'daily', at: now })
            return message.reply(`Added ${xp} xp!`)
        }

        const { lastDaily } = await UserXp.findOne({ discordId })
        return message.reply(`You already got your daily xp. Come back in ${msToTime(Math.max(ONE_DAY - (Date.now() - lastDaily), 0))}.`)
    },
}
