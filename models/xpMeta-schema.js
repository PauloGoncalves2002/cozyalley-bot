const mongoose = require('mongoose')

// One document ("xp") about the XP store: when the event log started and which rules the
// xpDaily cache was built with. See lib/xpStore.js.
const xpMetaSchema = new mongoose.Schema(
    {
        _id: String,
        logStart: Date, // when the event log started (everything before is in xpLegacy)
        rulesVersion: String, // the rules xpDaily and the snapshots were built with
        builtAt: Date,
    },
    { versionKey: false },
)

module.exports = mongoose.model('xpMeta', xpMetaSchema, 'xpMeta')
