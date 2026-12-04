const { PermissionFlagsBits, Events } = require('discord.js')

module.exports = {
    description: 'Simulates a leave on the server',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ client, message }) => {
        client.emit(Events.GuildMemberRemove, message.member)
        return message.channel.send('Leave successfully simulated!')
    },
}
