const mongoose = require('mongoose')

// What happened, never how much XP it was worth: the XP is worked out from these with the current
// rules (lib/xpRules.js), so a rule change also applies to the past. See lib/xpStore.js.
const xpEventSchema = new mongoose.Schema(
    {
        u: { type: String, required: true }, // discordId
        t: { type: String, required: true, enum: ['msg', 'call', 'daily', 'game'] },
        at: { type: Date, required: true },
        ch: String, // msg: channel ID
        cat: String, // msg: the channel's category ID at the time
        ms: Number, // call: time in the call
        people: Number, // call: people in the call during that time (not counting those away)
        away: Boolean, // call: deafened or in the AFK channel during that time (gets the alone XP)
        vc: String, // call: the voice channel's ID
        ds: Number, // daily: days in a row, counting this one
        g: String, // game: which game ('aposta', 'quemdisse')
        xp: Number, // game: XP won (negative: lost). The only event that saves its XP: a bet's result is what happened
        w: { type: [String], default: undefined }, // call: the others in the call during that time (for the yearly recap)
    },
    { versionKey: false },
)
xpEventSchema.index({ u: 1, at: 1 })
xpEventSchema.index({ at: 1 })

module.exports = mongoose.model('xpEvents', xpEventSchema)
