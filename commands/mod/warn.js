const { PermissionFlagsBits } = require('discord.js')
const Warn = require('../../models/warn-schema')
const { channels } = require('../../config')
const { giveXpRecord } = require('../../lib/moderation')

module.exports = {
    description: 'Warns a user and takes XP',
    usage: '<@user> <xp> <reason>',
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args }) =>
        giveXpRecord({ message, args, Model: Warn, byField: 'warnedBy', verb: 'warned', color: '#ff9900', publicChannelId: channels.badNews }),
}
