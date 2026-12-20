// Local runs read a .env file; in Docker the variables come from the container.
try {
    process.loadEnvFile()
} catch {}

const path = require('node:path')
const mongoose = require('mongoose')
const { Client, GatewayIntentBits, Events, Partials } = require('discord.js')
const { loadCommands, loadFeatures } = require('./lib/loader')
const config = require('./config')
const settings = require('./lib/settings')
const logs = require('./lib/logs')
const errorReport = require('./lib/errorReport')
const { version, latestRelease } = require('./lib/version')
const { startConfigChecks } = require('./lib/configCheck')
const { createRateLimitLog } = require('./lib/rateLimitLog')
const log = require('./lib/logRoutes')

// Prefix every log line with a timestamp so the container logs show when things happened,
// and keep the lines for the web panel.
logs.captureConsole()
// ...and post every error to the errors channel on Discord (see lib/errorReport.js).
errorReport.start(process.env.TOKEN)

/** Sends the last errors to Discord and saves the log lines, then exits (3 s at most). */
function exitAfterReporting(code) {
    setTimeout(() => process.exit(code), 3000).unref()
    Promise.allSettled([errorReport.flush(), logs.flush()]).finally(() => process.exit(code))
}

process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err))
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception, exiting:', err)
    // Docker restarts the container; report the crash and save the last log lines first
    exitAfterReporting(1)
})

// docker stop / Ctrl+C: say so in the logs and save the last lines before exiting
for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
        log('system', `Stopping (${signal})...`)
        exitAfterReporting(0)
    })
}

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
        GatewayIntentBits.GuildModeration, // ban/unban events for the activity log
        GatewayIntentBits.DirectMessages, // DMs members send to the bot, for the DM log
    ],
    partials: [Partials.Channel], // DM channels aren't cached, so their messages need this
})
// Each feature sets itself up with its own client.once(ClientReady) (11 of them), and some events
// (messageCreate, voiceStateUpdate...) have many listeners too. They're not a leak, so allow more
// than Node's default of 10 before it warns.
client.setMaxListeners(30)

log.setClient(client) // to post logs in Discord channels
client.once(Events.ClientReady, () => {
    log('system', `Logged in as ${client.user.tag} - serving ${client.guilds.cache.size} server(s)`)
    startConfigChecks(client)
    latestRelease().then((status) => {
        if (!status) log.warn('version', `Version v${version.number}: couldn't check GitHub for releases`)
        else if (status.upToDate) log('version', `Version v${version.number}: up to date with the latest release`)
        else log.warn('version', `Version v${version.number}: release v${status.latest} is out`)
    })
})
client.on(Events.Error, (err) => console.error('Discord client error:', err))
client.on(Events.Warn, (info) => log.warn('warnings', `Discord client warning: ${info}`))
client.on(Events.ShardDisconnect, (event) => log.warn('system', `Disconnected from Discord (code ${event.code})`))
client.on(Events.ShardReconnecting, () => log('system', 'Reconnecting to Discord...'))
client.on(Events.ShardResume, (_, replayed) => log('system', `Reconnected to Discord (${replayed} missed event(s) replayed)`))
client.on(Events.ShardError, (err) => console.error('Discord connection error:', err))
// Where rate limit lines go is set in the web panel (Configurações → Logs e arquivos)
const rateLimits = createRateLimitLog((text) => log.warn('rateLimits', text))
client.rest.on('rateLimited', rateLimits.onRateLimited)
setInterval(rateLimits.tick, 15_000).unref()
client.on(Events.GuildCreate, (guild) => log('system', `Joined server: ${guild.name} (${guild.id})`))
client.on(Events.GuildDelete, (guild) => log('system', `Left server: ${guild.name} (${guild.id})`))

mongoose.connection.on('connected', () => log('system', `MongoDB: connected (database "${mongoose.connection.name}")`))
mongoose.connection.on('disconnected', () => log.warn('system', 'MongoDB: disconnected'))
mongoose.connection.on('reconnected', () => log('system', 'MongoDB: reconnected'))
mongoose.connection.on('error', (err) => console.error('MongoDB error:', err.message))

async function main() {
    if (MONGO_URI) {
        await mongoose.connect(MONGO_URI)
        await logs.persistTo(mongoose.connection)
        // Settings saved in the web panel go into config before anything reads it.
        await settings.load(mongoose.connection).catch((err) => console.error('Settings: could not load saved values:', err.message))
        // Members saved twice, links that make no sense... (see lib/dbCleanup.js)
        await require('./lib/dbCleanup').cleanDatabase().catch((err) => console.error('DB cleanup failed:', err))
        // Every member's XP, from the event log (see lib/xpStore.js). Loads in the background:
        // XP reads and writes wait for it, everything else can start at once.
        require('./lib/xpStore').init()
    } else log.warn('system', 'MONGO_URI is not set - database features will not work')

    log('system', `Starting bot v${version.number} (${version.shortCommit}) in ${config.mode.toUpperCase()} mode (prefix "${config.prefix}")...`)
    client.commands = loadCommands(path.join(__dirname, 'commands'))
    require('./lib/commandSettings').setCommands(client.commands)
    client.distube = require('./lib/music').createDisTube(client)
    require('./lib/commandHandler')(client)
    if (config.slashCommands) require('./lib/slashCommands')(client)
    const features = loadFeatures(path.join(__dirname, 'features'), client, config.features)
    log('system', `Loaded ${new Set(client.commands.values()).size} commands`)
    log('system', `Features on: ${features.enabled.join(', ') || 'none'}`)
    if (features.disabled.length) log('system', `Features off: ${features.disabled.join(', ')}`)
    if (config.adminsOnly) log('system', 'Commands are restricted to administrators')

    startWebPanel(features)
    await client.login(TOKEN)
}

function startWebPanel(features) {
    const port = Number(process.env.WEB_PORT)
    if (!port) return
    const discordLogin = require('./lib/web/discordAuth').discordLoginConfig()
    if (!process.env.WEB_PASSWORD && !discordLogin) {
        return log.warn('system', 'Web panel: WEB_PORT is set but neither WEB_PASSWORD nor the Discord login (DISCORD_CLIENT_SECRET + DISCORD_REDIRECT_URI) is - the panel stays off')
    }
    require('./lib/web/server').createWebServer({
        client,
        features,
        port,
        user: process.env.WEB_USER?.trim() || 'admin',
        password: process.env.WEB_PASSWORD || null,
        discordLogin,
        trustProxy: ['1', 'true', 'yes', 'on'].includes(process.env.WEB_TRUST_PROXY?.trim().toLowerCase()),
    })
}

main().catch((err) => {
    console.error('Failed to start:', err)
    exitAfterReporting(1)
})
