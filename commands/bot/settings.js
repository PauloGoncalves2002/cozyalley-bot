const { AttachmentBuilder, PermissionFlagsBits } = require('discord.js')
const { replyTemp, logError } = require('../../lib/utils')
const { trySendDm } = require('../../lib/memberDms')
const { exportSettings, toText, fileName } = require('../../lib/settingsFile')
const log = require('../../lib/logRoutes')

// Exports the bot's settings to a JSON file (lib/settingsFile.js), without secrets. The file never
// goes to the channel: a private reply for /settings, a DM for !settings. Importing is only in the
// web panel, which shows what would change before changing it.

const HINT = 'To import it: web panel → Configurações → Importar.'

module.exports = {
    description: "Sends you the bot's settings in a JSON file",
    aliases: ['exportsettings'],
    slash: { ephemeral: true, options: [] },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message }) => {
        const file = new AttachmentBuilder(Buffer.from(toText(exportSettings())), { name: fileName() })
        const payload = { content: `⚙️ The bot's settings, without secrets. ${HINT}`, files: [file] }
        if (message.isInteraction) await message.reply(payload)
        else {
            const { sent } = await trySendDm(message.author, payload, { guild: message.guild, kind: 'settings', logText: `${payload.content} (${file.name})` })
            if (!sent) return replyTemp(message, "❌ I can't DM you. Open your DMs, use the slash command or export it in the web panel.")
            await message.react('✅').catch(logError("settings: couldn't react", { ignoreGone: true }))
        }
        log('webSettings', `Settings: ${message.author.tag} exported the settings`)
    },
}
