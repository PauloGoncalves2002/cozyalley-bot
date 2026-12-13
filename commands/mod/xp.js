const { EmbedBuilder, PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const Award = require('../../models/award-schema')
const Warn = require('../../models/warn-schema')
const { getMember, numberWithSpaces: n, memberColor } = require('../../lib/utils')
const { getXp } = require('../../lib/xp')
const xpStore = require('../../lib/xpStore')
const { SERVER_OWNER_ID } = require('../../lib/xpRules')
const names = require('../../lib/names')

const date = (d) => (d ? `<t:${Math.floor(new Date(d).getTime() / 1000)}:d>` : '?')
const records = (list, sign) =>
    list.map((r) => `${sign}${n(r.xp)} ${date(r.timestamp)} - ${(r.reason ?? '').slice(0, 80)}`).join('\n').slice(0, 1024) || 'none'
// people who left show by name: their mention would read "@unknown-user" (lib/names.js)
const list = (ids, shown) => ids.map((id) => shown.get(id) ?? `<@${id}>`).join(', ').slice(0, 1024) || 'none'

module.exports = {
    description: "Shows a user's XP in detail (awards, warns, invites and secondary accounts)",
    usage: '[user]',
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose XP to show (you, if empty)' }] },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const member = getMember(message, args.join(' '))
        if (!member) return message.reply({ content: `Couldn't find a member called "${args.join(' ')}" in the server.`, allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply("You can't do that with bots...")

        const [userDb, xp, awards, warns, invites, inDb, alts] = await Promise.all([
            User.findOne({ discordId: member.id }).lean(),
            getXp(member.id),
            Award.find({ discordId: member.id }).sort({ timestamp: -1 }).limit(10).lean(),
            Warn.find({ discordId: member.id }).sort({ timestamp: -1 }).limit(10).lean(),
            xpStore.getInvites(member.id),
            User.countDocuments({ invitedById: member.id }),
            User.find({ accFrom: member.id }, { discordId: 1 }).lean(),
        ])

        const shown = await names.who(message.client, [invites.inviter, userDb?.accFrom, ...invites.invited, ...alts.map((u) => u.discordId)])
        const recorded = invites.inviter === SERVER_OWNER_ID && userDb?.invitedById !== SERVER_OWNER_ID ? ' (none recorded)' : ''
        const embed = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(`${member.displayName} - XP`)
            .setThumbnail(member.user.displayAvatarURL())
            .setDescription(userDb ? null : "⚠️ Not in the database (hasn't started the welcome survey).")
            .addFields(
                { name: 'Total:', value: n(xp.totalXp), inline: true },
                { name: 'Chat:', value: n(xp.chatXp), inline: true },
                { name: 'Call:', value: n(xp.callXp), inline: true },
                { name: 'Daily:', value: n(xp.dailyXp), inline: true },
                { name: 'Games:', value: xp.gamesXp < 0 ? `-${n(-xp.gamesXp)}` : n(xp.gamesXp), inline: true },
                { name: 'Awards:', value: n(xp.awardsXp), inline: true },
                { name: 'Warns:', value: xp.warnsXp ? `-${n(xp.warnsXp)}` : '0', inline: true },
                { name: 'Affiliate:', value: n(xp.affiliateXp), inline: true },
                { name: 'From other accounts:', value: n(xp.otherAccsXp), inline: true },
                { name: 'Rank:', value: String(userDb?.rank ?? '-'), inline: true },
                { name: 'Invited by:', value: invites.inviter ? `${shown.get(invites.inviter)}${recorded}` : '-', inline: true },
                { name: 'Secondary account of:', value: userDb?.accFrom ? shown.get(userDb.accFrom) ?? `<@${userDb.accFrom}>` : '-', inline: true },
                { name: `Invited (${invites.invited.length} count, ${inDb} recorded):`, value: list(invites.invited, shown) },
                { name: `Secondary accounts (${alts.length}):`, value: list(alts.map((u) => u.discordId), shown) },
                { name: 'Last awards:', value: records(awards, '+') },
                { name: 'Last warns:', value: records(warns, '-') },
            )
        return message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } })
    },
}
