const { ChannelType } = require('discord.js')
const config = require('../config')
const log = require('./logRoutes')

// Checks at startup that every channel, category and role in config.js still exists in the
// server, so a deleted or recreated one shows up in the logs instead of failing in silence.

/** Every ID in the config that should exist in the server, with where it comes from. */
function expectedIds(cfg = config) {
    const items = []
    for (const [name, id] of Object.entries(cfg.channels)) {
        if (/^\d{17,20}$/.test(id ?? '')) items.push({ kind: 'channel', where: `channels.${name}`, id })
    }
    for (const [name, value] of Object.entries(cfg.categories)) {
        const ids = Array.isArray(value) ? value : [value]
        ids.forEach((id, i) => items.push({ kind: 'category', where: `categories.${name}${Array.isArray(value) ? `[${i}]` : ''}`, id }))
    }
    for (const [name, value] of Object.entries(cfg.roles)) {
        if (value == null) continue // optional role not set
        const ids = Array.isArray(value) ? value : [value]
        ids.forEach((id, i) => items.push({ kind: 'role', where: `roles.${name}${Array.isArray(value) ? `[${i}]` : ''}`, id }))
    }
    for (const [id, { key }] of Object.entries(cfg.xpChannels)) items.push({ kind: 'channel', where: `xpChannels (${key})`, id })
    for (const [type, route] of Object.entries(cfg.logging ?? {})) {
        for (const id of route?.channels ?? []) if (/^\d{17,20}$/.test(id)) items.push({ kind: 'channel', where: `logging.${type}`, id })
    }
    return items
}

/** Problems found in `guild`, as readable lines (empty when everything is fine). */
function findProblems(guild, cfg = config) {
    const problems = []
    for (const item of expectedIds(cfg)) {
        if (item.kind === 'role') {
            if (!guild.roles.cache.has(item.id)) problems.push(`${item.where}: role ${item.id} not found`)
            continue
        }
        const channel = guild.channels.cache.get(item.id)
        if (!channel) problems.push(`${item.where}: ${item.kind} ${item.id} not found`)
        else if (item.kind === 'category' && channel.type !== ChannelType.GuildCategory) {
            problems.push(`${item.where}: ${item.id} (#${channel.name}) is not a category`)
        }
    }
    // Channels the bot finds by name
    if (cfg.channels.reportsName && !guild.channels.cache.some((c) => c.name === cfg.channels.reportsName)) {
        problems.push(`channels.reportsName: no channel named "${cfg.channels.reportsName}"`)
    }
    return problems
}

/** Logs the result for the server the bot is configured for (the @everyone role has the server's ID). */
function checkConfig(client) {
    const guild = client.guilds.cache.get(config.roles.everyone)
    if (!guild) return console.error(`Config check: the bot isn't in the server ${config.roles.everyone} (roles.everyone in config.js)`)
    const problems = findProblems(guild)
    if (!problems.length) return log('system', `Config check: all channels, categories and roles in config.js exist in ${guild.name}`)
    console.error(`Config check: ${problems.length} problem(s) in config.js (fix them in config.js or in the web panel):\n- ${problems.join('\n- ')}`)
}

module.exports = { expectedIds, findProblems, checkConfig }
