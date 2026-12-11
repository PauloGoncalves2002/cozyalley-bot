const { startOfDay } = require('./ranks')
const rules = require('./xpRules')

// The yearly recap of each member ("O teu 2026 na CozyAlley"): messages, time in calls, the
// channels they wrote in the most, who they were in calls with, their busiest day and hour...
// Worked out here, from data given to buildYear(), so it can be tested without a database; the
// data is read by lib/recapStore.js.
//
// Where each thing comes from, for each day of the year:
//  - since the XP event log started (logStart): the events themselves (xpEvents), and the XP from
//    xpDaily (exact, with the current rules);
//  - before that, what was imported from Discord (lib/history.js): messages per day, channel and
//    hour, time in calls per day, and the stretches spent in each call channel (who was in a call
//    with whom is worked out from those: same channel name, same time). The XP of those days is
//    an estimate: messages and call time times each member's own old average XP per message and
//    per minute (xpLegacy).
// Secondary accounts count as their main account. Years are UTC years; hours and weekdays are in
// the server's time zone.

const DAY = 86_400_000
const SESSION_GAP = 60_000 // call events this close count as one session (a move, a deafen...)
const TOP_CHANNELS = 5
const TOP_PARTNERS = 3

const weekdayFormat = new Intl.DateTimeFormat('en-US', { timeZone: rules.TIME_ZONE, weekday: 'short' })
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: rules.TIME_ZONE, hour: 'numeric', hourCycle: 'h23' })
const serverHour = (time) => Number(hourFormat.format(new Date(time))) % 24

const yearStart = (year) => Date.UTC(year, 0, 1)
const yearEnd = (year) => Date.UTC(year + 1, 0, 1)
const daysIn = (year) => Math.round((yearEnd(year) - yearStart(year)) / DAY)

function emptyStats(year) {
    return {
        messages: 0,
        callMs: 0,
        days: Array.from({ length: daysIn(year) }, () => [0, 0]), // [messages, call ms] per day
        channels: new Map(), // recap channel key -> messages
        hours: new Array(24).fill(0), // messages per hour of the day
        partners: new Map(), // id -> ms together in calls
        longestSessionMs: 0,
        dailies: 0,
        xp: 0,
        xpEstimated: false,
        awards: 0,
        invites: 0,
    }
}

const add = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n)

/** Longest run of consecutive days with something in `days` (up to `last`, exclusive). */
function longestStreak(days, last = days.length) {
    let best = 0
    let run = 0
    for (let i = 0; i < last; i++) {
        if (days[i][0] > 0 || days[i][1] > 0) best = Math.max(best, ++run)
        else run = 0
    }
    return best
}

/**
 * Who was in the same call channel at the same time, from call stretches ({ u, from, to, where }):
 * Map u -> Map other -> ms together, counting only what falls in [start, end).
 */
function overlaps(stretches, start, end) {
    const out = new Map()
    const byWhere = new Map()
    for (const c of stretches) {
        if (!c.where) continue
        const from = Math.max(+c.from, start)
        const to = Math.min(+c.to, end)
        if (to <= from) continue
        if (!byWhere.has(c.where)) byWhere.set(c.where, [])
        byWhere.get(c.where).push({ u: c.u, from, to })
    }
    for (const list of byWhere.values()) {
        list.sort((a, b) => a.from - b.from)
        const active = []
        for (const c of list) {
            for (let i = active.length - 1; i >= 0; i--) if (active[i].to <= c.from) active.splice(i, 1)
            for (const other of active) {
                if (other.u === c.u) continue
                const ms = Math.min(other.to, c.to) - c.from
                if (ms <= 0) continue
                if (!out.has(c.u)) out.set(c.u, new Map())
                if (!out.has(other.u)) out.set(other.u, new Map())
                add(out.get(c.u), other.u, ms)
                add(out.get(other.u), c.u, ms)
            }
            active.push(c)
        }
    }
    return out
}

