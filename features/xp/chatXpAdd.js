module.exports = (client) => {
    client.on('message', async (message) => {

        const chatXpMovementSchema = require('../../models/chatXpMovement-schema')
        const userSchema = require('../../models/user-schema.js')

        let userDB = await userSchema.findOne({
            discordId: message.author.id
            })

        const chatXpMovement = {
            _ID: message.id,
            discordId: message.author.id,
            when: Date(),
            where: message.channel.id,
            lastDRank: userDB ? userDB.lastDRank : null,
          }

        new chatXpMovementSchema(chatXpMovement).save()
        
    })
}