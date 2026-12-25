const { EmbedBuilder, PermissionFlagsBits } = require('discord.js')
const mongoose = require('mongoose')
const { color } = require('../../config')
const backup = require('../../lib/backup')
const xpStore = require('../../lib/xpStore')
const { backupInfo } = require('../../features/backup')

// !backup                         lists the backups
// !backup now                     makes one
// !backup restore <n | name>      shows what a restore would do
// !backup restore <name> confirm  restores it (after saving the current data in a pre-restore backup)

const KIND = { auto: 'automatic', manual: 'manual', 'pre-restore': 'before a restore', upload: 'uploaded' }
const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`)
const when = (iso) => `<t:${Math.floor(new Date(iso) / 1000)}:f>`

function database() {
    if (mongoose.connection.readyState !== 1) throw Object.assign(new Error('The database is not connected.'), { status: 503 })
    return mongoose.connection.db
}

async function list(message) {
    const backups = await backup.listBackups()
    const embed = new EmbedBuilder().setColor(color).setTitle('Database backups')
    if (!backups.length) embed.setDescription('No backups yet. Make one with `backup now`.')
    else {
        embed.setDescription(
            backups
                .slice(0, 15)
                .map((b, i) =>
                    b.error
                        ? `**${i + 1}.** \`${b.name}\` ⚠️ ${b.error}`
                        : `**${i + 1}.** ${when(b.createdAt)} · ${KIND[b.kind]} · ${b.documents} docs · ${size(b.size)}\n\`${b.name}\``,
                )
                .join('\n')
                .slice(0, 4000),
        )
        if (backups.length > 15) embed.setFooter({ text: `+${backups.length - 15} older (see the web panel)` })
    }
    if (!backup.isPersistent()) embed.addFields({ name: '⚠️ Warning', value: 'The backup folder is not on a Docker volume: backups are lost when the container is recreated.' })
    return message.reply({ embeds: [embed] })
}

async function create(message) {
    const progress = await message.reply('Making a backup...')
    const meta = await backup.createBackup(database(), { kind: 'manual', by: message.author.tag, info: backupInfo() })
    return progress.edit(`✅ Backup \`${meta.name}\` made: ${meta.documents} documents in ${meta.collections.length} collections (${size(meta.size)}).`)
}

async function restore(message, args) {
    const [target, confirm] = args
    if (!target) return message.reply('Which backup? Use `backup restore <number | name>` (numbers as in the `backup` list).')
    let name = target
    if (/^\d+$/.test(target)) {
        name = (await backup.listBackups())[Number(target) - 1]?.name
        if (!name) return message.reply(`There is no backup number ${target}.`)
    }
    const meta = await backup.getBackup(backup.checkName(name))
    const prefix = message.content.split(/\s+/)[0]

    if (confirm?.toLowerCase() !== 'confirm' || target !== name) {
        return message.reply(
            [
                `**Restore \`${meta.name}\`** (${when(meta.createdAt)}, ${KIND[meta.kind]})`,
                `These collections will be **replaced** with the data in the backup:`,
                meta.collections.map((c) => `• \`${c.name}\`: ${c.count} documents`).join('\n'),
                `Anything changed since then (XP, ranks, surveys...) is lost. The current data is saved first in a "before a restore" backup, so this can be undone.`,
                `Type \`${prefix} restore ${meta.name} confirm\` to go ahead. Afterwards, restart the bot.`,
            ].join('\n').slice(0, 2000),
        )
    }

    const progress = await message.reply('Restoring... (saving the current data first)')
    const result = await xpStore.whileRestoring(() => backup.restoreBackup(database(), meta.name, { by: message.author.tag, info: backupInfo() }))
    return progress.edit(
        [
            `✅ Restored \`${meta.name}\`: ${Object.entries(result.collections).map(([c, n]) => `${c} (${n})`).join(', ')}.`,
            `The data from before is in \`${result.safetyBackup}\` (restore it the same way to undo).`,
            'Restart the bot (web panel → Restart) so nothing keeps old data in memory.',
        ].join('\n').slice(0, 2000),
    )
}

module.exports = {
    description: 'Database backups: list, make one now or restore one',
    usage: '[now | restore <number | name> [confirm]]',
    aliases: ['backups'],
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const action = args[0]?.toLowerCase()
        try {
            if (!action || action === 'list') return await list(message)
            if (['now', 'create', 'new'].includes(action)) return await create(message)
            if (action === 'restore') return await restore(message, args.slice(1))
            return message.reply('Use `backup`, `backup now` or `backup restore <number | name>`.')
        } catch (err) {
            if (!err.status) throw err
            return message.reply(err.message)
        }
    },
}
