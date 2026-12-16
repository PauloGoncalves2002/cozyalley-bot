const User = require('../models/user-schema')
const config = require('../config')
const rules = require('./xpRules')
const { DAY, recentXp, checkRequirements, targetRank, nextRank } = require('./ranks')
const { trySendDm } = require('./memberDms')

// Warns a member by DM when, at their current pace, they will drop a rank in the next few days,
// so they can stay active and keep it (and their rank streak). Runs in the daily rank update
// (features/xp/ranks.js) after the member's rank is applied. Settings: config.rankWarning, editable
// in the web panel (Configurações → XP).

const lang = (userDb) => (userDb?.primaryLanguage === 'pt' ? 'pt' : 'en')
const unix = (date) => Math.floor(new Date(date).getTime() / 1000)
const fmt = (n) => Math.round(n).toLocaleString('pt-PT')

/** XP a day the member gained, on average, over the last `days` days (0 without history). */
function pace(history, totalXp, days, today) {
    const { gained, coverage } = recentXp(history, totalXp, days, today)
    return coverage > 0 ? Math.max(gained, 0) / (days * coverage) : 0
}

/**
 * Whether the member will drop a rank at the update `settings.daysAhead` days from `today` if they
 * keep gaining XP at the pace of the last `settings.paceDays` days. `history` must include today's
 * snapshot. Returns null when they keep their rank, or { from, to, at, missing } where `missing` are
 * the requirements of their rank they would fail, with how much XP they still need by then.
 */
function dropRisk({ rank, changedAt, xp, history, today, settings = config.rankWarning }) {
    if (!(rank >= settings.fromRank) || rank > config.rankRequirements.length) return null
    const at = new Date(today.getTime() + settings.daysAhead * DAY)
    const expected = pace(history, xp.totalXp, settings.paceDays, today) * settings.daysAhead
    const projected = { ...xp, totalXp: xp.totalXp + expected }
    const next = nextRank(rank, targetRank(projected, history, at), changedAt, at)
    if (next >= rank) return null

    // What they need by then to keep their rank (with no more XP, from today's total)
    const missing = checkRequirements(rank - 1, xp, history, at)
        .filter((c) => !c.ok)
        .map((c) => ({ label: c.label, need: c.need, extra: c.need - c.have, recent: Boolean(c.recent) }))
    return { from: rank, to: next, at, missing }
}

/** Whether a warning may be sent now (at most one every `cooldownDays`). */
function canWarn(userDb, now = new Date(), settings = config.rankWarning) {
    return !userDb.rankWarnedAt || now - new Date(userDb.rankWarnedAt) >= settings.cooldownDays * DAY
}

/** The warning DM. `streakDays` is the member's current rank streak (0 for none). */
function warningMessage(userDb, risk, { streakDays = 0 } = {}) {
    const names = config.rankRequirements.map((r) => r.name)
    const from = names[risk.from - 1]
    const to = names[risk.to - 1]
    const when = `<t:${unix(risk.at)}:f> (<t:${unix(risk.at)}:R>)`
    const boost = rules.rankStreakBoost(risk.from, streakDays)
    const streakPct = Math.round((boost - 1) * 1000) / 10
    const p = config.prefix
    const recent = risk.missing.find((m) => m.recent)
    const recentReq = config.rankRequirements[risk.from - 1].recent

    if (lang(userDb) === 'pt') {
        return [
            `⚠️ **Atenção:** ao ritmo atual, vais descer de **${from}** para **${to}** na atualização de ${when}.`,
            recent &&
                `Para manteres o ${from}, precisas de mais **${fmt(recent.extra)} XP** até lá ` +
                    `(requisito: ${fmt(recentReq.xp)} XP ${recentReq.days === 1 ? 'no último dia' : `nos últimos ${recentReq.days} dias`}).`,
            streakPct > 0 && `🔥 Se desceres, perdes também o teu rank streak de ${streakDays} dias (+${streakPct}% XP).`,
            `\nUsa \`${p}rank\` para veres o teu progresso. 💜`,
        ]
            .filter(Boolean)
            .join('\n')
    }
    return [
        `⚠️ **Heads up:** at your current pace, you will drop from **${from}** to **${to}** at the update on ${when}.`,
        recent &&
            `To keep ${from}, you need **${fmt(recent.extra)} more XP** by then ` +
                `(requirement: ${fmt(recentReq.xp)} XP ${recentReq.days === 1 ? 'in the last day' : `in the last ${recentReq.days} days`}).`,
        streakPct > 0 && `🔥 If you drop, you also lose your ${streakDays}-day rank streak (+${streakPct}% XP).`,
        `\nUse \`${p}rank\` to see your progress. 💜`,
    ]
        .filter(Boolean)
        .join('\n')
}

/**
 * Sends the warning when the member is at risk and wasn't warned recently. `rankWarnedAt` is set
 * before sending, in one operation that only succeeds once, and cleared again when sending fails
 * for a reason other than closed DMs. Returns 'sent', 'closed', or null when nothing was sent.
 */
async function warnIfAtRisk(member, userDb, { xp, history, today, now = new Date(), Users = User, send = trySendDm }) {
    const settings = config.rankWarning
    if (!settings?.enabled || !canWarn(userDb, now, settings)) return null
    const risk = dropRisk({ rank: userDb.rank, changedAt: userDb.rankChangedAt, xp, history, today, settings })
    if (!risk) return null

    const previous = userDb.rankWarnedAt ?? null
    const claimed = await Users.updateOne({ discordId: member.id, rankWarnedAt: previous }, { $set: { rankWarnedAt: now } })
    if (!claimed.modifiedCount) return null // another run got it first

    const since = userDb.rankStreakSince ?? userDb.rankChangedAt
    const streakDays = since ? Math.floor((now - new Date(since)) / DAY) : 0
    try {
        const { sent } = await send(member.user, warningMessage(userDb, risk, { streakDays }), { guild: member.guild, kind: 'rank warning' })
        return sent ? 'sent' : 'closed'
    } catch (err) {
        await Users.updateOne({ discordId: member.id, rankWarnedAt: now }, { $set: { rankWarnedAt: previous } })
        throw err
    }
}

module.exports = { pace, dropRisk, canWarn, warningMessage, warnIfAtRisk }
