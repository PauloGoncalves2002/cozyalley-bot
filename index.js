// Local runs read a .env file; in Docker the variables come from the container.
try {
    process.loadEnvFile()
} catch {}

const path = require('node:path')
const mongoose = require('mongoose')
const { Client, GatewayIntentBits, Events } = require('discord.js')
const { loadCommands, loadFeatures } = require('./lib/loader')
const config = require('./config')
const settings = require('./lib/settings')
const logs = require('./lib/logs')
const { version, commitsBehind } = require('./lib/version')

// Prefix every log line with a timestamp so the container logs show when things happened,
// and keep the lines for the web panel.
logs.captureConsole()

process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err))
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception, exiting:', err)
    // Docker restarts the container; save the last log lines first so the panel shows the crash
    setTimeout(() => process.exit(1), 3000).unref()
    logs.flush().finally(() => process.exit(1))
})

const { TOKEN, MONGO_URI } = process.env
if (!TOKEN) {
    console.error('TOKEN environment variable is not set!')
    process.exit(1)
}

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
    if (MONGO_URI) {
        await mongoose.connect(MONGO_URI)
        await logs.persistTo(mongoose.connection)
        // Settings saved in the web panel go into config before anything reads it.
        await settings.load(mongoose.connection).catch((err) => console.error('Settings: could not load saved values:', err.message))
    } else console.warn('MONGO_URI is not set - database features will not work')

    console.log(`Starting bot v${version.number} (${version.shortCommit}) in ${config.mode.toUpperCase()} mode (prefix "${config.prefix}")...`)
    client.commands = loadCommands(path.join(__dirname, 'commands'))
    client.distube = require('./lib/music').createDisTube(client)
    require('./lib/commandHandler')(client)
    const features = loadFeatures(path.join(__dirname, 'features'), client, config.features)
    console.log(`Loaded ${new Set(client.commands.values()).size} commands`)
    console.log(`Features on: ${features.enabled.join(', ') || 'none'}`)
    if (features.disabled.length) console.log(`Features off: ${features.disabled.join(', ')}`)
    if (config.adminsOnly) console.log('Commands are restricted to administrators')

    startWebPanel(features)
    await client.login(TOKEN)
}

function startWebPanel(features) {
    const port = Number(process.env.WEB_PORT)
    if (!port) return
    if (!process.env.WEB_PASSWORD) return console.warn('Web panel: WEB_PORT is set but WEB_PASSWORD is not - the panel stays off')
    require('./lib/web/server').createWebServer({
        client,
        features,
        port,
        user: process.env.WEB_USER?.trim() || 'admin',
        password: process.env.WEB_PASSWORD,
        trustProxy: ['1', 'true', 'yes', 'on'].includes(process.env.WEB_TRUST_PROXY?.trim().toLowerCase()),
    })
}

main().catch((err) => {
    console.error('Failed to start:', err.message)
    process.exit(1)
})
