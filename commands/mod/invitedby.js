const { PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const xpStore = require('../../lib/xpStore')
const { prefix } = require('../../config')
const { SERVER_OWNER_ID } = require('../../lib/xpRules')
const names = require('../../lib/names')

// Sets or clears who invited a member (users.invitedById), for when the invite tracking got it
// wrong or couldn't tell. The inviter gets AffiliateXp for the member (see lib/xp.js).

const ID = /^<@!?(\d{17,20})>$|^(\d{17,20})$/
const idFrom = (arg = '') => arg.match(ID)?.slice(1).find(Boolean) ?? null
const tag = (message, id) => message.guild.members.cache.get(id)?.user.tag ?? id // for the console logs
// in replies: a mention for members, the name for people who left (lib/names.js)
const show = (message, id) => names.whoOne(message.client, id)
const isId = (value) => /^\d{17,20}$/.test(value ?? '')
const MAX_CHAIN = 100

/** True when `memberId` is somewhere up the invite chain of `inviterId` (setting it would make a loop). */
async function wouldLoop(memberId, inviterId) {
    let current = inviterId
    for (let i = 0; i < MAX_CHAIN && current; i++) {
        if (current === memberId) return true
        current = (await User.findOne({ discordId: current }, { invitedById: 1 }).lean())?.invitedById
        if (!isId(current)) return false
    }
    return false
}

module.exports = {
    wouldLoop, // exported for tests
    description: 'Shows, sets or clears who invited a member',
    usage: '<@member> [@inviter | remove]',
    aliases: ['setinviter', 'inviter'],
    slash: {
        options: [
            { type: 'user', name: 'member', description: 'The member who was invited (empty: usage)' },
            { type: 'string', name: 'inviter', description: 'Who invited them (@mention or ID), or "remove"' },
        ],
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const memberId = idFrom(args[0])
        if (!memberId) {
            const unknown = await User.countDocuments({ invitedById: 'error' })
            return message.reply(
                `Usage: \`${prefix}invitedby <@member> [@inviter | remove]\`` +
                    (unknown ? `\n\`${unknown}\` members have an unknown inviter from an old version of the bot (\`invitedById: "error"\`).` : ''),
            )
        }

        if (!args[1]) {
            const [userDb, invited] = await Promise.all([
                User.findOne({ discordId: memberId }, { invitedById: 1 }).lean(),
                User.find({ invitedById: memberId }, { discordId: 1 }).lean(),
            ])
            const { inviter, invited: counted } = await xpStore.getInvites(memberId)
            const shown = await names.who(message.client, [memberId, SERVER_OWNER_ID, userDb?.invitedById, inviter, ...invited.map((u) => u.discordId)])
            const owner = memberId === SERVER_OWNER_ID ? 'nobody' : `nobody recorded (counts as ${shown.get(SERVER_OWNER_ID)})`
            const by = isId(userDb?.invitedById) ? shown.get(userDb.invitedById) : owner
            const xpNote = inviter && inviter !== userDb?.invitedById && isId(userDb?.invitedById) ? `\nFor XP, their accounts count as invited by ${shown.get(inviter)}.` : ''
            const list = invited.map((u) => shown.get(u.discordId) ?? `<@${u.discordId}>`).join(', ') || 'nobody'
            const content = `${shown.get(memberId)} was invited by ${by}.${xpNote}\nInvited (recorded): ${list}\nCount for XP: ${counted.length}`
            return message.reply({ content: content.slice(0, 2000), allowedMentions: { parse: [] } })
        }

        if (args[1].toLowerCase() === 'remove') {
            const { modifiedCount } = await User.updateOne({ discordId: memberId, invitedById: { $nin: [null, ''] } }, { $unset: { invitedById: 1 } })
            xpStore.invalidate()
            if (!modifiedCount) return message.reply({ content: `${await show(message, memberId)} has no inviter saved.`, allowedMentions: { parse: [] } })
            console.log(`Invites: ${message.author.tag} cleared who invited ${tag(message, memberId)}`)
            return message.reply({ content: `${await show(message, memberId)} no longer has an inviter.`, allowedMentions: { parse: [] } })
        }

        const inviterId = idFrom(args[1])
        if (!inviterId) return message.reply('Please mention who invited them, or write `remove`.')
        if (inviterId === memberId) return message.reply("A member can't have invited themselves.")
        if (await wouldLoop(memberId, inviterId)) {
            return message.reply({ content: `${await show(message, inviterId)} was (directly or through others) invited by ${await show(message, memberId)}, so that would make a loop.`, allowedMentions: { parse: [] } })
        }

        const before = (await User.findOne({ discordId: memberId }, { invitedById: 1 }).lean())?.invitedById
        await User.updateOne({ discordId: memberId }, { $set: { invitedById: inviterId } }, { upsert: true })
        xpStore.invalidate()
        const was = isId(before) ? ` (was ${tag(message, before)})` : ''
        console.log(`Invites: ${message.author.tag} set ${tag(message, inviterId)} as the inviter of ${tag(message, memberId)}${was}`)
        const wasShown = isId(before) ? ` (was ${await show(message, before)})` : ''
        return message.reply({ content: `${await show(message, memberId)} was invited by ${await show(message, inviterId)}${wasShown}.`, allowedMentions: { parse: [] } })
    },
}
