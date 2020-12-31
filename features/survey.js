const userSchema = require('../models/user-schema.js')

module.exports = (client, instance) => {
    client.on("guildMemberAdd", async (member) => {
        let userDB = await userSchema.findOne({
        discordId: member.user.id
    })
    
    if (userDB) return


    })
  }
