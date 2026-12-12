const { Events, PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const { snapshot, findUsedInvite } = require('../../lib/invites')
const log = require('../../lib/logRoutes')

// Remembers who invited each new member (users.invitedById), which gives the inviter
// AffiliateXp once the new member finishes the welcome survey (see lib/xp.js).
// Needs the "Manage Server" permission to see the server's invites.

const cache = new Map() // guild ID -> snapshot of its invites

async function fetchInvites(guild) {
    if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) {
        console.error(`Invites: no "Manage Server" permission in ${guild.name}, so who invited new members can't be tracked`)
        return null
    }
    return snapshot([...(await guild.invites.fetch({ cache: false })).values()])
}

async function refresh(guild) {
    try {
        const invites = await fetchInvites(guild)
        if (invites) cache.set(guild.id, invites)
        return invites
    } catch (err) {
        console.error(`Invites: couldn't read the invites of ${guild.name}: ${err.message}`)
        return null
    }
}

/** Saves the inviter, unless the member already had one (a returning member keeps the first). */
async function saveInviter(member, inviterId) {
    const discordId = member.id
    // One step, so the survey creating the member's document at the same moment can't make the
    // inviter get lost. `null` also matches a missing field; 'error' was written by an old version.
    // If the document exists with an inviter, the upsert tries to add a second one and the unique
    // index refuses it (E11000): they keep the one they had.
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            await User.updateOne({ discordId, invitedById: { $in: [null, '', 'error'] } }, { $set: { invitedById: inviterId } }, { upsert: true })
            return true
        } catch (err) {
            if (err?.code !== 11000) throw err
            const has = await User.findOne({ discordId }, { invitedById: 1 }).lean()
            if (/^\d{17,20}$/.test(has?.invitedById ?? '')) return false // already had an inviter
        }
    }
    return false
}

async function onJoin(member) {
    if (member.user.bot) return
    const before = cache.get(member.guild.id)
    const after = await refresh(member.guild)
    if (!before || !after) return

    const used = findUsedInvite(before, after)
    if (!used) return log('inviteUsed', `Invites: couldn't tell which invite ${member.user.tag} used`)
    if (!used.inviterId) return log('inviteUsed', `Invites: ${member.user.tag} joined with invite ${used.code} (no inviter)`)
    if (used.inviterId === member.id) return

    const saved = await saveInviter(member, used.inviterId)
    const inviter = member.guild.members.cache.get(used.inviterId)?.user.tag ?? used.inviterId
    log('inviteUsed', `Invites: ${member.user.tag} joined with invite ${used.code} from ${inviter}${saved ? '' : ' (kept the inviter they already had)'}`)
}

module.exports = (client) => {
    client.once(Events.ClientReady, () => {
        for (const guild of client.guilds.cache.values()) refresh(guild)
    })
    client.on(Events.GuildCreate, (guild) => refresh(guild))

    client.on(Events.InviteCreate, (invite) => {
        if (!invite.guild) return
        const invites = cache.get(invite.guild.id)
        if (invites) invites.set(invite.code, { uses: invite.uses ?? 0, inviterId: invite.inviter?.id ?? null })
    })
    client.on(Events.InviteDelete, (invite) => {
        // Invites that reach their maximum uses are deleted, sometimes before the join arrives:
        // keep them a few seconds longer so the join can still be matched to them
        setTimeout(() => cache.get(invite.guild?.id)?.delete(invite.code), 10_000).unref()
    })

    client.on(Events.GuildMemberAdd, (member) => onJoin(member).catch((err) => console.error(`invites: ${member.user.tag}:`, err)))
}
