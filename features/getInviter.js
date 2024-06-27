module.exports = (client) => {

  const invites = {}

  const getInviteCounts = async (guild) => {
    return await new Promise((resolve) => {
      guild.fetchInvites().then((invites) => {
        const inviteCounter = {}

        invites.forEach((invite) => {
          const { uses, inviter } = invite

          //idk what this was doing but it stoped working

          //if (inviter) {
          //  const { username, discriminator } = inviter
          //  const name = `${username}#${discriminator}`
          //} else {
          //  const username = "error"
          //  const discriminator = "error"
          //}
          

          inviteCounter[inviter.id] = (inviteCounter[inviter.id] || 0) + uses
        })

        resolve(inviteCounter)
      })
    })
  }

  client.guilds.cache.forEach(async (guild) => {
    invites[guild.id] = await getInviteCounts(guild)
  })

  module.exports = {
      getInviter: async function getInviter(member){
          const { guild, id } = member
          const invitesBefore = invites[guild.id]
          const invitesAfter = await getInviteCounts(guild)     
          for (const inviter in invitesAfter) {
              if (invitesBefore[inviter] === invitesAfter[inviter] - 1) {
                  invites[guild.id] = invitesAfter
                  return inviter
              }
          }
      }
  }
}
