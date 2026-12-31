const { EventEmitter } = require('node:events')
const config = require('../config')
const { isRef } = require('./logRoutes')
const { isTimeZone } = require('./dailyReset')
const { validateCommands, migrateIds, GAME_COMMANDS } = require('./commandSettings')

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
    presence: { category: 'general', title: 'Status do bot', live: true, description: 'O estado e a atividade que o bot mostra no Discord (também com !status)' },
    features: { category: 'general', title: 'Funcionalidades', live: false, description: 'Funcionalidades ligadas/desligadas' },
    channels: { category: 'discord', title: 'Canais', live: true, description: 'Canais usados pelo bot' },
    categories: { category: 'discord', title: 'Categorias', live: true, description: 'Categorias de canais usadas pelo bot' },
    roles: { category: 'discord', title: 'Cargos', live: true, description: 'Cargos usados pelo bot (um por rank)' },
    rankRequirements: { category: 'xp', title: 'Requisitos dos ranks', live: true, description: 'XP preciso para cada rank. "Recente" é o XP ganho nos últimos N dias' },
    xpChannels: { category: 'xp', title: 'XP por canal', live: true, description: 'XP por mensagem em cada canal. A chave é o prefixo do campo no userXps (não mudar em canais que já têm XP)' },
    thematicXp: { category: 'xp', title: 'XP nos chats temáticos', live: false, description: 'XP por mensagem nos chats temáticos sem valor próprio' },
    callChatXp: { category: 'xp', title: 'XP no chat de chamadas', live: false, description: 'XP por mensagem no chat de uma chamada' },
    otherChatXp: { category: 'xp', title: 'XP nos outros canais', live: false, description: 'XP por mensagem nos restantes canais' },
    rankStreak: { category: 'xp', title: 'Streak de rank', live: true, description: 'Cada dia sem descer de rank dá mais XP no chat e nas chamadas (perDay: 0.003 = +0,3% por dia), até ao máximo. Descer de rank recomeça o streak; subir mantém-no. fromRank: a partir de que rank conta (3 = Silver). Mudar recalcula também o XP antigo' },
    rankWarning: { category: 'xp', title: 'Aviso de descida de rank', live: true, description: 'DM a quem, ao ritmo atual (média de XP por dia nos últimos paceDays dias), vai descer de rank nas próximas daysAhead atualizações diárias. No máximo um aviso a cada cooldownDays dias. fromRank: a partir de que rank (2 = Bronze)' },
    survey: { category: 'survey', title: 'Inquérito de boas-vindas', live: true, description: 'O canal do inquérito, as perguntas (ligar/desligar, obrigatórias, textos em português e inglês), as mensagens e ao fim de quantos dias se expulsa quem não o acabou. O número da pergunta, ex. (2/5), é posto pelo bot' },
    logging: { category: 'logs', title: 'Logs e arquivos', live: true, description: 'Para onde vai cada tipo de log: consola e/ou canais do Discord. Os arquivos são cópias em texto' },
    recap: { category: 'recap', title: 'Recap anual', live: true, description: 'Quando abre o recap do ano, a DM de 1 de janeiro e a quem vai' },
    plex: { category: 'recap', title: 'Plex no recap', live: true, description: 'O Tautulli de onde vêm as estatísticas do Plex, o login com Plex e o que conta' },
    commands: { category: 'commands', title: 'Comandos', live: true, description: 'Cada comando: ligado ou desligado, nome, aliases, descrição, quem o pode usar, em que chats funciona e quanto tempo cada membro espera entre usos. Os mods não têm limite de chats nem espera. Desligados, também saem do menu / e do !help' },
    daily: { category: 'commands', title: 'Definições do jogo (!daily)', live: true, description: 'XP diário e bónus por dias seguidos. Mudar o XP, os multiplicadores ou o bónus recalcula também os !daily antigos (o bónus só nos feitos desde que existe a série)' },
    eightBall: { category: 'commands', title: 'Definições do jogo (!8ball)', live: true, description: 'A bola mágica: responde Sim ou Não à pergunta e, raramente, Complicado. A mesma pergunta da mesma pessoa tem sempre a mesma resposta' },
    bet: { category: 'commands', title: 'Definições do jogo (!bet)', live: true, description: 'Mini poker entre vários membros: um abre a mesa, os outros entram, cada um recebe 2 cartas secretas e fica ou desiste. A melhor mão leva o pote. No fim, quem quiser dobra a aposta' },
    whoSaid: { category: 'commands', title: 'Definições do jogo (!whosaid)', live: true, description: 'O bot mostra uma mensagem antiga (só médias e longas) dos chats com XP e quem adivinhar primeiro quem a escreveu ganha XP' },
    wyr: { category: 'commands', title: 'Definições do jogo (!wyr)', live: true, description: 'Uma pergunta "Preferias A ou B?" com votação por botões' },
    backup: { category: 'backups', title: 'Backups automáticos', live: true, description: 'De quantas em quantas horas se faz um backup da BD e quantos se guardam' },
}

