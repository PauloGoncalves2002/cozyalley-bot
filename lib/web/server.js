const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { pipeline } = require('node:stream/promises')
const mongoose = require('mongoose')
const config = require('../../config')
const settings = require('../settings')
const { buildTimeline } = require('../timeline')
const names = require('../names')
const { usersById } = require('../memberMerge')
const history = require('../history')
const recapStore = require('../recapStore')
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

// Web panel: status, database browser/editor, settings and logs. Runs inside the bot process
// so it can see the Discord client, the database connection and the log lines directly.

const PUBLIC_DIR = path.join(__dirname, '..', '..', 'web')
const STATIC = {
    '/': ['index.html', 'text/html; charset=utf-8'],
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
    'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI', 'WEB_PUBLIC_URL', 'NODE_ENV',
    'GIT_COMMIT', 'GIT_COMMIT_COUNT', 'GIT_COMMIT_DATE',
]

/** Who is logged in, as written in the logs: the password user, or @name for a Discord login. */
const sessionLabel = (who) => (who.id ? `@${who.name}` : who.name)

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
        if (!who?.id) return who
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

    route('GET', '/api/auth/options', ({ res }) => send(res, 200, { password: auth.passwordLogin, discord: Boolean(discordLogin) }), { open: true })

    route('GET', '/api/auth/discord', ({ req, res }) => {
        const clientId = discordLogin?.clientId ?? client.application?.id ?? client.user?.id
        if (!discordLogin || !clientId) return redirect(res, '/?login=unavailable')
        const state = auth.createState()
        redirect(res, authorizeUrl({ clientId, redirectUri: discordLogin.redirectUri, state }), [stateCookie(req, state, auth.stateMaxAgeSeconds)])
    }, { open: true })

    route('GET', '/api/auth/discord/callback', async ({ req, res, query }) => {
        const clearState = stateCookie(req, '', 0)
        const back = (reason) => redirect(res, `/?login=${reason}`, [clearState])
        if (!discordLogin) return back('unavailable')
        if (query.get('error')) return back(query.get('error') === 'access_denied' ? 'cancelled' : 'failed')
        if (!auth.checkState(query.get('state'), parseCookies(req.headers.cookie)[auth.stateCookieName])) return back('expired')
        const code = query.get('code')
        if (!code) return back('failed')
        let discordUser
        try {
            const clientId = discordLogin.clientId ?? client.application?.id ?? client.user?.id
            discordUser = await fetchDiscordUser({ ...discordLogin, clientId, code }, fetchImpl)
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
        redirect(res, '/', [clearState, sessionCookie(req, auth.createSession(who), auth.maxAgeSeconds)])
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
        send(res, 200, { user: member?.displayName ?? who.name, role: who.role, id: who.id, avatar: who.avatar, full: who.role !== 'member' })
    }, { member: true })
    route('GET', '/api/status', ({ res }) => send(res, 200, status()))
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
        send(res, 200, { mode: config.mode, sections: settings.describe(), env })
    })
    route('PUT', '/api/config/:section', async ({ res, params, body, session }) => {
        await settings.set(params.section, body.value)
        log('webSettings', `Web panel: ${session} changed the setting "${params.section}"`)
        send(res, 200, { sections: settings.describe() })
    })
    route('DELETE', '/api/config/:section', async ({ res, params, session }) => {
        await settings.reset(params.section)
        log('webSettings', `Web panel: ${session} reset the setting "${params.section}" to the default`)
        send(res, 200, { sections: settings.describe() })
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

    // ---- Yearly recap (lib/recap.js) --------------------------------------------------------

    // Members see their own; mods (and the password login) can see anyone's with ?u=ID, and the
    // current year before it opens (config.recap.openDay).
    function recapTarget(who, query) {
        const asked = query.get('u')
        if (asked && who.role !== 'member') {
            if (!SNOWFLAKE.test(asked)) throw httpError(400, 'Invalid member ID')
            return asked
        }
        if (!who.id) throw httpError(400, 'Escolhe um membro (?u=ID): a sessão por palavra-passe não tem conta do Discord')
        return who.id
    }
    const recapClosed = (who) => !config.recap.enabled && who.role === 'member'

    route('GET', '/api/recap', async ({ res, who, query }) => {
        liveDb()
        if (recapClosed(who)) return send(res, 200, { enabled: false, years: [] })
        const id = who.id || query.get('u') ? recapTarget(who, query) : null
        const years = id ? await recapStore.yearsOf(id, { all: who.role !== 'member' }) : []
        send(res, 200, { enabled: config.recap.enabled, id, years })
    }, { member: true })

    route('GET', '/api/recap/:year', async ({ res, who, query, params }) => {
        liveDb()
        if (recapClosed(who)) throw httpError(404, 'O recap está desligado')
        const year = Number(params.year)
        if (!Number.isInteger(year)) throw httpError(400, 'Invalid year')
        if (who.role === 'member' && !recapStore.isOpen(year)) throw httpError(404, `O recap de ${year} ainda não abriu`)
        const id = recapTarget(who, query)
        const recap = await recapStore.recapOf(id, year)
        if (!recap) throw httpError(404, `Sem recap de ${year}`)
        const people = await resolveMembers([recap.id, ...recap.partners.map((p) => p.id)])
        send(res, 200, {
            ...recap,
            open: recapStore.isOpen(year),
            people,
            channels: recap.channels.map((c) => ({ ...c, name: recapStore.channelName(c.key) })),
            rankNames: config.rankRequirements.map((r) => r.name),
        })
    }, { member: true })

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
        if (!match.open && !match.member && who.role === 'member') return send(res, 403, { error: 'Only mods can see this' })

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
