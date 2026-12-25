const { PermissionFlagsBits } = require('discord.js')
const Warn = require('../../models/warn-schema')
const { channels } = require('../../config')
const { giveXpRecord } = require('../../lib/moderation')

module.exports = {
    description: 'Warns a user and takes XP',
    usage: '<@user> <xp> <reason>',
    slash: {
        options: [
            { type: 'user', name: 'user', description: 'Who to warn', required: true },
            { type: 'integer', name: 'xp', description: 'How much XP to take', required: true, min: 1 },
            { type: 'string', name: 'reason', description: 'Why', required: true },
        ],
    },
    texts: {
        noUser: 'Please mention the user to be warned.',
        noXp: 'Please specify the amount of XP (a positive number).',
        noReason: 'Please specify the reason.',
        notFound: "I can't find that user, sorry.",
        self: "You can't do that to yourself... lmao",
        announceTitle: 'A user has been warned',
        announceBy: 'Warned by {mod}',
        announceXp: 'XP amount:',
        announceReason: 'Reason:',
        done: 'Warned successfully!',
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args, t }) =>
        giveXpRecord({ message, args, Model: Warn, byField: 'warnedBy', verb: 'warned', color: '#ff9900', publicChannelId: channels.badNews, t }),
}
