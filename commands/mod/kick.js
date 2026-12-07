const { PermissionFlagsBits } = require('discord.js')
const { removeMember } = require('../../lib/moderation')

module.exports = {
    description: 'Kicks a user',
    usage: '<@user> <reason>',
    slash: { options: [{ type: 'user', name: 'user', description: 'Who to kick', required: true }, { type: 'string', name: 'reason', description: 'Why', required: true }] },
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args }) => removeMember({ message, args, action: 'kick' }),
}
