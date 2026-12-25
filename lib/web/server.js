const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { pipeline } = require('node:stream/promises')
const mongoose = require('mongoose')
const config = require('../../config')
const settings = require('../settings')
const settingsFile = require('../settingsFile')
const { describeCommands } = require('../commandSettings')
const { buildTimeline } = require('../timeline')
const names = require('../names')
const { usersById } = require('../memberMerge')
const history = require('../history')
const recapStore = require('../recapStore')
const plexStore = require('../plexStore')
const tautulli = require('../tautulli')
const plexAuth = require('./plexAuth')
const links = require('../links')
const logs = require('../logs')
const db = require('./db')
const backup = require('../backup')
const xpStore = require('../xpStore')
const xpRules = require('../xpRules')
const { version } = require('../version')
const { backupInfo } = require('../../features/backup')
const { createAuth, parseCookies } = require('./auth')
const { authorizeUrl, fetchDiscordUser, panelRole } = require('./discordAuth')
const log = require('../logRoutes')
const profile = require('../profile')
const configCheck = require('../configCheck')
const User = require('../../models/user-schema')

// Web panel: status, database browser/editor, settings and logs. Runs inside the bot process
// so it can see the Discord client, the database connection and the log lines directly.

const PUBLIC_DIR = path.join(__dirname, '..', '..', 'web')
const STATIC = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/recap': ['index.html', 'text/html; charset=utf-8'], // the recap on its own, without the rest of the panel
    '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/style.css': ['style.css', 'text/css; charset=utf-8'],
}
const MAX_BODY = 2 * 1024 * 1024
const SNOWFLAKE = /^\d{15,21}$/

const SECURITY_HEADERS = {
    'content-security-policy': "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
}

const httpError = (status, message) => Object.assign(new Error(message), { status })

function send(res, status, body, headers = {}) {
    const json = typeof body !== 'string'
    res.writeHead(status, {
        ...SECURITY_HEADERS,
        'cache-control': 'no-store',
        'content-type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
        ...headers,
    })
    res.end(json ? JSON.stringify(body) : body)
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0
        const chunks = []
        req.on('data', (chunk) => {
            size += chunk.length
            if (size > MAX_BODY) {
                reject(httpError(413, 'Request too large'))
                req.destroy()
            } else chunks.push(chunk)
        })
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString()
            if (!text) return resolve({})
            try {
                resolve(JSON.parse(text))
            } catch {
                reject(httpError(400, 'Invalid JSON body'))
            }
        })
        req.on('error', reject)
    })
}

/** Hides passwords and tokens in environment values. */
function maskEnv(name, value) {
    if (value === undefined) return null
    if (/TOKEN|PASSWORD|SECRET|KEY/i.test(name)) return value ? '••••••••' : ''
    if (name === 'MONGO_URI') return value.replace(/\/\/([^:/@]+):([^@]+)@/, '//$1:••••••••@')
    return value
}
const ENV_VARS = [
    'TOKEN', 'MONGO_URI', 'BOT_MODE', 'PREFIX', 'ADMINS_ONLY', 'DYNAMIC_CALLS', 'SURVEY', 'SERVER_LOG', 'XP',
    'SURVEY_BACKUP_CHANNEL', 'BACKUPS', 'BACKUP_DIR', 'BACKUP_INTERVAL_HOURS', 'BACKUP_KEEP', 'BACKUP_CHANNEL', 'FFMPEG_PATH', 'WEB_PORT', 'WEB_USER', 'WEB_PASSWORD', 'WEB_TRUST_PROXY',
    'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI', 'WEB_PUBLIC_URL', 'RECAP_HOST', 'TAUTULLI_URL', 'TAUTULLI_API_KEY', 'NODE_ENV',
    'GIT_COMMIT', 'GIT_COMMIT_DATE',
]

/** Who is logged in, as written in the logs: the password user, @name for a Discord login, plex:name for a Plex one. */
const sessionLabel = (who) => (who.role === 'plex' ? `plex:${who.name}` : who.id ? `@${who.name}` : who.name)

/** Mods and the password login see everything; members and Plex logins only their own recap. */
const isMod = (who) => who?.role === 'admin' || who?.role === 'mod'

const MASK = '••••••••'
/** The panel never gets Tautulli's API key back, only whether there is one. */
function maskPlexKey(sections) {
    for (const s of sections) {
        if (s.key !== 'plex') continue
        for (const k of ['default', 'saved', 'value', 'running']) if (s[k]?.apiKey) s[k] = { ...s[k], apiKey: MASK }
    }
    return sections
}

/** The address the recap has on its own (RECAP_HOST, e.g. recap.cozyalley.net), lower case, or null. */
const recapHost = () => process.env.RECAP_HOST?.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null

