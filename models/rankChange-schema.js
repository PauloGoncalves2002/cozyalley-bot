const mongoose = require('mongoose')

// Every rank change (lib/rankUpdate.js), for the yearly recap: "you went from Bronze to Gold".
const rankChangeSchema = new mongoose.Schema(
    {
        u: { type: String, required: true }, // discordId
        at: { type: Date, required: true },
        from: Number,
        to: Number,
    },
    { versionKey: false },
)
rankChangeSchema.index({ at: 1 })

module.exports = mongoose.model('rankChanges', rankChangeSchema, 'rankChanges')
