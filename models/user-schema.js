const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const userSchema = mongoose.Schema({
    discordId: reqString,
    invitedById: String,
    isPlus: Number,
    rank: String,
    lastDRank: Date,
    gender: String,
    local: String,
    description: String,
    birthday: Date,
    firstJoin: Date,
    primaryLanguage: String,
    surveyProgress: Number,
    lastDaily: Date,
    accFrom: String,
    linktree: String
})

module.exports = mongoose.model('users', userSchema)