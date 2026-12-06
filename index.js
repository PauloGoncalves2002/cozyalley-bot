// Local runs read a .env file; in Docker the variables come from the container.
try {
    process.loadEnvFile()
} catch {}

const path = require('node:path')
const mongoose = require('mongoose')
const { Client, GatewayIntentBits, Events } = require('discord.js')
const { loadCommands, loadFeatures } = require('./lib/loader')
const { createDisTube } = require('./lib/music')
const config = require('./config')
const { version, commitsBehind } = require('./lib/version')

// Prefix every log line with a timestamp so the container logs show when things happened.
for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console)
    console[level] = (...args) => original(`[${new Date().toISOString()}] [${level.toUpperCase()}]`, ...args)
}

process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err))
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception, exiting:', err)
    process.exit(1) // Docker restarts the container
})

const { TOKEN, MONGO_URI } = process.env
if (!TOKEN) {
    console.error('TOKEN environment variable is not set!')
    process.exit(1)
}

console.log(`Starting bot v${version.number} (${version.shortCommit}) in ${config.mode.toUpperCase()} mode (prefix "${config.prefix}")...`)

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers, // privileged: join/leave events, survey
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent, // privileged: prefix commands, XP, survey, message log
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildInvites,
    ],
})

client.commands = loadCommands(path.join(__dirname, 'commands'))
client.distube = createDisTube(client)
require('./lib/commandHandler')(client)
const features = loadFeatures(path.join(__dirname, 'features'), client, config.features)
console.log(`Loaded ${new Set(client.commands.values()).size} commands`)
console.log(`Features on: ${features.enabled.join(', ') || 'none'}`)
if (features.disabled.length) console.log(`Features off: ${features.disabled.join(', ')}`)
if (config.adminsOnly) console.log('Commands are restricted to administrators')

client.once(Events.ClientReady, () => {
    console.log(`Logged in as ${client.user.tag} - serving ${client.guilds.cache.size} server(s)`)
    commitsBehind().then((status) => {
        if (!status) console.warn(`Version v${version.number}: couldn't check GitHub for updates`)
        else if (status.behind === 0) console.log(`Version v${version.number}: up to date with main`)
        else console.warn(`Version v${version.number}: ${status.behind} commit(s) behind main (latest ${status.latest.slice(0, 7)})`)
    })
})
client.on(Events.Error, (err) => console.error('Discord client error:', err))
client.on(Events.Warn, (info) => console.warn('Discord client warning:', info))
client.on(Events.ShardDisconnect, (event) => console.warn(`Disconnected from Discord (code ${event.code})`))
client.on(Events.ShardReconnecting, () => console.log('Reconnecting to Discord...'))
client.on(Events.ShardResume, () => console.log('Reconnected to Discord'))
client.on(Events.GuildCreate, (guild) => console.log(`Joined server: ${guild.name} (${guild.id})`))
client.on(Events.GuildDelete, (guild) => console.log(`Left server: ${guild.name} (${guild.id})`))

mongoose.connection.on('connected', () => console.log(`MongoDB: connected (database "${mongoose.connection.name}")`))
mongoose.connection.on('disconnected', () => console.warn('MongoDB: disconnected'))
mongoose.connection.on('error', (err) => console.error('MongoDB error:', err.message))

async function main() {
    if (MONGO_URI) await mongoose.connect(MONGO_URI)
    else console.warn('MONGO_URI is not set - database features will not work')

    await client.login(TOKEN)
}

main().catch((err) => {
    console.error('Failed to start:', err.message)
    process.exit(1)
})
