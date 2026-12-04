const { PermissionFlagsBits } = require('discord.js')
const Award = require('../../models/award-schema')
const { channels } = require('../../config')
const { giveXpRecord } = require('../../lib/moderation')

module.exports = {
    description: 'Awards XP to a user',
    usage: '<@user> <xp> <reason>',
    permissions: [PermissionFlagsBits.Administrator],
    run: ({ message, args }) =>
        giveXpRecord({ message, args, Model: Award, byField: 'awardedBy', verb: 'awarded', color: '#00f5f5', publicChannelId: channels.goodNews }),
}
