module.exports = (client) => {
    client.on('message', async (message) => {

        const userXpSchema = require('../../models/userXp-schema.js')
        const { getMessageXp } = require('../../functions.js')

        let userXp = await userXpSchema.findOne({
            discordId: message.author.id
            })
        
        if (!userXp) {
            const user = {
                discordId: message.author.id,  
            }
        
            await new userSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: message.author.id
                })
        }

        switch (message.channel.id) {
            case '782340549495619614':
                var channelname = 'mainChat'
                break
            case '782340549495619615':
                var channelname = 'botChat'
                break
            case '782340549495619616':
                var channelname = 'findAGroup'
                break
            case '782340549495619622':
                var channelname = 'funny'
                break
            case '782340549495619620':
                var channelname = 'music'
                break
            case '782340549495619619':
                var channelname = 'games'
                break
            case '782340549495619621':
                var channelname = 'tech'
                break
            case '782340549495619618':
                var channelname = 'anime'
                break
            case '782347436441600036':
                var channelname = 'movies'
                break
            case '782347990940647465':
                var channelname = 'sports'
                break
            case '782340549733515314':
                var channelname = 'politics'
                break
            default:
                if (message.channel.parent.id == 782340549733515316) {
                    var channelname = 'callChat'
                } else {
                    var channelname = 'others'
                }
        }

        var channelXp = `${channelname}Xp`
        var channelN = `${channelname}N`
        var channelLast = `${channelname}Last`

        var xp = await getMessageXp(message)

        await userXp.updateOne(
            {
              discordId: message.author.id,
            },
            {
                [channelXp]: userXp[channelXp] + xp,
                [channelN]: userXp[channelN] + 1,
                [channelLast]: Date()
            }
        )
        
    })
}