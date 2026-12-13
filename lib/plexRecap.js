const rules = require('./xpRules')

// The Plex part of the yearly recap ("O teu ano no Plex"): hours watched, films, series, music,
// genres, decades, when and where each person watched... Worked out here from the play history
// read from Tautulli (lib/tautulli.js) and the titles' details (genres, cast), so it can be tested
// without Tautulli; lib/plexStore.js reads the data and keeps the results.
//
// Every play counts by the time actually watched (pauses left out). Plays shorter than
// MIN_PLAY_MS don't count: the person only had a peek. Days are UTC days, like the rest of the
// recap; hours and weekdays are in the server's time zone.

const DAY = 86_400_000
const MIN_PLAY_MS = 2 * 60_000
const TOP = 5
const SERVER_TOP = 10
const BINGE_MIN = 4 // episodes of the same series in one day
const SOULMATE_MIN = 3 // titles in common
const TITLE_MIN_EPISODES = 3 // episodes of a series that make it "a series they watched"

const yearStart = (year) => Date.UTC(year, 0, 1)
const yearEnd = (year) => Date.UTC(year + 1, 0, 1)
const daysIn = (year) => Math.round((yearEnd(year) - yearStart(year)) / DAY)

const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: rules.TIME_ZONE, hour: 'numeric', hourCycle: 'h23' })
const weekdayFormat = new Intl.DateTimeFormat('en-US', { timeZone: rules.TIME_ZONE, weekday: 'short' })
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const serverHour = (time) => Number(hourFormat.format(new Date(time))) % 24
const serverWeekday = (time) => WEEKDAYS.indexOf(weekdayFormat.format(new Date(time)))

const add = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n)
const topOf = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n)
const argmax = (list) => (list.some(Boolean) ? list.indexOf(Math.max(...list)) : null)

/**
 * The kind of device a play was on: tv, mobile, pc or web, from Tautulli's platform, product and
 * player names.
 */
function deviceOf({ platform = '', product = '', player = '' } = {}) {
    const all = `${platform} ${product} ${player}`.toLowerCase()
    if (/\btv\b|tvos|roku|tizen|webos|netcast|vizio|chromecast|xbox|playstation|\bps[345]\b|shield|fire ?tv|android ?tv|google ?tv|apple ?tv|bravia|smart ?tv|hisense|philips/.test(all)) return 'tv'
    if (/plex web|\bweb\b|chrome|firefox|safari|edge|opera/.test(all) && !/ios|android/.test(platform.toLowerCase())) return 'web'
    if (/ios|ipad|iphone|android/.test(all)) return 'mobile'
    if (/windows|mac|linux|desktop|htpc|plexamp/.test(all)) return 'pc'
    return 'other'
}

/**
 * One play from Tautulli's get_history (grouping on: resumes of the same item are one play) in
 * the shape used here, or null for rows that don't count (live TV, no user, too short).
 */
function playFromRow(row) {
    if (!row || row.user_id == null || row.media_type_live === 'live' || row.live === 1) return null
    const type = row.media_type
    if (!['movie', 'episode', 'track'].includes(type)) return null
    const ms = Math.max(0, Number(row.play_duration ?? row.duration ?? 0)) * 1000
    const started = Number(row.started ?? row.date) * 1000
    if (!Number.isFinite(started) || !started) return null
    const year = Number(row.year) || null
    return {
        user: String(row.user_id),
        name: row.friendly_name || row.user || String(row.user_id),
        type,
        key: String(row.rating_key ?? ''),
        title: row.title ?? '',
        parent: row.parent_rating_key ? String(row.parent_rating_key) : null, // season / album
        parentTitle: row.parent_title ?? '',
        top: row.grandparent_rating_key ? String(row.grandparent_rating_key) : null, // series / artist
        topTitle: row.grandparent_title ?? '',
        year,
        started,
        ms,
        device: deviceOf(row),
    }
}