function createWebServer({ client, features, port, user, password, discordLogin = null, trustProxy = false, fetchImpl = fetch }) {
    const auth = createAuth({ user, password, secret: `${process.env.TOKEN ?? ''}\0${discordLogin?.clientSecret ?? ''}` })
    const startedAt = new Date()

    const clientIp = (req) =>
        (trustProxy && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress || 'unknown'
    const isHttps = (req) => req.socket.encrypted || (trustProxy && req.headers['x-forwarded-proto'] === 'https')

    function sessionCookie(req, token, maxAge) {
        const parts = [`${auth.cookieName}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`]
        if (isHttps(req)) parts.push('Secure')
        return parts.join('; ')
    }
    // Lax, not Strict: it has to come back with Discord's redirect to the callback
    function stateCookie(req, value, maxAge) {
        const parts = [`${auth.stateCookieName}=${value}`, 'Path=/api/auth/discord', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`]
        if (isHttps(req)) parts.push('Secure')
        return parts.join('; ')
    }
    const redirect = (res, location, cookies = []) => send(res, 302, '', { location, ...(cookies.length && { 'set-cookie': cookies }) })
    const hostOf = (req) => String((trustProxy && req.headers['x-forwarded-host']) || req.headers.host || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '')
    const onRecapHost = (req) => Boolean(recapHost()) && hostOf(req) === recapHost()
    /** Where a login goes back to: the panel, or the recap page (/recap, or / on the recap's own address). */
    const backTo = (req, where) => (where === 'recap' && !onRecapHost(req) ? '/recap' : '/')
    /** The Discord redirect for the address in use: the recap's own address has its own. */
    const discordRedirect = (req) => (onRecapHost(req) ? `https://${recapHost()}/api/auth/discord/callback` : discordLogin.redirectUri)
    const origin = (req) => `${isHttps(req) ? 'https' : 'http'}://${String((trustProxy && req.headers['x-forwarded-host']) || req.headers.host || 'localhost').split(',')[0].trim()}`
    const plexClient = plexAuth.clientId(`${process.env.TOKEN ?? ''}\0${user}`)
    const plexLoginOn = () => Boolean(config.plex?.enabled && config.plex?.plexLogin && tautulli.configured())

    // ---- Discord login ---------------------------------------------------------------------

    const server = () => client.guilds.cache.get(config.roles.everyone) // the @everyone role has the server's ID
    recapStore.setClient(client)

    /** The server member with this ID, null if they aren't in it, undefined if the bot can't tell now. */
    async function serverMember(id) {
        const guild = server()
        if (!guild) return undefined
        try {
            return await guild.members.fetch(id) // from the cache when it's there, kept up to date by the gateway
        } catch (err) {
            if (err.code === 10007 || err.code === 10013) return null // Unknown Member / Unknown User
            return undefined
        }
    }

    /**
     * The session as it stands now: a Discord login gets its role from the member's current roles
     * (losing the mod role takes the access away at once) and ends if they left the server.
     */
    async function currentSession(who) {
        if (!who?.id || who.role === 'plex') return who // a Plex login only ever sees the recap
        const member = await serverMember(who.id)
        if (member === null) return null
        if (member === undefined) return who // bot not connected: keep what it was at login
        return { ...who, role: panelRole(member, config.roles.mod) }
    }

    // ---- Discord helpers -------------------------------------------------------------------

    const avatar = (u) => u?.displayAvatarURL?.({ size: 64 }) ?? null

    /** Names and avatars for a list of Discord user IDs, people who left included (lib/names.js). */
    async function resolveMembers(ids) {
        const result = await names.lookup(client, ids, { wait: 4000 }) // the rest come in the background, for next time
        for (const info of Object.values(result)) if (info.deleted && !info.name) info.name = 'Conta apagada'
        return result
    }

    /** Discord IDs of members whose name contains `query`. */
    async function searchMembers(query) {
        const ids = new Set()
        for (const guild of client.guilds.cache.values()) {
            try {
                const found = await guild.members.search({ query, limit: 100 })
                for (const id of found.keys()) ids.add(id)
            } catch {}
            const lower = query.toLowerCase()
            for (const member of guild.members.cache.values()) {
                if ([member.displayName, member.user.username, member.user.globalName].some((n) => n?.toLowerCase().includes(lower))) ids.add(member.id)
            }
        }
        return [...ids]
    }

    /** Channels, categories and roles of every server, to show names next to IDs. */
    function discordLookup() {
        const guilds = client.guilds.cache.map((guild) => ({
            id: guild.id,
            name: guild.name,
            channels: guild.channels.cache
                .map((c) => ({ id: c.id, name: c.name, type: c.type, parentId: c.parentId ?? null, position: c.rawPosition ?? 0 }))
                .sort((a, b) => a.position - b.position),
            roles: guild.roles.cache
                .map((r) => ({ id: r.id, name: r.name, color: r.hexColor, position: r.position }))
                .sort((a, b) => b.position - a.position),
        }))
        return { guilds }
    }

    function status() {
        const memory = process.memoryUsage()
        return {
            bot: client.user ? { tag: client.user.tag, id: client.user.id, avatar: avatar(client.user) } : null,
            ready: client.isReady(),
            ping: client.ws.ping,
            mode: config.mode,
            prefix: config.prefix,
            adminsOnly: config.adminsOnly,
            version: { number: version.number, commit: version.shortCommit, date: version.date },
            startedAt,
            uptime: process.uptime(),
            node: process.version,
            memory: { rss: memory.rss, heapUsed: memory.heapUsed },
            database: { state: ['disconnected', 'connected', 'connecting', 'disconnecting'][mongoose.connection.readyState] ?? 'unknown', name: mongoose.connection.name ?? null },
            features,
            commands: new Set(client.commands?.values() ?? []).size,
            guilds: client.guilds.cache.map((g) => ({ id: g.id, name: g.name, members: g.memberCount, icon: g.iconURL({ size: 64 }) })),
            music: client.distube?.queues?.collection?.size ?? 0,
            voiceMembers: client.guilds.cache.reduce((n, g) => n + g.voiceStates.cache.filter((v) => v.channelId).size, 0),
        }
    }

    // ---- Routes ----------------------------------------------------------------------------

    const routes = []
    // open: no login needed. member: any login (server members too). Otherwise: mods and the password user.
    const route = (method, pattern, handler, { open = false, member = false, raw = false } = {}) => {
        const keys = []
        const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`)
        routes.push({ method, regex, keys, handler, open, member, raw })
    }

    route('GET', '/api/auth/options', ({ req, res }) => send(res, 200, {
        password: auth.passwordLogin && !onRecapHost(req),
        discord: Boolean(discordLogin),
        plex: plexLoginOn(),
        recapOnly: onRecapHost(req),
    }), { open: true })

    route('GET', '/api/auth/discord', ({ req, res, query }) => {
        const where = query.get('to') === 'recap' || onRecapHost(req) ? 'recap' : 'panel'
        const clientId = discordLogin?.clientId ?? client.application?.id ?? client.user?.id
        if (!discordLogin || !clientId) return redirect(res, `${backTo(req, where)}?login=unavailable`)
        const state = auth.createState({ b: where })
        redirect(res, authorizeUrl({ clientId, redirectUri: discordRedirect(req), state }), [stateCookie(req, state, auth.stateMaxAgeSeconds)])
    }, { open: true })

    route('GET', '/api/auth/discord/callback', async ({ req, res, query }) => {
        const clearState = stateCookie(req, '', 0)
        const where = auth.stateData(parseCookies(req.headers.cookie)[auth.stateCookieName])?.b ?? (onRecapHost(req) ? 'recap' : 'panel')
        const back = (reason) => redirect(res, `${backTo(req, where)}?login=${reason}`, [clearState])
        if (!discordLogin) return back('unavailable')
        if (query.get('error')) return back(query.get('error') === 'access_denied' ? 'cancelled' : 'failed')
        if (!auth.checkState(query.get('state'), parseCookies(req.headers.cookie)[auth.stateCookieName])) return back('expired')
        const code = query.get('code')
        if (!code) return back('failed')
        let discordUser
        try {
            const clientId = discordLogin.clientId ?? client.application?.id ?? client.user?.id
            discordUser = await fetchDiscordUser({ ...discordLogin, redirectUri: discordRedirect(req), clientId, code }, fetchImpl)
        } catch (err) {
            log.warn('webLogin', `Web panel: Discord login failed from ${clientIp(req)}: ${err.message}`)
            return back('failed')
        }
        const member = await serverMember(discordUser.id)
        if (member === undefined) return back('offline')
        if (member === null) {
            log.warn('webLogin', `Web panel: ${discordUser.username} (${discordUser.id}) tried to log in with Discord but isn't in the server`)
            return back('not-member')
        }
        const role = panelRole(member, config.roles.mod)
        const avatarUrl = member.displayAvatarURL?.({ size: 64 }) ?? null
        const who = { name: discordUser.username, role, id: discordUser.id, avatar: avatarUrl }
        log('webLogin', `Web panel: ${sessionLabel(who)} (${discordUser.id}) logged in with Discord as ${role} from ${clientIp(req)}`)
        redirect(res, backTo(req, where), [clearState, sessionCookie(req, auth.createSession(who), auth.maxAgeSeconds)])
    }, { open: true })

    // ---- Plex login (lib/web/plexAuth.js): for the recap only ---------------------------------
    // /api/auth/plex: log in with Plex (people who only use Plex). /api/auth/plex?link=1: someone
    // logged in with Discord links their Plex account to it.

    const plexState = (req, value, maxAge) => {
        const parts = [`${auth.stateCookieName}_plex=${value}`, 'Path=/api/auth/plex', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`]
        if (isHttps(req)) parts.push('Secure')
        return parts.join('; ')
    }

    route('GET', '/api/auth/plex', async ({ req, res, query }) => {
        const linking = query.get('link') === '1'
        const fail = (reason) => redirect(res, `${backTo(req, 'recap')}?login=${reason}`)
        if (!plexLoginOn() && !(linking && config.plex?.enabled && tautulli.configured())) return fail('plex-unavailable')
        let linkTo = null
        if (linking) {
            const who = await currentSession(auth.verify(parseCookies(req.headers.cookie)[auth.cookieName]))
            if (!who?.id || who.role === 'plex') return fail('plex-link-login')
            linkTo = who.id
        }
        let pin
        try {
            pin = await plexAuth.createPin(plexClient, fetchImpl)
        } catch (err) {
            log.warn('webLogin', `Recap: Plex login failed from ${clientIp(req)}: ${err.message}`)
            return fail('plex-failed')
        }
        const state = auth.createState({ pin: pin.id, l: linkTo ?? undefined })
        const forwardUrl = `${origin(req)}/api/auth/plex/callback`
        redirect(res, plexAuth.authUrl({ client: plexClient, code: pin.code, forwardUrl }), [plexState(req, state, auth.stateMaxAgeSeconds)])
    }, { open: true })

    route('GET', '/api/auth/plex/callback', async ({ req, res }) => {
        const clear = plexState(req, '', 0)
        const home = backTo(req, 'recap')
        const fail = (reason) => redirect(res, `${home}?login=${reason}`, [clear])
        const state = auth.stateData(parseCookies(req.headers.cookie)[`${auth.stateCookieName}_plex`])
        if (!state?.pin) return fail('expired')
        let plexUser
        try {
            plexUser = await plexAuth.pinUser(plexClient, state.pin, fetchImpl)
        } catch (err) {
            log.warn('webLogin', `Recap: Plex login failed from ${clientIp(req)}: ${err.message}`)
            return fail('plex-failed')
        }
        if (!plexUser) return fail('cancelled')
        // Only people who use this Plex server (Tautulli knows them)
        let known
        try {
            known = (await tautulli.users({ fetchImpl })).some((u) => u.id === plexUser.id)
        } catch (err) {
            log.warn('webLogin', `Recap: could not check the Plex login of ${plexUser.username} with Tautulli: ${err.message}`)
            return fail('plex-failed')
        }
        if (!known) {
            log.warn('webLogin', `Recap: ${plexUser.username} tried to log in with Plex but doesn't use the server`)
            return fail('plex-not-user')
        }
        if (state.l) {
            // The session cookie (SameSite=Strict) doesn't come with Plex's redirect: the signed
            // state says who started the link, from this browser
            const member = await serverMember(state.l)
            if (!member) return fail(member === null ? 'not-member' : 'offline')
            await plexStore.setLink(plexUser.id, state.l, { by: 'self', name: plexUser.name })
            log('webLogin', `Recap: @${member.user?.username ?? state.l} linked the Plex account ${plexUser.username}`)
            return redirect(res, `${home}?plex=linked`, [clear])
        }
        await plexStore.seen(plexUser.id, plexUser.name)
        const doc = await plexStore.userDoc(plexUser.id)
        const who = { name: plexUser.name, role: 'plex', id: doc?.discordId ?? null, avatar: plexUser.thumb, plexId: plexUser.id }
        log('webLogin', `Recap: ${sessionLabel(who)} (${plexUser.id}) logged in with Plex from ${clientIp(req)}`)
        redirect(res, home, [clear, sessionCookie(req, auth.createSession(who), auth.maxAgeSeconds)])
    }, { open: true })

    route('POST', '/api/login', async ({ req, res, body }) => {
        const result = auth.login(clientIp(req), body.user, body.password)
        if (!result.ok) {
            log.warn('webLogin', `Web panel: failed login for "${String(body.user).slice(0, 50)}" from ${clientIp(req)}`)
            return send(res, result.retryAfter ? 429 : 401, { error: result.error }, result.retryAfter ? { 'retry-after': String(result.retryAfter) } : {})
        }
        log('webLogin', `Web panel: ${user} logged in from ${clientIp(req)}`)
        send(res, 200, { user, role: 'admin' }, { 'set-cookie': sessionCookie(req, result.token, auth.maxAgeSeconds) })
    }, { open: true })

    route('POST', '/api/logout', ({ req, res }) => send(res, 200, { ok: true }, { 'set-cookie': sessionCookie(req, '', 0) }), { open: true })
    route('GET', '/api/me', ({ res, who }) => {
        const member = who.id ? server()?.members.cache.get(who.id) : null
        send(res, 200, { user: member?.displayName ?? who.name, role: who.role, id: who.id, avatar: who.avatar, plexId: who.plexId ?? null, full: isMod(who) })
    }, { member: true })

    // ---- Profiles: members edit their own, mods anyone's (lib/profile.js) --------------------

    /** The member a profile request is about: "me" is the logged-in Discord account. */
    function profileTarget(who, id) {
        const target = id === 'me' ? who.id : id
        if (!target || !SNOWFLAKE.test(target)) throw Object.assign(new Error(id === 'me' ? 'Esta sessão não tem conta do Discord: escolhe um membro' : 'ID inválido'), { status: 400 })
        if (target !== who.id && !isMod(who)) throw Object.assign(new Error('Só os mods podem ver e editar o perfil de outros membros'), { status: 403 })
        return target
    }

    route('GET', '/api/profile/:id', async ({ res, params, who }) => {
        const id = profileTarget(who, params.id)
        const userDb = await User.findOne({ discordId: id }).lean()
        const info = (await resolveMembers([id]))[id] ?? {}
        send(res, 200, {
            id,
            name: info.name ?? id,
            avatar: info.avatar ?? null,
            self: id === who.id,
            mod: isMod(who),
            started: Boolean(userDb),
            profile: profile.profileOf(userDb),
            limits: { description: profile.DESCRIPTION_MAX, location: profile.LOCATION_MAX },
        })
    }, { member: true })

    route('PUT', '/api/profile/:id', async ({ res, params, body, who, session }) => {
        const id = profileTarget(who, params.id)
        const result = await profile.editProfile(id, body.changes, { id: who.id, tag: session, mod: isMod(who) })
        if (!result.ok) return send(res, 400, { error: result.error })
        send(res, 200, result)
    }, { member: true })

    // Mods: find members by name for the profile page
    route('GET', '/api/profile-search', async ({ res, query }) => {
        const q = query.get('q')?.trim() ?? ''
        if (q.length < 2) return send(res, 200, [])
        const ids = SNOWFLAKE.test(q) ? [q] : (await searchMembers(q)).slice(0, 20)
        const found = await resolveMembers(ids)
        send(res, 200, ids.map((id) => ({ id, name: found[id]?.name ?? id, avatar: found[id]?.avatar ?? null })))
    })

    route('GET', '/api/status', ({ res }) => send(res, 200, status()))
    route('GET', '/api/config/check', ({ res }) => send(res, 200, configCheck.report(client)))
    route('GET', '/api/discord', ({ res }) => send(res, 200, discordLookup()))

    route('POST', '/api/members', async ({ res, body }) => {
        const ids = Array.isArray(body.ids) ? body.ids.slice(0, 500).map(String) : []
        send(res, 200, await resolveMembers(ids))
    })

    route('GET', '/api/db/collections', async ({ res }) => send(res, 200, await db.listCollections()))

    route('GET', '/api/db/c/:name', async ({ res, params, query }) => {
        let discordIds
        const q = query.get('q')?.trim()
        if (q) discordIds = SNOWFLAKE.test(q) ? [q] : await searchMembers(q)
        const result = await db.find(params.name, {
            filter: query.get('filter') || undefined,
            sort: query.get('sort') || undefined,
            skip: query.get('skip'),
            limit: query.get('limit'),
            discordIds,
        })
        const ids = result.docs.map((d) => d.discordId).filter((id) => typeof id === 'string')
        result.members = await resolveMembers(ids)
        send(res, 200, result)
    })

    route('POST', '/api/db/c/:name', async ({ res, params, body, session }) => {
        const doc = await db.insert(params.name, body.document)
        log('webDb', `Web panel: ${session} added a document to ${params.name}`)
        await xpStore.afterEdit(params.name)
        send(res, 201, doc)
    })
    route('GET', '/api/db/c/:name/doc', async ({ res, params, query }) => send(res, 200, await db.findOne(params.name, query.get('id'))))
    route('PUT', '/api/db/c/:name/doc', async ({ res, params, query, body, session }) => {
        const doc = await db.replace(params.name, query.get('id'), body.document)
        log('webDb', `Web panel: ${session} edited ${params.name} ${query.get('id')}`)
        await xpStore.afterEdit(params.name)
        send(res, 200, doc)
    })
    route('DELETE', '/api/db/c/:name/doc', async ({ res, params, query, session }) => {
        await db.remove(params.name, query.get('id'))
        log('webDb', `Web panel: ${session} deleted ${params.name} ${query.get('id')}`)
        await xpStore.afterEdit(params.name)
        send(res, 200, { ok: true })
    })

    route('GET', '/api/config', ({ res }) => {
        const env = Object.fromEntries(ENV_VARS.map((name) => [name, maskEnv(name, process.env[name])]))
        send(res, 200, { mode: config.mode, sections: maskPlexKey(settings.describe()), env, commands: describeCommands(client.commands) })
    })
    // Every setting in one JSON file (lib/settingsFile.js), without Tautulli's API key
    route('GET', '/api/config/export', ({ res, session }) => {
        log('webSettings', `Web panel: ${session} exported the settings`)
        send(res, 200, settingsFile.toText(settingsFile.exportSettings()), {
            'content-type': 'application/json; charset=utf-8',
            'content-disposition': `attachment; filename="${settingsFile.fileName()}"`,
        })
    })
    // What importing a file would change, without changing anything
    route('POST', '/api/config/import/preview', ({ res, body }) => send(res, 200, settingsFile.preview(body.file)))
    route('POST', '/api/config/import', async ({ res, body, session }) => {
        const result = await settingsFile.importSettings(body.file, body.sections)
        log('webSettings', `Web panel: ${session} imported settings from a file: ${result.changed.join(', ')}`)
        send(res, 200, { ...result, sections: maskPlexKey(settings.describe()) })
    })
    route('PUT', '/api/config/:section', async ({ res, params, body, session }) => {
        let value = body.value
        // The panel only has the masked key: unchanged, it stays as it was
        if (params.section === 'plex' && value?.apiKey === MASK) value = { ...value, apiKey: config.plex.apiKey }
        await settings.set(params.section, value)
        log('webSettings', `Web panel: ${session} changed the setting "${params.section}"`)
        send(res, 200, { sections: maskPlexKey(settings.describe()) })
    })
    route('DELETE', '/api/config/:section', async ({ res, params, session }) => {
        await settings.reset(params.section)
        log('webSettings', `Web panel: ${session} reset the setting "${params.section}" to the default`)
        send(res, 200, { sections: maskPlexKey(settings.describe()) })
    })

    route('POST', '/api/restart', async ({ res, session }) => {
        log.warn('webSettings', `Web panel: ${session} asked for a restart`)
        send(res, 200, { ok: true })
        await logs.flush().catch(() => {})
        setTimeout(() => process.exit(0), 500) // Docker (restart: unless-stopped) starts it again
    })

    // ---- Statistics ------------------------------------------------------------------------

    const liveDb = () => {
        if (mongoose.connection.readyState !== 1) throw httpError(503, 'The database is not connected')
        return mongoose.connection.db
    }

    // Who invited whom, two ways for the panel's two views of the invite tree:
    //  - xpInviter ("normal"): as the XP sees it (lib/xpRules.js relations). Main accounts only: a
    //    group's inviter is its own, an invite by a secondary account counts for its main, and
    //    members with none count as invited by the server owner.
    //  - realInviter ("real"): the invitedById saved for each account, secondary ones included.
    route('GET', '/api/stats/invites', async ({ res }) => {
        const users = await liveDb()
            .collection('users')
            .find({}, { projection: { discordId: 1, invitedById: 1, rank: 1, accFrom: 1, firstJoin: 1 } })
            .toArray()
        const byId = usersById(users.filter((u) => typeof u.discordId === 'string'))
        const valid = [...byId.values()]
        const { invited, inviterOf } = xpRules.relations(valid)
        const counts = new Set([...invited.values()].flat())
        const isAlt = (u) => Boolean(u?.accFrom && u.accFrom !== u.discordId)
        const mainOf = (id) => (isAlt(byId.get(id)) ? byId.get(id).accFrom : id)
        const nodes = {}
        let unknown = 0
        let noInviter = 0
        for (const u of valid) {
            const raw = u.invitedById
            if (raw === 'error') unknown++
            else if (!SNOWFLAKE.test(raw ?? '')) noInviter++
            const xp = inviterOf.get(u.discordId)
            const xpInviter = isAlt(u) || !xp ? null : mainOf(xp)
            nodes[u.discordId] = {
                id: u.discordId,
                xpInviter: xpInviter === u.discordId ? null : xpInviter,
                realInviter: SNOWFLAKE.test(raw ?? '') && raw !== u.discordId ? raw : null,
                inviterUnknown: raw === 'error', // old entries: the bot couldn't tell who invited them
                counts: counts.has(u.discordId),
                rank: u.rank >= 1 ? config.rankRequirements[u.rank - 1]?.name ?? u.rank : null,
                alt: isAlt(u),
                altOf: isAlt(u) && SNOWFLAKE.test(u.accFrom) ? u.accFrom : null, // its main account
                joined: u.firstJoin ?? null,
            }
        }
        // Inviters missing from the users collection (e.g. never did the survey, or the server owner)
        for (const node of Object.values(nodes)) {
            for (const id of [node.xpInviter, node.realInviter]) {
                if (id && !nodes[id]) nodes[id] = { id, xpInviter: null, realInviter: null, counts: false, rank: null, alt: false, altOf: null, joined: null, missing: true }
            }
        }
        const list = Object.values(nodes)
        send(res, 200, {
            nodes: list,
            owner: xpRules.SERVER_OWNER_ID,
            members: await resolveMembers([...list.map((n) => n.id), ...list.map((n) => n.altOf).filter(Boolean)]),
            unknown,
            noInviter,
        })
    })

    // Fixing who invited whom and secondary accounts from the invite tree (same rules as !invitedby and !alt)
    const LINK_ERRORS = {
        self: 'Não pode ser a própria conta.',
        loop: 'Isso fazia um loop: essa pessoa foi convidada (diretamente ou através de outros) por este membro.',
        mainIsAlt: 'Essa conta é ela própria uma conta secundária; escolhe a conta principal.',
        altHasAlts: 'Esta conta tem contas secundárias, por isso não pode ser uma.',
        nothing: 'Não havia nada guardado.',
    }
    const personId = (value, what) => {
        if (value === null || value === '' || value === undefined) return null
        if (!SNOWFLAKE.test(String(value))) throw httpError(400, `${what}: ID do Discord inválido`)
        return String(value)
    }
    const nameForLog = (id) => (id ? client.users.cache.get(id)?.tag ?? id : 'ninguém')
    route('PUT', '/api/people/:id/inviter', async ({ res, params, body, session }) => {
        const id = personId(params.id, 'Membro')
        const inviter = personId(body.inviter, 'Convidante')
        const result = await links.setInviter(id, inviter)
        if (!result.ok) throw httpError(400, LINK_ERRORS[result.error] ?? result.error)
        log('webDb', `Web panel: ${session} set the inviter of ${nameForLog(id)} to ${nameForLog(inviter)} (was ${nameForLog(result.before)})`)
        send(res, 200, { ok: true })
    })
    route('PUT', '/api/people/:id/main', async ({ res, params, body, session }) => {
        const id = personId(params.id, 'Conta')
        const main = personId(body.main, 'Conta principal')
        const result = await links.setMain(id, main)
        if (!result.ok) throw httpError(400, LINK_ERRORS[result.error] ?? result.error)
        log('webDb', `Web panel: ${session} ${main ? `made ${nameForLog(id)} a secondary account of ${nameForLog(main)}` : `made ${nameForLog(id)} a main account again`}`)
        send(res, 200, { ok: true })
    })

    // Activity over time (lib/timeline.js): new members, active members, messages, call time
    route('GET', '/api/stats/timeline', async ({ res, query }) => {
        const db = liveDb()
        const meta = await db.collection('xpMeta').findOne({ _id: 'xp' })
        const logStart = meta?.logStart ?? null
        const [users, daily, snapshots] = await Promise.all([
            db.collection('users').find({}, { projection: { _id: 0, discordId: 1, accFrom: 1, firstJoin: 1 } }).toArray(),
            db.collection('xpDaily').find({}, { projection: { _id: 0, u: 1, day: 1, n: 1, callMs: 1, dailyN: 1 } }).toArray(),
            // only needed for the days the event log doesn't cover (plus the day it started on)
            db.collection('xpsnapshots')
                .find(logStart ? { date: { $lte: new Date(logStart.getTime() + 86_400_000) } } : {}, { projection: { _id: 0, discordId: 1, date: 1, chatXp: 1, callXp: 1 } })
                .toArray(),
        ])
        const guild = client.guilds.cache.get(config.roles.everyone) // the @everyone role has the server's ID
        const imported = await history.forTimeline()
        const timeline = buildTimeline({ users, daily, snapshots, logStart, serverStart: guild?.createdAt ?? null, history: imported, bucket: query.get('bucket') ?? 'week' })
        send(res, 200, { ...timeline, names: await resolveMembers(timeline.members.map((m) => m.id)) })
    })

    // Importing the activity from before the event log from Discord (lib/history.js)
    route('GET', '/api/stats/history', async ({ res }) => send(res, 200, await history.status()))
    route('POST', '/api/stats/history/import', async ({ res, session }) => {
        liveDb()
        const started = history.start(client)
        if (started) log('system', `Web panel: ${session} started the history import from Discord`)
        send(res, 200, await history.status())
    })

    // ---- Yearly recap (lib/recap.js, lib/plexRecap.js) ----------------------------------------

    // The recap has two parts, Discord and Plex, and each person sees the ones they used that
    // year. Members see their own; Plex logins see their own (and their Discord one if their
    // account is linked); mods (and the password login) can see anyone's with ?u=ID (a member)
    // or ?p=ID (a Plex account), and the current year before it opens (config.recap.openDay).
    async function recapWho(who, query) {
        const askedMember = query.get('u')
        const askedPlex = query.get('p')
        if (isMod(who) && askedMember) {
            if (!SNOWFLAKE.test(askedMember)) throw httpError(400, 'Invalid member ID')
            return { discordId: askedMember, plexId: (await plexStore.linkOf(askedMember).catch(() => null))?._id ?? null, self: askedMember === who.id }
        }
        if (isMod(who) && askedPlex) {
            if (!plexStore.PLEX_ID.test(askedPlex)) throw httpError(400, 'ID da conta Plex inválido')
            const doc = await plexStore.userDoc(askedPlex)
            return { discordId: doc?.discordId ?? null, plexId: askedPlex, self: askedPlex === who.plexId }
        }
        if (who.role === 'plex') {
            const doc = await plexStore.userDoc(who.plexId)
            return { discordId: doc?.discordId ?? null, plexId: who.plexId, self: true }
        }
        if (!who.id) return null // the password login: pick someone
        return { discordId: who.id, plexId: (await plexStore.linkOf(who.id).catch(() => null))?._id ?? null, self: true }
    }
    const recapClosed = (who) => !config.recap.enabled && !isMod(who)

    route('GET', '/api/recap', async ({ res, who, query }) => {
        liveDb()
        if (recapClosed(who)) return send(res, 200, { enabled: false, years: [] })
        const target = await recapWho(who, query)
        if (!target) return send(res, 200, { enabled: config.recap.enabled, id: null, years: [], plex: { on: plexStore.enabled() } })
        const all = isMod(who)
        const [discordYears, plexYears, plexDoc] = await Promise.all([
            target.discordId ? recapStore.yearsOf(target.discordId, { all }) : [],
            plexStore.yearsOf(target.plexId).catch((err) => (console.error('Recap: could not read the Plex years:', err.message), [])),
            target.plexId ? plexStore.userDoc(target.plexId) : null,
        ])
        const years = new Map(discordYears.map((y) => [y.year, { ...y, discord: true, plex: false }]))
        for (const year of plexYears) {
            const open = recapStore.isOpen(year)
            if (!open && !all) continue
            years.set(year, { year, open, discord: years.get(year)?.discord ?? false, plex: true })
        }
        send(res, 200, {
            enabled: config.recap.enabled,
            id: target.discordId,
            self: target.self,
            years: [...years.values()].sort((a, b) => b.year - a.year),
            plex: {
                on: plexStore.enabled(),
                id: target.plexId,
                name: plexDoc?.name ?? null,
                hidden: Boolean(plexDoc?.hidden),
                canLink: plexStore.enabled() && Boolean(target.self && target.discordId && who.role !== 'plex'),
                serverPage: plexStore.enabled() && Boolean(config.plex.serverPage),
            },
        })
    }, { member: true })

    route('GET', '/api/recap/:year', async ({ res, who, query, params }) => {
        liveDb()
        if (recapClosed(who)) throw httpError(404, 'O recap está desligado')
        const year = Number(params.year)
        if (!Number.isInteger(year)) throw httpError(400, 'Invalid year')
        if (!isMod(who) && !recapStore.isOpen(year)) throw httpError(404, `O recap de ${year} ainda não abriu`)
        const target = await recapWho(who, query)
        if (!target) throw httpError(400, 'Escolhe um membro (?u=ID): a sessão por palavra-passe não tem conta do Discord')
        const [discord, plex] = await Promise.all([
            target.discordId ? recapStore.recapOf(target.discordId, year) : null,
            plexStore.recapOf(target.plexId, year).catch(() => ({ unavailable: true })),
        ])
        if (!discord && (!plex || plex.unavailable)) throw httpError(404, plex?.unavailable ? 'O Plex não está disponível de momento' : `Sem recap de ${year}`)
        const ids = [target.discordId, ...(discord?.partners ?? []).map((p) => p.id), plex?.soulmate?.discordId].filter(Boolean)
        const people = await resolveMembers([...new Set(ids)])
        const base = discord
            ? { ...discord, channels: discord.channels.map((c) => ({ ...c, name: recapStore.channelName(c.key) })) }
            : { year, id: target.discordId, partial: plex.partial }
        send(res, 200, {
            ...base,
            self: target.self,
            discord: Boolean(discord),
            plex: plex ?? null,
            name: people[target.discordId]?.name ?? plex?.name ?? null,
            open: recapStore.isOpen(year),
            people,
            rankNames: config.rankRequirements.map((r) => r.name),
        })
    }, { member: true })

    // "O ano da CozyAlley no Plex": the whole server's year
    route('GET', '/api/recap/:year/plex-server', async ({ res, who, params }) => {
        liveDb()
        if (recapClosed(who) || !plexStore.enabled() || !config.plex.serverPage) throw httpError(404, 'Página desligada')
        const year = Number(params.year)
        if (!Number.isInteger(year)) throw httpError(400, 'Invalid year')
        if (!isMod(who) && !recapStore.isOpen(year)) throw httpError(404, `O recap de ${year} ainda não abriu`)
        const data = await plexStore.serverYear(year)
        send(res, 200, { ...data, people: await resolveMembers(data.top.map((t) => t.discordId).filter(Boolean)) })
    }, { member: true })

    // Posters of films, series and albums, through the bot (the browser never talks to Tautulli)
    const posters = new Map() // rating key -> { type, body } | null, the latest few hundred
    route('GET', '/api/recap/poster/:key', async ({ res, params }) => {
        if (!/^\d{1,12}$/.test(params.key) || !plexStore.enabled()) throw httpError(404, 'Not found')
        let image = posters.get(params.key)
        if (image === undefined) {
            image = await tautulli.poster(params.key)
            posters.set(params.key, image)
            if (posters.size > 400) posters.delete(posters.keys().next().value)
        }
        if (!image) throw httpError(404, 'Sem capa')
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': image.type, 'cache-control': 'private, max-age=86400', 'content-length': String(image.body.length) })
        res.end(image.body)
    }, { member: true })

    // The person's own Plex part: hide it (or show it again), or unlink the account
    route('PUT', '/api/recap/plex', async ({ res, who, body, session }) => {
        const target = await recapWho(who, new URLSearchParams())
        if (!target?.plexId) throw httpError(400, 'Não tens uma conta Plex ligada')
        if (typeof body.hidden === 'boolean') {
            await plexStore.setHidden(target.plexId, body.hidden)
            log('webSettings', `Recap: ${session} ${body.hidden ? 'hid' : 'showed again'} their Plex recap`)
        }
        if (body.unlink === true && target.discordId && who.role !== 'plex') {
            await plexStore.setLink(target.plexId, null)
            log('webSettings', `Recap: ${session} unlinked their Plex account`)
        }
        send(res, 200, { ok: true })
    }, { member: true })

    // Mods: Plex accounts and who they are linked to, with suggestions by name
    route('GET', '/api/plex/users', async ({ res }) => {
        liveDb()
        let fromTautulli = []
        let error = null
        try {
            fromTautulli = await tautulli.users()
        } catch (err) {
            error = err.message
        }
        const saved = await plexStore.allUsers()
        const byId = new Map(saved.map((u) => [u._id, u]))
        const list = fromTautulli.map((u) => ({ _id: u.id, name: u.name, username: u.username, discordId: byId.get(u.id)?.discordId ?? null, hidden: Boolean(byId.get(u.id)?.hidden), linkedBy: byId.get(u.id)?.linkedBy ?? null, thumb: u.thumb }))
        for (const u of saved) if (!list.some((l) => l._id === u._id)) list.push({ ...u, gone: true })
        const guild = server()
        const members = guild ? guild.members.cache.filter((m) => !m.user.bot).map((m) => ({ id: m.id, names: [m.displayName, m.user.username, m.user.globalName] })) : []
        send(res, 200, {
            configured: tautulli.configured(),
            error,
            users: list,
            suggestions: plexStore.suggest(list, members),
            members: await resolveMembers([...new Set([...list.map((u) => u.discordId), ...Object.values(plexStore.suggest(list, members))].filter(Boolean))]),
        })
    })
    route('PUT', '/api/plex/users/:id', async ({ res, params, body, session }) => {
        const discordId = body.discordId ? String(body.discordId) : null
        if (discordId && !SNOWFLAKE.test(discordId)) throw httpError(400, 'ID do Discord inválido')
        await plexStore.setLink(params.id, discordId, { by: 'mod' })
        if (typeof body.hidden === 'boolean') await plexStore.setHidden(params.id, body.hidden)
        log('webSettings', `Web panel: ${session} ${discordId ? `linked the Plex account ${params.id} to ${nameForLog(discordId)}` : `unlinked the Plex account ${params.id}`}`)
        send(res, 200, { ok: true })
    })
    route('POST', '/api/plex/test', async ({ res }) => send(res, 200, await tautulli.test()))
    route('GET', '/api/plex/libraries', async ({ res }) => send(res, 200, await tautulli.libraries()))

    // ---- Backups ---------------------------------------------------------------------------

    route('GET', '/api/backups', async ({ res }) => {
        const last = await backup.lastAutoBackup()
        const intervalHours = config.backup.intervalHours
        send(res, 200, {
            dir: backup.backupDir(),
            persistent: backup.isPersistent(),
            automatic: features.enabled.includes('backup'),
            intervalHours,
            keep: backup.keepAuto(),
            discordCopy: Boolean(process.env.BACKUP_CHANNEL?.trim()),
            lastAuto: last,
            nextAuto: features.enabled.includes('backup') ? (last ? new Date(+last + intervalHours * 3_600_000) : null) : null,
            busy: backup.isBusy(),
            backups: await backup.listBackups(),
        })
    })
    route('POST', '/api/backups', async ({ res, session }) => {
        send(res, 201, await backup.createBackup(liveDb(), { kind: 'manual', by: `${session} (web panel)`, info: backupInfo() }))
    })
    route('POST', '/api/backups/upload', async ({ req, res, session }) => {
        const meta = await backup.saveUpload(req)
        log('backups', `Web panel: ${session} uploaded the backup ${meta.name}`)
        send(res, 201, meta)
    }, { raw: true })
    route('GET', '/api/backups/:name/download', async ({ res, params }) => {
        const meta = await backup.getBackup(params.name)
        res.writeHead(200, {
            ...SECURITY_HEADERS,
            'cache-control': 'no-store',
            'content-type': 'application/gzip',
            'content-length': String(meta.size),
            'content-disposition': `attachment; filename="${meta.name}"`,
        })
        await pipeline(fs.createReadStream(backup.fileOf(meta.name)), res)
    })
    route('POST', '/api/backups/:name/restore', async ({ res, params, body, session }) => {
        if (body.confirm !== params.name) throw httpError(400, 'Confirm the restore by sending the backup name')
        const collections = Array.isArray(body.collections) ? body.collections.map(String) : undefined
        log.warn('backups', `Web panel: ${session} is restoring ${params.name}${collections ? ` (${collections.join(', ')})` : ''}`)
        send(res, 200, await xpStore.whileRestoring(() => backup.restoreBackup(liveDb(), params.name, { collections, by: `${session} (web panel)`, info: backupInfo() })))
    })
    route('DELETE', '/api/backups/:name', async ({ res, params, session }) => {
        await backup.deleteBackup(params.name)
        log('backups', `Web panel: ${session} deleted the backup ${params.name}`)
        send(res, 200, { ok: true })
    })

    route('GET', '/api/logs', async ({ res, query }) => {
        const level = logs.LEVELS.includes(query.get('level')) ? query.get('level') : undefined
        const lines = await logs.query({ level, q: query.get('q') || undefined, limit: query.get('limit'), before: query.get('before') || undefined })
        send(res, 200, lines)
    })

    route('GET', '/api/logs/stream', ({ req, res }) => {
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
        res.write('retry: 3000\n\n')
        const onLine = (entry) => res.write(`data: ${JSON.stringify(entry)}\n\n`)
        const keepAlive = setInterval(() => res.write(': ping\n\n'), 25_000)
        logs.events.on('line', onLine)
        req.on('close', () => {
            clearInterval(keepAlive)
            logs.events.off('line', onLine)
        })
    })

    // ---- Server ----------------------------------------------------------------------------

    async function handle(req, res) {
        const url = new URL(req.url, 'http://panel')
        const file = req.method === 'GET' && STATIC[url.pathname]
        if (file) {
            const content = await fs.promises.readFile(path.join(PUBLIC_DIR, file[0]))
            return send(res, 200, content.toString(), { 'content-type': file[1] })
        }
        if (!url.pathname.startsWith('/api/')) return send(res, 404, 'Not found')

        let params
        const match = routes.find((r) => {
            if (r.method !== req.method) return false
            const m = r.regex.exec(url.pathname)
            if (!m) return false
            params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]))
            return true
        })
        if (!match) return send(res, 404, { error: 'Not found' })

        // A custom header can't be sent cross-site without CORS, which this server never allows.
        if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'cozyalley-panel') {
            return send(res, 403, { error: 'Missing request header' })
        }
        const token = parseCookies(req.headers.cookie)[auth.cookieName]
        const who = match.open ? auth.verify(token) : await currentSession(auth.verify(token))
        if (!match.open && !who) return send(res, 401, { error: 'Not logged in' })
        if (!match.open && !match.member && !isMod(who)) return send(res, 403, { error: 'Only mods can see this' })

        const body = ['POST', 'PUT'].includes(req.method) && !match.raw ? await readBody(req) : {}
        await match.handler({ req, res, params, query: url.searchParams, body, who, session: who && sessionLabel(who) })
    }

    const httpServer = http.createServer((req, res) => {
        handle(req, res).catch((err) => {
            const status = err.status ?? 500
            if (status >= 500) console.error(`Web panel: ${req.method} ${req.url.split('?')[0]} failed:`, err)
            if (!res.headersSent) send(res, status, { error: err.message })
            else res.end()
        })
    })
    httpServer.listen(port, () => log('system', `Web panel: listening on port ${port}${discordLogin ? ' (Discord login on)' : ''}`))
    httpServer.on('error', (err) => console.error('Web panel: server error:', err.message))
    return httpServer
}

module.exports = { createWebServer, maskEnv }
