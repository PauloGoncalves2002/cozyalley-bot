const { Message } = require("discord.js");

module.exports = {
    requiredPermissions: ['ADMINISTRATOR'],
    callback: (message, args, text, client) => {
        client.emit('guildMemberRemove', message.member)
    },
}