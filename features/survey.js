const userSchema = require('../models/user-schema.js')
const { getInviter } = require('../functions.js')

module.exports = (client, instance) => {
    client.on("guildMemberAdd", async (member) => {

        let userDB = await userSchema.findOne({
        discordId: member.user.id
        })
    
        if (userDB) return 

        let inviter = await getInviter(client, member)

        const user = {
            discordId: member.user.id,
            invitedById: inviter.user.id,
            surveyProgress: 0,
            firstJoin: Date(),
            
        }

        //to do 
        //add invite uses to db of inviter
    
        await new userSchema(user).save()

        await member.guild.channels.create("📝│welcome-survey", {
            type:'text',
            parent: '782340551483588611',
            topic: member.user.id,
            permissionOverwrites: [{
                id: '782340543350308894', //@everyone
                deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
            }, {
                id: member.user.id, //@newMember
                allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
            }, {
                id: '782340543526862915', //@mod
                allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
            }],
        })

        let uniqueChat = member.guild.channels.cache.find(c => c.topic === member.user.id)
        await uniqueChat.send(`<@${member.user.id}>`)
        await uniqueChat.send("```Type 'EN' to set your main language to English.```")
        await uniqueChat.send("```Escreve 'PT' para definir a teu idioma principal para Português```")

    })

    client.on('message', async (message) => { 

        const errChannel = message.guild.channels.cache.get('782340550342344705')

        if (message.channel.topic != message.author.id) return

        let userDB = await userSchema.findOne({
            discordId: member.user.id
            })
        
        if (userDB) return errChannel.send(`survey.js [${Date()}] line 57 => userDB not found`)
        
    })

    client.on("guildMemberRemove", (member) => {

        let uniqueChat = member.guild.channels.cache.find(c => c.topic === member.user.id)

        if (!uniqueChat) return

        

    })

  }
