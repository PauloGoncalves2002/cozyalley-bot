const config = require('../config')

// Overrides for config.js edited in the web panel. They are kept in MongoDB (collection
// "settings", one document per bot mode, so a dev bot sharing the database is not affected) and
// applied on top of the defaults from config.js at startup, before any command or feature loads.
//
// Objects and arrays are changed in place, so modules that already hold them see the new values
// at once. Plain values (prefix, numbers, flags) and the feature switches are read once when the
// bot starts, so changing them needs a restart.

const COLLECTION = 'settings'
const docId = () => `config:${config.mode}`

// The sections that can be edited, with a description and whether they apply without a restart.
// `category` groups sections into tabs in the panel and `title` is the name shown there.
const SECTIONS = {
    prefix: { category: 'general', title: 'Prefixo', live: false, description: 'Prefixo dos comandos (ex.: !)' },
    adminsOnly: { category: 'general', title: 'Só administradores', live: false, description: 'Só membros com Administrador podem usar comandos' },
    color: { category: 'general', title: 'Cor dos embeds', live: false, description: 'Cor usada nas mensagens do bot' },
    features: { category: 'general', title: 'Funcionalidades', live: false, description: 'Funcionalidades ligadas/desligadas' },
    channels: { category: 'discord', title: 'Canais', live: true, description: 'Canais usados pelo bot' },
    categories: { category: 'discord', title: 'Categorias', live: true, description: 'Categorias de canais usadas pelo bot' },
    roles: { category: 'discord', title: 'Cargos', live: true, description: 'Cargos usados pelo bot (um por rank)' },
    rankRequirements: { category: 'xp', title: 'Requisitos dos ranks', live: true, description: 'XP preciso para cada rank. "Recente" é o XP ganho nos últimos N dias' },
    xpChannels: { category: 'xp', title: 'XP por canal', live: true, description: 'XP por mensagem em cada canal. A chave é o prefixo do campo no userXps (não mudar em canais que já têm XP)' },
    thematicXp: { category: 'xp', title: 'XP nos chats temáticos', live: false, description: 'XP por mensagem nos chats temáticos sem valor próprio' },
    callChatXp: { category: 'xp', title: 'XP no chat de chamadas', live: false, description: 'XP por mensagem no chat de uma chamada' },
    otherChatXp: { category: 'xp', title: 'XP nos outros canais', live: false, description: 'XP por mensagem nos restantes canais' },
    survey: { category: 'survey', title: 'Inquérito de boas-vindas', live: true, description: 'Ao fim de quantos dias se expulsa quem ainda não acabou o inquérito (0 = nunca)' },
    logging: { category: 'logs', title: 'Logs', live: true, description: 'Liga/desliga cada tipo de log: consola, canais de log, erros e arquivos' },
    recap: { category: 'recap', title: 'Recap anual', live: true, description: 'Quando abre o recap do ano, a DM de 1 de janeiro e a quem vai' },
    backup: { category: 'backups', title: 'Backups automáticos', live: true, description: 'De quantas em quantas horas se faz um backup da BD e quantos se guardam' },
}

const clone = (value) => structuredClone(value)
const defaults = Object.fromEntries(Object.keys(SECTIONS).map((key) => [key, clone(config[key])]))
let overrides = {}
let collection = null

const kind = (value) => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value)
const isPlainObject = (value) => kind(value) === 'object'