function emptyStats(year) {
    return {
        name: null,
        ms: 0,
        plays: 0,
        byType: { movie: 0, episode: 0, track: 0 },
        days: new Array(daysIn(year)).fill(0), // ms per day
        hours: new Array(24).fill(0),
        weekdays: new Array(7).fill(0),
        grid: Array.from({ length: 7 }, () => new Array(24).fill(0)), // weekday x hour, ms
        movies: new Map(), // key -> { title, year, plays, ms }
        shows: new Map(), // series key -> { title, year, episodes: Set, ms, plays }
        binges: new Map(), // `${day}|${series}` -> Set of episodes
        genres: new Map(),
        decades: new Map(),
        releaseYears: new Map(),
        actors: new Map(), // name -> Set of title keys
        directors: new Map(),
        devices: new Map(),
        artists: new Map(), // key -> { title, plays, ms }
        albums: new Map(),
        tracks: new Map(),
        musicGenres: new Map(),
    }
}

/** Adds the people of a title (actors, directors) once per title. */
function addPeople(map, names, titleKey, max = 8) {
    for (const name of (names ?? []).slice(0, max)) {
        if (!map.has(name)) map.set(name, new Set())
        map.get(name).add(titleKey)
    }
}

/** The release year of a play: the film's, the series' first year, else what the history says. */
function releaseYear(play, meta) {
    const m = meta.get(play.type === 'movie' ? play.key : play.top)
    return Number(m?.year) || play.year || null
}

/**
 * Every Plex user's year. `data`:
 *   plays: [play] from playFromRow()
 *   meta:  Map ratingKey -> { genres: [], actors: [], directors: [], year } for films, series and artists
 *   now:   the current time (a year not over yet is `partial`)
 * Returns { users: Map plexId -> recap, server }.
 */