const PRESENCE_STATUSES = ['online', 'idle', 'dnd', 'invisible']
const PRESENCE_ACTIVITIES = ['playing', 'watching', 'listening', 'competing', 'custom', 'none']

const clone = (value) => structuredClone(value)
const defaults = Object.fromEntries(Object.keys(SECTIONS).map((key) => [key, clone(config[key])]))
let overrides = {}
let collection = null
const events = new EventEmitter() // 'change' (section) after a live section changes

// Before the logging matrix (PR #48 era): one on/off switch per log group and the log channels in
// `channels`. Saved values in that shape are turned into routes when they are loaded.
const LEGACY_CHANNELS = ['botLog', 'joinsAndLeavesLog', 'messagesLog', 'callLog', 'inviteLog', 'errors', 'surveyBackup', 'callBackup', 'dmLog']
const LEGACY_LOGGING = {
    consoleMembers: { console: ['memberJoin', 'memberLeave', 'memberNick', 'memberRoles', 'memberTimeout', 'memberBan'] },
    consoleMessages: { console: ['messageSent', 'messageEdit', 'messageDelete'] },
    consoleVoice: { console: ['voiceMove', 'voiceState'] },
    consoleServer: { console: ['serverChannels', 'serverRoles', 'serverInvites'] },
    consoleDms: { console: ['dmReceived'] },
    consoleRateLimits: { console: ['rateLimits'] },
    channelJoinsLeaves: { channels: ['memberJoin', 'memberLeave'], channel: 'joinsAndLeavesLog' },
    channelMessages: { channels: ['messageSent'], channel: 'messagesLog' },
    channelCalls: { channels: ['voiceMove'], channel: 'callLog' },
    channelInvites: { channels: ['serverInvites'], channel: 'inviteLog' },
    channelBot: { channels: ['moderation', 'modXp', 'rankChange', 'rankSummary'], channel: 'botLog' },
    errorsChannel: { channels: ['errors'], channel: 'errors' },
    archiveSurveys: { channels: ['archiveSurveys'], channel: 'surveyBackup' },
    archiveCalls: { channels: ['archiveCalls'], channel: 'callBackup' },
    archiveDms: { channels: ['archiveDms'], channel: 'dmLog' },
}
const isLegacyLogging = (value) => isPlainObject(value) && Object.values(value).some((v) => typeof v === 'boolean')

