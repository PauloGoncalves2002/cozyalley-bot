const crypto = require('node:crypto')

// Login for the web panel, two ways:
//  - one user and password from the environment (WEB_USER / WEB_PASSWORD): full access ("admin");
//  - "Login with Discord" (lib/web/discordAuth.js): server members get in, mods get full access.
// After logging in the browser gets a signed cookie, so there is nothing to store on the server.
// The signing key comes from the password and the secrets, so changing them logs everyone out.

const COOKIE = 'cozyalley_session'
const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const MAX_FAILURES = 5
const LOCKOUT_MS = 15 * 60 * 1000

const sha256 = (text) => crypto.createHash('sha256').update(text).digest()

const ROLES = ['admin', 'mod', 'member', 'plex'] // plex: logged in with Plex, sees only the recap
const STATE_MS = 10 * 60 * 1000

function createAuth({ user = 'admin', password, secret = '', now = () => Date.now() }) {
    if (!password && !secret) throw new Error('WEB_PASSWORD is not set')
    const key = sha256(`cozyalley-web\0${secret}\0${user}\0${password ?? ''}`)
    const failures = new Map() // ip -> { count, until }

    const sign = (payload) => crypto.createHmac('sha256', key).update(payload).digest('base64url')

    /** Compares in constant time, so the response time says nothing about the password. */
    const same = (a, b) => crypto.timingSafeEqual(sha256(String(a)), sha256(String(b)))

    const seal = (data) => {
        const payload = Buffer.from(JSON.stringify(data)).toString('base64url')
        return `${payload}.${sign(payload)}`
    }
    /** The data of a token this key signed, or null. */
    function unseal(token) {
        if (typeof token !== 'string') return null
        const [payload, signature] = token.split('.')
        if (!payload || !signature) return null
        const expected = sign(payload)
        if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
        try {
            const data = JSON.parse(Buffer.from(payload, 'base64url').toString())
            return data && data.exp > now() ? data : null
        } catch {
            return null
        }
    }

    /**
     * A session token. `who` is a user name (password login, full access) or
     * { name, role, id, avatar, plexId } for a Discord or Plex login.
     */
    function createSession(who) {
        const { name, role = 'admin', id, avatar, plexId } = typeof who === 'string' ? { name: who } : who
        if (!ROLES.includes(role)) throw new Error(`Unknown role ${role}`)
        return seal({ u: name, r: role, id, a: avatar, p: plexId ?? undefined, exp: now() + SESSION_MS })
    }

    /** The session of a valid token, { name, role, id, avatar, plexId }, or null. */
    function verify(token) {
        const data = unseal(token)
        if (!data || data.k) return null // `k`: a login state, not a session
        const role = data.r ?? 'admin' // tokens from before Discord logins were all the password user
        if (typeof data.u !== 'string' || !ROLES.includes(role)) return null
        const who = { name: data.u, role, id: data.id ?? null, avatar: data.a ?? null }
        if (data.p) who.plexId = String(data.p)
        return who
    }

    /**
     * A one-time value for a Discord or Plex login: sent to them and kept in a cookie to compare.
     * `extra` (small) comes back with stateData(): where to go after, the Plex PIN...
     */
    function createState(extra = {}) {
        return seal({ ...extra, k: 'state', n: crypto.randomBytes(16).toString('base64url'), exp: now() + STATE_MS })
    }
    /** What createState() kept in a state cookie, or null if it isn't valid any more. */
    function stateData(fromCookie) {
        const data = unseal(fromCookie)
        return data?.k === 'state' ? data : null
    }
    /** Whether the state Discord sent back is the one in this browser's cookie, and still valid. */
    function checkState(fromDiscord, fromCookie) {
        if (typeof fromDiscord !== 'string' || typeof fromCookie !== 'string' || !fromCookie) return false
        return same(fromDiscord, fromCookie) && unseal(fromCookie)?.k === 'state'
    }

    /** Checks a login attempt. Returns { ok, token } or { ok: false, error, retryAfter? }. */
    function login(ip, username, pass) {
        if (!password) return { ok: false, error: 'Password login is off' }
        const record = failures.get(ip)
        if (record && record.until > now()) {
            return { ok: false, error: 'Too many failed attempts, try again later', retryAfter: Math.ceil((record.until - now()) / 1000) }
        }
        // evaluate both so a wrong user name takes as long as a wrong password
        const okUser = same(username ?? '', user)
        const okPass = same(pass ?? '', password)
        if (okUser && okPass) {
            failures.delete(ip)
            return { ok: true, token: createSession(user) }
        }
        // failures count within a window of LOCKOUT_MS from the first one
        const fresh = !record || record.first < now() - LOCKOUT_MS || record.until
        const count = fresh ? 1 : record.count + 1
        const first = fresh ? now() : record.first
        failures.set(ip, { count, first, until: count >= MAX_FAILURES ? now() + LOCKOUT_MS : 0 })
        if (failures.size > 10_000) failures.clear()
        return { ok: false, error: 'Wrong user or password' }
    }

    return {
        login,
        verify,
        createSession,
        createState,
        checkState,
        stateData,
        passwordLogin: Boolean(password),
        cookieName: COOKIE,
        stateCookieName: `${COOKIE}_state`,
        maxAgeSeconds: SESSION_MS / 1000,
        stateMaxAgeSeconds: STATE_MS / 1000,
    }
}

function parseCookies(header = '') {
    const cookies = {}
    for (const part of header.split(';')) {
        const index = part.indexOf('=')
        if (index < 0) continue
        const name = part.slice(0, index).trim()
        try {
            cookies[name] = decodeURIComponent(part.slice(index + 1).trim())
        } catch {}
    }
    return cookies
}

module.exports = { createAuth, parseCookies }
