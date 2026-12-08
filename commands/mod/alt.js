const { PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const xpStore = require('../../lib/xpStore')
const { prefix } = require('../../config')
const names = require('../../lib/names')

// Links a secondary account to a member's main account: all of the secondary account's XP
// counts for the main one (OtherAccountsXp), and it doesn't count for call group bonuses.

const ID = /^<@!?(\d{17,20})>$|^(\d{17,20})$/
const idFrom = (arg = '') => arg.match(ID)?.slice(1).find(Boolean) ?? null
const tag = (message, id) => message.guild.members.cache.get(id)?.user.tag ?? id // for the console logs
// in replies: a mention for members, the name for people who left (lib/names.js); never pings
const show = (message, id) => names.whoOne(message.client, id)
const reply = (message, content) => message.reply({ content, allowedMentions: { parse: [] } })

module.exports = {
    description: 'Links a secondary account to a main account, or unlinks it',
    usage: '<@secondary> <@main | remove>',
    aliases: ['altaccount', 'secondary'],
    slash: {
        options: [
            { type: 'user', name: 'secondary', description: 'The secondary account (empty: list them all)' },
            { type: 'string', name: 'main', description: 'The main account (@mention or ID), or "remove"' },
        ],
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const altId = idFrom(args[0])
        if (!altId) {
            const alts = await User.find({ accFrom: { $nin: [null, ''] } }, { discordId: 1, accFrom: 1 }).lean()
            const shown = await names.who(message.client, alts.flatMap((a) => [a.discordId, a.accFrom]))
            const list = alts.map((a) => `${shown.get(a.discordId)} → ${shown.get(a.accFrom) ?? a.accFrom}`).join('\n') || 'none'
            return message.reply({
                content: `Usage: \`${prefix}alt <@secondary> <@main | remove>\`\n**Secondary accounts:**\n${list}`.slice(0, 2000),
                allowedMentions: { parse: [] },
            })
        }

        if (args[1]?.toLowerCase() === 'remove') {
            const { modifiedCount } = await User.updateOne({ discordId: altId, accFrom: { $nin: [null, ''] } }, { $unset: { accFrom: 1 } })
            xpStore.invalidate()
            if (!modifiedCount) return reply(message, `${await show(message, altId)} isn't linked to any account.`)
            console.log(`Alt: ${message.author.tag} unlinked ${tag(message, altId)}`)
            return reply(message, `${await show(message, altId)} is no longer a secondary account.`)
        }

        const mainId = idFrom(args[1])
        if (!mainId) return message.reply(`Please mention the main account, or write \`remove\`.`)
        if (mainId === altId) return message.reply("An account can't be its own secondary account.")

        // Only one level: a main account can't be a secondary account, and the other way round
        const [main, altsOfAlt] = await Promise.all([User.findOne({ discordId: mainId }).lean(), User.exists({ accFrom: altId })])
        if (main?.accFrom) return reply(message, `${await show(message, mainId)} is itself a secondary account of ${await show(message, main.accFrom)}.`)
        if (altsOfAlt) return reply(message, `${await show(message, altId)} has secondary accounts of its own, so it can't be one.`)

        await User.updateOne({ discordId: altId }, { $set: { accFrom: mainId } }, { upsert: true })
        xpStore.invalidate()
        console.log(`Alt: ${message.author.tag} linked ${tag(message, altId)} as a secondary account of ${tag(message, mainId)}`)
        return reply(message, `${await show(message, altId)} is now a secondary account of ${await show(message, mainId)}: its XP counts for the main account.`)
    },
}
