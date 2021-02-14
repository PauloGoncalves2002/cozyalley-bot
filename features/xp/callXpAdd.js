const { NewsChannel } = require('discord.js')

module.exports = (client) => {
    client.on('voiceStateUpdate', async (oldState, newState) => {

        const userXpSchema = require('../../models/userXp-schema.js')
        const userSchema = require('../../models/user-schema')

        async function callJoin() {

            //if bot return
            if (newState.member.bot) return

            //if create call return
            if (newState.channelID == 805808994551726131) return

            //get userDB
            let userDb = await userSchema.findOne({
                discordId: newState.member.id
            })

            //if !userDB return
            if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')

            //get userXp
            let userXp = await userXpSchema.findOne({
                discordId: newState.member.id
            })
        
            // if !userXp create one
            if (!userXp) {
                const user = {
                    discordId: newState.member.id,  
            }
        
            await new userXpSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: newState.member.id
                })
            }

            //set inCallSince
            await userXpSchema.findOneAndUpdate(
                {
                  discordId: newState.member.id,
                },
                {
                    inCallSince: Date()
                }
            )
            
        }

        async function callExit() {

            //if bot return
            if (oldState.member.bot) return

            //if create call return
            if (oldState.channelID == 805808994551726131) return

            //get userDB
            let userDb = await userSchema.findOne({
                discordId: oldState.member.id
            })

            //if !userDB return
            if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')

            //get userXp
            let userXp = await userXpSchema.findOne({
                discordId: oldState.member.id
            })
        
            // if !userXp create one
            if (!userXp) {
                const user = {
                    discordId: oldState.member.id,  
            }
        
            await new userXpSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: oldState.member.id
                })
            }

            //
            console.log(newState.channel)
            
        }

        async function callChange() {
            await callJoin()
            callExit()
        }

        if (oldState.channelID === undefined || oldState.channelID === null) return callJoin();
        if (newState.channelID === null) return callExit();
        if (oldState.channelID != undefined && newState.channelID != null && oldState.channelID != newState.channelID) return callChange();
        
        
    })
}