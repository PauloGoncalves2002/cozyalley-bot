const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const callXpMovementSchema = mongoose.Schema({
    discordId: reqString,
    where: String,
    lastDRank: Date,
    timeInCall: Number,
    numberOfUsers: Number,
})

module.exports = mongoose.model('callXpMovements', callXpMovementSchema)