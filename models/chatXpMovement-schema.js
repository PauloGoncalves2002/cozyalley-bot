const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const chatXpMovementSchema = mongoose.Schema({
    discordId: reqString,
    when: Date,
    where: String,
    lastDRank: Date,
})

module.exports = mongoose.model('chatXpMovements', chatXpMovementSchema)