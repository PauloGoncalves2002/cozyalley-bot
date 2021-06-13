const { MessageEmbed } = require("discord.js");

const userXpSchema = require('../../models/userXp-schema.js')

module.exports = {
    category: 'Misc',
    description: 'Get your daily xp',
    aliases: ['dly', 'daili', 'dayly', 'dayli'],
    cooldown: '1d',
    callback: async ({message, args, text, client}) => {

        //get userXp
        let userXp = await userXpSchema.findOne({
            discordId: message.author.id
        })
        
        // if !userXp create one
        if (!userXp) {
            const user = {
                discordId: message.author.id
            }
        
            await new userXpSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: message.author.id
            })
        }

        // if (userXp.lastDaily) {
        //     if (Math.abs(Date.now() - userDb.firstJoin) < 604800000) return message.reply(`please wait more ${} to use this command again`)
        // }

        //add xp
        await userXpSchema.updateOne(
            {
              discordId: message.author.id,
            },
            {
                dailyXp: (userXp.dailyXp ? userXp.dailyXp : 0) + 100,
                lastDaily: Date(),
            }
        )

        //send msg
        message.reply(`added 100 xp!`)
    }
}
