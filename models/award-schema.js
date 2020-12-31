const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const awardSchema = mongoose.Schema({
    discordId: reqString,
    awardedBy: String,
    reason: String,
    xp: Number,
    timestamp: Date,
})

module.exports = mongoose.model('awards', awardSchema)