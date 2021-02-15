module.exports = (client) => {
    client.on('voiceStateUpdate', async (oldState, newState) => {

        const userXpSchema = require('../../models/userXp-schema.js')
        const userSchema = require('../../models/user-schema')

        async function getDbs(userId) {

            //get userDB
            let userDb = await userSchema.findOne({
                discordId: userId
            })
            
            //if !userDB return
            if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')
            
            //get userXp
            let userXp = await userXpSchema.findOne({
                discordId: userId
            })
            
            // if !userXp create one
            if (!userXp) {
                const user = {
                    discordId: userId 
                }
            
                await new userXpSchema(user).save()

                userXp = await userXpSchema.findOne({
                    discordId: userId
                })
            }

            return {
                userXp: userXp,
                userDb: userDb,
            };
        }

        async function getOtherUsers(unfilteredOtherUsers) {

            let otherUsers 

            //other users in call
            unfilteredOtherUsers.forEach(async member => {

                let {userDb} = await getDbs(userId);

                //if bot or secundary acc return
                if (member.user.bot || await userDb.accFrom) return
            
                //add to trueMems
                otherUsers.push(mem.user.id)
                
            });

            return otherUsers

        }

        async function updateUser(userId, otherUsers, left) {

            let {userXp, userDb} = await getDbs(userId);

            let ms  = Math.abs(Date.now() - userXp.inCallSince)
            let xp = ms/12000

            //new user boost
            if (Math.abs(Date.now() - userDb.firstJoin) < 604800000) xp = xp*5

            //no DRank boost
            if (userXp.lastDRank) {
                if (userDb.rank > 2) return
                xp = xp*(Math.abs(Date.now() - userXp.lastDRank)/288000000) + xp
            }

            //number of users boost
            switch (otherUsers.length) {
                case 0 || null:
                    xp = xp*0.1
                    break;
                case 1:
                    xp = xp*1
                    break;
                case 2:
                    xp = xp*1.25
                    break;
                case 3:
                    xp = xp*1.50
                    break;
                case 4:
                    xp = xp*1.40
                    break;
                default:
                    xp = xp*1.30
                ;
            }

            //add xp, ms and inCallSince
            await userXpSchema.findOneAndUpdate(
                {
                  discordId: userId,
                },
                {
                    callXp: xp,
                    callM: ms,
                    inCallSince: left ? null : Date()
                }
            )

        }

        async function callJoin() {

            //if bot or create call return
            if (newState.member.bot || newState.channelID == 805808994551726131) return

            let {userXp, userDb} = await getDbs(newState.member.id)

            //set inCallSince
            await userXpSchema.findOneAndUpdate(
                {
                  discordId: newState.member.id,
                },
                {
                    inCallSince: Date()
                }
            )

            let otherUsers = await getOtherUsers(newState.channel.members)

            otherUsers.forEach( async user => {
                await updateUser(user, otherUsers)
            });
            
        }

        async function callExit() {

            //if bot or create call return
            if (newState.member.bot || newState.channelID == 805808994551726131) return

            //get otherUsers
            let otherUsers = await getOtherUsers(oldState.channel.members)

            //update user
            updateUser(oldState.member.id, otherUsers, true)

            //update otherUsers
            otherUsers.forEach( async user => {
                await updateUser(user, otherUsers)
            });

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