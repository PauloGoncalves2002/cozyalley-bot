const mongoose = require('mongoose')

// XP each member earned each day, worked out from xpEvents with the current rules: the cache the
// commands read. Rebuilt from the events whenever the rules change. See lib/xpStore.js.
const xpDailySchema = new mongoose.Schema(
    {
        u: { type: String, required: true }, // discordId
        day: { type: Date, required: true }, // start of the day (UTC)
        chat: { type: Map, of: Number }, // chat XP by channel key (mainChat, games...)
        n: { type: Map, of: Number }, // messages by channel key
        call: Number,
        callMs: Number,
        daily: Number,
        dailyN: Number,
        games: Number, // XP won (or lost) in games
    },
    { versionKey: false },
)
xpDailySchema.index({ u: 1, day: 1 }, { unique: true })

module.exports = mongoose.model('xpDaily', xpDailySchema, 'xpDaily')
