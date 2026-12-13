const test = require('node:test')
const assert = require('node:assert/strict')
const { buildPlexYear, playFromRow, deviceOf, metaKeys } = require('../lib/plexRecap')
const tautulli = require('../lib/tautulli')
const plexStore = require('../lib/plexStore')
const settings = require('../lib/settings')
const { recapMessage } = require('../lib/recapDm')
const { createWebServer } = require('../lib/web/server')
const config = require('../config')

const H = 3_600_000
const at = (s) => Math.floor(new Date(s).getTime() / 1000)

/** A Tautulli history row (seconds, like the API). */
function row(user, type, { key, title = 'T', top = null, topTitle = '', parent = null, started, minutes = 60, year = 2020, platform = 'Roku', product = 'Plex for Roku' }) {
    return {
        user_id: user,
        friendly_name: `user ${user}`,
        media_type: type,
        rating_key: key,
        title,
        grandparent_rating_key: top,
        grandparent_title: topTitle,
        parent_rating_key: parent,
        parent_title: parent ? `album ${parent}` : '',
        year,
        started: at(started),
        play_duration: minutes * 60,
        platform,
        product,
    }
}

test('Tautulli rows become plays; live TV, unknown kinds and rows without a user are left out', () => {
    const p = playFromRow(row(7, 'movie', { key: 1, title: 'Matrix', started: '2026-03-01T21:00:00Z', minutes: 120, year: 1999 }))
    assert.deepEqual([p.user, p.type, p.key, p.ms, p.year, p.device], ['7', 'movie', '1', 2 * H, 1999, 'tv'])
    assert.equal(playFromRow({ ...row(7, 'movie', { key: 1, started: '2026-03-01T21:00:00Z' }), media_type_live: 'live' }), null)
    assert.equal(playFromRow(row(7, 'clip', { key: 1, started: '2026-03-01T21:00:00Z' })), null)
    assert.equal(playFromRow({ ...row(7, 'movie', { key: 1, started: '2026-03-01T21:00:00Z' }), user_id: null }), null)
})

test('devices: TV, phone, computer, browser', () => {
    assert.equal(deviceOf({ platform: 'Android', product: 'Plex for Android (TV)' }), 'tv')
    assert.equal(deviceOf({ platform: 'iOS', product: 'Plex for iOS' }), 'mobile')
    assert.equal(deviceOf({ platform: 'Chrome', product: 'Plex Web' }), 'web')
    assert.equal(deviceOf({ platform: 'Windows', product: 'Plex for Windows' }), 'pc')
    assert.equal(deviceOf({ platform: 'tvOS', product: 'Plex for Apple TV' }), 'tv')
})

