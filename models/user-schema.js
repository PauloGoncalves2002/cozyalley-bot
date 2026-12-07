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
    firstJoin: Date,
    primaryLanguage: String,
    surveyProgress: Number,
    linktree: String,
})

module.exports = mongoose.model('users', userSchema)