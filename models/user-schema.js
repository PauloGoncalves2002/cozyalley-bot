const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const userSchema = new mongoose.Schema({
    discordId: reqString,
    invitedById: String,
    accFrom: String,
    plus: Number,
    rank: Number,
    rankChangedAt: Date,
    gender: String,
    local: String,
    description: String,
    birthday: Date,
    firstJoin: Date,
    primaryLanguage: String,
    surveyProgress: Number,
    linktree: String
})

module.exports = mongoose.model('users', userSchema)