/** Routes from the old switches and the old log channels saved in `channels` (only what differs from the defaults). */
function migrateLogging(oldLogging = {}, oldChannels = {}) {
    const out = {}
    const routeOf = (type) => (out[type] ??= clone(defaults.logging[type]))
    for (const [key, { console: consoleTypes = [], channels: channelTypes = [], channel }] of Object.entries(LEGACY_LOGGING)) {
        const on = oldLogging[key] !== false
        for (const type of consoleTypes) if (!on) routeOf(type).console = false
        const savedId = channel && oldChannels[channel]
        for (const type of channelTypes) {
            if (!on) routeOf(type).channels = []
            else if (savedId && /^\d{15,21}$/.test(savedId)) routeOf(type).channels = [savedId]
        }
    }
    return out
}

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
        for (const [key, r] of Object.entries(value)) {
            if (!(key in defaults.logging)) return `Unknown log "${key}"`
            if (!isPlainObject(r) || typeof r.console !== 'boolean' || !Array.isArray(r.channels)) return `Log "${key}" must be { console: true/false, channels: [...] }`
            if (r.channels.length > 10) return `Log "${key}" can go to at most 10 channels`
            const bad = r.channels.find((ref) => !isRef(ref))
            if (bad !== undefined) return `Log "${key}": ${JSON.stringify(bad)} is not a channel ID`
            if (new Set(r.channels).size !== r.channels.length) return `Log "${key}" lists a channel twice`
            if (key.startsWith('archive') && r.console) return `"${key}" is an archive, it has no console line`
            if (key === 'errors' && !r.console) return 'Errors always go to the console'
        }
    }
    if (section === 'commands') {
        const error = validateCommands(value)
        if (error) return error
    }
    if (section === 'presence') {
        const p = { ...defaults.presence, ...value }
        if (!PRESENCE_STATUSES.includes(p.status)) return `"presence.status" must be one of ${PRESENCE_STATUSES.join(', ')}`
        if (!PRESENCE_ACTIVITIES.includes(p.activity)) return `"presence.activity" must be one of ${PRESENCE_ACTIVITIES.join(', ')}`
        if (typeof p.text !== 'string' || p.text.length > 128) return '"presence.text" must be a text of at most 128 characters'
        if (p.activity !== 'none' && !p.text.trim()) return '"presence.text" is needed for that activity'
    }
    if (section === 'backup') {
        value = { ...defaults.backup, ...value } // keys left out keep their default
        if (!(value.intervalHours >= 1)) return '"backup.intervalHours" must be at least 1'
        if (!Number.isInteger(value.keep) || value.keep < 1) return '"backup.keep" must be a whole number, at least 1'
    }
    if (section === 'survey') {
        const error = validateSurvey(value)
        if (error) return error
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
    if (section === 'plex') {
        const p = { ...defaults.plex, ...value }
        for (const key of Object.keys(value)) if (!(key in defaults.plex)) return `Unknown setting "plex.${key}"`
        for (const key of ['enabled', 'plexLogin', 'serverPage']) if (typeof p[key] !== 'boolean') return `"plex.${key}" must be true or false`
        if (typeof p.url !== 'string' || (p.url.trim() && !/^https?:\/\/[^\s/]+/i.test(p.url.trim()))) return '"plex.url" must be an address like http://192.168.1.64:8181'
        if (typeof p.apiKey !== 'string' || p.apiKey.length > 100) return '"plex.apiKey" must be a text'
        if (!Array.isArray(p.libraries) || p.libraries.some((id) => !/^\d{1,10}$/.test(String(id)))) return '"plex.libraries" must be a list of library IDs'
        if (!(p.minHours >= 0)) return '"plex.minHours" must be 0 or more'
    }
    if (section === 'rankStreak') {
        const r = { ...defaults.rankStreak, ...value }
        for (const key of Object.keys(value)) if (!(key in defaults.rankStreak)) return `Unknown setting "rankStreak.${key}"`
        if (typeof r.enabled !== 'boolean') return '"rankStreak.enabled" must be true or false'
        if (!(typeof r.perDay === 'number' && r.perDay >= 0 && r.perDay <= 0.1)) return '"rankStreak.perDay" must be between 0 and 0.1 (0.003 = +0.3% a day)'
        if (!(typeof r.max === 'number' && r.max >= 1 && r.max <= 5)) return '"rankStreak.max" must be between 1 and 5'
        const ranks = config.rankRequirements.length
        if (!(Number.isInteger(r.fromRank) && r.fromRank >= 1 && r.fromRank <= ranks)) return `"rankStreak.fromRank" must be a rank number (1-${ranks})`
    }
    if (section === 'rankWarning') {
        const r = { ...defaults.rankWarning, ...value }
        for (const key of Object.keys(value)) if (!(key in defaults.rankWarning)) return `Unknown setting "rankWarning.${key}"`
        if (typeof r.enabled !== 'boolean') return '"rankWarning.enabled" must be true or false'
        const ranks = config.rankRequirements.length
        if (!(Number.isInteger(r.fromRank) && r.fromRank >= 2 && r.fromRank <= ranks)) return `"rankWarning.fromRank" must be a rank number (2-${ranks})`
        const whole = (key, min, max) => Number.isInteger(r[key]) && r[key] >= min && r[key] <= max
        if (!whole('daysAhead', 1, 7)) return '"rankWarning.daysAhead" must be a whole number of days (1-7)'
        if (!whole('paceDays', 1, 30)) return '"rankWarning.paceDays" must be a whole number of days (1-30)'
        if (!whole('cooldownDays', 1, 90)) return '"rankWarning.cooldownDays" must be a whole number of days (1-90)'
    }
    if (GAME_SECTIONS.includes(section)) {
        const error = validateGame(section, { ...defaults[section], ...value })
        if (error) return error
    }
    if (section === 'rankRequirements' && value.some((rank) => !isPlainObject(rank) || typeof rank.name !== 'string')) {
        return 'Every rank needs at least a "name"'
    }
    if (section === 'roles' && (!Array.isArray(value.ranks) || value.ranks.length !== defaults.roles.ranks.length)) {
        return `"roles.ranks" must list ${defaults.roles.ranks.length} role IDs`
    }
    return null
}

