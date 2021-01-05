const userSchema = require('../models/user-schema.js')
const { getInviter } = require('../features/getInviter.js')

module.exports = (client, instance) => {
    client.on("guildMemberAdd", async (member) => {

        let userDB = await userSchema.findOne({
        discordId: member.user.id
        })

        //to do
        //auto add rank 

        if (userDB) return 

        let inviter = await getInviter(member)

        const user = {
            discordId: member.user.id,
            invitedById: inviter,
            surveyProgress: 0,
            firstJoin: Date(),    
        }
    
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
        await uniqueChat.send("```Type 'EN' to set your main language to English```")
        await uniqueChat.send("```Escreve 'PT' para definir a teu idioma principal para Português```")

    })

    client.on('message', async (message) => { 

        const errChannel = message.guild.channels.cache.get('782340550342344705')

        if (message.channel.topic != message.author.id) return

        let userDB = await userSchema.findOne({
            discordId: message.author.id
            })
        
        if (!userDB) return errChannel.send(`survey.js [${Date()}] line 57 => userDB not found`)

        switch (userDB.primaryLanguage) {
            case 'pt':
                switch(userDB.surveyProgress){
                    case '1': 
                        switch (message.content.toLowerCase()){
                            case 'f':
                                await userSchema.updateOne(
                                    {
                                      discordId: message.author.id,
                                    },
                                    {
                                        gender: 'f',
                                        surveyProgress: 2,
                                    }
                                )
                                await message.channel.send(`Género definido como feminino!`)
                                await message.channel.send(`** De onde és ? **`)
                                await message.channel.send('```Escreve <País, Cidade> ou <País>```')
                                await message.channel.send('```Ex: Portugal, Lisboa```') 
                                await message.channel.send('```Escreve "S" para saltar a pergunta```')       
                            break        
                            case 'm':
                                await userSchema.updateOne(
                                    {
                                      discordId: message.author.id,
                                    },
                                    {
                                        gender: 'm',
                                        surveyProgress: 2,
                                    }
                                )
                                await message.channel.send(`Género definido como masculino!`)
                                await message.channel.send(`** De onde és ? **`)
                                await message.channel.send('```Escreve <País, Cidade> ou <País>```')
                                await message.channel.send('```Ex: Portugal, Lisboa```') 
                                await message.channel.send('```Escreve "S" para saltar a pergunta```')    
                            break   
                            case 's':
                                await userSchema.updateOne(
                                    {
                                      discordId: message.author.id,
                                    },
                                    {
                                        surveyProgress: 2,
                                    }
                                )
                                await message.channel.send(`Género não definido...`)
                                await message.channel.send(`** De onde és ? **`)
                                await message.channel.send('```Escreve <País, Cidade> ou <País>```')
                                await message.channel.send('```Ex: Portugal, Lisboa```') 
                                await message.channel.send('```Escreve "S" para saltar a pergunta```')    
                            break
                            default:   
                        }
                    break 
                }
                
                break
            case 'en':

                break
            default: //no languange set on db
                switch (message.content.toLowerCase()) {
                    case 'pt':
                        await userSchema.updateOne(
                            {
                              discordId: message.author.id,
                            },
                            {
                                primaryLanguage: 'pt',
                                surveyProgress: 1,
                            }
                        )
                        await message.channel.send(`Português definido como idioma principal!`)
                        await message.channel.send(`**Qual é o teu género ?**`)
                        await message.channel.send('```Escreve "M" para masculino \nEscreve "F" para feminino```')
                        await message.channel.send('```Escreve "S" para skipar```')

                        break
                    case 'en':
                        await userSchema.updateOne(
                            {
                              discordId: message.author.id,
                            },
                            {
                                primaryLanguage: 'en',
                                surveyProgress: 1,
                            }
                        )
                        message.channel.send(`English has been set as your main language!`)
                        await message.channel.send(`**What's your gender ?**`)
                        await message.channel.send('```Type "M" for male \nType "F" for female```')
                        await message.channel.send('```Type "S" to skip```')
                        break
                    default:
                        await message.channel.send(`${message.content} is not a suported language!`)
                }
            }
        })
        
    
    client.on("guildMemberRemove", async (member) => {

        let uniqueChat = member.guild.channels.cache.find(c => c.topic === member.user.id)

        if (!uniqueChat) return

        let userDB = await userSchema.findOne({
            discordId: member.user.id
            })

    })
}
