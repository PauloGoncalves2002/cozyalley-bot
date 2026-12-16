const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const userSchema = new mongoose.Schema({
    discordId: reqString,
    invitedById: String,
    accFrom: String,
    rank: Number,
    rankChangedAt: Date,
    rankStreakSince: Date, // since when they haven't dropped a rank (lib/rankUpdate.js), for the rank streak XP
    rankWarnedAt: Date, // last "you will drop a rank" DM (lib/rankWarning.js)
    highestRank: Number, // highest rank ever reached, so a promotion back to it is announced as a return
    gender: String,
    local: String,
    description: String,
    birthday: Date,
    birthdayDmYear: Number,
    recapDm: Boolean, // the yearly recap DM: true = on, false = off, unset = by rank (config.recap.dmMinRank)
    recapDmYear: Number, // the last year whose recap DM was sent (features/recap.js) // year of the last birthday DM (lib/memberDms.js), so it goes out once a year
    firstJoin: Date,
    primaryLanguage: String,
    surveyProgress: Number,
    linktree: String,
})

module.exports = mongoose.model('users', userSchema)