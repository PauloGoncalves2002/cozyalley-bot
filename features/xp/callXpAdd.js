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

        async function getOtherUsers(unfilteredOtherUsers, filter) {

            var otherUsers = new Array()

            //other users in call
            await unfilteredOtherUsers.forEach(async member => { 

                //if bot return
                if (member.user.bot) return
                    
                let {userDb} = await getDbs(member.user.id);

                if (filter == true) {
                    //if secundary acc return
                    if (await userDb.accFrom) return
                }
                
                //add to otherUsers
                otherUsers.push(member.user.id)
            
            });
            
            return otherUsers

        }

        async function updateUser(userId, otherUsers, left) {
            
            //if bot return
            //if (client.fetchUser(userId).bot) return

            let {userXp, userDb} = await getDbs(userId);

            let ms  = Date.now() - userXp.inCallSince < 86400000 ? Date.now() - userXp.inCallSince : 0
            let xp = ms/12000
            console.log(ms)
            //new user boost
            if (Math.abs(Date.now() - userDb.firstJoin) < 604800000) xp = xp*5

            //no DRank boost
            if (userXp.lastDRank) {
                if (userDb.rank > 2) return
                xp = xp*(Math.abs(Date.now() - userXp.lastDRank)/288000000) + xp
            }
            
            //number of users boost
            if (!otherUsers) {
                xp = xp*0.1
            } else {
                switch (otherUsers.length) {
                    case 0:
                        xp = xp*0.1
                        break;
                    case 1:
                        xp = xp*0.1
                        break;
                    case 2:
                        xp = xp*1
                        break;
                    case 3:
                        xp = xp*1.25
                        break;
                    case 4:
                        xp = xp*1.35
                        break;
                    case 5:
                        xp = xp*1.50
                        break;
                    default:
                        xp = xp*1.35
                }
            }

            //add xp, ms and inCallSince
            await userXpSchema.findOneAndUpdate(
                {
                  discordId: userId,
                },
                {
                    callXp: userXp.callXp ? userXp.callXp + xp : xp,
                    callM: userXp.callM ? userXp.callM + ms : ms,
                    inCallSince: left == true ? null : Date()
                }
            )

        }

        async function callJoin() {

            //if  create call return
            if (newState.channelID == 805808994551726131) return

            //set userID
            let userID = newState.member.id

            //set inCallSince
            await userXpSchema.findOneAndUpdate(
                {
                    discordId: userID,
                }, {
                    discordId: userID,
                    inCallSince: Date()
                }, {
                    upsert: true
                }
            )

            //get otherUsers and otherUsers2
            let otherUsers = await getOtherUsers(newState.channel.members)
            let otherUsers2 = await getOtherUsers(newState.channel.members, true)
            
            //remove user from otherUsers
            const index = otherUsers.indexOf(userID);
            if (index > -1) {
                otherUsers = otherUsers.splice(index, 1);
            }
            
            //update otherUsers
            if (otherUsers) {
                otherUsers.forEach( async user => {
                    await updateUser(user, otherUsers2)
                });
            }
            
        }

        async function callExit() {

            //if create call return
            if (oldState.channelID == 805808994551726131) return

            //if bot return
            if (oldState.member.bot) return

            //set userID
            let userID = oldState.member.id

            //get otherUsers and otherUsers2
            let otherUsers = await getOtherUsers(oldState.channel.members)
            let otherUsers2 = await getOtherUsers(oldState.channel.members, true)
            
            //remove user from otherUsers
            const index = otherUsers.indexOf(userID);
            if (index > -1) {
                otherUsers = otherUsers.splice(index, 1);
            }

            //update user
            updateUser(oldState.member.id, otherUsers2, true)

            //update otherUsers
            if (otherUsers) {
                otherUsers.forEach( async user => {
                    await updateUser(user, otherUsers2)
                });
            }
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
