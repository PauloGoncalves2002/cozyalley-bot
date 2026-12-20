const { ChannelType, PermissionFlagsBits: P } = require('discord.js')
const config = require('../config')
const log = require('./logRoutes')

// Checks that the server still matches config.js: every channel, category and role exists and is
// the right type, the bot has the permissions it needs where it needs them, the roles it gives are
// below its own role, and nothing is close to one of Discord's limits. Runs at startup, again once
// a day (only reported when the result changes), and from the web panel (Estado → Configuração).

const SNOWFLAKE = /^\d{17,20}$/
const LIMITS = { category: 50, channels: 500, roles: 250 }
const NEAR = 0.9 // warn from 90% of a limit

const TEXT = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement])
const VOICE = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice])
const TYPE_NAMES = { text: 'a text channel', voice: 'a voice channel', category: 'a category' }

const PERM_NAMES = {
    ViewChannel: 'View Channel',
    SendMessages: 'Send Messages',
    EmbedLinks: 'Embed Links',
    AttachFiles: 'Attach Files',
    ManageChannels: 'Manage Channels',
    ManageRoles: 'Manage Roles',
    MoveMembers: 'Move Members',
    ManageGuild: 'Manage Server',
    KickMembers: 'Kick Members',
}
const POST = ['ViewChannel', 'SendMessages', 'EmbedLinks']

// What each configured channel and category is for: its type, the permissions the bot needs there,
// and the feature that uses it (no feature: always in use). Anything not listed only has to exist.
const CHANNEL_USES = {
    goodNews: { type: 'text', needs: POST },
    badNews: { type: 'text', needs: POST },
    createCall: { type: 'voice', needs: ['ViewChannel', 'MoveMembers'], feature: 'dynamic-calls' },
}
const CATEGORY_USES = {
    createCall: { needs: ['ViewChannel'], feature: 'dynamic-calls' },
    calls: { needs: ['ViewChannel', 'ManageChannels', 'ManageRoles', 'MoveMembers'], feature: 'dynamic-calls' },
    thematicChats: { needs: ['ViewChannel'], feature: 'xp' },
    survey: { needs: ['ViewChannel', 'ManageChannels', 'ManageRoles'], feature: 'survey' },
}
// Server-wide permissions, with why the bot needs them
const GUILD_NEEDS = [
    { perm: 'ManageRoles', why: 'rank roles and call roles', feature: ['xp', 'survey', 'dynamic-calls'] },
    { perm: 'ManageChannels', why: 'dynamic calls and survey channels', feature: ['dynamic-calls', 'survey'] },
    { perm: 'ManageGuild', why: 'reading invites for invite XP', feature: 'xp' },
    { perm: 'KickMembers', why: 'kicking members who never finish the survey', feature: 'survey', when: (cfg) => Number(cfg.survey?.kickAfterDays) > 0 },
]

const featureOn = (cfg, feature) => [].concat(feature ?? []).length === 0 || [].concat(feature).some((f) => cfg.features?.[f] !== false)

/** Every ID in the config that should exist in the server, with where it comes from and what it's for. */
function expectedIds(cfg = config) {
    const items = []
    for (const [name, id] of Object.entries(cfg.channels)) {
        if (SNOWFLAKE.test(id ?? '')) items.push({ kind: 'channel', where: `channels.${name}`, id, ...CHANNEL_USES[name] })
    }
    for (const [name, value] of Object.entries(cfg.categories)) {
        const ids = Array.isArray(value) ? value : [value]
        ids.forEach((id, i) => items.push({ kind: 'category', where: `categories.${name}${Array.isArray(value) ? `[${i}]` : ''}`, id, type: 'category', ...CATEGORY_USES[name] }))
    }
    for (const [name, value] of Object.entries(cfg.roles)) {
        if (value == null) continue // optional role not set
        const ids = Array.isArray(value) ? value : [value]
        // Rank roles are given and taken by the bot, so they must be below its own role
        ids.forEach((id, i) => items.push({ kind: 'role', where: `roles.${name}${Array.isArray(value) ? `[${i}]` : ''}`, id, given: name === 'ranks' && featureOn(cfg, ['xp', 'survey']) }))
    }
    for (const [id, { key }] of Object.entries(cfg.xpChannels)) items.push({ kind: 'channel', where: `xpChannels (${key})`, id, type: 'text', needs: ['ViewChannel'], feature: 'xp' })
    // Channels a command is limited to (Configurações → Comandos): they only need to exist
    for (const [name, c] of Object.entries(cfg.commands ?? {})) {
        if (c?.enabled === false) continue
        for (const id of c?.channels ?? []) if (SNOWFLAKE.test(id)) items.push({ kind: 'channel', where: `commands.${name}.channels`, id })
    }
    // Log channels: one item per channel, with every kind of log that goes there
    const logChannels = new Map()
    for (const [type, route] of Object.entries(cfg.logging ?? {})) {
        for (const id of route?.channels ?? []) if (SNOWFLAKE.test(id)) logChannels.set(id, [...(logChannels.get(id) ?? []), type])
    }
    for (const [id, types] of logChannels) {
        const needs = types.some((t) => t.startsWith('archive')) ? [...POST, 'AttachFiles'] : POST
        items.push({ kind: 'channel', where: `logging.${types.join(', ')}`, id, type: 'text', needs })
    }
    return items
}