const SURVEY_LANGS = ['pt', 'en']
const SURVEY_TEXT_LIMITS = { title: 300, hint: 500, example: 300 }
const SURVEY_TEXTS = { language: 200, skipHint: 200, doneTitle: 300, doneHint: 200 }

/** Welcome survey: the plain settings, each question (all four, with both languages) and the texts. */
function validateSurvey(value) {
    const s = { ...defaults.survey, ...value }
    for (const key of Object.keys(value)) if (!(key in defaults.survey)) return `Unknown setting "survey.${key}"`
    if (!Number.isInteger(s.kickAfterDays) || s.kickAfterDays < 0) return '"survey.kickAfterDays" must be a whole number, 0 or more (0 = never kick)'
    if (typeof s.channelName !== 'string' || !s.channelName.trim() || s.channelName.length > 100) return '"survey.channelName" must be a name of 1 to 100 characters'
    for (const key of ['modsCanSee', 'jokes']) if (typeof s[key] !== 'boolean') return `"survey.${key}" must be true or false`
    const text = (v, max, required) => typeof v === 'string' && v.length <= max && (!required || v.trim())

    if (!isPlainObject(s.questions)) return '"survey.questions" must be an object'
    const ids = Object.keys(defaults.survey.questions)
    for (const id of Object.keys(s.questions)) if (!ids.includes(id)) return `Unknown survey question "${id}"`
    for (const id of ids) {
        const q = s.questions[id]
        const name = (...path) => `"${['survey.questions', id, ...path].join('.')}"`
        if (!isPlainObject(q)) return `${name()} is missing`
        for (const key of ['enabled', 'skippable']) if (typeof q[key] !== 'boolean') return `${name(key)} must be true or false`
        for (const lang of SURVEY_LANGS) {
            if (!isPlainObject(q[lang])) return `${name(lang)} is missing`
            for (const [key, max] of Object.entries(SURVEY_TEXT_LIMITS)) {
                if (!text(q[lang][key], max, key === 'title')) return `${name(lang, key)} must be a text of up to ${max} characters${key === 'title' ? ', not empty' : ''}`
            }
        }
    }

    if (!isPlainObject(s.texts)) return '"survey.texts" must be an object'
    for (const lang of SURVEY_LANGS) {
        if (!isPlainObject(s.texts[lang])) return `"survey.texts.${lang}" is missing`
        for (const [key, max] of Object.entries(SURVEY_TEXTS)) {
            const required = key === 'language' || key === 'doneTitle'
            if (!text(s.texts[lang][key], max, required)) return `"survey.texts.${lang}.${key}" must be a text of up to ${max} characters${required ? ', not empty' : ''}`
        }
    }
    return null
}

