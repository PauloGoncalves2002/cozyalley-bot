const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const userSchema = mongoose.Schema({
    discordId: reqString,
    invitedById: String,
    invites: Number,
    isPlus: Boolean,
    rank: String,
    gender: String,
    local: String,
    description: String,
    birthday: Date,
    firstJoin: Date,
    primaryLanguage: String,
    surveyProgress: Number,
})

module.exports = mongoose.model('users', userSchema)