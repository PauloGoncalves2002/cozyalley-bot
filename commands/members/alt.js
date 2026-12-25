const { PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const { prefix } = require('../../config')
const names = require('../../lib/names')
const { setMain } = require('../../lib/links')
const log = require('../../lib/logRoutes')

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
            const result = await setMain(altId, null)
            if (!result.ok) return reply(message, `${await show(message, altId)} isn't linked to any account.`)
            log('modEdits', `Alt: ${message.author.tag} unlinked ${tag(message, altId)}`)
            return reply(message, `${await show(message, altId)} is no longer a secondary account.`)
        }

        const mainId = idFrom(args[1])
        if (!mainId) return message.reply(`Please mention the main account, or write \`remove\`.`)
        const result = await setMain(altId, mainId)
        if (result.error === 'self') return message.reply("An account can't be its own secondary account.")
        if (result.error === 'mainIsAlt') return reply(message, `${await show(message, mainId)} is itself a secondary account of ${await show(message, result.other)}.`)
        if (result.error === 'altHasAlts') return reply(message, `${await show(message, altId)} has secondary accounts of its own, so it can't be one.`)
        log('modEdits', `Alt: ${message.author.tag} linked ${tag(message, altId)} as a secondary account of ${tag(message, mainId)}`)
        return reply(message, `${await show(message, altId)} is now a secondary account of ${await show(message, mainId)}: its XP counts for the main account.`)
    },
}
