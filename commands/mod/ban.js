const { PermissionFlagsBits } = require('discord.js')
const { removeMember } = require('../../lib/moderation')

module.exports = {
    description: 'Bans a user',
    usage: '<@user> <reason>',
    slash: { options: [{ type: 'user', name: 'user', description: 'Who to ban', required: true }, { type: 'string', name: 'reason', description: 'Why', required: true }] },
    texts: {
        noUser: 'Please mention the user to be banned.',
        noReason: 'Please give the reason for the ban.',
        notFound: "I can't find that user, sorry.",
        self: "You can't ban yourself... lmao",
        cant: "I can't do that, sorry.",
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args, t }) => removeMember({ message, args, action: 'ban', t }),
}
