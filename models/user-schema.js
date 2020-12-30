const mongoose = require('mongoose')

const userSchema = mongoose.Schema({
    discordId: {
        type: String,
        required: true,
    },
    invitedById: {
        type: String,
    },
    isPlus: {
        type: Boolean,
    },
    rank: {
        type: String,
    },
    gender: {
        type: String,
    },
    local: {
        type: String,
    },
    description: {
        type: String,
    },
    birthday: {
        type: Date,
    },
    firstJoin: {
        type: Date,
        required: true,
    },
    otherPlataforms: [{
        plataformName: {
            type: String,
            },
        plataformId: {
            type: String,
        },
        userUrl: {
            type: String,
        }
    }],
    warns: [{
        warnedBy: {
            type: String,
            },
        reasson: {
            type: String,
        },
        xp: {
            type: String,
        },
        timestamp: {
            type: Date,
        }
    }],
    awards: [{
        awardedBy: {
            type: String,
            },
        reasson: {
            type: String,
        },
        xp: {
            type: String,
        },
        timestamp: {
            type: Date,
        }
    }],
    
})

module.exports = mongoose.model('users', userSchema)