test('a Plex year: hours, films, series, binge, genres, decades, music, soulmate', () => {
    const rows = [
        row(1, 'movie', { key: 10, title: 'Matrix', started: '2026-01-05T21:00:00Z', minutes: 130, year: 1999 }),
        row(1, 'movie', { key: 10, title: 'Matrix', started: '2026-02-05T21:00:00Z', minutes: 130, year: 1999 }),
        row(1, 'movie', { key: 11, title: 'Heat', started: '2026-02-06T21:00:00Z', minutes: 1, year: 1995 }), // a peek: doesn't count
        ...[1, 2, 3, 4, 5].map((n) => row(1, 'episode', { key: 100 + n, title: `Ep ${n}`, top: 50, topTitle: 'Dark', started: `2026-03-10T${10 + n}:00:00Z`, minutes: 50, year: 2017, platform: 'iOS', product: 'Plex for iOS' })),
        row(1, 'track', { key: 900, title: 'Song', top: 70, topTitle: 'Band', parent: 80, started: '2026-04-01T08:00:00Z', minutes: 4 }),
        row(1, 'movie', { key: 12, title: 'Old', started: '2025-12-31T23:00:00Z', minutes: 100 }), // last year
        row(2, 'movie', { key: 10, title: 'Matrix', started: '2026-05-01T21:00:00Z', minutes: 130, year: 1999 }),
        ...[1, 2, 3].map((n) => row(2, 'episode', { key: 100 + n, title: `Ep ${n}`, top: 50, topTitle: 'Dark', started: `2026-05-0${n + 1}T20:00:00Z`, minutes: 50, year: 2017 })),
        row(2, 'movie', { key: 13, title: 'Alien', started: '2026-06-01T21:00:00Z', minutes: 110, year: 1979 }),
        row(3, 'movie', { key: 10, title: 'Matrix', started: '2026-06-01T21:00:00Z', minutes: 130, year: 1999 }),
    ]
    const plays = rows.map(playFromRow)
    assert.deepEqual([...metaKeys(plays)].sort(), ['10', '11', '12', '13', '50', '70'])
    const meta = new Map([
        ['10', { genres: ['Ação', 'Ficção científica'], actors: ['Keanu Reeves', 'Carrie-Anne Moss'], directors: ['Wachowski'], year: 1999 }],
        ['13', { genres: ['Terror'], actors: ['Sigourney Weaver'], directors: ['Ridley Scott'], year: 1979 }],
        ['50', { genres: ['Drama', 'Ficção científica'], actors: ['Louis Hofmann'], year: 2017 }],
        ['70', { genres: ['Rock'] }],
    ])
    const { users, server } = buildPlexYear(2026, { plays, meta, now: Date.UTC(2027, 0, 2) })
    const a = users.get('1')
    assert.equal(a.ms, (260 + 250 + 4) * 60_000)
    assert.equal(a.plays, 8)
    assert.equal(a.movieCount, 1)
    assert.equal(a.movies[0].plays, 2)
    assert.equal(a.episodeCount, 5)
    assert.deepEqual(a.shows[0], { key: '50', title: 'Dark', episodes: 5, ms: 250 * 60_000 })
    assert.deepEqual(a.binge, { key: '50', title: 'Dark', episodes: 5, day: '2026-03-10' })
    assert.equal(a.genres[0].name, 'Ficção científica') // Matrix twice + Dark
    assert.ok(Math.abs(a.genres[0].share - 1) < 1e-9)
    assert.deepEqual(a.decades.map((d) => d.decade), [1990, 2010])
    assert.equal(a.favReleaseYear, 1999)
    assert.equal(a.music.artists[0].title, 'Band')
    assert.equal(a.music.genres[0].name, 'Rock')
    assert.equal(a.devices[0].name, 'tv')
    assert.equal(a.days.length, 365)
    assert.equal(a.days[4], 130)
    assert.equal(a.bestMonth, 2) // March: the five episodes
    assert.equal(a.position.pos, 1)
    assert.equal(a.actors.length, 0) // actors need at least two titles
    // Soulmate: 1 and 2 both watched Matrix and Dark (3+ episodes); 3 only Matrix
    assert.deepEqual(a.soulmate, null) // 2 titles in common is not enough
    assert.equal(users.get('3').soulmate, null)
    // The server
    assert.equal(server.people, 3)
    assert.equal(server.movies[0].title, 'Matrix')
    assert.equal(server.movies[0].viewers, 3)
    assert.equal(server.shows[0].viewers, 2)
    assert.deepEqual(server.top.map((t) => t.id), ['1', '2', '3'])
    assert.equal(server.partial, false)
})

test('soulmate: who watched the most of the same titles', () => {
    const plays = []
    for (const user of [1, 2]) {
        for (const key of [10, 11, 12]) plays.push(playFromRow(row(user, 'movie', { key, title: `M${key}`, started: '2026-02-01T20:00:00Z' })))
    }
    plays.push(playFromRow(row(3, 'movie', { key: 10, title: 'M10', started: '2026-02-01T20:00:00Z' })))
    const { users } = buildPlexYear(2026, { plays, now: Date.UTC(2027, 0, 2) })
    assert.deepEqual(users.get('1').soulmate, { id: '2', common: 3 })
    assert.equal(users.get('3').soulmate, null)
})

test('a year not over yet is partial and its days stop today', () => {
    const plays = [playFromRow(row(1, 'movie', { key: 1, started: '2026-01-02T20:00:00Z' }))]
    const { users, server } = buildPlexYear(2026, { plays, now: Date.UTC(2026, 0, 10, 12) })
    assert.equal(users.get('1').partial, true)
    assert.equal(users.get('1').days.length, 10)
    assert.equal(server.days.length, 10)
})

