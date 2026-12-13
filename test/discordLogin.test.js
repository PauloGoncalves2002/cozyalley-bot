const test = require('node:test')
const assert = require('node:assert/strict')
const { PermissionFlagsBits } = require('discord.js')
const { createAuth } = require('../lib/web/auth')
const { discordLoginConfig, authorizeUrl, fetchDiscordUser, panelRole } = require('../lib/web/discordAuth')
const { createWebServer } = require('../lib/web/server')
const config = require('../config')

const MOD_ROLE = config.roles.mod

/** A guild member with these role IDs; `admin` gives it Administrator. */
function fakeMember(id, { roles = [], admin = false } = {}) {
    return {
        id,
        displayName: `Member ${id}`,
        permissions: { has: (perm) => admin && perm === PermissionFlagsBits.Administrator },
        roles: { cache: new Set(roles) },
        displayAvatarURL: () => `https://cdn.discordapp.com/avatars/${id}/a.png`,
    }
}

test('Discord sessions keep their role, and old tokens are full access', () => {
    const auth = createAuth({ secret: 'token\0client-secret' })
    assert.equal(auth.passwordLogin, false)
    assert.equal(auth.login('ip', 'admin', '').ok, false)
    const token = auth.createSession({ name: 'ana', role: 'member', id: '123456789012345678' })
    assert.deepEqual(auth.verify(token), { name: 'ana', role: 'member', id: '123456789012345678', avatar: null })
    assert.throws(() => auth.createSession({ name: 'x', role: 'owner' }))
    // a login state is not a session
    assert.equal(auth.verify(auth.createState()), null)
})

test('the login state must match the cookie and come from this server', () => {
    let clock = 0
    const auth = createAuth({ secret: 's', now: () => clock })
    const other = createAuth({ secret: 'other' })
    const state = auth.createState()
    assert.ok(auth.checkState(state, state))
    assert.equal(auth.checkState(state, auth.createState()), false)
    assert.equal(auth.checkState(state, undefined), false)
    const forged = other.createState()
    assert.equal(auth.checkState(forged, forged), false)
    clock += 11 * 60 * 1000
    assert.equal(auth.checkState(state, state), false)
})

test('the Discord login is on only with a secret and a redirect', () => {
    assert.equal(discordLoginConfig({}), null)
    assert.equal(discordLoginConfig({ DISCORD_CLIENT_SECRET: 'x' }), null)
    assert.deepEqual(discordLoginConfig({ DISCORD_CLIENT_SECRET: 'x', DISCORD_REDIRECT_URI: 'https://p/api/auth/discord/callback' }), {
        clientId: null,
        clientSecret: 'x',
        redirectUri: 'https://p/api/auth/discord/callback',
    })
    const url = new URL(authorizeUrl({ clientId: '1', redirectUri: 'https://p/cb', state: 'st' }))
    assert.equal(url.searchParams.get('scope'), 'identify')
    assert.equal(url.searchParams.get('state'), 'st')
})

test('mods are members with Administrator or the mod role', () => {
    assert.equal(panelRole(fakeMember('1'), MOD_ROLE), 'member')
    assert.equal(panelRole(fakeMember('1', { roles: [MOD_ROLE] }), MOD_ROLE), 'mod')
    assert.equal(panelRole(fakeMember('1', { admin: true }), MOD_ROLE), 'mod')
})

test('a refused code is an error', async () => {
    const fakeFetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) })
    await assert.rejects(fetchDiscordUser({ clientId: '1', clientSecret: 's', redirectUri: 'r', code: 'c' }, fakeFetch), /invalid_grant/)
})

// ---- The whole login, through the panel's HTTP server --------------------------------------

async function startPanel(members) {
    const guild = {
        members: {
            cache: members,
            fetch: async (id) => members.get(id) ?? Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 })),
        },
    }
    const client = { guilds: { cache: new Map([[config.roles.everyone, guild]]) }, application: { id: '999' }, user: null }
    let loggedIn = null
    const fakeFetch = async (url) => {
        if (url.endsWith('/oauth2/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'at', token_type: 'Bearer' }) }
        if (url.endsWith('/users/@me')) return { ok: true, status: 200, json: async () => ({ id: loggedIn, username: `user${loggedIn}` }) }
        return { ok: true, status: 200, json: async () => ({}) }
    }
    const server = createWebServer({
        client,
        features: { enabled: [], disabled: [] },
        port: 0,
        user: 'admin',
        password: null,
        discordLogin: { clientId: null, clientSecret: 'secret', redirectUri: 'http://panel/api/auth/discord/callback' },
        fetchImpl: fakeFetch,
    })
    await new Promise((resolve) => server.once('listening', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
    const cookieOf = (res, name) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`))

    /** Logs in as this Discord ID and returns the session cookie (or the redirect if refused). */
    async function login(id) {
        loggedIn = id
        const start = await get('/api/auth/discord')
        assert.equal(start.status, 302)
        const to = new URL(start.headers.get('location'))
        assert.equal(to.hostname, 'discord.com')
        assert.equal(to.searchParams.get('client_id'), '999')
        const state = to.searchParams.get('state')
        const back = await get(`/api/auth/discord/callback?code=abc&state=${encodeURIComponent(state)}`, cookieOf(start, 'cozyalley_session_state'))
        return { location: back.headers.get('location'), session: cookieOf(back, 'cozyalley_session') }
    }
    return { server, get, login }
}

test('members log in to an empty panel, mods get everything, others are refused', async (t) => {
    const members = new Map([
        ['111111111111111111', fakeMember('111111111111111111')],
        ['222222222222222222', fakeMember('222222222222222222', { roles: [MOD_ROLE] })],
    ])
    const panel = await startPanel(members)
    t.after(() => panel.server.close())

    assert.deepEqual(await (await panel.get('/api/auth/options')).json(), { password: false, discord: true, plex: false, recapOnly: false })

    const outsider = await panel.login('333333333333333333')
    assert.equal(outsider.location, '/?login=not-member')
    assert.equal(outsider.session, undefined)

    const member = await panel.login('111111111111111111')
    assert.equal(member.location, '/')
    const me = await (await panel.get('/api/me', member.session)).json()
    assert.equal(me.role, 'member')
    assert.equal(me.full, false)
    assert.equal((await panel.get('/api/db/collections', member.session)).status, 403)
    assert.equal((await panel.get('/api/logs', member.session)).status, 403)

    const mod = await panel.login('222222222222222222')
    assert.equal((await (await panel.get('/api/me', mod.session)).json()).role, 'mod')

    // roles are checked on every request: a member who becomes a mod gets in at once...
    members.get('111111111111111111').roles.cache.add(MOD_ROLE)
    assert.equal((await (await panel.get('/api/me', member.session)).json()).full, true)
    // ...and someone who leaves the server is logged out
    members.delete('222222222222222222')
    assert.equal((await panel.get('/api/me', mod.session)).status, 401)

    // a callback without the matching state cookie is refused
    const forged = await panel.get('/api/auth/discord/callback?code=abc&state=xyz')
    assert.equal(forged.headers.get('location'), '/?login=expired')
})
