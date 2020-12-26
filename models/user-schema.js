const mongoose = require('mongoose')

const reqString = {
    type: String,
    required: true,
}

const userSchema = mongoose.Schema({
    _id: reqString, //discordId
    useInvitedId: reqString,
    gender: {
        type: String,
    },
    local: {
        type: String,
    },
    description: {
        type: String,
    },
    rank: {
        type: String,
    },
    birthday: {
        type: Date,
    },
    firstJoin: {
        type: Date,
    },
    otherPlataforms: {
        type: Array,
    },
})

module.exports = mongoose.model('users', userSchema)