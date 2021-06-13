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
    
    getMember: function(message, toFind = '') {
        toFind = toFind.toLowerCase();

        let target = message.guild.members.cache.get(toFind);

        if (!target && message.mentions.members)
            target = message.mentions.members.first();

        if (!target && toFind) {
            target = message.guild.members.find(member => {
                return member.displayName.toLowerCase().includes(toFind) ||
                    member.user.tag.toLowerCase().includes(toFind)
            });
        }

        if (!target)
            target = message.member;

        return target;
    },

    getAge: function (value)  {
        value = Date.parse(value);
      
        if (!value) {
          console.error("Birthdate is empty.");
          return undefined;
        }
      
        var today = new Date();
        var birthDate = new Date(value);
      
        if (!birthDate) {
          console.error("Wrong format of selected birthdate.");
          return undefined;
        }
      
        var age = today.getFullYear() - birthDate.getFullYear();
        var m = today.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
          age = age - 1;
        }
      
        if (age < 0) {
          console.error("Age by birthdate is less than 0");
          return 0;
        }
      
        return age;
    },

    numberWithSpaces: function(x) {
        return x.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    },
    
    msToTime: function (ms) {
        if (typeof ms !== 'number' || Number.isNaN(ms)) {
            throw new TypeError('Expected a number')
          }
          var sign = ms < 0 ? '-' : ''
          var abs = Math.abs(ms)
          var h = Math.floor(abs / 3600000)
          var m = ('0' + Math.floor(abs / 60000) % 60).slice(-2)
          var s = ('0' + Math.floor(abs / 1000) % 60).slice(-2)
          return sign + h + ':' + m + ':' + s
    },

    getXp: async function(userID, userSchema, userXpSchema, awardSchema, warnSchema) {

        function toN(n) {
            if (n == undefined) n = 0
            return n
        }

        async function getXpPerUser(userID) {

            //get userDB
            let userDb = await userSchema.findOne({
                discordId: userID
            })
        
            //get userXp
            let userXpDB = await userXpSchema.findOne({
                discordId: userID
            })

            //get userAwards
            let awards = await awardSchema.find({
                discordId: userID
            })

            let awardsXp = 0

            if (awards) {
                awards.forEach(award => {
            
                    awardsXp = awardsXp + award.xp
    
                });
            }

            //get userWarns
            let warns = await warnSchema.find({
                discordId: userID
            })

            let warnsXp = 0

            if (warns) {
                warns.forEach(warn => {
            
                    warnsXp = warnsXp + warn.xp
    
                });
            }
            
            //get chatXp
            let chatXp = 0
            if (userXpDB) {
                chatXp = toN(userXpDB.mainChatXp) + toN(userXpDB.botChatXp) + toN(userXpDB.findAGroupXp) + toN(userXpDB.callChatXp) + toN(userXpDB.othersXp) + toN(userXpDB.funnyXp) + toN(userXpDB.musicXp) + toN(userXpDB.gamesXp) + toN(userXpDB.techXp) + toN(userXpDB.promotionXp) + toN(userXpDB.animeXp) + toN(userXpDB.moviesXp) + toN(userXpDB.sportsXp) + toN(userXpDB.politicsXp) + toN(userXpDB.interestingXp) + toN(userXpDB.moneyXp) + toN(userXpDB.carsXp)
            }
            
            //get callXp
            let callXp = 0
            if (userXpDB) {
                callXp = toN(userXpDB.callXp)
            }

            //get affiliateXp
            var affiliateXp = 0

            let invitedUsers = await userSchema.find({
                invitedById: userID
            })

            for (var user of invitedUsers) {

                let userXp = await getXpPerUser(user.discordId)
                affiliateXp = await affiliateXp + 1000 + userXp.totalXp*0.1
            
            }

            //get otheraccsxp
            var otherAccsXp = 0

            let otherAccs = await userSchema.find({
                accFrom: userID
            })

            for (var user of otherAccs) {

                let userXp = await getXpPerUser(user.discordId)
                otherAccsXp = await otherAccsXp + userXp.totalXp
            
            }

            //get dailyXp
            let dailyXp = 0
            if (userXpDB) {
                if(userXpDB.dailyXp != undefined) dailyXp = userXpDB.dailyXp
            }

            //get totalXp
            let totalXp = chatXp + callXp + awardsXp - warnsXp + affiliateXp + dailyXp + otherAccsXp
            
            return {
                totalXp: totalXp,
                chatXp: chatXp,
                callXp: callXp,
                awardsXp: awardsXp,
                warnsXp: warnsXp,
                affiliateXp: affiliateXp,
                dailyXp: dailyXp,
                otherAccsXp: otherAccsXp
            }

        }

        return getXpPerUser(userID)

    },
}