/** Checks a new value for a section has the same shape as the default. Returns an error or null. */
function validate(section, value) {
    if (!(section in SECTIONS)) return `Unknown section "${section}"`
    const expected = kind(defaults[section])
    const got = kind(value)
    if (expected !== got) return `"${section}" must be ${expected === 'object' ? 'an object' : `a ${expected}`}, got ${got}`
    if (section === 'prefix' && !value.trim()) return 'The prefix cannot be empty'
    if (expected === 'number' && !Number.isFinite(value)) return `"${section}" must be a finite number`
    if (section === 'features') {
        for (const [key, on] of Object.entries(value)) {
            if (!(key in defaults.features)) return `Unknown feature "${key}"`
            if (typeof on !== 'boolean') return `Feature "${key}" must be true or false`
        }
    }
    if (section === 'logging') {
        for (const [key, on] of Object.entries(value)) {
            if (!(key in defaults.logging)) return `Unknown log "${key}"`
            if (typeof on !== 'boolean') return `Log "${key}" must be true or false`
        }
    }
    if (section === 'backup') {
        value = { ...defaults.backup, ...value } // keys left out keep their default
        if (!(value.intervalHours >= 1)) return '"backup.intervalHours" must be at least 1'
        if (!Number.isInteger(value.keep) || value.keep < 1) return '"backup.keep" must be a whole number, at least 1'
    }
    if (section === 'survey') {
        const days = { ...defaults.survey, ...value }.kickAfterDays
        if (!Number.isInteger(days) || days < 0) return '"survey.kickAfterDays" must be a whole number, 0 or more (0 = never kick)'
    }
    if (section === 'recap') {
        const r = { ...defaults.recap, ...value }
        for (const key of ['enabled', 'dm']) if (typeof r[key] !== 'boolean') return `"recap.${key}" must be true or false`
        const whole = (key, min, max) => Number.isInteger(r[key]) && r[key] >= min && r[key] <= max
        if (!whole('openDay', 1, 31)) return '"recap.openDay" must be a day of December (1-31)'
        if (!whole('openHour', 0, 23) || !whole('dmHour', 0, 23)) return '"recap.openHour" and "recap.dmHour" must be hours (0-23)'
        if (!whole('dmMinRank', 1, 99)) return '"recap.dmMinRank" must be a rank number (1 = Copper)'
        if (!(r.minMessages >= 0) || !(r.minCallHours >= 0)) return '"recap.minMessages" and "recap.minCallHours" must be 0 or more'
    }
    if (section === 'rankRequirements' && value.some((rank) => !isPlainObject(rank) || typeof rank.name !== 'string')) {
        return 'Every rank needs at least a "name"'
    }
    if (section === 'roles' && (!Array.isArray(value.ranks) || value.ranks.length !== defaults.roles.ranks.length)) {
        return `"roles.ranks" must list ${defaults.roles.ranks.length} role IDs`
    }
    return null
}

/** The value a section takes: objects merge over the default (so new keys keep working), others replace it. */
function effective(section) {
    if (!(section in overrides)) return clone(defaults[section])
    const value = overrides[section]
    return isPlainObject(value) ? { ...clone(defaults[section]), ...clone(value) } : clone(value)
}

/** Puts a section's value into the shared config object, in place where possible. */
function apply(section) {
    const value = effective(section)
    const current = config[section]
    if (Array.isArray(current)) current.splice(0, current.length, ...value)
    else if (isPlainObject(current)) {
        for (const key of Object.keys(current)) if (!(key in value)) delete current[key]
        for (const [key, inner] of Object.entries(value)) {
            // keep nested arrays (e.g. roles.ranks) as the same object too
            if (Array.isArray(current[key]) && Array.isArray(inner)) current[key].splice(0, current[key].length, ...inner)
            else current[key] = inner
        }
    } else config[section] = value
}

/** Reads the saved overrides and applies them. `connection` is mongoose.connection. */
async function load(connection) {
    collection = connection.db.collection(COLLECTION)
    const doc = await collection.findOne({ _id: docId() })
    overrides = {}
    for (const [section, value] of Object.entries(doc?.values ?? {})) {
        const error = validate(section, value)
        if (error) {
            console.error(`Settings: ignoring saved "${section}": ${error}`)
            continue
        }
        overrides[section] = value
        apply(section)
    }
    const changed = Object.keys(overrides)
    if (changed.length) console.log(`Settings: using saved values for ${changed.join(', ')}`)
}

async function save() {
    if (!collection) throw new Error('The database is not connected')
    await collection.updateOne({ _id: docId() }, { $set: { values: overrides, updatedAt: new Date() } }, { upsert: true })
}

async function set(section, value) {
    const error = validate(section, value)
    if (error) throw Object.assign(new Error(error), { status: 400 })
    const previous = overrides[section]
    overrides[section] = value
    try {
        await save()
    } catch (err) {
        if (previous === undefined) delete overrides[section]
        else overrides[section] = previous
        throw err
    }
    if (SECTIONS[section].live) apply(section)
}

async function reset(section) {
    if (!(section in SECTIONS)) throw Object.assign(new Error(`Unknown section "${section}"`), { status: 400 })
    const previous = overrides[section]
    delete overrides[section]
    try {
        await save()
    } catch (err) {
        if (previous !== undefined) overrides[section] = previous
        throw err
    }
    if (SECTIONS[section].live) apply(section)
}

/** Everything the panel shows for each section. `running` is what the bot is using right now. */
function describe() {
    return Object.entries(SECTIONS).map(([key, info]) => ({
        key,
        ...info,
        default: defaults[key],
        saved: key in overrides ? overrides[key] : null,
        value: effective(key),
        running: clone(config[key]),
    }))
}

module.exports = { load, set, reset, describe, validate, SECTIONS, _test: { overrides: () => overrides, apply, effective } }
