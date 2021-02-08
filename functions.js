module.exports = {

    sleep: function sleep(ms) {
        return new Promise(
            resolve => setTimeout(resolve, ms)
        );
    },

    synkRank: async function synkRank(member, userDB) {

        if (!userDB) return console.log('userDB not found', userDB)

        async function synkRank2(member, rolesArray, roleId) {

            rolesArray.forEach(roleId2 => {
                if(member.roles.cache.has(roleId2)) {
                    member.roles.remove(roleId2)
                }
            });

            if(!member.roles.cache.has(roleId)) await member.roles.add(roleId)
            
        }

        let roleIds = ['791285917952245760', '782340543526862909', '782340543526862910', '782340543526862911', '782340543526862912', '782340543526862913', '782340543526862914']
        let roleId

        switch (userDB.rank) {
            case 1:

                roleId = roleIds[0]
                roleIds.splice(0, 1);
                synkRank2(member, roleIds, roleId)
                
                break;
            case 2 :

                roleId = roleIds[1]
                roleIds.splice(1, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 3:

                roleId = roleIds[2]
                roleIds.splice(2, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 4 :

                roleId = roleIds[3]
                roleIds.splice(3, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 5 :

                roleId = roleIds[4]
                roleIds.splice(4, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 6:

                roleId = roleIds[5]
                roleIds.splice(5, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 7 :

                roleId = roleIds[6]
                roleIds.splice(6, 1);
                synkRank2(member, roleIds, roleId)

                break;
            default:
                 return console.log('userDB.rank not found', userDB.rank)
        }

    },
    
    getMessageXp: async function getMessageXp(message) {

        //userDb
        const userSchema = require('./models/user-schema')

        let userDb = await userSchema.findOne({
            discordId: message.author.id
            })

        if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')
        
        //userXp
        const userXpSchema = require('./models/userXp-schema')

        let userXp = await userXpSchema.findOne({
            discordId: message.author.id
            })
        
        if (!userXp) return console.log ('ERROR on getMessageXp - userXp does not exist')
        
        var xp = 1

        //new user boost
        if (Date() - userDb.firstJoin < 604800000) xp = xp*5

        //no DRank boost
        if (userXp.lastDRank) {
            if (userDb.rank > 2) return
            xp = xp*((Date() - userXp.lastDRank)/288000000) + xp
        }

    },
}