test('Tautulli client: pages through the history, and never shows the key in errors', async () => {
    const cfg = { url: 'http://tautulli:8181/', apiKey: 'secret-key' }
    const seen = []
    const fetchImpl = async (url) => {
        seen.push(url)
        const start = Number(url.searchParams.get('start'))
        const rows = start === 0 ? Array.from({ length: 1000 }, (_, i) => ({ id: i })) : [{ id: 1000 }]
        return { ok: true, status: 200, json: async () => ({ response: { result: 'success', data: { data: rows } } }) }
    }
    const rows = await tautulli.history(Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1), { cfg, fetchImpl })
    assert.equal(rows.length, 1001)
    assert.equal(seen[0].origin + seen[0].pathname, 'http://tautulli:8181/api/v2')
    assert.equal(seen[0].searchParams.get('after'), '2026-01-01')
    assert.equal(seen[0].searchParams.get('before'), '2026-12-31')
    const bad = async () => ({ ok: false, status: 401, json: async () => ({ response: { result: 'error', message: 'Invalid apikey' } }) })
    await assert.rejects(tautulli.users({ cfg, fetchImpl: bad }), (err) => /recusou a chave/.test(err.message) && !err.message.includes('secret-key'))
    const down = async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    }
    await assert.rejects(tautulli.users({ cfg, fetchImpl: down }), (err) => /ECONNREFUSED/.test(err.message) && !err.message.includes('secret-key'))
    await assert.rejects(tautulli.users({ cfg: { url: '', apiKey: '' } }), /não está configurado/)
})

test('plex settings are checked', () => {
    assert.equal(settings.validate('plex', { url: 'http://192.168.1.64:8181', apiKey: 'abc', libraries: ['1', '2'] }), null)
    assert.match(settings.validate('plex', { url: 'tautulli' }), /address/)
    assert.match(settings.validate('plex', { libraries: ['x'] }), /library IDs/)
    assert.match(settings.validate('plex', { nope: 1 }), /Unknown setting/)
    assert.match(settings.validate('plex', { minHours: -1 }), /0 or more/)
})

test('account suggestions by similar names', () => {
    const plexUsers = [{ _id: '1', name: 'Paulo G', username: 'paulog2002' }, { _id: '2', name: 'Zé', username: 'xyz' }, { _id: '3', name: 'Ana', discordId: '999' }]
    const members = [{ id: '111', names: ['Paulo G', 'paulo'] }, { id: '222', names: ['Maria'] }]
    assert.deepEqual(plexStore.suggest(plexUsers, members), { 1: '111' })
})

test('the recap DM says the hours on Plex when there are some', () => {
    const recap = { year: 2026, messages: 10, callMs: 2 * H, activeDays: 3 }
    const text = recapMessage(recap, { lang: 'pt', plex: { ms: 40 * H, shows: [{ title: 'Dark' }] } })
    assert.match(text, /40 h no Plex · série do ano: \*\*Dark\*\*/)
    assert.doesNotMatch(recapMessage(recap, { lang: 'pt' }), /Plex/)
})

// ---- The Plex login, through the panel's HTTP server ----------------------------------------

