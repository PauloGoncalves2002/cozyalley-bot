const config = require('../config')
const { isModMember } = require('./profile')
const { validateTexts } = require('./commandTexts')

// Per-command settings from the web panel (Configurações → Comandos), kept in config.commands and
// keyed by the command's id (its file name, e.g. "bet" for commands/fun/bet.js), which never
// changes even when the command is renamed:
//
//   { [id]: { enabled, name, aliases, description, access, roles, channels, cooldownSeconds, texts } }
//
// A command that is not listed, or a setting left out, uses the defaults below (name, aliases and
// description come from the command's file). Everything applies at once, without a restart.

const DEFAULTS = Object.freeze({
    enabled: true,
    name: null, // null = the file's name
    aliases: null, // null = the file's aliases
    description: null, // null = the file's description
    access: 'everyone', // everyone | mods | roles (the roles below, and mods)
    roles: Object.freeze([]),
    channels: Object.freeze([]), // channel or category IDs, or CALL_CHATS; empty = everywhere
    cooldownSeconds: 0, // per member
    texts: Object.freeze({}), // texts changed in the panel (see lib/commandTexts.js)
})
const ACCESS = ['everyone', 'mods', 'roles']
const CALL_CHATS = 'calls' // in `channels`: the chats of the dynamic calls (and the calls themselves)
const MAX_COOLDOWN = 86_400 // 1 day
const MAX_CHANNELS = 25
const MAX_ALIASES = 15
const NAME = /^[a-z0-9_-]{1,32}$/ // what Discord accepts for a slash command
const ALIAS = /^[^\s<>@#`]{1,32}$/
const SNOWFLAKE = /^\d{15,21}$/

// The games' own settings sections (Jogos), shown inside their command in the panel
const GAME_COMMANDS = { daily: 'daily', eightBall: '8ball', bet: 'bet', whoSaid: 'whosaid', wyr: 'wyr' }
// Commands renamed (Dec 2026): settings saved under the old id move to the new one. The !profile
// that edited is now !editprofile; today's !profile is the old !about and keeps the id "about", so
// never give another command the id "profile".
const RENAMED = { aposta: 'bet', quemdisse: 'whosaid', perfil: 'editprofile', profile: 'editprofile' }
// Old ids whose saved name, aliases and description don't move: they'd clash with the new !profile
const NAMES_STAY = new Set(['perfil', 'profile'])

let registry = null // client.commands: current name and aliases → command
const byId = new Map() // id → command
const lastUse = new Map() // `${id}:${userId}` → time it was last used

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** A command's settings, defaults filled in. */
function settingsOf(nameOrCommand) {
    const command = resolve(nameOrCommand)
    const saved = command && config.commands?.[command.id ?? command.name]
    const s = { ...DEFAULTS, roles: [], channels: [], ...saved }
    if (saved?.modsOnly && !saved.access) s.access = 'mods' // saved before "access" (v2.5.0)
    delete s.modsOnly
    return s
}

/** Name, aliases and description a command takes with the saved settings `s` (or the current ones). */
function identityOf(command, s = config.commands?.[command.id] ?? {}) {
    const d = command.defaults ?? command
    return {
        name: s.name || d.name,
        aliases: Array.isArray(s.aliases) ? s.aliases : d.aliases ?? [],
        description: s.description || d.description || '',
    }
}

/**
 * Gives the loaded commands (client.commands), so names and aliases can be looked up, and applies
 * the panel's names and aliases to it. The map is changed in place whenever the settings change.
 */
function setCommands(commands) {
    registry = commands
    byId.clear()
    for (const command of new Set(commands.values())) {
        command.id ??= command.name
        command.defaults ??= { name: command.name, aliases: [...(command.aliases ?? [])], description: command.description }
        byId.set(command.id, command)
    }
    applyNames()
    // Required here, not at the top: lib/settings requires this module
    const settings = require('./settings')
    if (!setCommands.listening) {
        setCommands.listening = true
        settings.events.on('change', (section) => section === 'commands' && registry && applyNames())
    }
}

/** Puts every command's current name and aliases in the registry. Names win over aliases. */
function applyNames() {
    if (!registry) return
    registry.clear()
    const commands = [...byId.values()]
    for (const command of commands) {
        const { name, aliases, description } = identityOf(command)
        Object.assign(command, { name, aliases, description })
        if (registry.has(name)) console.error(`Commands: the name "${name}" is used twice, kept for ${registry.get(name).id}`)
        else registry.set(name, command)
    }
    for (const command of commands) for (const alias of command.aliases) if (!registry.has(alias.toLowerCase())) registry.set(alias.toLowerCase(), command)
}

/** The command for an id, a name or an alias, or the command itself. Null if unknown. */
function resolve(nameOrCommand) {
    if (nameOrCommand && typeof nameOrCommand === 'object') return nameOrCommand
    const key = String(nameOrCommand ?? '').toLowerCase()
    if (!registry) return key ? { id: RENAMED[key] ?? key, name: key } : null // not loaded yet: go by the name
    return byId.get(key) ?? registry.get(key) ?? byId.get(RENAMED[key]) ?? null
}

/** The name a command goes by now (after renames in the panel), from its id. */
function currentName(id) {
    return resolve(id)?.name ?? id
}

/**
 * Whether a command is switched on in the panel. Takes the command's id (its file name), its
 * current name or an alias, or the command itself. Unknown commands are off.
 */
function isCommandEnabled(nameOrCommand) {
    const command = resolve(nameOrCommand)
    return Boolean(command) && settingsOf(command).enabled !== false
}

/** Whether `member` may use a command by who it is for (mods, some roles). Mods always may. */
function canUse(s, member) {
    if (s.access === 'everyone' || isModMember(member)) return true
    if (s.access === 'roles') return s.roles.some((id) => member?.roles?.cache?.has(id))
    return false
}

/** Whether `member` may see/use a command by its settings alone (on, and who it is for). */
function isCommandAvailable(nameOrCommand, member) {
    const command = resolve(nameOrCommand)
    if (!isCommandEnabled(command)) return false
    return canUse(settingsOf(command), member)
}

/** Whether `channel` is one of `allowed` (the channel, its category, its parent for threads, or a call chat). */
function inChannels(allowed, channel) {
    if (!allowed.length) return true
    const ids = [channel?.id, channel?.parentId, channel?.parent?.parentId].filter(Boolean)
    if (ids.some((id) => allowed.includes(id))) return true
    return allowed.includes(CALL_CHATS) && Boolean(config.categories.calls) && ids.slice(1).includes(config.categories.calls)
}

const channelText = (refs) => refs.map((ref) => (ref === CALL_CHATS ? 'the call chats' : `<#${ref}>`)).join(', ')

/**
 * Checks a command's settings for one use. Returns the reason it can't run (a text for the
 * member) or null. Mods skip the channel list and the wait. Starts the wait when it can run.
 */
function checkUse(command, message, now = Date.now()) {
    const s = settingsOf(command)
    const call = `\`${config.prefix}${command.name}\``
    if (s.enabled === false) return `${call} is turned off right now.`
    if (!canUse(s, message.member)) return s.access === 'mods' ? `${call} is only for mods.` : `You can't use ${call}.`
    if (isModMember(message.member)) return null

    if (!inChannels(s.channels, message.channel)) return `${call} only works in ${channelText(s.channels)}.`
    if (s.cooldownSeconds > 0) {
        const key = `${command.id ?? command.name}:${message.author.id}`
        const left = (lastUse.get(key) ?? -Infinity) + s.cooldownSeconds * 1000 - now
        if (left > 0) return `Wait ${Math.ceil(left / 1000)} s to use ${call} again.`
        lastUse.set(key, now)
    }
    return null
}

/** The commands for the panel: one entry per command (not per alias), with its file's defaults. */
function describeCommands() {
    return [...byId.values()].map((c) => ({
        id: c.id,
        name: c.name,
        aliases: c.aliases ?? [],
        description: c.description ?? '',
        defaults: c.defaults,
        category: c.category,
        usage: c.usage ?? '',
        permissions: Boolean(c.permissions),
        texts: c.texts ?? {},
    }))
}

/** Checks config.commands as saved by the panel. Returns an error or null. */
function validateCommands(value) {
    for (const [id, s] of Object.entries(value)) {
        const at = `"commands.${id}"`
        if (!NAME.test(id)) return `${at}: not a command id`
        if (!isPlainObject(s)) return `${at} must be an object`
        for (const key of Object.keys(s)) if (!(key in DEFAULTS) && key !== 'modsOnly') return `Unknown setting ${at}.${key}`
        for (const key of ['enabled', 'modsOnly']) if (key in s && typeof s[key] !== 'boolean') return `${at}.${key} must be true or false`
        if ('access' in s && !ACCESS.includes(s.access)) return `${at}.access must be one of ${ACCESS.join(', ')}`
        if (s.name != null && (typeof s.name !== 'string' || !NAME.test(s.name))) return `${at}.name must be 1-32 lowercase letters, numbers, - or _`
        if (s.description != null && (typeof s.description !== 'string' || s.description.length > 100)) return `${at}.description must be a text of up to 100 characters`
        if (s.aliases != null) {
            if (!Array.isArray(s.aliases) || s.aliases.some((a) => typeof a !== 'string' || !ALIAS.test(a) || a !== a.toLowerCase())) return `${at}.aliases must be lowercase words without spaces (up to 32 characters)`
            if (s.aliases.length > MAX_ALIASES) return `${at} can have at most ${MAX_ALIASES} aliases`
        }
        if ('roles' in s && (!Array.isArray(s.roles) || s.roles.some((r) => typeof r !== 'string' || !SNOWFLAKE.test(r)))) return `${at}.roles must be a list of role IDs`
        if (s.access === 'roles' && !s.roles?.length) return `${at}: choose at least one role`
        if ('texts' in s) {
            const error = validateTexts(at, s.texts)
            if (error) return error
        }
        if ('cooldownSeconds' in s && !(Number.isInteger(s.cooldownSeconds) && s.cooldownSeconds >= 0 && s.cooldownSeconds <= MAX_COOLDOWN)) {
            return `${at}.cooldownSeconds must be a whole number of seconds (0-${MAX_COOLDOWN})`
        }
        if ('channels' in s) {
            if (!Array.isArray(s.channels) || s.channels.some((ref) => ref !== CALL_CHATS && (typeof ref !== 'string' || !SNOWFLAKE.test(ref)))) return `${at}.channels must be a list of channel IDs (or "${CALL_CHATS}")`
            if (s.channels.length > MAX_CHANNELS) return `${at} can list at most ${MAX_CHANNELS} channels`
            if (new Set(s.channels).size !== s.channels.length) return `${at} lists a channel twice`
        }
    }
    return registry ? nameClash(value) : null
}

/** A name or alias used by two commands with these settings, as an error, or null. */
function nameClash(value) {
    const owner = new Map()
    for (const command of byId.values()) {
        const { name, aliases } = identityOf(command, value[command.id] ?? {})
        for (const word of [name, ...aliases.map((a) => a.toLowerCase())]) {
            const other = owner.get(word)
            if (other && other !== command.id) return `"${word}" is used by two commands (${other} and ${command.id})`
            owner.set(word, command.id)
        }
    }
    return null
}

/** Settings saved under a command's old (Portuguese) id, moved to its new id. */
function migrateIds(value) {
    if (!isPlainObject(value)) return { value, changed: false }
    const out = { ...value }
    let changed = false
    for (const [old, now] of Object.entries(RENAMED)) {
        if (!(old in out)) continue
        const moved = { ...out[old] }
        if (NAMES_STAY.has(old)) for (const key of ['name', 'aliases', 'description']) delete moved[key]
        out[now] = { ...moved, ...out[now] }
        delete out[old]
        changed = true
    }
    for (const [id, s] of Object.entries(out)) {
        if (!isPlainObject(s) || !('modsOnly' in s)) continue
        const { modsOnly, ...rest } = s
        out[id] = modsOnly && !rest.access ? { ...rest, access: 'mods' } : rest
        changed = true
    }
    return { value: out, changed }
}

module.exports = {
    isCommandEnabled,
    isCommandAvailable,
    currentName,
    settingsOf,
    channelText,
    checkUse,
    setCommands,
    describeCommands,
    validateCommands,
    migrateIds,
    GAME_COMMANDS,
    CALL_CHATS,
    DEFAULTS,
    _test: {
        lastUse,
        reset: () => {
            registry = null
            byId.clear()
            lastUse.clear()
        },
    },
}
