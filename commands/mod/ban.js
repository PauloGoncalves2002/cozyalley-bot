const { PermissionFlagsBits } = require('discord.js')
const { removeMember } = require('../../lib/moderation')

module.exports = {
    description: 'Bans a user',
    usage: '<@user> <reason>',
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args }) => removeMember({ message, args, action: 'ban' }),
}
