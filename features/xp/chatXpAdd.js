module.exports = (client) => {
    client.on('message', async (message) => {

        const userXpSchema = require('../../models/userXp-schema.js')
        const userSchema = require('../../models/user-schema')

        //if bot return
        if (message.author.bot) return

        //get userDB
        let userDb = await userSchema.findOne({
            discordId: message.author.id
            })
        
        //if !userDB return
        if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')

        //get userXp
        let userXp = await userXpSchema.findOne({
            discordId: message.author.id
            })
        
        // if !userXp create one
        if (!userXp) {
            const user = {
                discordId: message.author.id,  
            }
        
            await new userXpSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: message.author.id
                })
        }

        //channel boost
        switch (message.channel.id) {
            case '782340549495619614': //mainChat
                var xp = 10
                break
            case '782340549495619615': //botChat
                var xp = 5
                break
            case '782340549495619616': //askCallChat
                var xp = 50
                break
            default:
                switch (message.channel.parent.id) {
                    case '782340549495619617': //Thematic Chats
                        var xp = 20
                        break
                    case '782340549733515316': //callChat
                        var xp = 2
                        break
                    default: //others
                        var xp = 1
                }
        }

        //new user boost
        if (Math.abs(Date.now() - userDb.firstJoin) < 604800000) xp = xp*5

        //no DRank boost
        if (userXp.lastDRank) {
            if (userDb.rank > 2) return
            xp = xp*((Date() - userXp.lastDRank)/288000000) + xp
        }

        //add N, Xp, Last and lastMessage boost
        switch (message.channel.id) {
            case '782340549495619614':
                
                var lastMessage = await userXp.mainChatLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        mainChatXp: userXp.mainChatXp ? userXp.mainChatXp + xp : xp,
                        mainChatN: userXp.mainChatN ? userXp.mainChatN + 1 : 1,
                        mainChatLast: Date()
                    }
                )

                break
            case '832527123285671966':
            
                var lastMessage = await userXp.moneyLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        moneyXp: userXp.moneyXp ? userXp.moneyXp + xp : xp,
                        moneyN: userXp.moneyN ? userXp.moneyN + 1 : 1,
                        moneyLast: Date()
                    }
                )

                break
            case '832527893334720552':
        
                var lastMessage = await userXp.carsLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        carsXp: userXp.carsXp ? userXp.carsXp + xp : xp,
                        carsN: userXp.carsN ? userXp.carsN + 1 : 1,
                        carsLast: Date()
                    }
                )

                break
            case '782340549495619615':
                
                var lastMessage = await userXp.botChatLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        botChatXp: userXp.botChatXp ? userXp.botChatXp + xp : xp,
                        botChatN: userXp.botChatN ? userXp.botChatN + 1 : 1,
                        botChatLast: Date()
                    }
                )

                break
            case '782340549495619616':
                
                var lastMessage = await userXp.findAGroupLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        findAGroupXp: userXp.findAGroupXp ? userXp.findAGroupXp + xp : xp,
                        findAGroupN: userXp.findAGroupN ? userXp.findAGroupN + 1 : 1,
                        findAGroupLast: Date()
                    }
                )

                break
            case '782340549495619622':
                
                var lastMessage = await userXp.funnyLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        funnyXp: userXp.funnyXp ? userXp.funnyXp + xp : xp,
                        funnyN: userXp.funnyN ? userXp.funnyN + 1 : 1,
                        funnyLast: Date()
                    }
                )

                break
            case '782340549495619620':
                
                var lastMessage = await userXp.musicLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        musicXp: userXp.musicXp ? userXp.musicXp + xp : xp,
                        musicN: userXp.musicN ? userXp.musicN + 1 : 1,
                        musicLast: Date()
                    }
                )

                break
            case '782340549495619619':
                
                var lastMessage = await userXp.gamesLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        gamesXp: userXp.gamesXp ? userXp.gamesXp + xp : xp,
                        gamesN: userXp.gamesN ? userXp.gamesN + 1 : 1,
                        gamesLast: Date()
                    }
                )
                
                break
            case '782340549495619621':
                
                var lastMessage = await userXp.techLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        techXp: userXp.techXp ? userXp.techXp + xp : xp,
                        techN: userXp.techN ? userXp.techN + 1 : 1,
                        techLast: Date()
                    }
                )
                
                break
            case '782340549495619618':
                
                var lastMessage = await userXp.animeLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        animeXp: userXp.animeXp ? userXp.animeXp + xp : xp,
                        animeN: userXp.animeN ? userXp.animeN + 1 : 1,
                        animeLast: Date()
                    }
                )
                
                break
            case '782347436441600036':
                
                var lastMessage = await userXp.moviesLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        moviesXp: userXp.moviesXp ? userXp.moviesXp + xp : xp,
                        moviesN: userXp.moviesN ? userXp.moviesN + 1 : 1,
                        moviesLast: Date()
                    }
                )
                
                break
            case '782347990940647465':
                
                var lastMessage = await userXp.sportsLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        sportsXp: userXp.sportsXp ? userXp.sportsXp + xp : xp,
                        sportsN: userXp.sportsN ? userXp.sportsN + 1 : 1,
                        sportsLast: Date()
                    }
                )
                
                break
            case '782340549733515314':
                
                var lastMessage = await userXp.politicsLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        politicsXp: userXp.politicsXp ? userXp.politicsXp + xp : xp,
                        politicsN: userXp.politicsN ? userXp.politicsN + 1 : 1,
                        politicsLast: Date()
                    }
                )
                
                break
            case '808363098368639076':
                
                var lastMessage = await userXp.promotionLast
                if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                
                await userXpSchema.findOneAndUpdate(
                    {
                      discordId: message.author.id,
                    },
                    {
                        promotionXp: userXp.promotionXp ? userXp.promotionXp + xp : xp,
                        promotionN: userXp.promotionN ? userXp.promotionN + 1 : 1,
                        promotionLast: Date()
                    },{
                        upsert: true
                    }
                )
                
                break
            default:
                if (message.channel.parent.id == 782340549733515316) {
                
                    var lastMessage = await userXp.callChatLast
                    if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                    
                    await userXpSchema.findOneAndUpdate(
                        {
                          discordId: message.author.id,
                        },
                        {
                            callChatXp: userXp.callChatXp ? userXp.callChatXp + xp : xp,
                            callChatN: userXp.callChatN ? userXp.callChatN + 1 : 1,
                            callChatLast: Date()
                        }, {
                            upsert: true
                        }
                    )
                    
                } else {
                
                    var lastMessage = await userXp.othersLast
                    
                    if (lastMessage && (0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10)) < 1) xp = xp*(0.01*(0.00005*(Math.abs(Date.now() - lastMessage)) + 10))
                    
                    await userXpSchema.findOneAndUpdate(
                        {
                          discordId: message.author.id,
                        },
                        {
                            othersXp: userXp.othersXp ? userXp.othersXp + xp : xp,
                            othersN: userXp.othersN ? userXp.othersN + 1 : 1,
                            othersLast: Date.now()
                        }, {
                            upsert: true
                        }
                    )
                    
                }
        }
    })
}