const { EmbedBuilder, Events } = require('discord.js')
const log = require('../../lib/logRoutes')

// Logs when someone creates an invite
module.exports = (client) => {
    client.on(Events.InviteCreate, (invite) => {
        if (!invite.guild || !log.hasChannels('serverInvites')) return

        const embed = new EmbedBuilder()
            .addFields(
                { name: 'Who:', value: invite.inviter ? `${invite.inviter.tag} (${invite.inviter.id})` : 'unknown' },
                { name: 'Invite code:', value: invite.code },
                { name: 'Where:', value: invite.channel?.name ?? 'unknown' },
            )
            .setTimestamp()

        log.post('serverInvites', { embeds: [embed] }, invite.guild)
    })
}
