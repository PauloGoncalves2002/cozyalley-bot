const config = require('../config')
const { isModMember } = require('./profile')

// Per-command settings from the web panel (Configurações → Comandos), kept in config.commands:
// { [commandName]: { enabled, modsOnly, cooldownSeconds, channels } }. A command that is not
// listed, or a setting left out, uses the defaults below. They apply at once, without a restart.

const DEFAULTS = Object.freeze({ enabled: true, modsOnly: false, cooldownSeconds: 0, channels: Object.freeze([]) })
const MAX_COOLDOWN = 86_400 // 1 day
const MAX_CHANNELS = 25

// The games had their own on/off switch before (e.g. config.bet.enabled); saved ones move here
const GAME_COMMANDS = { daily: 'daily', eightBall: '8ball', bet: 'aposta', whoSaid: 'quemdisse', wyr: 'wyr' }

let registry = null // client.commands: name and aliases → command
const lastUse = new Map() // `${command}:${userId}` → time it was last used

/** Gives the loaded commands (client.commands), so names and aliases can be looked up. */
function setCommands(commands) {
    registry = commands
}

/** The command for a name or alias, or the command itself. Null if unknown. */
function resolve(nameOrCommand) {
    if (nameOrCommand && typeof nameOrCommand === 'object') return nameOrCommand
    const name = String(nameOrCommand ?? '').toLowerCase()
    if (!registry) return name ? { name } : null // commands not loaded yet: go by the name alone
    return registry.get(name) ?? null
}

/** A command's settings, defaults filled in. */
function settingsOf(nameOrCommand) {
    const command = resolve(nameOrCommand)
    const saved = command && config.commands?.[command.name]
    return { ...DEFAULTS, channels: [], ...saved }
}

/**
 * Whether a command is switched on in the panel. Takes the command's name (or an alias) or the
 * command itself. Unknown commands are off.
 */
function isCommandEnabled(nameOrCommand) {
    const command = resolve(nameOrCommand)
    return Boolean(command) && settingsOf(command).enabled !== false
}

/** Whether `member` may see/use a command by its settings alone (on, and mods-only respected). */
function isCommandAvailable(nameOrCommand, member) {
    const command = resolve(nameOrCommand)
    if (!isCommandEnabled(command)) return false
    return !settingsOf(command).modsOnly || isModMember(member)
}

const channelList = (ids) => ids.map((id) => `<#${id}>`).join(', ')

/**
 * Checks a command's settings for one use. Returns the reason it can't run (a text for the
 * member) or null. Mods skip the channel list and the wait. Starts the wait when it can run.
 */
function checkUse(command, message, now = Date.now()) {
    const s = settingsOf(command)
    const p = config.prefix
    if (s.enabled === false) return `O comando \`${p}${command.name}\` está desligado de momento.`
    const mod = isModMember(message.member)
    if (s.modsOnly && !mod) return `O comando \`${p}${command.name}\` é só para mods.`
    if (mod) return null

    const channel = message.channel
    if (s.channels.length && !s.channels.includes(channel?.id) && !s.channels.includes(channel?.parentId)) {
        return `O comando \`${p}${command.name}\` só funciona em ${channelList(s.channels)}.`
    }
    if (s.cooldownSeconds > 0) {
        const key = `${command.name}:${message.author.id}`
        const left = (lastUse.get(key) ?? -Infinity) + s.cooldownSeconds * 1000 - now
        if (left > 0) return `Espera ${Math.ceil(left / 1000)} s para voltar a usar \`${p}${command.name}\`.`
        lastUse.set(key, now)
    }
    return null
}

/** The commands for the panel: one entry per command (not per alias). */
function describeCommands(commands = registry) {
    if (!commands) return []
    return [...new Set(commands.values())].map((c) => ({
        name: c.name,
        aliases: c.aliases ?? [],
        category: c.category,
        description: c.description ?? '',
        usage: c.usage ?? '',
        permissions: Boolean(c.permissions),
    }))
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const SNOWFLAKE = /^\d{15,21}$/

/** Checks config.commands as saved by the panel. Returns an error or null. */
function validateCommands(value) {
    for (const [name, s] of Object.entries(value)) {
        const at = `"commands.${name}"`
        if (!/^[a-z0-9_-]{1,32}$/.test(name)) return `${at}: not a command name`
        if (!isPlainObject(s)) return `${at} must be an object`
        for (const key of Object.keys(s)) if (!(key in DEFAULTS)) return `Unknown setting ${at}.${key}`
        for (const key of ['enabled', 'modsOnly']) if (key in s && typeof s[key] !== 'boolean') return `${at}.${key} must be true or false`
        if ('cooldownSeconds' in s && !(Number.isInteger(s.cooldownSeconds) && s.cooldownSeconds >= 0 && s.cooldownSeconds <= MAX_COOLDOWN)) {
            return `${at}.cooldownSeconds must be a whole number of seconds (0-${MAX_COOLDOWN})`
        }
        if ('channels' in s) {
            if (!Array.isArray(s.channels) || s.channels.some((id) => typeof id !== 'string' || !SNOWFLAKE.test(id))) return `${at}.channels must be a list of channel IDs`
            if (s.channels.length > MAX_CHANNELS) return `${at} can list at most ${MAX_CHANNELS} channels`
            if (new Set(s.channels).size !== s.channels.length) return `${at} lists a channel twice`
        }
    }
    return null
}

module.exports = {
    isCommandEnabled,
    isCommandAvailable,
    settingsOf,
    checkUse,
    setCommands,
    describeCommands,
    validateCommands,
    GAME_COMMANDS,
    DEFAULTS,
    _test: { lastUse, reset: () => ((registry = null), lastUse.clear()) },
}