/** A member's longest call session from their call events (sorted by time): back-to-back events chain. */
function longestFromEvents(calls) {
    let best = 0
    let start = null
    let end = null
    for (const e of calls) {
        const from = +e.at - e.ms
        if (end === null || from - end > SESSION_GAP) start = from
        end = +e.at
        best = Math.max(best, end - start)
    }
    return best
}

/** A tag that sums up the member's year, picked from their stats. */
function personality(s, position) {
    const fav = s.favHour
    const weekend = s.weekendShare
    if (position.call.top <= 10 && s.callMs >= 10 * 3_600_000) return 'callKing'
    if (position.messages.top <= 10 && s.messages >= 500) return 'chatterbox'
    if (fav !== null && (fav >= 23 || fav < 5)) return 'nightOwl'
    if (s.streak >= 30) return 'regular'
    if (fav !== null && fav >= 6 && fav < 11) return 'earlyBird'
    if (weekend > 0.5) return 'weekender'
    return 'cozy'
}

/** Position (1 = most) of `value` among `values`, and the top percentage it puts the member in. */
function positionOf(value, sorted) {
    if (!value) return { pos: null, of: sorted.length, top: 100 }
    let pos = 1
    for (const v of sorted) if (v > value) pos++
    return { pos, of: sorted.length, top: Math.max(1, Math.ceil((pos / sorted.length) * 100)) }
}

/**
 * Every member's recap for `year`. `data`:
 *   users:      [{ discordId, accFrom, invitedById, firstJoin, rank }]
 *   events:     xpEvents in the year [{ u, t, at, ch, cat, ms, w }]
 *   daily:      xpDaily in the year [{ u, day, chat: {key: xp}, call, daily }]
 *   history:    historyActivity in the year [{ u, day, messages, callMs, ch: {key: n}, h: {hour: n} }]
 *   stretches:  historyCalls touching the year [{ u, from, to, where, s }]
 *   awards:     [{ discordId, xp, timestamp }] in the year
 *   rankChanges: [{ u, at, from, to }] in the year
 *   legacy:     xpLegacy docs (for the XP estimate before the event log)
 *   logStart:   when the XP event log started (ms or Date, null: no log)
 *   now:        the current time (a year not over yet is `partial`)
 *   channelOf:  (ch, cat) -> recap channel key of a message event (lib/history.js recapChannel)
 *   xpKeyOf:    recap channel key -> XP key (mainChat, callChat...), for the XP estimate
 * Returns Map mainId -> recap (see finish()).
 */
