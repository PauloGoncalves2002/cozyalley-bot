const { PermissionFlagsBits } = require('discord.js')
const { removeMember } = require('../../lib/moderation')

module.exports = {
    description: 'Kicks a user',
    usage: '<@user> <reason>',
    slash: { options: [{ type: 'user', name: 'user', description: 'Who to kick', required: true }, { type: 'string', name: 'reason', description: 'Why', required: true }] },
    texts: {
        noUser: 'Please mention the user to be kicked.',
        noReason: 'Please give the reason for the kick.',
        notFound: "I can't find that user, sorry.",
        self: "You can't kick yourself... lmao",
        cant: "I can't do that, sorry.",
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args, t }) => removeMember({ message, args, action: 'kick', t }),
}