const GAME_SECTIONS = ['daily', 'eightBall', 'bet', 'whoSaid', 'wyr']
const PERCENT_KEYS = ['complicatedChance']

/** Game settings: switches, whole numbers of 0 or more (percentages up to 100) and the !wyr questions. */
function validateGame(section, g) {
    for (const [key, v] of Object.entries(g)) {
        const name = `"${section}.${key}"`
        if (!(key in defaults[section])) return `Unknown setting ${name}`
        const want = kind(defaults[section][key])
        if (want === 'string' && typeof v !== 'string') return `${name} must be a text`
        if (want === 'boolean' && typeof v !== 'boolean') return `${name} must be true or false`
        if (want === 'number') {
            if (!Number.isInteger(v) || v < 0) return `${name} must be a whole number, 0 or more`
            if (PERCENT_KEYS.includes(key) && v > 100) return `${name} is a percentage (0-100)`
        }
    }
    if (section === 'bet' && g.joinSeconds < 10) return '"bet.joinSeconds" must be at least 10'
    if (section === 'bet' && g.decideSeconds < 10) return '"bet.decideSeconds" must be at least 10'
    if (section === 'bet' && g.maxPlayers < 2) return '"bet.maxPlayers" must be at least 2'
    if (section === 'daily' && !isTimeZone(g.timeZone)) return `"daily.timeZone": "${g.timeZone}" is not a time zone (e.g. Europe/Lisbon)`
    if (section === 'daily' && g.resetHour > 23) return '"daily.resetHour" must be an hour (0-23)'
    if (section === 'daily' && (g.xp < 1 || g.cooldownHours < 1 || g.birthdayMultiplier < 1 || g.supporterMultiplier < 1)) return '"daily" values must be at least 1'
    if (section === 'daily' && g.streakXp < 1) return '"daily.streakXp" must be at least 1 (turn "daily.streak" off for no bonus)'
    if (section === 'whoSaid' && g.seconds < 5) return '"whoSaid.seconds" must be at least 5'
    if (section === 'wyr') {
        if (g.seconds < 5) return '"wyr.seconds" must be at least 5'
        if (!Array.isArray(g.questions) || !g.questions.length) return '"wyr.questions" needs at least one question'
        const bad = g.questions.find((q) => !isPlainObject(q) || typeof q.a !== 'string' || typeof q.b !== 'string' || !q.a.trim() || !q.b.trim() || q.a.length > 80 || q.b.length > 80)
        if (bad) return `"wyr.questions": every question needs two options of up to 80 characters (${JSON.stringify(bad).slice(0, 100)})`
    }
    return null
}

// Game settings saved before PR #58 used other names: they are renamed when loaded
const GAME_RENAMES = { cooldownMinutes: ['cooldownSeconds', 60], acceptSeconds: ['joinSeconds', 1] }

