const mongoose = require('mongoose')

// Each member's XP from before the event log (lib/xpStore.js) started: only totals were kept
// then, so a rule change scales them (e.g. a new XP per message for a channel) instead of
// replaying each message. `base`, `rate` and `amount` are the rules in force at the switch.
const xpLegacySchema = new mongoose.Schema(
    {
        u: { type: String, required: true, unique: true }, // discordId
        at: Date,
        chat: { type: Map, of: new mongoose.Schema({ xp: Number, n: Number, base: Number, last: Date }, { _id: false }) },
        call: { xp: Number, ms: Number, rate: Number },
        daily: { xp: Number, n: Number, amount: Number },
    },
    { versionKey: false },
)

module.exports = mongoose.model('xpLegacy', xpLegacySchema, 'xpLegacy')
