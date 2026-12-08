const { startOfDay } = require('./ranks')
const { usersById } = require('./memberMerge')

// The timeline in the web panel's statistics: what happened in the server over time, from its
// start until now, in days, weeks or months, for the whole server and for each member.
// Secondary accounts count as their main account.
//
// Where it comes from:
//  - new members: users.firstJoin (main accounts only: a secondary account isn't a new person)
//  - active members, messages, time in calls: xpDaily, since the XP event log started
//  - before that, once imported from Discord (lib/history.js): messages from the channels'
//    history, time in calls from the call log, joins and leaves from the joins & leaves log
//  - and active members from the daily XP snapshots (a main account whose chat or call XP went
//    up from one snapshot to the next was active that day). They are kept ~400 days.
// Periods with no source give null, so the chart shows "no data" rather than zero.

const DAY = 86_400_000
const BUCKETS = ['day', 'week', 'month']

/** Start of the period `time` falls in (UTC; weeks start on Monday). */
function bucketStart(time, bucket) {
    const d = startOfDay(new Date(time))
    if (bucket === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    if (bucket === 'month') d.setUTCDate(1)
    return d.getTime()
}

function nextBucket(time, bucket) {
    const d = new Date(time)
    if (bucket === 'day') d.setUTCDate(d.getUTCDate() + 1)
    else if (bucket === 'week') d.setUTCDate(d.getUTCDate() + 7)
    else d.setUTCMonth(d.getUTCMonth() + 1)
    return d.getTime()
}

const sumValues = (map) => Object.values(map ?? {}).reduce((a, b) => a + (Number(b) || 0), 0)

/**
 * users: { discordId, accFrom, firstJoin }; daily: xpDaily docs ({ u, day, n, callMs, dailyN });
 * snapshots: { discordId, date, chatXp, callXp }; logStart: when the event log started (or null);
 * serverStart: when the server was created (or null); history: lib/history.js forTimeline() (or null).
 */
function buildTimeline({ users = [], daily = [], snapshots = [], logStart = null, serverStart = null, history = null, now = Date.now(), bucket = 'week' }) {
    if (!BUCKETS.includes(bucket)) bucket = 'week'
    const byId = usersById(users.filter((u) => typeof u.discordId === 'string'))
    const mainOf = (id) => {
        const from = byId.get(id)?.accFrom
        return from && from !== id ? from : id
    }
    const logDay = logStart ? startOfDay(logStart).getTime() : null

    // Per day: who was active, messages, call time
    const days = new Map() // day time -> { active: Set, messages, callMs }
    const perMember = new Map() // main id -> day time -> { active, messages, callMs }
    const memberDay = (id, time) => {
        if (!perMember.has(id)) perMember.set(id, new Map())
        const map = perMember.get(id)
        if (!map.has(time)) map.set(time, { active: false, messages: 0, callMs: 0 })
        return map.get(time)
    }
    const dayOf = (time) => {
        if (!days.has(time)) days.set(time, { active: new Set(), messages: 0, callMs: 0 })
        return days.get(time)
    }
    let firstDaily = null
    for (const doc of daily) {
        const time = startOfDay(doc.day).getTime()
        const messages = sumValues(doc.n)
        const callMs = Number(doc.callMs) || 0
        const day = dayOf(time)
        day.messages += messages
        day.callMs += callMs
        const main = mainOf(doc.u)
        const active = messages > 0 || callMs > 0 || Number(doc.dailyN) > 0
        if (active) day.active.add(main)
        if (active || messages || callMs) {
            const mine = memberDay(main, time)
            mine.active ||= active
            mine.messages += messages
            mine.callMs += callMs
        }
        if (firstDaily === null || time < firstDaily) firstDaily = time
    }
    const detailedFrom = logDay ?? firstDaily // the event log: messages and call time from here

    // Before the event log: what was imported from Discord
    const minOf = (...list) => list.filter((t) => t != null && Number.isFinite(t)).sort((a, b) => a - b)[0] ?? null
    let messagesFrom = detailedFrom
    let callsFrom = detailedFrom
    if (history) {
        const until = detailedFrom ?? Infinity
        for (const doc of history.activity ?? []) {
            const time = startOfDay(doc.day).getTime()
            if (time >= until) continue
            const messages = Number(doc.messages) || 0
            const callMs = Number(doc.callMs) || 0
            if (!messages && !callMs) continue
            const main = mainOf(doc.u)
            const day = dayOf(time)
            day.messages += messages
            day.callMs += callMs
            day.active.add(main)
            const mine = memberDay(main, time)
            mine.active = true
            mine.messages += messages
            mine.callMs += callMs
        }
        if (history.messagesFrom != null) messagesFrom = minOf(messagesFrom, startOfDay(new Date(history.messagesFrom)).getTime())
        if (history.callsFrom != null) callsFrom = minOf(callsFrom, startOfDay(new Date(history.callsFrom)).getTime())
    }

    // Before the event log: activity from the snapshots
    let firstSnapshot = null
    const byMember = new Map()
    for (const s of snapshots) {
        const id = mainOf(s.discordId)
        if (!byMember.has(id)) byMember.set(id, [])
        byMember.get(id).push(s)
    }
    for (const [id, list] of byMember) {
        list.sort((a, b) => new Date(a.date) - new Date(b.date))
        for (let i = 0; i < list.length; i++) {
            const time = startOfDay(list[i].date).getTime()
            if (firstSnapshot === null || time < firstSnapshot) firstSnapshot = time
            if (i === 0) continue
            const gained = (list[i].chatXp || 0) + (list[i].callXp || 0) - (list[i - 1].chatXp || 0) - (list[i - 1].callXp || 0)
            const activeDay = time - DAY // a snapshot is taken at the start of a day: the gain is the day before
            if (gained > 0 && (detailedFrom === null || activeDay < detailedFrom)) {
                dayOf(activeDay).active.add(id)
                memberDay(id, activeDay).active = true
            }
        }
    }
    const activeFrom = minOf(firstSnapshot, messagesFrom, callsFrom, detailedFrom)

    // New members (main accounts)
    const joins = []
    for (const u of byId.values()) {
        if (u.accFrom && u.accFrom !== u.discordId) continue
        const t = u.firstJoin ? new Date(u.firstJoin).getTime() : NaN
        if (Number.isFinite(t)) joins.push(t)
    }

    const candidates = [serverStart && new Date(serverStart).getTime(), ...joins, activeFrom].filter((t) => Number.isFinite(t))
    const start = candidates.length ? candidates.reduce((a, b) => Math.min(a, b)) : now
    const buckets = []
    const index = new Map()
    for (let t = bucketStart(start, bucket); t <= now; t = nextBucket(t, bucket)) {
        index.set(t, buckets.length)
        buckets.push({ t, end: Math.min(nextBucket(t, bucket), now), active: null, joins: 0, members: 0, leaves: null, inServer: null, messages: null, callHours: null, _active: null })
    }
    const at = (time) => buckets[index.get(bucketStart(time, bucket))]

    for (const t of joins) {
        const b = at(t)
        if (b) b.joins++
    }
    let total = 0
    for (const b of buckets) b.members = total += b.joins

    // In the server at the end of each period, from the joins & leaves log (main accounts)
    const membersFrom = history?.membersFrom != null && history.members?.length ? startOfDay(new Date(history.membersFrom)).getTime() : null
    if (membersFrom !== null) {
        const isAlt = (id) => Boolean(byId.get(id)?.accFrom && byId.get(id).accFrom !== id)
        const events = history.members.filter((e) => !isAlt(e.u)).map((e) => ({ ...e, time: new Date(e.at).getTime() })).sort((a, b) => a.time - b.time)
        const inside = new Set()
        let k = 0
        for (const b of buckets) {
            if (b.end <= membersFrom) continue
            b.leaves = 0
            for (; k < events.length && events[k].time < b.end; k++) {
                const e = events[k]
                if (e.kind === 'leave') {
                    if (e.time >= b.t) b.leaves++
                    inside.delete(e.u)
                } else inside.add(e.u)
            }
            b.inServer = inside.size
        }
    }

    // A period has activity data if any of its days is covered
    for (const b of buckets) {
        if (activeFrom !== null && b.end > activeFrom) b._active = new Set()
        if (messagesFrom !== null && b.end > messagesFrom) b.messages = 0
        if (callsFrom !== null && b.end > callsFrom) b.callHours = 0
    }
    for (const [time, day] of days) {
        const b = at(time)
        if (!b) continue
        if (!b._active) b._active = new Set()
        for (const id of day.active) b._active.add(id)
        if (b.messages !== null) b.messages += day.messages
        if (b.callHours !== null) b.callHours += day.callMs / 3_600_000
    }
    for (const b of buckets) {
        b.active = b._active ? b._active.size : null
        if (b.callHours !== null) b.callHours = Math.round(b.callHours * 10) / 10
        delete b._active
        delete b.end
    }

    // Each main account's own series, sparse: [bucket index, days active, messages, call hours]
    const members = []
    for (const [id, map] of perMember) {
        const rows = new Map()
        for (const [time, day] of map) {
            const i = index.get(bucketStart(time, bucket))
            if (i === undefined) continue
            if (!rows.has(i)) rows.set(i, [i, 0, 0, 0])
            const row = rows.get(i)
            if (day.active) row[1]++
            row[2] += day.messages
            row[3] += day.callMs / 3_600_000
        }
        const points = [...rows.values()].sort((a, b) => a[0] - b[0]).map(([i, active, messages, hours]) => [i, active, messages, Math.round(hours * 10) / 10])
        if (points.length) members.push({ id, points })
    }

    return {
        bucket,
        members,
        start,
        serverStart: serverStart ? new Date(serverStart).getTime() : null,
        activeFrom,
        detailedFrom,
        messagesFrom,
        callsFrom,
        membersFrom,
        historyImported: Boolean(history?.complete),
        buckets,
    }
}

module.exports = { buildTimeline, bucketStart, BUCKETS }
