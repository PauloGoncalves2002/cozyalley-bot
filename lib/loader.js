const fs = require('node:fs')
const path = require('node:path')

/** Recursively lists every .js file in a folder. */
function listJsFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) return listJsFiles(full)
        return entry.name.endsWith('.js') ? [full] : []
    })
}

/** Loads all commands into a Map keyed by name and alias. */
function loadCommands(dir) {
    const commands = new Map()
    for (const file of listJsFiles(dir)) {
        const command = require(file)
        command.name ??= path.basename(file, '.js').toLowerCase()
        command.category ??= path.basename(path.dirname(file))
        for (const name of [command.name, ...(command.aliases ?? [])]) commands.set(name.toLowerCase(), command)
    }
    return commands
}

/**
 * Runs every feature module: each exports (client) => void. A feature's key is its
 * top-level folder or file name (e.g. "xp" for features/xp/chatXpAdd.js); features
 * whose key is set to false in `toggles` are skipped.
 */
function loadFeatures(dir, client, toggles = {}) {
    const enabled = []
    const disabled = new Set()
    for (const file of listJsFiles(dir)) {
        const key = path.relative(dir, file).split(path.sep)[0].replace(/\.js$/, '')
        if (toggles[key] === false) {
            disabled.add(key)
            continue
        }
        require(file)(client)
        enabled.push(key)
    }
    return { enabled: [...new Set(enabled)], disabled: [...disabled] }
}

module.exports = { loadCommands, loadFeatures }
