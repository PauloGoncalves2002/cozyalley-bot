const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const xpStore = require('../../lib/xpStore')
const { msToTime } = require('../../lib/utils')
const { isSupporter } = require('../../lib/xp')
const rules = require('../../lib/xpRules')
const config = require('../../config')

const { dailyWindow, nextStreak } = require('../../lib/dailyReset')

module.exports = {
    description: 'Get your daily xp',
    aliases: ['dly', 'daili', 'dayly', 'dayli'],
    texts: {
        added: 'Added {xp} xp!',
        streak: '🔥 {days} days in a row: {bonus} xp of that is your streak bonus.',
        already: 'You already got your daily xp. Come back in {time}.',
    },
    run: async ({ message, t }) => {
        const discordId = message.author.id
        await UserXp.updateOne({ discordId }, { $setOnInsert: { discordId } }, { upsert: true })

        const now = new Date()
        // 24 h after the last one, or once per day (config.daily.perDay); set in the web panel (Configurações → Comandos → !daily)
        const { since } = dailyWindow(config.daily, now)
        const last = await UserXp.findOne({ discordId })
        const days = nextStreak(config.daily, now, last.lastDaily, last.dailyStreak)
        // Only if lastDaily is still the one just read, so two !daily sent at the same time can't both pass
        const claimed =
            (!last.lastDaily || last.lastDaily < since) &&
            (await UserXp.findOneAndUpdate({ _id: last._id, lastDaily: last.lastDaily ?? null }, { $set: { lastDaily: now, dailyStreak: days } }))
        if (claimed) {
            const userDb = await User.findOne({ discordId }, { birthday: 1 }).lean()
            const event = { u: discordId, t: 'daily', at: now, ds: days }
            if (isSupporter(message.member)) event.sup = true
            const xp = await xpStore.record(event, { birthday: userDb?.birthday })
            const bonus = rules.dailyStreakXp(days)
            return message.reply(t('added', { xp }) + (bonus > 0 ? `\n${t('streak', { days, bonus })}` : ''))
        }

        const { lastDaily } = await UserXp.findOne({ discordId })
        const { next } = dailyWindow(config.daily, new Date(), lastDaily)
        return message.reply(t('already', { time: msToTime(Math.max(next - Date.now(), 0)) }))
    },
}
