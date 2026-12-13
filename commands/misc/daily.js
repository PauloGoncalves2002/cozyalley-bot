const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const xpStore = require('../../lib/xpStore')
const { msToTime } = require('../../lib/utils')
const { isSupporter } = require('../../lib/xp')
const config = require('../../config')

const { dailyWindow } = require('../../lib/dailyReset')

module.exports = {
    description: 'Get your daily xp',
    aliases: ['dly', 'daili', 'dayly', 'dayli'],
    run: async ({ message }) => {
        if (!config.daily.enabled) return message.reply('O `daily` está desligado de momento.')
        const discordId = message.author.id
        await UserXp.updateOne({ discordId }, { $setOnInsert: { discordId } }, { upsert: true })

        // Check and update in one operation, so two !daily sent at the same time can't both pass
        const now = new Date()
        // 24 h after the last one, or once per day (config.daily.perDay); set in the web panel (Configurações → Jogos)
        const { since } = dailyWindow(config.daily, now)
        const claimed = await UserXp.findOneAndUpdate(
            { discordId, $or: [{ lastDaily: null }, { lastDaily: { $lt: since } }] },
            { $set: { lastDaily: now } },
        )
        if (claimed) {
            const userDb = await User.findOne({ discordId }, { birthday: 1 }).lean()
            const event = { u: discordId, t: 'daily', at: now }
            if (isSupporter(message.member)) event.sup = true
            const xp = await xpStore.record(event, { birthday: userDb?.birthday })
            return message.reply(`Added ${xp} xp!`)
        }

        const { lastDaily } = await UserXp.findOne({ discordId })
        const { next } = dailyWindow(config.daily, new Date(), lastDaily)
        return message.reply(`You already got your daily xp. Come back in ${msToTime(Math.max(next - Date.now(), 0))}.`)
    },
}
