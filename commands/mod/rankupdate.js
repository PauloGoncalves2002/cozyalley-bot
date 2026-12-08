const { EmbedBuilder, PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const { rankRequirements, prefix } = require('../../config')
const { memberColor, numberWithSpaces, logError } = require('../../lib/utils')
const { syncRank } = require('../../lib/xp')
const { startOfDay, checkRequirements } = require('../../lib/ranks')
const { evaluate, applyRank } = require('../../lib/rankUpdate')
const { fetchAllMembers } = require('../../lib/members')
const names = require('../../lib/names')

// Runs the rank update by hand, for one member or everyone, the same way the daily update does
// (promotions at once, drops one rank a week). With "check" it only shows what would happen.
// It doesn't save XP snapshots, so it never gets in the way of the daily update.

const ID = /^<@!?(\d{17,20})>$|^(\d{17,20})$/
const idFrom = (arg = '') => arg.match(ID)?.slice(1).find(Boolean) ?? null
const name = (rank) => rankRequirements[rank - 1]?.name ?? `rank ${rank}`
const day = (date) => `<t:${Math.floor(date.getTime() / 1000)}:d>`
const MAX_LINES = 40

/** One line saying what happens (or would happen) to the member's rank. */
function describe(result, applied) {
    const { current, target, rank, dropBlockedUntil } = result
    if (rank > current) return `${name(current)} → **${name(rank)}** ${applied ? '⬆️' : '(would go up)'}`
    if (rank < current) {
        const more = target < rank ? ` (XP gives ${name(target)}, one rank a week)` : ''
        return `${name(current)} → **${name(rank)}** ${applied ? '⬇️' : '(would drop)'}${more}`
    }
    if (dropBlockedUntil) return `${name(current)}, XP gives ${name(target)}: can drop from ${day(dropBlockedUntil)}`
    return `${name(current)}, no change`
}

async function oneMember(message, memberId, onlyCheck) {
    const member = await message.guild.members.fetch(memberId).catch(logError(`rankupdate: couldn't fetch member ${memberId}`, { ignoreGone: true }))
    if (!member) return message.reply("That member isn't in the server.")
    if (member.user.bot) return message.reply("You can't do that with bots...")
    const userDb = await User.findOne({ discordId: member.id })
    if (!(userDb?.rank >= 1)) return message.reply(`${member.displayName} hasn't completed the welcome survey yet.`)
    if (userDb.accFrom) return message.reply({ content: `${member.displayName} is a secondary account of ${await names.whoOne(message.client, userDb.accFrom)}, which has the rank.`, allowedMentions: { parse: [] } })

    const today = startOfDay()
    const result = await evaluate(member, userDb, today, new Map())
    if (!onlyCheck) {
        await applyRank(member, userDb, result)
        await syncRank(member, { rank: result.rank }) // also fixes the role if someone changed it by hand
    }

    // Requirements of the rank they'd have and of the next one, so it's clear why
    const shown = [...new Set([result.rank, result.rank + 1])].filter((r) => r >= 2 && r <= rankRequirements.length)
    const fields = shown.map((r) => ({
        name: `${name(r)} needs:`,
        value: checkRequirements(r - 1, result.xp, result.history, today)
            .map((c) => `${c.ok ? '✅' : '❌'} ${c.label}: ${numberWithSpaces(c.have)} / ${numberWithSpaces(c.need)}`)
            .join('\n'),
    }))
    const embed = new EmbedBuilder()
        .setColor(memberColor(member))
        .setTitle(`${member.displayName} - rank ${onlyCheck ? 'check' : 'update'}`)
        .setDescription(describe(result, !onlyCheck))
        .addFields(fields)
        .setFooter({ text: onlyCheck ? 'Nothing was changed' : 'Rank saved' })
    return message.channel.send({ embeds: [embed] })
}

async function everyone(message, onlyCheck) {
    const reply = await message.channel.send(`${onlyCheck ? 'Checking' : 'Updating'} every member's rank...`)
    const members = await fetchAllMembers(message.guild)
    const users = await User.find({ rank: { $gte: 1 }, accFrom: { $in: [null, ''] } }) // main accounts only
    const today = startOfDay()
    const xpCache = new Map()
    const changes = []
    const waiting = []
    let checked = 0
    let failed = 0
    for (const userDb of users) {
        const member = members.get(userDb.discordId)
        if (!member) continue
        try {
            const result = await evaluate(member, userDb, today, xpCache)
            checked++
            if (result.rank !== result.current) {
                if (!onlyCheck) await applyRank(member, userDb, result)
                changes.push(`${member} ${describe(result, !onlyCheck)}`)
            } else if (result.dropBlockedUntil) {
                waiting.push(`${member} ${describe(result, !onlyCheck)}`)
            }
        } catch (err) {
            failed++
            console.error(`rankupdate: ${member.user.tag}:`, err.message)
        }
    }

    const list = (title, lines) =>
        lines.length ? `\n**${title} (${lines.length}):**\n${lines.slice(0, MAX_LINES).join('\n')}${lines.length > MAX_LINES ? '\n...' : ''}` : ''
    const text =
        `${onlyCheck ? 'Checked' : 'Updated'} ${checked} members${failed ? ` (${failed} failed)` : ''}.` +
        (changes.length ? list(onlyCheck ? 'Would change' : 'Changed', changes) : '\nNo rank changes.') +
        list('Waiting for the weekly limit to drop', waiting)
    return reply.edit({ content: text.slice(0, 2000), allowedMentions: { parse: [] } })
}

module.exports = {
    description: "Updates ranks now (one member or everyone), or with \"check\" shows what would change",
    usage: '<@member | all> [check]',
    aliases: ['rankcheck', 'updaterank'],
    slash: {
        options: [
            { type: 'string', name: 'who', description: '@member, ID or "all"', required: true },
            { type: 'string', name: 'mode', description: '"check" only shows what would change', choices: ['check'] },
        ],
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const onlyCheck = args.some((a) => a.toLowerCase() === 'check') || /^rankcheck$/i.test(message.content.split(/\s+/)[0].slice(prefix.length))
        const who = args.find((a) => a.toLowerCase() !== 'check')
        if (who?.toLowerCase() === 'all') return everyone(message, onlyCheck)
        const memberId = idFrom(who)
        if (!memberId) return message.reply(`Usage: \`${prefix}rankupdate <@member | all> [check]\` (\`${prefix}rankcheck\` = with check)`)
        return oneMember(message, memberId, onlyCheck)
    },
}