const missingPerms = (perms, needs) => needs.filter((p) => !perms?.has(P[p])).map((p) => PERM_NAMES[p] ?? p)
const childrenOf = (guild, id) => [...guild.channels.cache.values()].filter((c) => c.parentId === id).length
const isOfType = (channel, type) => (type === 'text' ? TEXT : type === 'voice' ? VOICE : new Set([ChannelType.GuildCategory])).has(channel.type)
const nearLimit = (count, limit) => (count >= limit ? 'error' : count >= Math.floor(limit * NEAR) ? 'warn' : null)

/**
 * Every check for `guild`, as `{ where, level, text }` with level ok, warn (close to a limit) or
 * error (something the bot will fail at).
 */
function checkGuild(guild, cfg = config) {
    const results = []
    const add = (where, level, text) => results.push({ where, level, text })
    const me = guild.members?.me ?? null
    const top = me?.roles?.highest?.position ?? null

    for (const item of expectedIds(cfg)) {
        if (item.kind === 'role') {
            const role = guild.roles.cache.get(item.id)
            if (!role) add(item.where, 'error', `role ${item.id} not found`)
            else if (item.given && role.managed) add(item.where, 'error', `@${role.name} belongs to an integration, the bot can't give it`)
            else if (item.given && top != null && role.position >= top) add(item.where, 'error', `@${role.name} is above the bot's highest role, so the bot can't give or take it`)
            else add(item.where, 'ok', `@${role.name}`)
            continue
        }
        const channel = guild.channels.cache.get(item.id)
        if (!channel) {
            add(item.where, 'error', `${item.kind} ${item.id} not found`)
            continue
        }
        const label = item.kind === 'category' ? channel.name : `#${channel.name}`
        if (item.type && !isOfType(channel, item.type)) {
            add(item.where, 'error', `${item.id} (${label}) is not ${TYPE_NAMES[item.type]}`)
            continue
        }
        const missing = me && item.needs && featureOn(cfg, item.feature) ? missingPerms(channel.permissionsFor?.(me), item.needs) : []
        if (missing.length) add(item.where, 'error', `the bot is missing ${missing.join(', ')} in ${label}`)
        else if (item.kind === 'category') {
            const count = childrenOf(guild, item.id)
            const level = nearLimit(count, LIMITS.category)
            add(item.where, level ?? 'ok', level ? `${label} has ${count}/${LIMITS.category} channels${level === 'error' ? ', the bot can\'t create more in it' : ''}` : `${label} (${count}/${LIMITS.category} channels)`)
        } else add(item.where, 'ok', label)
    }

    // Channels the bot finds by name
    if (cfg.channels.reportsName) {
        const found = [...guild.channels.cache.values()].some((c) => c.name === cfg.channels.reportsName)
        add('channels.reportsName', found ? 'ok' : 'error', found ? `#${cfg.channels.reportsName}` : `no channel named "${cfg.channels.reportsName}"`)
    }

    // Server-wide permissions
    if (me) {
        for (const need of GUILD_NEEDS) {
            if (!featureOn(cfg, need.feature) || (need.when && !need.when(cfg))) continue
            const ok = me.permissions?.has(P[need.perm])
            add(`server: ${PERM_NAMES[need.perm]}`, ok ? 'ok' : 'error', ok ? `needed for ${need.why}` : `the bot is missing ${PERM_NAMES[need.perm]}, needed for ${need.why}`)
        }
    }

    // Server limits (threads don't count towards the channel limit)
    const channels = [...guild.channels.cache.values()].filter((c) => !c.isThread?.()).length
    const roles = guild.roles.cache.size
    for (const [what, count, limit] of [['channels', channels, LIMITS.channels], ['roles', roles, LIMITS.roles]]) {
        const level = nearLimit(count, limit)
        add(`server: ${what}`, level ?? 'ok', `${count}/${limit} ${what}${level ? ' (close to the limit)' : ''}`)
    }
    return results
}

/** Problems found in `guild`, as readable lines (empty when everything is fine). */
function findProblems(guild, cfg = config) {
    return checkGuild(guild, cfg)
        .filter((r) => r.level !== 'ok')
        .map((r) => `${r.where}: ${r.text}`)
}

/** The full report for the server the bot is configured for (the @everyone role has the server's ID). */
function report(client, cfg = config) {
    const guild = client.guilds.cache.get(cfg.roles.everyone)
    const checkedAt = new Date().toISOString()
    if (!guild) {
        return { guild: null, checkedAt, results: [{ where: 'roles.everyone', level: 'error', text: `the bot isn't in the server ${cfg.roles.everyone}` }] }
    }
    return { guild: guild.name, checkedAt, results: checkGuild(guild, cfg) }
}

let lastLogged = null

/**
 * Logs the result. With `onlyChanges` (the daily run) it stays quiet when the problems are the same
 * as last time, so a known problem isn't posted in the errors channel every day.
 */
function checkConfig(client, { onlyChanges = false } = {}) {
    const { guild, results } = report(client)
    const problems = results.filter((r) => r.level !== 'ok').map((r) => `${r.where}: ${r.text}`)
    const key = problems.join('\n')
    if (onlyChanges && key === lastLogged) return
    lastLogged = key
    if (!problems.length) return log('system', `Config check: all ${results.length} checks passed in ${guild}`)
    console.error(`Config check: ${problems.length} problem(s) (fix them in Discord, in config.js or in the web panel; see Estado → Configuração):\n- ${problems.join('\n- ')}`)
}

/** Checks at startup and then once a day. */
function startConfigChecks(client) {
    checkConfig(client)
    setInterval(() => checkConfig(client, { onlyChanges: true }), 24 * 60 * 60 * 1000).unref()
}

module.exports = { expectedIds, checkGuild, findProblems, report, checkConfig, startConfigChecks, LIMITS }
