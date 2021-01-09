module.exports = {

    sleep: function sleep(ms) {
        return new Promise(
            resolve => setTimeout(resolve, ms)
        );
    },

    synkRank: async function synkRank(member, userDB) {

        if (!userDB) return console.log('userDB not found', userDB)

        let roleIds = ['791285917952245760', '782340543526862909', '782340543526862910', '782340543526862911', '782340543526862912', '782340543526862913', '782340543526862914']

        switch (userDB.rank) {
            case 'copper':
                roleIds.splice(0, 1);
                
                break;
            case 'bronze' :
                roleIds.splice(1, 1);

                break;
            case 'silver':
                roleIds.splice(2, 1);

                break;
            case 'gold' :
                roleIds.splice(3, 1);

                break;
            case 'emerald' :
                roleIds.splice(4, 1);

                break;
            case 'ruby':
                roleIds.splice(5, 1);

                break;
            case 'diamond' :
                roleIds.splice(6, 1);

                break;
            default:
                 return console.log('userDB.rank not found', userDB.rank)
        }

    }
    
}