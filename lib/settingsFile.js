const config = require('../config')
const settings = require('./settings')
const { version } = require('./version')

// Every setting of the web panel in one JSON file: exported to keep or to move to another bot, and
// imported again. The file has the value each section has now, saved or not. Importing only touches
// the sections that are in the file and differ, and a value equal to config.js's goes back to
// "default" instead of being saved, so it keeps following config.js.
//
//   { type: 'cozyalley-settings', format: 1, version, mode, exportedAt, settings: { [section]: value } }

const TYPE = 'cozyalley-settings'
const FORMAT = 1
const MASK = '••••••••'

// Sections that are lists of entries: what is not in the file is removed. In the others, a setting
// missing from the file (e.g. exported before it existed) stays as it is.
const REPLACED = ['commands', 'xpChannels']
// Settings the XP is worked out from: changing them also recalculates past XP (rulesVersion in lib/xpRules.js)
const XP_RULES = /^(xpChannels|thematicXp|callChatXp|otherChatXp|rankStreak|categories\.(calls|thematicChats)|daily\.(xp|birthdayMultiplier|supporterMultiplier|streak|streakXp|streakMaxXp))(\.|$)/

const MAX_DIFFS = 100 // per section, in the preview

const httpError = (message) => Object.assign(new Error(message), { status: 400 })
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** JSON with sorted keys: two values are the same whatever the order of their keys. */
const stable = (value) => JSON.stringify(value, (_, v) => (isPlainObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))
const same = (a, b) => stable(a) === stable(b)

function withoutKey(plex) {
    const rest = { ...plex }
    delete rest.apiKey
    return rest
}

/** The plex section without its secrets: the API key, and an address with a login or a key in it. */
function withoutSecrets(plex) {
    const rest = withoutKey(plex)
    if (/[@?]/.test(rest.url ?? '')) delete rest.url
    return rest
}

/** The file's content, as an object. */
function exportSettings(now = new Date()) {
    const values = Object.fromEntries(settings.describe().map((s) => [s.key, s.key === 'plex' ? withoutSecrets(s.value) : s.value]))
    return { type: TYPE, format: FORMAT, version: version.number, mode: config.mode, exportedAt: now.toISOString(), settings: values }
}

const toText = (file) => `${JSON.stringify(file, null, 2)}\n`
const fileName = (now = new Date()) => `cozyalley-settings-${config.mode}-${now.toISOString().slice(0, 10)}.json`

/** Mistakes easy to make editing the file by hand that settings.validate lets through. Returns an error or null. */
function checkShape(section, value) {
    const id = (v) => v === null || typeof v === 'string'
    const amount = (v) => v === undefined || (Number.isFinite(v) && v >= 0)
    if (['channels', 'categories', 'roles'].includes(section)) {
        for (const [key, v] of Object.entries(value)) {
            const ok = section === 'roles' && key === 'ranks' ? Array.isArray(v) && v.every(id) : id(v)
            if (!ok) return `"${section}.${key}" must be an ID in quotes`
        }
    }
    if (section === 'xpChannels') {
        for (const [channel, v] of Object.entries(value)) {
            if (!/^\d{15,21}$/.test(channel)) return `"xpChannels.${channel}" is not a channel ID`
            if (!isPlainObject(v) || typeof v.key !== 'string' || !v.key || !amount(v.xp)) return `"xpChannels.${channel}" must be { "key": "...", "xp": number }`
        }
    }
    if (section === 'rankRequirements') {
        if (value.length !== config.roles.ranks.length) return `"rankRequirements" must list ${config.roles.ranks.length} ranks`
        for (const rank of value) {
            const recent = rank.recent ?? { xp: 0, days: 0 }
            const ok = ['total', 'call', 'chat'].every((key) => amount(rank[key])) && isPlainObject(recent) && Number.isFinite(recent.xp) && Number.isFinite(recent.days)
            if (!ok) return `"rankRequirements": the numbers of ${rank.name} are not valid`
        }
    }
    if (['thematicXp', 'callChatXp', 'otherChatXp'].includes(section) && !amount(value)) return `"${section}" must be 0 or more`
    if (section === 'color' && !(Number.isInteger(value) && value >= 0 && value <= 0xffffff)) return '"color" must be a whole number (0-16777215)'
    return null
}

