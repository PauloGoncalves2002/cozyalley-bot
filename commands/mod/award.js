const { PermissionFlagsBits } = require('discord.js')
const Award = require('../../models/award-schema')
const { channels } = require('../../config')
const { giveXpRecord } = require('../../lib/moderation')

module.exports = {
    description: 'Awards XP to a user',
    usage: '<@user> <xp> <reason>',
    slash: {
        options: [
            { type: 'user', name: 'user', description: 'Who to award', required: true },
            { type: 'integer', name: 'xp', description: 'How much XP', required: true, min: 1 },
            { type: 'string', name: 'reason', description: 'Why', required: true },
        ],
    },
    texts: {
        noUser: 'Please mention the user to be awarded.',
        noXp: 'Please specify the amount of XP (a positive number).',
        noReason: 'Please specify the reason.',
        notFound: "I can't find that user, sorry.",
        self: "You can't do that to yourself... lmao",
        announceTitle: 'A user has been awarded',
        announceBy: 'Awarded by {mod}',
        announceXp: 'XP amount:',
        announceReason: 'Reason:',
        done: 'Awarded successfully!',
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args, t }) =>
        giveXpRecord({ message, args, Model: Award, byField: 'awardedBy', verb: 'awarded', color: '#00f5f5', publicChannelId: channels.goodNews, t }),
}