function buildPlexYear(year, { plays = [], meta = new Map(), now = Date.now() } = {}) {
    const start = yearStart(year)
    const end = yearEnd(year)
    const stats = new Map()
    const of = (u) => {
        if (!stats.has(u)) stats.set(u, emptyStats(year))
        return stats.get(u)
    }
    const server = { ms: 0, plays: 0, days: new Array(daysIn(year)).fill(0), months: new Array(12).fill(0), genres: new Map(), decades: new Map(), devices: new Map(), movies: new Map(), shows: new Map(), artists: new Map() }
    const viewers = (map, key, title, extra = {}) => {
        if (!map.has(key)) map.set(key, { key, title, ms: 0, plays: 0, users: new Set(), ...extra })
        return map.get(key)
    }

    for (const p of plays) {
        if (!p || p.started < start || p.started >= end || p.ms < MIN_PLAY_MS) continue
        const s = of(p.user)
        s.name = p.name
        const day = Math.floor((p.started - start) / DAY)
        const hour = serverHour(p.started)
        const wd = serverWeekday(p.started)
        s.ms += p.ms
        s.plays++
        s.byType[p.type] += p.ms
        s.days[day] += p.ms
        s.hours[hour] += p.ms
        s.weekdays[wd] += p.ms
        s.grid[wd][hour] += p.ms
        add(s.devices, p.device, p.ms)
        server.ms += p.ms
        server.plays++
        server.days[day] += p.ms
        server.months[new Date(p.started).getUTCMonth()] += p.ms
        add(server.devices, p.device, p.ms)

        if (p.type === 'track') {
            const artist = p.top ?? `name:${p.topTitle}`
            for (const [map, key, title] of [[s.artists, artist, p.topTitle], [s.albums, p.parent ?? `name:${p.parentTitle}`, p.parentTitle], [s.tracks, p.key, p.title]]) {
                if (!map.has(key)) map.set(key, { key, title, by: p.topTitle, plays: 0, ms: 0 })
                const t = map.get(key)
                t.plays++
                t.ms += p.ms
            }
            for (const g of meta.get(p.top)?.genres ?? []) add(s.musicGenres, g, p.ms)
            const a = viewers(server.artists, artist, p.topTitle)
            a.ms += p.ms
            a.plays++
            a.users.add(p.user)
            continue
        }

        const titleKey = p.type === 'movie' ? p.key : p.top ?? `name:${p.topTitle}`
        const m = meta.get(titleKey)
        if (p.type === 'movie') {
            if (!s.movies.has(p.key)) s.movies.set(p.key, { key: p.key, title: p.title, year: p.year, plays: 0, ms: 0 })
            const movie = s.movies.get(p.key)
            movie.plays++
            movie.ms += p.ms
            const sm = viewers(server.movies, p.key, p.title, { year: p.year })
            sm.ms += p.ms
            sm.plays++
            sm.users.add(p.user)
        } else {
            if (!s.shows.has(titleKey)) s.shows.set(titleKey, { key: titleKey, title: p.topTitle, episodes: new Set(), ms: 0, plays: 0 })
            const show = s.shows.get(titleKey)
            show.episodes.add(p.key)
            show.ms += p.ms
            show.plays++
            const bingeKey = `${day}|${titleKey}`
            if (!s.binges.has(bingeKey)) s.binges.set(bingeKey, new Set())
            s.binges.get(bingeKey).add(p.key)
            const ss = viewers(server.shows, titleKey, p.topTitle)
            ss.ms += p.ms
            ss.plays++
            ss.users.add(p.user)
        }
        for (const g of m?.genres ?? []) {
            add(s.genres, g, p.ms)
            add(server.genres, g, p.ms)
        }
        const ry = releaseYear(p, meta)
        if (ry) {
            add(s.releaseYears, ry, p.ms)
            add(s.decades, Math.floor(ry / 10) * 10, p.ms)
            add(server.decades, Math.floor(ry / 10) * 10, p.ms)
        }
        addPeople(s.actors, m?.actors, titleKey)
        addPeople(s.directors, m?.directors, titleKey, 3)
    }

    const ranking = [...stats.values()].map((s) => s.ms).sort((a, b) => b - a)
    const lastDay = now < end ? Math.max(0, Math.min(daysIn(year), Math.floor((now - start) / DAY) + 1)) : daysIn(year)
    const users = new Map()
    for (const [id, s] of stats) users.set(id, finish(year, id, s, { ranking, partial: now < end, lastDay }))
    addSoulmates(users, stats)

    const share = (map, total, n) => topOf(map, n).map(([key, ms]) => ({ key, ms, share: total ? ms / total : 0 }))
    const serverTitles = (map) => [...map.values()].sort((a, b) => b.users.size - a.users.size || b.ms - a.ms).slice(0, SERVER_TOP).map((t) => ({ key: t.key, title: t.title, year: t.year ?? null, ms: t.ms, plays: t.plays, viewers: t.users.size }))
    const videoMs = [...stats.values()].reduce((a, s) => a + s.byType.movie + s.byType.episode, 0)
    return {
        users,
        server: {
            year,
            partial: now < end,
            ms: server.ms,
            plays: server.plays,
            people: stats.size,
            days: server.days.slice(0, lastDay).map((ms) => Math.round(ms / 60_000)),
            months: server.months,
            movies: serverTitles(server.movies),
            shows: serverTitles(server.shows),
            artists: serverTitles(server.artists),
            genres: share(server.genres, videoMs, 8),
            decades: [...server.decades].sort((a, b) => a[0] - b[0]).map(([decade, ms]) => ({ decade, ms })),
            devices: share(server.devices, server.ms, 5),
            top: [...users.values()].sort((a, b) => b.ms - a.ms).map((u) => ({ id: u.id, ms: u.ms })),
        },
    }
}