test('Plex login: only Plex users of the server get in, and they only see the recap', async (t) => {
    const saved = { ...config.plex }
    Object.assign(config.plex, { enabled: true, plexLogin: true, url: 'http://tautulli:8181', apiKey: 'k' })
    const patched = { seen: plexStore.seen, userDoc: plexStore.userDoc }
    const docs = new Map()
    plexStore.seen = async (id, name) => docs.set(id, { _id: id, name, discordId: null })
    plexStore.userDoc = async (id) => docs.get(id) ?? null
    t.after(() => {
        Object.assign(config.plex, saved)
        Object.assign(plexStore, patched)
    })

    let plexUser = '555'
    const fakeFetch = async (url) => {
        url = String(url)
        if (url.startsWith('https://plex.tv/api/v2/pins?')) return { ok: true, status: 201, json: async () => ({ id: 42, code: 'abcd' }) }
        if (url.startsWith('https://plex.tv/api/v2/pins/42')) return { ok: true, status: 200, json: async () => ({ id: 42, authToken: 'tok' }) }
        if (url.startsWith('https://plex.tv/api/v2/user')) return { ok: true, status: 200, json: async () => ({ id: Number(plexUser), username: `plex${plexUser}`, title: `Plex ${plexUser}` }) }
        if (url.includes('cmd=get_users')) return { ok: true, status: 200, json: async () => ({ response: { result: 'success', data: [{ user_id: 555, username: 'plex555' }] } }) }
        return { ok: false, status: 404, json: async () => ({}) }
    }
    const client = { guilds: { cache: new Map() }, application: { id: '999' }, user: null }
    const server = createWebServer({ client, features: { enabled: [], disabled: [] }, port: 0, user: 'admin', password: 'pw', fetchImpl: fakeFetch })
    await new Promise((resolve) => server.once('listening', resolve))
    t.after(() => server.close())
    const base = `http://127.0.0.1:${server.address().port}`
    const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
    const cookieOf = (res, name) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`))

    assert.equal((await (await get('/api/auth/options')).json()).plex, true)
    assert.equal((await get('/recap')).status, 200)

    async function login() {
        const start = await get('/api/auth/plex')
        assert.equal(start.status, 302)
        const to = new URL(start.headers.get('location').replace('#?', '?'))
        assert.equal(to.hostname, 'app.plex.tv')
        assert.equal(to.searchParams.get('code'), 'abcd')
        assert.match(to.searchParams.get('forwardUrl'), /\/api\/auth\/plex\/callback$/)
        const back = await get('/api/auth/plex/callback', cookieOf(start, 'cozyalley_session_state_plex'))
        return { location: back.headers.get('location'), session: cookieOf(back, 'cozyalley_session') }
    }
    plexUser = '777' // not a user of this Plex server
    const outsider = await login()
    assert.equal(outsider.location, '/recap?login=plex-not-user')
    assert.equal(outsider.session, undefined)

    plexUser = '555'
    const ok = await login()
    assert.equal(ok.location, '/recap')
    const me = await (await get('/api/me', ok.session)).json()
    assert.equal(me.role, 'plex')
    assert.equal(me.plexId, '555')
    assert.equal(me.full, false)
    assert.equal((await get('/api/db/collections', ok.session)).status, 403)
    assert.equal((await get('/api/config', ok.session)).status, 403)
    assert.equal(docs.get('555').name, 'Plex 555')

    // The callback without the state cookie goes nowhere
    assert.equal((await get('/api/auth/plex/callback')).headers.get('location'), '/recap?login=expired')
})

test("the panel never gets Tautulli's key back, and saving the mask keeps it", async (t) => {
    const saved = { ...config.plex }
    t.after(() => Object.assign(config.plex, saved))
    config.plex.apiKey = 'real-key'
    const client = { guilds: { cache: new Map() }, application: { id: '999' }, user: null, isReady: () => false, ws: { ping: -1 } }
    const server = createWebServer({ client, features: { enabled: [], disabled: [] }, port: 0, user: 'admin', password: 'pw' })
    await new Promise((resolve) => server.once('listening', resolve))
    t.after(() => server.close())
    const base = `http://127.0.0.1:${server.address().port}`
    const headers = { 'x-requested-with': 'cozyalley-panel', 'content-type': 'application/json' }
    const login = await fetch(`${base}/api/login`, { method: 'POST', headers, body: JSON.stringify({ user: 'admin', password: 'pw' }) })
    const cookie = login.headers.getSetCookie()[0].split(';')[0]
    const data = await (await fetch(`${base}/api/config`, { headers: { cookie } })).json()
    const plex = data.sections.find((s) => s.key === 'plex')
    assert.equal(plex.running.apiKey, '••••••••')
    assert.ok(!JSON.stringify(data).includes('real-key'))
})

test('Tautulli under an HTTP Root: the path is found from where its home page redirects', async () => {
    const cfg = { url: 'http://192.168.1.64:8181', apiKey: 'k' }
    const calls = []
    const fetchImpl = async (url, opts = {}) => {
        url = String(url)
        calls.push(url)
        if (url === 'http://192.168.1.64:8181/' && opts.redirect === 'manual') return { status: 303, headers: new Headers({ location: 'http://192.168.1.64:8181/tautulli.cozyalley.net/auth/login?redirect_uri=/' }) }
        if (url.startsWith('http://192.168.1.64:8181/tautulli.cozyalley.net/api/v2?')) return { ok: true, status: 200, json: async () => ({ response: { result: 'success', data: [{ user_id: 5, username: 'ana' }] } }) }
        return { ok: false, status: 404, json: async () => Promise.reject(new SyntaxError('html')) }
    }
    const list = await tautulli.users({ cfg, fetchImpl })
    assert.deepEqual(list.map((u) => u.id), ['5'])
    assert.equal(calls.length, 3)
    await tautulli.users({ cfg, fetchImpl }) // the path is kept
    assert.equal(calls.length, 4)
    const nowhere = async (url, opts = {}) => (opts.redirect === 'manual' ? { status: 200, headers: new Headers() } : { ok: false, status: 404, json: async () => Promise.reject(new SyntaxError('html')) })
    await assert.rejects(tautulli.users({ cfg: { url: 'http://other:8181', apiKey: 'k' }, fetchImpl: nowhere }), (err) => /HTTP Root/.test(err.message) && err.status === 424)
})
