module.exports = {
    sleep: function sleep(ms) {
        return new Promise(
            resolve => setTimeout(resolve, ms)
        );
    },
    getInviter: async function getInviter(client, member) {
        const invites = {} // { guildId: { memberId: count } }
  
        const getInviteCounts = async (guild) => {
          return await new Promise((resolve) => {
            guild.fetchInvites().then((invites) => {
              const inviteCounter = {} // { memberId: count }
      
              invites.forEach((invite) => {
                const { uses, inviter } = invite
                const { username, discriminator } = inviter
      
                const name = `${username}#${discriminator}`
      
                inviteCounter[name] = (inviteCounter[name] || 0) + uses
              })
      
              resolve(inviteCounter)
            })
          })
        }
      
        client.guilds.cache.forEach(async (guild) => {
          invites[guild.id] = await getInviteCounts(guild)
        })

        const { guild, id } = member
      
        const invitesBefore = invites[guild.id]
        const invitesAfter = await getInviteCounts(guild)
      
        for (const inviter in invitesAfter) {
          if (invitesBefore[inviter] === invitesAfter[inviter] - 1) {
            const count = invitesAfter[inviter]
      
            invites[guild.id] = invitesAfter
            return inviter
          }
        }
        
    }
}