/** One person's Plex year, as sent to the panel. */
function finish(year, id, s, { ranking, partial, lastDay }) {
    const months = new Array(12).fill(0)
    let activeDays = 0
    let bestDay = null
    s.days.forEach((ms, i) => {
        months[new Date(yearStart(year) + i * DAY).getUTCMonth()] += ms
        if (ms) activeDays++
        if (ms && (!bestDay || ms > bestDay.ms)) bestDay = { day: new Date(yearStart(year) + i * DAY).toISOString().slice(0, 10), ms }
    })
    let binge = null
    for (const [key, episodes] of s.binges) {
        if (episodes.size < BINGE_MIN || (binge && episodes.size <= binge.episodes)) continue
        const [day, show] = key.split('|')
        binge = { key: show, title: s.shows.get(show)?.title ?? '', episodes: episodes.size, day: new Date(yearStart(year) + Number(day) * DAY).toISOString().slice(0, 10) }
    }
    const video = s.byType.movie + s.byType.episode
    const pos = s.ms ? ranking.filter((v) => v > s.ms).length + 1 : null
    const people = (map) => [...map].map(([name, set]) => ({ name, titles: set.size })).filter((p) => p.titles >= 2).sort((a, b) => b.titles - a.titles).slice(0, TOP)
    const music = s.byType.track
    const titleList = (map, n) => [...map.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms).slice(0, n).map((t) => ({ key: t.key, title: t.title, by: t.by, plays: t.plays, ms: t.ms }))
    return {
        year,
        id,
        name: s.name,
        partial,
        ms: s.ms,
        plays: s.plays,
        byType: s.byType,
        activeDays,
        bestDay,
        bestMonth: argmax(months),
        months,
        days: s.days.slice(0, lastDay).map((ms) => Math.round(ms / 60_000)), // minutes per day
        favHour: argmax(s.hours),
        favWeekday: argmax(s.weekdays), // 0 = Sunday
        grid: s.grid.map((row) => row.map((ms) => Math.round(ms / 60_000))),
        movieCount: s.movies.size,
        episodeCount: [...s.shows.values()].reduce((a, sh) => a + sh.episodes.size, 0),
        movies: [...s.movies.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms).slice(0, TOP),
        shows: [...s.shows.values()].sort((a, b) => b.ms - a.ms).slice(0, TOP).map((sh) => ({ key: sh.key, title: sh.title, episodes: sh.episodes.size, ms: sh.ms })),
        binge,
        genres: topOf(s.genres, 6).map(([name, ms]) => ({ name, ms, share: video ? ms / video : 0 })),
        decades: [...s.decades].sort((a, b) => a[0] - b[0]).map(([decade, ms]) => ({ decade, ms })),
        releaseYears: [...s.releaseYears].sort((a, b) => a[0] - b[0]).map(([y, ms]) => ({ year: y, ms })),
        favReleaseYear: topOf(s.releaseYears, 1)[0]?.[0] ?? null,
        newShare: video ? [...s.releaseYears].filter(([y]) => y >= year - 1).reduce((a, [, ms]) => a + ms, 0) / video : 0, // released this year or last
        actors: people(s.actors),
        directors: people(s.directors),
        devices: topOf(s.devices, 5).map(([name, ms]) => ({ name, ms, share: s.ms ? ms / s.ms : 0 })),
        music: music
            ? {
                ms: music,
                artists: titleList(s.artists, TOP),
                albums: titleList(s.albums, TOP),
                tracks: titleList(s.tracks, TOP),
                genres: topOf(s.musicGenres, 5).map(([name, ms]) => ({ name, ms, share: ms / music })),
            }
            : null,
        position: { pos, of: ranking.length, top: pos ? Math.max(1, Math.ceil((pos / ranking.length) * 100)) : 100 },
        soulmate: null,
    }
}

/** The titles a person really watched: films, and series with at least a few episodes. */
function watchedTitles(s) {
    const out = new Set(s.movies.keys())
    for (const [key, show] of s.shows) if (show.episodes.size >= TITLE_MIN_EPISODES) out.add(key)
    return out
}

/** Each person's "alma gémea do Plex": who watched the most of the same films and series. */
function addSoulmates(users, stats) {
    const titles = new Map([...stats].map(([id, s]) => [id, watchedTitles(s)]))
    for (const [id, mine] of titles) {
        let best = null
        for (const [other, theirs] of titles) {
            if (other === id) continue
            let n = 0
            for (const t of mine) if (theirs.has(t)) n++
            if (n >= SOULMATE_MIN && (!best || n > best.common)) best = { id: other, common: n }
        }
        users.get(id).soulmate = best
    }
}

/** The title keys whose details (genres, cast, year) are needed: films, series and artists. */
function metaKeys(plays) {
    const keys = new Set()
    for (const p of plays) {
        if (!p) continue
        if (p.type === 'movie' && p.key) keys.add(p.key)
        else if (p.top) keys.add(p.top)
    }
    return keys
}

module.exports = { buildPlexYear, playFromRow, deviceOf, metaKeys, MIN_PLAY_MS, yearStart, yearEnd }
