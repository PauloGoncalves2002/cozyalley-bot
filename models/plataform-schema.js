const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const plataformSchema = mongoose.Schema({
    discordId: reqString,
    plataformName: String,
    plataformId: String,
    userUrl: String,
})

module.exports = mongoose.model('plataforms', plataformSchema)