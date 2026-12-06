// Loads every module of the bot without connecting to Discord or MongoDB, so syntax errors,
// bad requires and broken command definitions fail CI before an image is published.
const fs = require('node:fs')
const path = require('node:path')
const { loadCommands } = require('../lib/loader')

const root = path.join(__dirname, '..')
let failed = false

const commands = loadCommands(path.join(root, 'commands'))
for (const command of new Set(commands.values())) {
    if (typeof command.run !== 'function' || !command.description) {
        console.error(`Command "${command.name}" needs a run function and a description`)
        failed = true
    }
}

for (const dir of ['features', 'lib', 'models']) {
    for (const file of fs.readdirSync(path.join(root, dir), { recursive: true })) {
        if (file.endsWith('.js')) require(path.join(root, dir, file))
    }
}
require('../config')

if (failed) process.exit(1)
console.log(`OK: ${new Set(commands.values()).size} commands and all modules load`)
