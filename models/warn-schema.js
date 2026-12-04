const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const warnSchema = new mongoose.Schema({
    discordId: reqString,
    warnedBy: String,
    reason: String,
    xp: Number,
    timestamp: Date,
})

module.exports = mongoose.model('warns', warnSchema)