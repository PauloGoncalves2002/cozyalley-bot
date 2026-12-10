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
    highestRank: Number, // highest rank ever reached, so a promotion back to it is announced as a return
    gender: String,
    local: String,
    description: String,
    birthday: Date,
    birthdayDmYear: Number, // year of the last birthday DM (lib/memberDms.js), so it goes out once a year
    firstJoin: Date,
    primaryLanguage: String,
    surveyProgress: Number,
    linktree: String,
})

module.exports = mongoose.model('users', userSchema)