function buildYear(year, data) {
    const start = yearStart(year)
    const end = yearEnd(year)
    const logStart = data.logStart ? +new Date(data.logStart) : Infinity
    const now = data.now ?? Date.now()
    const users = data.users ?? []
    const byId = new Map(users.map((u) => [u.discordId, u]))
    const mainOf = (id) => byId.get(id)?.accFrom || id
    const stats = new Map()
    const of = (id) => {
        const main = mainOf(id)
        if (!stats.has(main)) stats.set(main, emptyStats(year))
        return stats.get(main)
    }
    const dayIndex = (time) => Math.floor((+startOfDay(new Date(time)) - start) / DAY)
    const inYear = (time) => +time >= start && +time < end

    // Before the event log: imported from Discord
    const legacy = new Map((data.legacy ?? []).map((l) => [l.u, l]))
    const chatRate = (u, key) => {
        const l = legacy.get(u)?.chat?.[key] ?? legacy.get(u)?.chat?.get?.(key)
        return l?.n > 0 ? l.xp / l.n : rules.keyBase(key)
    }
    const callRate = (u) => {
        const c = legacy.get(u)?.call
        return c?.ms > 0 ? c.xp / c.ms : rules.CALL_XP_PER_MS
    }
    for (const a of data.history ?? []) {
        if (!inYear(a.day) || +a.day >= startOfDay(new Date(logStart)).getTime()) continue
        const s = of(a.u)
        const i = dayIndex(a.day)
        const messages = a.messages ?? 0
        const callMs = a.callMs ?? 0
        s.messages += messages
        s.callMs += callMs
        s.days[i][0] += messages
        s.days[i][1] += callMs
        let counted = 0
        for (const [key, n] of Object.entries(a.ch ?? {})) {
            add(s.channels, key, n)
            s.xp += n * chatRate(a.u, data.xpKeyOf ? data.xpKeyOf(key) : key)
            counted += n
        }
        if (messages > counted) s.xp += (messages - counted) * chatRate(a.u, 'others') // imported before channels were kept
        for (const [hour, n] of Object.entries(a.h ?? {})) s.hours[Number(hour)] += n
        s.xp += callMs * callRate(a.u)
        if (messages || callMs) s.xpEstimated = true
    }
    const together = overlaps((data.stretches ?? []).filter((c) => +c.from < logStart), start, Math.min(end, logStart))
    for (const [u, partners] of together) {
        const s = of(u)
        for (const [other, ms] of partners) if (mainOf(other) !== mainOf(u)) add(s.partners, mainOf(other), ms)
    }
    const sessions = new Map() // session start -> ms, per member (stretches of one session share `s`)
    for (const c of data.stretches ?? []) {
        if (+c.from >= logStart || !inYear(c.from)) continue
        const key = `${mainOf(c.u)}|${+c.s}`
        sessions.set(key, Math.max(sessions.get(key) ?? 0, +c.to - +c.s))
    }
    for (const [key, ms] of sessions) {
        const s = of(key.split('|')[0])
        s.longestSessionMs = Math.max(s.longestSessionMs, ms)
    }

    // Since the event log
    const calls = new Map()
    for (const e of data.events ?? []) {
        if (!inYear(e.at) || +e.at < logStart) continue
        const s = of(e.u)
        const i = dayIndex(e.at)
        if (e.t === 'msg') {
            s.messages++
            s.days[i][0]++
            add(s.channels, data.channelOf ? data.channelOf(e.ch, e.cat) : e.ch, 1)
            s.hours[serverHour(e.at)]++
        } else if (e.t === 'call') {
            s.callMs += e.ms ?? 0
            s.days[i][1] += e.ms ?? 0
            for (const other of e.w ?? []) if (mainOf(other) !== mainOf(e.u)) add(s.partners, mainOf(other), e.ms ?? 0)
            if (!calls.has(e.u)) calls.set(e.u, [])
            calls.get(e.u).push(e)
        } else if (e.t === 'daily') s.dailies++
    }
    for (const [u, list] of calls) {
        list.sort((a, b) => a.at - b.at)
        const s = of(u)
        s.longestSessionMs = Math.max(s.longestSessionMs, longestFromEvents(list))
    }
    for (const d of data.daily ?? []) {
        if (!inYear(d.day) || +d.day < startOfDay(new Date(logStart)).getTime()) continue
        const chat = d.chat instanceof Map ? [...d.chat.values()] : Object.values(d.chat ?? {})
        of(d.u).xp += chat.reduce((a, b) => a + (b || 0), 0) + (d.call || 0) + (d.daily || 0)
    }

    // Awards and members invited during the year
    for (const a of data.awards ?? []) {
        if (!a.timestamp || !inYear(a.timestamp)) continue
        const s = of(a.discordId)
        s.awards++
        s.xp += a.xp || 0
    }
    for (const u of users) {
        if (!u.invitedById || u.accFrom || !(u.rank >= 1) || !u.firstJoin || !inYear(u.firstJoin)) continue
        if (mainOf(u.invitedById) === u.discordId) continue
        of(u.invitedById).invites++
    }

    // Only members who did something; then their place among everyone
    for (const [id, s] of stats) if (!s.messages && !s.callMs) stats.delete(id)
    const sortedDesc = (field) => [...stats.values()].map((s) => s[field]).filter(Boolean).sort((a, b) => b - a)
    const ranking = { messages: sortedDesc('messages'), callMs: sortedDesc('callMs') }
    const rankChanges = new Map()
    for (const r of [...(data.rankChanges ?? [])].sort((a, b) => a.at - b.at)) {
        if (!inYear(r.at)) continue
        const main = mainOf(r.u)
        const change = rankChanges.get(main) ?? { from: r.from ?? null }
        change.to = r.to
        rankChanges.set(main, change)
    }

    const out = new Map()
    const lastDay = now < end ? Math.max(0, dayIndex(now) + 1) : daysIn(year)
    for (const [id, s] of stats) out.set(id, finish(year, id, s, { ranking, rankChange: rankChanges.get(id), user: byId.get(id), partial: now < end, lastDay, start }))
    return out
}

