const { PermissionFlagsBits } = require('discord.js')
const User = require('../models/user-schema')
const config = require('../config')
const log = require('./logRoutes')

// A member's profile (what the welcome survey asks, plus their Linktree): read and edited by
// !editprofile (commands/profile/editprofile.js) and the Perfil page of the web panel. Members edit their own;
// mods edit anyone's. A birthday already set can only be changed by a mod, since it gives the
// birthday XP bonus.

// Linktree usernames: letters, numbers, dots and underscores
const LINKTREE_USERNAME = /^[A-Za-z0-9._]{1,50}$/

/** Takes "name", "@name" or a linktr.ee link and returns the username, or null if it isn't valid. */
function parseLinktree(input = '') {
    const name = input
        .trim()
        .replace(/^(https?:\/\/)?(www\.)?linktr\.ee\//i, '')
        .replace(/^@/, '')
        .replace(/[/?#].*$/, '')
    return LINKTREE_USERNAME.test(name) ? name : null
}

const DESCRIPTION_MAX = 1000
const LOCATION_MAX = 100

/** The fields, with their database name, names that can be typed for them, and parser. */
const FIELDS = {
    gender: { db: 'gender', names: ['gender', 'genero', 'género', 'sexo'], label: 'Gender' },
    location: { db: 'local', names: ['location', 'local', 'origem', 'from', 'pais', 'país'], label: 'Location' },
    birthday: { db: 'birthday', names: ['birthday', 'aniversario', 'aniversário', 'nascimento', 'birth'], label: 'Birthday' },
    description: { db: 'description', names: ['description', 'descricao', 'descrição', 'bio', 'about', 'sobre'], label: 'About me' },
    language: { db: 'primaryLanguage', names: ['language', 'idioma', 'lingua', 'língua', 'lang'], label: 'Language' },
    linktree: { db: 'linktree', names: ['linktree'], label: 'Linktree' },
}

const CLEAR = new Set(['-', 'remove', 'remover', 'apagar', 'none', 'nada'])

/** The field a typed name means (e.g. "genero" → "gender"), or null. */
function fieldOf(name = '') {
    const lower = name.toLowerCase()
    return Object.keys(FIELDS).find((key) => FIELDS[key].names.includes(lower)) ?? null
}

/**
 * A date typed as dd-mm-yyyy, dd/mm/yyyy or yyyy-mm-dd, at midnight UTC (like the survey's), or
 * null when it isn't a real date in the past (and after 1900).
 */
function parseDate(input = '') {
    const text = input.trim()
    let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text)
    let [day, month, year] = m ? [m[1], m[2], m[3]].map(Number) : []
    if (!m) {
        m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
        if (!m) return null
        ;[year, month, day] = [m[1], m[2], m[3]].map(Number)
    }
    const date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
    if (year < 1900 || date > new Date()) return null
    return date
}

/**
 * The value to save for `field` from what was typed: { value }, { clear: true } to remove it, or
 * { error } (in English, for the command and the panel).
 */
function parseValue(field, input) {
    const text = String(input ?? '').trim()
    if (!text || CLEAR.has(text.toLowerCase())) return { clear: true }
    switch (field) {
        case 'gender': {
            const g = text.toLowerCase()
            if (['m', 'male', 'masculino', 'h', 'homem'].includes(g)) return { value: 'm' }
            if (['f', 'female', 'feminino', 'mulher'].includes(g)) return { value: 'f' }
            return { error: 'The gender must be M or F' }
        }
        case 'location':
            if (text.length > LOCATION_MAX) return { error: `The location can have at most ${LOCATION_MAX} characters` }
            return { value: text }
        case 'birthday': {
            const date = parseDate(text)
            return date ? { value: date } : { error: 'The birthday must be a date like 30-12-2000 (day-month-year)' }
        }
        case 'description':
            if (text.length > DESCRIPTION_MAX) return { error: `The description can have at most ${DESCRIPTION_MAX} characters` }
            return { value: text }
        case 'language': {
            const l = text.toLowerCase()
            if (['pt', 'português', 'portugues', 'portuguese'].includes(l)) return { value: 'pt' }
            if (['en', 'english', 'inglês', 'ingles'].includes(l)) return { value: 'en' }
            return { error: 'The language must be PT or EN' }
        }
        case 'linktree': {
            const name = parseLinktree(text)
            return name ? { value: name } : { error: "That isn't a Linktree username or link" }
        }
    }
    return { error: `Unknown field "${field}"` }
}

/** Whether `member` (a Discord guild member) is a mod: Administrator or the mod role. */
function isModMember(member) {
    return Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator) || (config.roles.mod && member?.roles?.cache?.has(config.roles.mod)))
}

