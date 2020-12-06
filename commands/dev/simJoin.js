const { getUserFromMention } = require("../../functions.js");

module.exports = {
    requiredPermissions: ['ADMINISTRATOR'],
    callback: (message, args, text, client) => {
        if (!args[0]) {
            client.emit('guildMemberAdd', message.member)
        } else {
            console.log(args[0])
            client.emit('guildMemberAdd', getUserFromMention(args[0], client))
        }
        message.chanel.send('Join successfully simulated!')
    },
}