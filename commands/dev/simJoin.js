module.exports = {
    category: 'Dev',
    description: 'Simulates a join on the server',
    aliases: ['simjoin'],
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args, text, client}) => {
        client.emit('guildMemberAdd', message.member)
        message.channel.send('Join successfully simulated!')
    },
}