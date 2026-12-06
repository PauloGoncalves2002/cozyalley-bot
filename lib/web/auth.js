const crypto = require('node:crypto')

// Login for the web panel: one user and password from the environment (WEB_USER / WEB_PASSWORD).
// After logging in the browser gets a signed cookie, so there is nothing to store on the server.
// The signing key comes from the password, so changing WEB_PASSWORD logs everyone out.

const COOKIE = 'cozyalley_session'
const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const MAX_FAILURES = 5
const LOCKOUT_MS = 15 * 60 * 1000

const sha256 = (text) => crypto.createHash('sha256').update(text).digest()

function createAuth({ user = 'admin', password, secret = '', now = () => Date.now() }) {
    if (!password) throw new Error('WEB_PASSWORD is not set')
    const key = sha256(`cozyalley-web\0${secret}\0${user}\0${password}`)
    const failures = new Map() // ip -> { count, until }

    const sign = (payload) => crypto.createHmac('sha256', key).update(payload).digest('base64url')

    /** Compares in constant time, so the response time says nothing about the password. */
    const same = (a, b) => crypto.timingSafeEqual(sha256(String(a)), sha256(String(b)))

    function createSession(username) {
        const payload = Buffer.from(JSON.stringify({ u: username, exp: now() + SESSION_MS })).toString('base64url')
        return `${payload}.${sign(payload)}`
    }

    /** Returns the user name of a valid session token, or null. */
    function verify(token) {
        if (typeof token !== 'string') return null
        const [payload, signature] = token.split('.')
        if (!payload || !signature) return null
        const expected = sign(payload)
        if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
        try {
            const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString())
            return exp > now() ? u : null
        } catch {
            return null
        }
    }

    /** Checks a login attempt. Returns { ok, token } or { ok: false, error, retryAfter? }. */
    function login(ip, username, pass) {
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

    return { login, verify, createSession, cookieName: COOKIE, maxAgeSeconds: SESSION_MS / 1000 }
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
