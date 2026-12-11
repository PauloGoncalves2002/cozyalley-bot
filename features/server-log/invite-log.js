const { EmbedBuilder, Events } = require('discord.js')
const { channels, logging } = require('../../config')

// Logs when someone creates an invite
module.exports = (client) => {
    client.on(Events.InviteCreate, (invite) => {
        const logChannel = invite.guild?.channels.cache.get(channels.inviteLog)
        if (!logChannel || !logging.channelInvites) return

        const embed = new EmbedBuilder()
            .addFields(
                { name: 'Who:', value: invite.inviter ? `${invite.inviter.tag} (${invite.inviter.id})` : 'unknown' },
                { name: 'Invite code:', value: invite.code },
                { name: 'Where:', value: invite.channel?.name ?? 'unknown' },
            )
            .setTimestamp()

        logChannel.send({ embeds: [embed] }).catch((err) => console.error('invite-log:', err.message))
    })
}
