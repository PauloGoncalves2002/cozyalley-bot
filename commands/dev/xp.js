module.exports = {
    category: 'Xp',
    description: 'Shows the total amount of xp from a user',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: async (message, args, text, client) => {
        
        const userXpSchema = require('../../models/userXp-schema.js')
        const userSchema = require('../../models/user-schema')
        const awardSchema = require('../../models/award-schema.js')
        const warnSchema = require('../../models/warn-schema')

        const user = message.mentions.members.first() || message.guild.members.get(args[0]);

        // No member found
        if (!user) {
            return message.reply("I can't find that user, sorry.")
        }

        //get userDB
        let userDb = await userSchema.findOne({
            discordId: user.id
        })
        
        //if !userDB return
        if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')
        
        //get userXp
        let userXp = await userXpSchema.findOne({
            discordId: user.id
        })
        
        // if !userXp create one
        if (!userXp) {
            const user = {
                discordId: user.id
            }
        
            await new userXpSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: user.id
            })
        }



    },
}