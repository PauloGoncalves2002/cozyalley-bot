module.exports = {
    category: 'Dev',
    description: 'Simulates a left on the server',
    aliases: ['simleft'],
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args, text, client}) => {
        client.emit('guildMemberRemove', message.member)
        message.channel.send('Left successfully simulated!')
    },
}