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
            case 'copper':

                roleId = roleIds[0]
                roleIds.splice(0, 1);
                synkRank2(member, roleIds, roleId)
                
                break;
            case 'bronze' :

                roleId = roleIds[1]
                roleIds.splice(1, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 'silver':

                roleId = roleIds[2]
                roleIds.splice(2, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 'gold' :

                roleId = roleIds[3]
                roleIds.splice(3, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 'emerald' :

                roleId = roleIds[4]
                roleIds.splice(4, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 'ruby':

                roleId = roleIds[5]
                roleIds.splice(5, 1);
                synkRank2(member, roleIds, roleId)

                break;
            case 'diamond' :

                roleId = roleIds[6]
                roleIds.splice(6, 1);
                synkRank2(member, roleIds, roleId)

                break;
            default:
                 return console.log('userDB.rank not found', userDB.rank)
        }

    }
    
}