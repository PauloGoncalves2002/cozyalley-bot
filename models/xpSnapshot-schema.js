const mongoose = require('mongoose')

// One document per member per day with their XP at that moment, so the XP gained
// in any period can be worked out (used by the rank requirements).
const xpSnapshotSchema = new mongoose.Schema({
    discordId: { type: String, required: true },
    date: { type: Date, required: true }, // start of the day (UTC)
    totalXp: Number,
    chatXp: Number,
    callXp: Number,
})
xpSnapshotSchema.index({ discordId: 1, date: 1 }, { unique: true })

module.exports = mongoose.model('xpSnapshots', xpSnapshotSchema)