/** The differences between two values, as [{ path, from, to }] (undefined: not there). */
function diff(from, to, path) {
    if (same(from, to)) return []
    const nested = (v) => isPlainObject(v) || (Array.isArray(v) && v.some(isPlainObject))
    // Something added or removed whole is still listed setting by setting
    if ((nested(from) || from === undefined) && (nested(to) || to === undefined)) {
        const keys = [...new Set([...Object.keys(from ?? {}), ...Object.keys(to ?? {})])]
        if (keys.length) return keys.flatMap((key) => diff(from?.[key], to?.[key], `${path}.${key}`))
    }
    return [{ path, from, to }]
}

/** Reads a file and compares it with the settings now. Throws when it isn't a settings file. */
function compare(file) {
    if (!isPlainObject(file) || file.type !== TYPE || !isPlainObject(file.settings)) throw httpError('This is not a settings file exported by the bot')
    if (!Number.isInteger(file.format) || file.format < 1) throw httpError('The settings file has no valid "format"')
    if (file.format > FORMAT) throw httpError('This file was exported by a newer version of the bot: update the bot first')

    const now = new Map(settings.describe().map((s) => [s.key, s]))
    const { values } = settings.migrate(file.settings)
    const changes = []
    const unknown = []
    const unchanged = []
    for (const [key, raw] of Object.entries(values)) {
        const section = now.get(key)
        if (!section) {
            unknown.push(key)
            continue
        }
        let value = raw
        if (key === 'plex' && isPlainObject(value) && (!value.apiKey || value.apiKey === MASK)) value = withoutKey(value)
        if (isPlainObject(value) && isPlainObject(section.value) && !REPLACED.includes(key)) value = { ...section.value, ...value }
        const info = { key, title: section.title, live: section.live }
        const error = settings.validate(key, value) ?? checkShape(key, value)
        if (error) {
            changes.push({ ...info, error })
            continue
        }
        if (same(value, section.value)) {
            unchanged.push(key)
            continue
        }
        const diffs = diff(section.value, value, key)
        changes.push({ ...info, value, toDefault: same(value, section.default), recalculatesXp: diffs.some((d) => XP_RULES.test(d.path)), diffs })
    }
    return { changes, unknown, unchanged }
}

/** What importing a file would change, for the panel: never has the API key. */
function preview(file) {
    const { changes, unknown, unchanged } = compare(file)
    const hide = (d) => (d.path === 'plex.apiKey' ? { path: d.path, from: d.from ? MASK : '', to: d.to ? MASK : '' } : d)
    return {
        version: typeof file.version === 'string' ? file.version : null,
        mode: typeof file.mode === 'string' ? file.mode : null,
        otherMode: typeof file.mode === 'string' && file.mode !== config.mode,
        exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : null,
        changes: changes.map(({ value, diffs, ...c }) => (c.error ? c : { ...c, count: diffs.length, diffs: diffs.slice(0, MAX_DIFFS).map(hide) })),
        unknown,
        unchanged,
    }
}

/**
 * Imports the chosen sections of a file (all that differ, without `sections`), all or none.
 * Returns what changed, what needs a restart, and `previous`: the settings from before, as a file.
 */
async function importSettings(file, sections) {
    if (sections !== undefined && !Array.isArray(sections)) throw httpError('"sections" must be a list')
    const { changes } = compare(file)
    const chosen = changes.filter((c) => !sections || sections.includes(c.key))
    const bad = chosen.filter((c) => c.error)
    if (bad.length) throw httpError(bad.map((c) => c.error).join('; '))
    if (!chosen.length) throw httpError('Nothing to change: the settings are already like this')
    const previous = exportSettings()
    await settings.setMany(Object.fromEntries(chosen.map((c) => [c.key, c.toDefault ? undefined : c.value])))
    return { changed: chosen.map((c) => c.key), needsRestart: chosen.filter((c) => !c.live).map((c) => c.title), previous }
}

module.exports = { exportSettings, toText, fileName, preview, importSettings }
