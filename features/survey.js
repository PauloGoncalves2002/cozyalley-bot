const userSchema = require('../models/user-schema.js')

module.exports = (client, instance) => {
    client.on("guildMemberAdd", async (member) => {

        let userDB = await userSchema.findOne({
        discordId: member.user.id
        })
    
        if (userDB) return

        const user = {
            discordId: reqString,
            invitedById: String,
            invites: Number,
            isPlus: Boolean,
            rank: String,
            gender: String,
            local: String,
            description: String,
            birthday: Date,
            firstJoin: Date,
            primaryLanguage: String,
            surveyProgress: Number,
        }
    
<<<<<<< Updated upstream
    let uniqueChat = member.guild.channels.cache.find(c => c.topic === member.user.id)
    await uniqueChat.send("```Type 'EN' to set your main language to English.```")
    await uniqueChat.send("```Escreve 'PT' para definir o teu idioma principal para Português```")

    })

    client.on('message', async (message) => {
        //
=======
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
        await uniqueChat.send("```Type 'EN' to set your main language to English.```")
        await uniqueChat.send("```Escreve 'PT' para defenir a teu idioma principal para Portugues```")

    })

    client.on('message', (message) => {

        if (message.author.bot == true) return;
        if (!message.guild) return;
        if (message.content == '') return;
        if (message.channel.parent != '782340551483588611') return
        if (message.channel.topic != message.author.id) return
        
>>>>>>> Stashed changes
    })

    client.on("guildMemberRemove", (member) => {

        let uniqueChat = member.guild.channels.cache.find(c => c.topic === member.user.id)

        if (!uniqueChat) return

        

    })

  }
