const fs = require('node:fs')
const { AttachmentBuilder, Events } = require('discord.js')
const mongoose = require('mongoose')
const config = require('../config')
const backup = require('../lib/backup')
const { version } = require('../lib/version')
const { logError } = require('../lib/utils')
const log = require('../lib/logRoutes')

// Automatic database backup (see lib/backup.js). Checked every hour: when the newest automatic
// backup is older than config.backup.intervalHours (7 days by default, editable in the web panel)
// or there is none, a new one is made. Optionally a copy is posted in a
// private Discord channel (BACKUP_CHANNEL), so it survives the server's disk too.

const HOUR = 3_600_000
// Discord's upload limit for bots in a server without boosts
const DISCORD_MAX_BYTES = 10 * 1024 * 1024

/** Details saved in every backup's header. */
const backupInfo = () => ({ mode: config.mode, botVersion: version.number })

/** Posts the backup file in BACKUP_CHANNEL, if set and small enough. */
async function sendToDiscord(client, meta) {
    const channelId = process.env.BACKUP_CHANNEL?.trim()
    if (!channelId) return
    if (meta.size > DISCORD_MAX_BYTES) {
        return console.error(`Backup: ${meta.name} is ${(meta.size / 1024 / 1024).toFixed(1)} MB, too big to post on Discord (max 10 MB) - only kept on disk`)
    }
    const channel = await client.channels.fetch(channelId).catch(logError(`Backup: couldn't fetch BACKUP_CHANNEL ${channelId}`, { ignoreGone: true }))
    if (!channel?.isTextBased()) return console.error(`Backup: BACKUP_CHANNEL ${channelId} not found or not a text channel`)
    await channel.send({
        content: `🗄️ Backup \`${meta.name}\` · ${meta.documents} documents in ${meta.collections.length} collections`,
        files: [new AttachmentBuilder(fs.createReadStream(backup.fileOf(meta.name)), { name: meta.name })],
    })
}

async function runIfDue(client) {
    if (mongoose.connection.readyState !== 1 || backup.isBusy()) return
    const last = await backup.lastAutoBackup()
    const interval = Math.max(Number(config.backup.intervalHours) || 168, 1) * HOUR
    // Half an hour of slack, so it doesn't creep later by the time the check and the backup take
    if (last && Date.now() - last < interval - HOUR / 2) return
    const meta = await backup.createBackup(mongoose.connection.db, { kind: 'auto', info: backupInfo() })
    await sendToDiscord(client, meta).catch((err) => console.error(`Backup: couldn't post ${meta.name} on Discord:`, err))
}

module.exports = (client) => {
    if (!process.env.MONGO_URI) return
    const dir = backup.backupDir()
    log('backups', `Backup: automatic backups every ${config.backup.intervalHours} h in ${dir} (keeping the last ${backup.keepAuto()})${process.env.BACKUP_CHANNEL ? ', copies posted on Discord' : ''}`)
    if (!backup.isPersistent(dir)) {
        console.error(`Backup: ${dir} is not on a Docker volume - backups are lost whenever the container is recreated (e.g. on every update). Mount a volume there (see README).`)
    }
    const run = () => runIfDue(client).catch((err) => console.error('Backup: automatic backup failed, retrying within the hour:', err))
    client.once(Events.ClientReady, () => {
        setTimeout(run, 60_000) // let the startup work settle first
        setInterval(run, HOUR)
    })
}

module.exports.backupInfo = backupInfo
module.exports.sendToDiscord = sendToDiscord
