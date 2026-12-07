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
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args }) =>
        giveXpRecord({ message, args, Model: Warn, byField: 'warnedBy', verb: 'warned', color: '#ff9900', publicChannelId: channels.badNews }),
}
