const User = require('../models/user-schema')
const config = require('../config')
const { sendDm } = require('./memberDms')
const { worthDm } = require('./recap')

// The yearly recap DM: on 1 January (from config.recap.dmHour, server time), a short summary of
// the year that just ended and the link to the panel's Recap page. Only to members of rank
// config.recap.dmMinRank and up, unless they turned it on themselves (/recap dm:on, users.recapDm
// true); never to those who turned it off (false). Late DMs (bot offline) go out until the 7th.

const LAST_DAY = 7

const fmt = (n, lang) => Math.round(n).toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-US')
const hours = (ms) => Math.round(ms / 3_600_000)

/**
 * The DM's text. `partner`: the name of who they were in calls with the most, or null. `plex`:
 * their Plex year (lib/plexRecap.js), or null.
 */
function recapMessage(recap, { lang = 'en', url = null, partner = null, plex = null } = {}) {
    const y = recap.year
    const show = plex?.shows?.[0]?.title
    if (lang === 'pt') {
        return [
            `🎁 **O teu ${y} na CozyAlley chegou!**`,
            '',
            `💬 ${fmt(recap.messages, lang)} mensagens · 🎧 ${fmt(hours(recap.callMs), lang)} h em call · 📅 ${recap.activeDays} dias ativos`,
            partner && `🤝 A tua dupla do ano: **${partner}**`,
            plex && `🍿 ${fmt(hours(plex.ms), lang)} h no Plex${show ? ` · série do ano: **${show}**` : ''}`,
            '',
            url ? `Vê tudo (com a introdução e a imagem para partilhar) aqui: ${url}` : `Vê tudo com \`/recap\`.`,
            `-# Não queres esta DM nos próximos anos? \`/recap dm:off\``,
        ]
            .filter((line) => line !== null && line !== false)
            .join('\n')
    }
    return [
        `🎁 **Your ${y} at CozyAlley is here!**`,
        '',
        `💬 ${fmt(recap.messages, lang)} messages · 🎧 ${fmt(hours(recap.callMs), lang)} h in calls · 📅 ${recap.activeDays} active days`,
        partner && `🤝 Your call buddy of the year: **${partner}**`,
        plex && `🍿 ${fmt(hours(plex.ms), lang)} h on Plex${show ? ` · series of the year: **${show}**` : ''}`,
        '',
        url ? `See it all (with the intro and an image to share) here: ${url}` : 'See it all with `/recap`.',
        `-# Don't want this DM in the next years? \`/recap dm:off\``,
    ]
        .filter((line) => line !== null && line !== false)
        .join('\n')
}

/** The member's Plex year for the DM, or null (not linked, hidden, Plex down: the DM goes without it). */
async function plexOf(discordId, year) {
    try {
        const plexStore = require('./plexStore')
        const link = await plexStore.linkOf(discordId)
        const plex = link ? await plexStore.recapOf(link._id, year) : null
        return plex && !plex.unavailable ? plex : null
    } catch {
        return null
    }
}

/** Whether the member gets the DM: their own choice, else their rank. */
function wantsDm(userDb, minRank = config.recap.dmMinRank) {
    if (userDb.recapDm === true) return true
    if (userDb.recapDm === false) return false
    return (userDb.rank ?? 0) >= minRank
}

/**
 * Sends the recap DMs of the year that just ended, when it's time. `store` is lib/recapStore.js.
 * `recapDmYear` is set before sending, in one operation that only succeeds once, so two runs can't
 * send it twice; a failure other than closed DMs clears it so the next run tries again.
 */
async function sendRecapDms(guild, store, { now = new Date(), Users = User } = {}) {
    const count = { sent: 0, closed: 0, failed: 0 }
    const { recap: settings } = config
    if (!settings.enabled || !settings.dm) return count
    const t = store.serverNow(now)
    if (t.month !== 1 || t.day > LAST_DAY || (t.day === 1 && t.hour < settings.dmHour)) return count
    const year = t.year - 1

    const candidates = await Users.find(
        { rank: { $gte: 1 }, accFrom: { $in: [null, ''] }, recapDmYear: { $ne: year }, recapDm: { $ne: false } },
        { discordId: 1, rank: 1, recapDm: 1, primaryLanguage: 1 },
    ).lean()
    const wanted = candidates.filter((u) => wantsDm(u))
    if (!wanted.length) return count
    const recaps = await store.year(year)

    for (const userDb of wanted) {
        const recap = recaps.get(userDb.discordId)
        if (!worthDm(recap, settings)) continue
        const member = await guild.members.fetch(userDb.discordId).catch(() => null)
        if (!member || member.user.bot) continue

        const claimed = await Users.updateOne({ discordId: userDb.discordId, recapDmYear: { $ne: year } }, { $set: { recapDmYear: year } })
        if (!claimed.modifiedCount) continue

        const partnerId = recap.partners[0]?.id
        const partner = partnerId ? (await guild.members.fetch(partnerId).catch(() => null))?.displayName ?? null : null
        const lang = userDb.primaryLanguage === 'pt' ? 'pt' : 'en'
        const plex = await plexOf(userDb.discordId, year)
        try {
            if (await sendDm(member.user, recapMessage(recap, { lang, url: store.panelUrl(year), partner, plex }), { guild, kind: 'recap' })) {
                count.sent++ // each DM is logged by lib/dmLog.js
            } else count.closed++
        } catch (err) {
            count.failed++
            console.error(`DM: couldn't send the ${year} recap to ${member.user.tag}, trying again later:`, err)
            await Users.updateOne({ discordId: userDb.discordId, recapDmYear: year }, { $unset: { recapDmYear: 1 } })
        }
    }
    return count
}

module.exports = { recapMessage, wantsDm, sendRecapDms }
