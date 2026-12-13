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

module.exports = { dayStart, dailyWindow, isTimeZone, partsIn }
