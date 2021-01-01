const userSchema = require('../../models/user-schema.js')
const { sleep } = require('../../functions.js')

module.exports = (client) => {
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
  
    client.on('guildMemberAdd', async (member) => {
      const { guild, id } = member
  
      const invitesBefore = invites[guild.id]
      const invitesAfter = await getInviteCounts(guild)
  
      console.log('BEFORE:', invitesBefore)
      console.log('AFTER:', invitesAfter)
  
      for (const inviter in invitesAfter) {
        if (invitesBefore[inviter] === invitesAfter[inviter] - 1) {
          const channelId = '782340550141280314'
          const channel = guild.channels.cache.get(channelId)
          const count = invitesAfter[inviter]
          channel.send(
            `${member.user.tag} (${id}) was invited by ${inviter} (${count} invites)`
          )

          await sleep(3000)
          const errChannel = member.guild.channels.cache.get('782340550342344705')
  
          let userDB = await userSchema.findOne({
            discordId: member.user.id
            })
        
            if (!userDB) return errChannel.send(`invite.log [${Date()}] line 55 => userDB not found`)
    
            await userSchema.updateOne(
              {
                discordId: member.user.id,
              },
              {
                invitedById: inviter,
              }
            )

          invites[guild.id] = invitesAfter
          return
        }
      }
    })
  }