/** A saved game section with old setting names moved to the new ones. Returns the value and whether it changed. */
function migrateGame(value) {
    if (!isPlainObject(value)) return { value, changed: false }
    const out = { ...value }
    let changed = false
    for (const [old, [now, factor]] of Object.entries(GAME_RENAMES)) {
        if (!(old in out)) continue
        if (!(now in out) && typeof out[old] === 'number') out[now] = out[old] * factor
        delete out[old]
        changed = true
    }
    return { value: out, changed }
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

/** Saved sections in today's shape: settings saved (or exported) by older versions move to their new places. */
function migrate(values) {
    const saved = { ...values }
    // Saved before the logging matrix: turn the old switches and log channels into routes
    const legacyChannels = isPlainObject(saved.channels) && LEGACY_CHANNELS.some((k) => k in saved.channels)
    let migrated = false
    if (isLegacyLogging(saved.logging) || (legacyChannels && !saved.logging)) {
        saved.logging = migrateLogging(isLegacyLogging(saved.logging) ? saved.logging : {}, saved.channels ?? {})
        migrated = true
    }
    if (legacyChannels) {
        saved.channels = Object.fromEntries(Object.entries(saved.channels).filter(([k]) => !LEGACY_CHANNELS.includes(k)))
        if (!Object.keys(saved.channels).length) delete saved.channels
        migrated = true
    }
    for (const section of GAME_SECTIONS) {
        if (!(section in saved)) continue
        const moved = migrateGame(saved[section])
        saved[section] = moved.value
        migrated ||= moved.changed
        // The games' own on/off switch moved to the command settings
        if (isPlainObject(saved[section]) && 'enabled' in saved[section]) {
            const { enabled, ...rest } = saved[section]
            saved[section] = rest
            const name = GAME_COMMANDS[section]
            if (enabled === false && saved.commands?.[name]?.enabled === undefined) {
                saved.commands = { ...saved.commands, [name]: { ...saved.commands?.[name], enabled: false } }
            }
            migrated = true
        }
    }
    // Commands renamed to English, and "modsOnly" (v2.5.0) turned into "access"
    if ('commands' in saved) {
        const moved = migrateIds(saved.commands)
        saved.commands = moved.value
        migrated ||= moved.changed
    }
    return { values: saved, migrated }
}

/** Reads the saved overrides and applies them. `connection` is mongoose.connection. */
async function load(connection) {
    collection = connection.db.collection(COLLECTION)
    const doc = await collection.findOne({ _id: docId() })
    overrides = {}
    const { values: saved, migrated } = migrate(doc?.values)
    for (const [section, value] of Object.entries(saved)) {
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
    if (migrated) {
        console.log('Settings: moved old settings (log switches and channels, game setting names and switches) to their new places')
        await save().catch((err) => console.error('Settings: could not save the moved log settings:', err.message))
    }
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
    if (SECTIONS[section].live) {
        apply(section)
        events.emit('change', section)
    }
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
    if (SECTIONS[section].live) {
        apply(section)
        events.emit('change', section)
    }
}

/**
 * Changes several sections with a single save: all of them or none. `changes` is
 * { [section]: value }, where undefined goes back to the default in config.js.
 */
async function setMany(changes) {
    for (const [section, value] of Object.entries(changes)) {
        const error = value === undefined ? !Object.hasOwn(SECTIONS, section) && `Unknown section "${section}"` : validate(section, value)
        if (error) throw Object.assign(new Error(error), { status: 400 })
    }
    const previous = overrides
    overrides = { ...overrides, ...changes }
    for (const section of Object.keys(changes)) if (changes[section] === undefined) delete overrides[section]
    try {
        await save()
    } catch (err) {
        overrides = previous
        throw err
    }
    const live = Object.keys(changes).filter((section) => SECTIONS[section].live)
    live.forEach(apply) // all in place before anyone hears about the first one
    for (const section of live) events.emit('change', section)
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

module.exports = { load, set, reset, setMany, migrate, describe, validate, events, SECTIONS, PRESENCE_STATUSES, PRESENCE_ACTIVITIES, _test: { overrides: () => overrides, apply, effective, migrateLogging, migrateGame } }
