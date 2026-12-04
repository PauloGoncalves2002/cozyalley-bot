const { PermissionFlagsBits, Events } = require('discord.js')

module.exports = {
    description: 'Simulates a join on the server',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ client, message }) => {
        client.emit(Events.GuildMemberAdd, message.member)
        return message.channel.send('Join successfully simulated!')
    },
}
