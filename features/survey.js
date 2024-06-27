const userSchema = require('../models/user-schema.js')
//const { getInviter } = require('../features/getInviter.js')
const { sleep, synkRank } = require('../functions.js')

module.exports = (client) => {
    
    client.on("guildMemberAdd", async (member) => {

        let userDB = await userSchema.findOne({
        discordId: member.user.id
        })

        if (userDB) {
            if (userDB.surveyProgress > 4) return synkRank(member, userDB)
        }

        let inviter = 'error'//await getInviter(member)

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
        await uniqueChat.send("```Type 'EN' to set your main language to English (1/5)```")
        await uniqueChat.send("```Escreve 'PT' para definir o teu idioma principal para Português (1/5)```")
        //await uniqueChat.send("```AT THE MOMENT WE ARE HAVING A PROBLEM WITH THE DISCORD MOBILE CLIENT, IF YOU ARE HAVING PROBLEMS IN SENDING A MESSAGE ON AN ANDROID OR IOS DEVICE PLEASE EXPERIMENT USING A BROWSER ON THE PC MODE, THANK YOU FOR PATIENCE```")
        //await uniqueChat.send("```DE MOMENTO ESTAMOS A TER UM PROBLEMA COM O CLIENT DO DISCORD MOBILE, CASO ESTEJA A TER PROBLEMAS EM ENVIAR MENSAGEM NUM DISPOSITIVO ANDROID OU IOS POR FAZOR EXPERIMENTE PELO NAVEGADOR NO MODO PC, AGRADECEMOS PELA PACIENCIA```")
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
                    case 1: 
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
                                await sleep(1000)
                                await message.channel.send(`** De onde és? (3/5) **`)
                                await message.channel.send('```Escreve <País, Cidade> ou <País>```')
                                await message.channel.send('Ex: "Portugal, Lisboa"') 
                                return message.channel.send('```Escreve "S" para saltar a pergunta```')       
                                    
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
                                await sleep(1000)
                                await message.channel.send(`** De onde és? (3/5)**`)
                                await message.channel.send('```Escreve <País, Cidade> ou <País>```')
                                await message.channel.send('Ex: "Portugal, Lisboa"') 
                                return message.channel.send('```Escreve "S" para saltar a pergunta```')    
                               
                            case 's':
                                await userSchema.updateOne(
                                    {
                                      discordId: message.author.id,
                                    },
                                    {
                                        surveyProgress: 2,
                                    }
                                )
                                await message.channel.send(`Pergunta saltada ...`)
                                await sleep(1000)
                                await message.channel.send(`** De onde és? (3/5) **`)
                                await message.channel.send('```Escreve <País, Cidade> ou <País>```')
                                await message.channel.send('Ex: "Portugal, Lisboa"') 
                                return message.channel.send('```Escreve "S" para saltar a pergunta```')    
                            
                            default:  
                                return message.channel.send(`"${message.content}" não se encontra nas opções disponíveis!`) 

                    }
                    
                    case 2: 
                    switch (message.content.toLowerCase()){
                        case 's':
                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    surveyProgress: 3,
                                }
                            )
                            await message.channel.send(`Pergunta saltada ...`)
                            await sleep(1000)
                            await message.channel.send(`** Quando nasceste? *(4/5) **`)
                            await message.channel.send('```Escreve <mm-dd-aaaa> ou <mm/dd/aaaa>```')
                            await message.channel.send('Ex: "12-30-2000"')
                            return message.channel.send('```Escreve "S" para saltar a pergunta```')    
                        
                        default:

                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    local: message.content,
                                    surveyProgress: 3,
                                }
                            )
                            await message.channel.send(`Localização definida como "${message.content}"!`)
                            await sleep(1000)
                            await message.channel.send(`** Quando nasceste? (4/5) **`)
                            await message.channel.send('```Escreve <mm-dd-aaaa> ou <mm/dd/aaaa>```')
                            await message.channel.send('Ex: "12-30-2000"') 
                            return message.channel.send('```Escreve "S" para saltar a pergunta```')
                        
                    }

                    case 3: 
                    switch (message.content.toLowerCase()){
                        case 's':
                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    surveyProgress: 4,
                                }
                            )
                            await message.channel.send(`Pergunta saltada ...`)
                            await sleep(1000)
                            await message.channel.send(`** Faz um breve resumo em que te descrevas, tenta mostrar o que tens de diferente dos outros (5/5)**`)
                            return message.channel.send('```Escreve "S" para saltar a pergunta```')    
                        
                        default:

                            if (new Date(message.content).toLocaleDateString("en-GB") == "Invalid Date") return message.channel.send(`"${message.content}" não é uma data válida!`) 

                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    birthday: message.content,
                                    surveyProgress: 4,
                                }
                            )
                            await message.channel.send(`Data de nascimento definida como "${new Date(message.content).toLocaleDateString("en-GB")}"!`)
                            await sleep(1000)
                            await message.channel.send(`** Faz um breve resumo em que te descrevas, tenta mostrar o que tens de diferente dos outros (5/5) **`)
                            return message.channel.send('```Escreve "S" para saltar a pergunta```')

                    }

                    case 4: 
                    switch (message.content.toLowerCase()){
                        case 's':
                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    surveyProgress: 5,
                                }
                            )
                            await message.channel.send(`Pergunta saltada ...`)
                            await sleep(1000)
                            await message.channel.send(`** Pronto, está tudo! Bem vind${userDB.gender == 'f' ? 'a' : 'o'} ao CozyAlley! **`)
                            return message.channel.send('```Escreve qualquer coisa para acabar```')    
                        
                        default:

                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    description: message.content,
                                    surveyProgress: 5,
                                }
                            )
                            await message.channel.send(`Descrição definida!`)
                            await sleep(1000)
                            await message.channel.send(`** Pronto, está tudo! Bem vind${userDB.gender == 'f' ? 'a' : 'o'} ao CozyAlley! **`)
                            return message.channel.send('```Escreve qualquer coisa para acabar```')

                    }

                    case 5:
                        if (message.content.toLowerCase() == 'qualquer coisa' || message.content.toLowerCase() == 'qualquer coisa para acabar' || message.content.toLowerCase() == 'qualquer coisa pra acabar') {
                            await message.channel.send(` hahaha muito engraçado `)
                            await sleep(1500)
                            await message.channel.send(` Mods, olhem-me este `)
                            await sleep(2000)
                            await message.channel.send(` escreveu literalmente "${message.content}" `)
                            await sleep(3000)
                        }

                        await userSchema.updateOne(
                            {
                              discordId: message.author.id,
                            },
                            {
                                rank: 1,
                            }
                        )

                        message.member.roles.add('791285917952245760').catch(console.error);

                        message.channel.edit({
                            topic: 'completed',
                            permissionOverwrites: [{
                                id: message.author.id,
                                deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                            }],
                        })

                        await message.channel.setName(`${message.author.id}-${Date()}`);
                        message.channel.setParent(`782340550921289794`);

                }
                
                break
            case 'en':

                switch(userDB.surveyProgress){
                    case 1: 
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
                                await message.channel.send(`Your gender has been set as female!`)
                                await sleep(1000)
                                await message.channel.send(`** Where are your from? (3/5) **`)
                                await message.channel.send('```Type <Country, City> or <Country>```')
                                await message.channel.send('Ex: "England, London"') 
                                return message.channel.send('```Type "S" to skip the question```')       
                                    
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
                                await message.channel.send(`Your gender has been set as male!`)
                                await sleep(1000)
                                await message.channel.send(`** Where are your from? (3/5) **`)
                                await message.channel.send('```Type <Country, City> or <Country>```')
                                await message.channel.send('Ex: "England, London"') 
                                return message.channel.send('```Type "S" to skip the question```')
                               
                            case 's':
                                await userSchema.updateOne(
                                    {
                                      discordId: message.author.id,
                                    },
                                    {
                                        surveyProgress: 2,
                                    }
                                )
                                await message.channel.send(`Question Skipped...`)
                                await sleep(1000)
                                await message.channel.send(`** Where are your from? (3/5) **`)
                                await message.channel.send('```Type <Country, City> or <Country>```')
                                await message.channel.send('Ex: "England, London"') 
                                return message.channel.send('```Type "S" to skip the question```')
                            
                            default:  
                                return message.channel.send(`"${message.content}" isn't available as an option!`) 

                    }
                    
                    case 2: 
                    switch (message.content.toLowerCase()){
                        case 's':
                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    surveyProgress: 3,
                                }
                            )
                            await message.channel.send(`Question skipped ...`)
                            await sleep(1000)
                            await message.channel.send(`** What's your birthday? (4/5) **`)
                            await message.channel.send('```Type <mm-dd-yyyy> or <mm/dd/yyyy>```')
                            await message.channel.send('Ex: "12-30-2000"')
                            return message.channel.send('```Type "S" to skip the question```')    
                        
                        default:

                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    local: message.content,
                                    surveyProgress: 3,
                                }
                            )
                            await message.channel.send(`Your location has been set as "${message.content}"!`)
                            await sleep(1000)
                            await message.channel.send(`** What's your birthday? (4/5) **`)
                            await message.channel.send('```Type <mm-dd-yyyy> or <mm/dd/yyyy>```')
                            await message.channel.send('Ex: "12-30-2000"')
                            return message.channel.send('```Type "S" to skip the question```')    
                        
                    }

                    case 3: 
                    switch (message.content.toLowerCase()){
                        case 's':
                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    surveyProgress: 4,
                                }
                            )
                            await message.channel.send(`Question Skipped...`)
                            await sleep(1000)
                            await message.channel.send(`** Write a small text talking about yourself, try to show what makes you different from the others (5/5) **`)
                            return message.channel.send('```Type "S" to skip the question```')
                        
                        default:

                            if (new Date(message.content).toLocaleDateString("en-GB") == "Invalid Date") return message.channel.send(`"${message.content}" isn't a valid date!`) 

                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    birthday: message.content,
                                    surveyProgress: 4,
                                }
                            )
                            await message.channel.send(`Your birthday has been set as "${new Date(message.content).toLocaleDateString("en-GB")}"!`)
                            await sleep(1000)
                            await message.channel.send(`** Write a small text talking about yourself, try to show what makes you different from the others (5/5) **`)
                            return message.channel.send('```Type "S" to skip the question```')

                    }

                    case 4: 
                    switch (message.content.toLowerCase()){
                        case 's':
                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    surveyProgress: 5,
                                }
                            )
                            await message.channel.send(`Question Skipped ...`)
                            await sleep(1000)
                            await message.channel.send(`** Alright, that's everything! Welcome to CozyAlley! **`)
                            return message.channel.send('```Write anything to finish```')    
                        
                        default:

                            await userSchema.updateOne(
                                {
                                  discordId: message.author.id,
                                },
                                {
                                    description: message.content,
                                    surveyProgress: 5,
                                }
                            )
                            await message.channel.send(`Your description has been set!`)
                            await sleep(1000)
                            await message.channel.send(`** Alright, that's everything! Welcome to CozyAlley! **`)
                            return message.channel.send('```Write anything to finish```')  

                    }

                    case 5:
                        if (message.content.toLowerCase() == 'anything' || message.content.toLowerCase() == 'anything to finish') {
                            await message.channel.send(` Lmao, so funny `)
                            await sleep(1500)
                            await message.channel.send(` Mods, look at this dude`)
                            await sleep(2000)
                            await message.channel.send(` He literally wrote "${message.content}" `)
                            await sleep(3000)
                        }

                        await userSchema.updateOne(
                            {
                              discordId: message.author.id,
                            },
                            {
                                rank: 1,
                            }
                        )

                        message.member.roles.add('791285917952245760').catch(console.error);

                        message.channel.edit({
                            topic: 'completed',
                            permissionOverwrites: [{
                                id: message.author.id,
                                deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                            }],
                        })

                        await message.channel.setName(`${message.author.id}-${Date()}`);
                        message.channel.setParent(`782340550921289794`);

                }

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
                        await sleep(1000)
                        await message.channel.send(`**Qual é o teu género? (2/5)**`)
                        await message.channel.send('```Escreve "M" para masculino \nEscreve "F" para feminino```')
                        await message.channel.send('```Escreve "S" para saltar a pergunta```')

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
                        await sleep(1000)
                        await message.channel.send(`**What's your gender? (2/5)**`)
                        await message.channel.send('```Type "M" for male \nType "F" for female```')
                        await message.channel.send('```Type "S" to skip```')
                        break
                    default:
                        await message.channel.send(`"${message.content}" isn't a suported language...`)
                }
            }
        })
        
    
    client.on("guildMemberRemove", async (member) => {

        let uniqueChat = member.guild.channels.cache.find(c => c.topic === member.user.id)

        if (!uniqueChat) return

        await userSchema.updateOne(
            {
              discordId: member.user.id,
            },
            {
                surveyProgress: 0,
            }
        )

        uniqueChat.edit({
            topic: 'uncompleted',
            permissionOverwrites: [{
                id: message.author.id,
                deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
            }],
        })

        await uniqueChat.setName(`${message.author.id}-${Date()}`);
        uniqueChat.setParent(`782340550921289794`);
        

    })
}