/** The profile fields of a member's database entry, for showing them (dates as yyyy-mm-dd). */
function profileOf(userDb) {
    const out = {}
    for (const [key, { db }] of Object.entries(FIELDS)) {
        const v = userDb?.[db]
        out[key] = v == null || v === '' ? null : key === 'birthday' ? new Date(v).toISOString().slice(0, 10) : v
    }
    return out
}

/** Why `changes` can't be made, or null. A birthday already set needs a mod. */
function checkChanges(userDb, parsed, { asMod }) {
    if (!asMod && 'birthday' in parsed && userDb?.birthday) {
        return 'Your birthday is already set: ask a mod to change it (it gives the birthday XP bonus)'
    }
    return null
}

/**
 * Edits a member's profile. `changes`: { field: typed value } (fields by key, or by any of their
 * names); `by`: { id, tag, mod } of who is editing (a panel login without Discord passes id null).
 * Only mods can edit someone else. Returns { ok: true, profile, changed } or { ok: false, error }.
 */
async function editProfile(targetId, changes, by, { Users = User } = {}) {
    const self = by.id && by.id === targetId
    if (!self && !by.mod) return { ok: false, error: "Only mods can edit someone else's profile" }

    const parsed = {}
    for (const [name, input] of Object.entries(changes ?? {})) {
        const field = FIELDS[name] ? name : fieldOf(name)
        if (!field) return { ok: false, error: `Unknown field "${name}" (use: ${Object.keys(FIELDS).join(', ')})` }
        const result = parseValue(field, input)
        if (result.error) return { ok: false, error: result.error }
        parsed[field] = result
    }
    if (!Object.keys(parsed).length) return { ok: false, error: 'Nothing to change' }

    const userDb = await Users.findOne({ discordId: targetId }).lean()
    if (!userDb) return { ok: false, error: self ? "You haven't started the welcome survey yet" : "That member hasn't started the welcome survey yet" }
    const denied = checkChanges(userDb, parsed, { asMod: by.mod })
    if (denied) return { ok: false, error: denied }

    const $set = {}
    const $unset = {}
    const changed = []
    for (const [field, { value, clear }] of Object.entries(parsed)) {
        const { db } = FIELDS[field]
        const before = profileOf(userDb)[field]
        const after = clear ? null : field === 'birthday' ? value.toISOString().slice(0, 10) : value
        if (before === after) continue
        if (clear) $unset[db] = 1
        else $set[db] = value
        changed.push(field)
    }
    if (changed.length) {
        await Users.updateOne({ discordId: targetId }, { ...(Object.keys($set).length && { $set }), ...(Object.keys($unset).length && { $unset }) })
        const whose = self ? 'their own profile' : `the profile of ${targetId}`
        log('modEdits', `Profile: ${by.tag ?? by.id ?? 'panel'} changed ${changed.join(', ')} in ${whose}`)
    }
    const profile = profileOf({ ...userDb, ...$set, ...Object.fromEntries(Object.keys($unset).map((k) => [k, null])) })
    return { ok: true, profile, changed }
}

module.exports = { parseLinktree, FIELDS, fieldOf, parseDate, parseValue, isModMember, profileOf, editProfile, DESCRIPTION_MAX, LOCATION_MAX }
