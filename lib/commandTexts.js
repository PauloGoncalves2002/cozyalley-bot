const config = require('../config')

// The texts a command shows (its replies, embed titles, buttons…), editable in the web panel
// (Configurações → Comandos → the command's arrow → Textos). Each command lists its texts in
// English in `texts` ({ key: 'Text with {placeholders}' }); a text saved in the panel, in
// config.commands[id].texts[key], replaces it. Placeholders are filled with the values given.

const MAX_TEXT = 2000

/** Fills {name} placeholders from `vars`; unknown ones are left as they are. */
function fill(template, vars = {}) {
    return String(template).replace(/\{(\w+)\}/g, (all, key) => (vars[key] === undefined || vars[key] === null ? all : String(vars[key])))
}

/** The text `key` of command `id` (saved in the panel, else its default), with `vars` filled in. */
function textOf(id, defaults, key, vars) {
    const saved = config.commands?.[id]?.texts?.[key]
    const template = typeof saved === 'string' && saved.trim() ? saved : defaults?.[key]
    if (template === undefined) {
        console.error(`Command texts: "${id}" has no text "${key}"`)
        return key
    }
    return fill(template, vars)
}

/** A t(key, vars) function for one command's texts. */
function textsFor(id, defaults) {
    return (key, vars) => textOf(id, defaults, key, vars)
}

/** The {placeholders} a text uses. */
const placeholders = (template) => [...new Set([...String(template).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))]

/** Checks saved texts. Returns an error or null. */
function validateTexts(at, texts) {
    if (texts === null || typeof texts !== 'object' || Array.isArray(texts)) return `${at}.texts must be an object`
    for (const [key, text] of Object.entries(texts)) {
        if (!/^\w{1,40}$/.test(key)) return `${at}.texts: "${key}" is not a text name`
        if (typeof text !== 'string' || text.length > MAX_TEXT) return `${at}.texts.${key} must be a text of up to ${MAX_TEXT} characters`
    }
    return null
}

module.exports = { fill, textOf, textsFor, placeholders, validateTexts, MAX_TEXT }