/** The recap of one member, as sent to the panel. */
function finish(year, id, s, { ranking, rankChange, user, partial, lastDay, start }) {
    const months = Array.from({ length: 12 }, () => ({ messages: 0, callMs: 0 }))
    let bestDay = null
    let weekend = 0
    let activeDays = 0
    s.days.forEach(([m, c], i) => {
        const date = new Date(start + i * DAY)
        const month = months[date.getUTCMonth()]
        month.messages += m
        month.callMs += c
        if (m || c) activeDays++
        if (m && (!bestDay || m > bestDay.messages)) bestDay = { day: date.toISOString().slice(0, 10), messages: m }
        const wd = date.getUTCDay()
        if (wd === 0 || wd === 6) weekend += m
    })
    const maxBy = (field) => months.reduce((best, m, i) => (m[field] > (best === null ? 0 : months[best][field]) ? i : best), null)
    const favHour = s.hours.some(Boolean) ? s.hours.indexOf(Math.max(...s.hours)) : null
    const wdCounts = new Array(7).fill(0)
    s.days.forEach(([m], i) => (wdCounts[WEEKDAYS.indexOf(weekdayFormat.format(new Date(start + i * DAY + 12 * 3_600_000)))] += m))
    const favWeekday = wdCounts.some(Boolean) ? wdCounts.indexOf(Math.max(...wdCounts)) : null
    const position = { messages: positionOf(s.messages, ranking.messages), call: positionOf(s.callMs, ranking.callMs) }
    const streak = longestStreak(s.days, lastDay)
    const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n)
    const recap = {
        year,
        id,
        partial,
        messages: s.messages,
        callMs: s.callMs,
        activeDays,
        streak,
        xp: Math.round(s.xp),
        xpEstimated: s.xpEstimated,
        dailies: s.dailies,
        awards: s.awards,
        invites: s.invites,
        longestSessionMs: s.longestSessionMs,
        bestDay,
        bestMonth: maxBy('messages'),
        bestCallMonth: maxBy('callMs'),
        favHour,
        favWeekday, // 0 = Sunday
        weekendShare: s.messages ? weekend / s.messages : 0,
        months,
        days: s.days.slice(0, lastDay).map(([m, c]) => [m, Math.round(c / 60_000)]), // [messages, minutes in calls]
        channels: top(s.channels, TOP_CHANNELS).map(([key, n]) => ({ key, n })),
        partners: top(s.partners, TOP_PARTNERS).map(([pid, ms]) => ({ id: pid, ms })),
        position,
        rank: { now: user?.rank ?? null, from: rankChange?.from ?? null, to: rankChange?.to ?? null },
        memberSince: user?.firstJoin ?? null,
    }
    recap.personality = personality({ ...recap, favHour }, position)
    return recap
}

/** Whether a recap is worth a DM (config.recap.minMessages / minCallHours). */
function worthDm(recap, { minMessages = 0, minCallHours = 0 } = {}) {
    if (!recap) return false
    return recap.messages >= minMessages || recap.callMs >= minCallHours * 3_600_000
}

module.exports = { buildYear, overlaps, longestFromEvents, longestStreak, positionOf, personality, worthDm, yearStart, yearEnd, daysIn }
