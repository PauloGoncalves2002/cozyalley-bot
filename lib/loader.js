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

/** Runs every feature module: each exports (client) => void. */
function loadFeatures(dir, client) {
    const files = listJsFiles(dir)
    for (const file of files) require(file)(client)
    return files.length
}

module.exports = { loadCommands, loadFeatures }
