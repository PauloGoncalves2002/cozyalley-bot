// When a member can take the next !daily: 24 hours (config.daily.cooldownHours) after the last
// one, or, with config.daily.perDay, once per calendar day in config.daily.timeZone (Lisbon by
// default), the day starting at config.daily.resetHour.

const HOUR = 3_600_000

/** The wall-clock parts of `at` in `timeZone`. */
function partsIn(at, timeZone) {
    const format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    return Object.fromEntries(format.formatToParts(at).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]))
}

/** How far `timeZone` is ahead of UTC at `at`, in ms. */
function offsetAt(at, timeZone) {
    const p = partsIn(at, timeZone)
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at.getTime() / 1000) * 1000
}

/** The instant the current "day" started in `timeZone`, a day that begins at `resetHour` (0-23). */
function dayStart(now, timeZone, resetHour = 0) {
    // The calendar date of (now - resetHour) in the zone, then that date at resetHour, local time
    const shifted = partsIn(new Date(now.getTime() - resetHour * HOUR), timeZone)
    const wall = Date.UTC(shifted.year, shifted.month - 1, shifted.day, resetHour)
    let start = wall - offsetAt(new Date(wall), timeZone)
    start = wall - offsetAt(new Date(start), timeZone) // again, in case the offset changes that day (summer time)
    return new Date(start)
}

/** Whether a valid IANA time zone name, like Europe/Lisbon. */
function isTimeZone(name) {
    if (typeof name !== 'string' || !name.trim()) return false
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: name })
        return true
    } catch {
        return false
    }
}

/**
 * { since, next }: a !daily taken at or after `since` counts as already taken; `next` is when the
 * member can take the next one (if they took one after `since`, or now if not).
 * `lastDaily`: when the member took the last one (null: never).
 */
function dailyWindow(cfg, now = new Date(), lastDaily = null) {
    if (cfg.perDay) {
        const since = dayStart(now, cfg.timeZone, cfg.resetHour)
        const nextDay = dayStart(new Date(since.getTime() + 26 * HOUR), cfg.timeZone, cfg.resetHour)
        return { since, next: nextDay }
    }
    const wait = cfg.cooldownHours * HOUR
    return { since: new Date(now.getTime() - wait), next: new Date((lastDaily ? new Date(lastDaily).getTime() : now.getTime() - wait) + wait) }
}

/**
 * How many days in a row the member has taken their !daily, counting the one taken now. `lastDaily`
 * and `streak` are from the one before (no streak saved: it counts as day 1). The streak goes on
 * when the last one was yesterday (days as in dailyWindow). Without config.daily.perDay each !daily
 * can only be a bit later than the last, so there is also a full day to take it once the wait is over.
 */
function nextStreak(cfg, now, lastDaily, streak) {
    if (!lastDaily) return 1
    const last = new Date(lastDaily)
    const days = Math.max(Math.floor(Number(streak)) || 1, 1)
    const today = dayStart(now, cfg.timeZone, cfg.resetHour)
    if (last >= today) return days // a second one on the same day (cooldownHours under 24)
    const yesterday = dayStart(new Date(today.getTime() - 12 * HOUR), cfg.timeZone, cfg.resetHour)
    const inTime = last >= yesterday || (!cfg.perDay && now - last < (cfg.cooldownHours + 24) * HOUR)
    return inTime ? days + 1 : 1
}

module.exports = { dayStart, dailyWindow, nextStreak, isTimeZone, partsIn }
