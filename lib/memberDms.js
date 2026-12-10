const User = require('../models/user-schema')
const config = require('../config')
const rules = require('./xpRules')
const { isSupporter } = require('./xp')
const { logDm } = require('./dmLog')

// Direct messages to members about their XP bonuses:
// - welcome: when they finish the welcome survey (new member bonus during the first week)
// - birthday: once a year, on their birthday (server time), see features/xp/birthdays.js
// Members can have their DMs closed: that is logged and nothing else happens.
// Every DM is also copied to the DM log channel and noted in the bot log (lib/dmLog.js).

// Discord errors that mean the DM can't be delivered to this user (nothing to retry)
const UNDELIVERABLE = {
    50007: 'closed', // "Cannot send messages to this user": closed DMs, blocked the bot...
    // "...due to having no mutual guilds": despite the name, Discord also answers this to members of
    // the server who turned off "Allow DMs from other members in this server" (Privacy Settings)
    50278: 'server-dms-off',
}
const UNKNOWN_MEMBER = 10007
const BIRTHDAY_DM_FROM_HOUR = 9 // birthday DMs go out from 9:00 (server time), not at midnight

const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: rules.TIME_ZONE, year: 'numeric', hour: 'numeric', hourCycle: 'h23' })

/** The year and hour of `at` in the server's time zone. */
function serverTime(at) {
    const parts = Object.fromEntries(hourFormat.formatToParts(at).map((p) => [p.type, Number(p.value)]))
    return { year: parts.year, hour: parts.hour }
}

const lang = (userDb) => (userDb?.primaryLanguage === 'pt' ? 'pt' : 'en')
const unix = (date) => Math.floor(new Date(date).getTime() / 1000)

/** The welcome DM. Mentions the new member bonus only while it still applies (a member who left and came back may be past it). */
function welcomeMessage(userDb, now = new Date()) {
    const boostEnd = userDb?.firstJoin ? new Date(new Date(userDb.firstJoin).getTime() + rules.WEEK) : null
    const boosted = boostEnd && boostEnd > now
    const x = rules.NEW_MEMBER_BOOST
    const both = x * rules.SUPPORTER_BOOST
    if (lang(userDb) === 'pt') {
        const o = userDb?.gender === 'f' ? 'a' : 'o'
        return [
            `🎉 **Bem-vind${o} ao CozyAlley!** Obrigado por responderes ao questionário.`,
            boosted &&
                `\n🚀 Como membro nov${o}, tens **XP x${x} no chat e nas chamadas** durante a primeira semana (até <t:${unix(boostEnd)}:f>, <t:${unix(boostEnd)}:R>). ` +
                    `Com o CozyAlley Plus ou boost de Nitro no servidor, fica x${both}.`,
            `\nUsa \`${config.prefix}rank\` para veres o teu XP e \`${config.prefix}daily\` todos os dias para XP extra. Diverte-te! 💜`,
        ]
            .filter(Boolean)
            .join('\n')
    }
    return [
        '🎉 **Welcome to CozyAlley!** Thanks for answering the survey.',
        boosted &&
            `\n🚀 As a new member, you get **x${x} XP in chats and calls** during your first week (until <t:${unix(boostEnd)}:f>, <t:${unix(boostEnd)}:R>). ` +
                `With CozyAlley Plus or a Nitro boost on the server, it's x${both}.`,
        `\nUse \`${config.prefix}rank\` to see your XP and \`${config.prefix}daily\` every day for extra XP. Have fun! 💜`,
    ]
        .filter(Boolean)
        .join('\n')
}

/** The birthday DM, with the supporter values when `supporter`. */
function birthdayMessage(userDb, { supporter = false } = {}) {
    const xp = rules.BIRTHDAY_BOOST * (supporter ? rules.SUPPORTER_BOOST : 1)
    const daily = rules.BIRTHDAY_BOOST * (supporter ? rules.SUPPORTER_DAILY_BOOST : 1)
    const dailyXp = rules.dailyXp({ sup: supporter }) * rules.BIRTHDAY_BOOST
    const p = config.prefix
    if (lang(userDb) === 'pt') {
        return [
            '🎂 **Parabéns!** Toda a malta do CozyAlley te deseja um feliz aniversário! 🥳',
            `\n🎁 Hoje tens **XP x${xp} no chat e nas chamadas** e o **\`${p}daily\` vale x${daily}** (${dailyXp} XP), até à meia-noite (hora de Lisboa).` +
                (supporter
                    ? ` Já inclui o teu bónus de apoiante: obrigado pelo apoio! 💎`
                    : ` Com o CozyAlley Plus ou boost de Nitro no servidor, ficava XP x${rules.BIRTHDAY_BOOST * rules.SUPPORTER_BOOST} e \`${p}daily\` x${rules.BIRTHDAY_BOOST * rules.SUPPORTER_DAILY_BOOST}.`),
            `\nNão te esqueças do \`${p}daily\`! 💜`,
        ].join('\n')
    }
    return [
        '🎂 **Happy birthday!** Everyone at CozyAlley wishes you a great day! 🥳',
        `\n🎁 Today you get **x${xp} XP in chats and calls** and **\`${p}daily\` is worth x${daily}** (${dailyXp} XP), until midnight (Lisbon time).` +
            (supporter
                ? ' Your supporter bonus is already included: thanks for the support! 💎'
                : ` With CozyAlley Plus or a Nitro boost on the server, it would be x${rules.BIRTHDAY_BOOST * rules.SUPPORTER_BOOST} XP and \`${p}daily\` x${rules.BIRTHDAY_BOOST * rules.SUPPORTER_DAILY_BOOST}.`),
        `\nDon't forget your \`${p}daily\`! 💜`,
    ].join('\n')
}

/**
 * Sends a DM and logs it (with `guild`; `kind` names it in the logs, `by` is the mod who sent it).
 * Returns { sent: true }, or { sent: false, reason } when Discord won't deliver it to this user
 * (`reason`: 'closed' for closed DMs or a blocked bot, 'server-dms-off' when DMs from this server are
 * turned off in their privacy settings, or they share no server with the bot).
 * Other errors are thrown.
 */
async function trySendDm(user, content, { guild, kind, by } = {}) {
    try {
        await user.send(content)
    } catch (err) {
        const reason = UNDELIVERABLE[err?.code]
        if (!reason) throw err
        console.log(`DM: can't send to ${user.tag ?? user.id} (${reason}), ${kind ?? 'message'} not sent`)
        await logDm(guild, { user, direction: 'out', kind, by, status: reason, content })
        return { sent: false, reason }
    }
    await logDm(guild, { user, direction: 'out', kind, by, status: 'sent', content })
    return { sent: true }
}

/** Like trySendDm, but only says whether the DM was sent. */
async function sendDm(user, content, options) {
    return (await trySendDm(user, content, options)).sent
}

/** Welcome DM after the survey. Never throws: the survey goes on whatever happens. */
async function sendWelcomeDm(member, userDb, now = new Date()) {
    try {
        if (await sendDm(member.user, welcomeMessage(userDb, now), { guild: member.guild, kind: 'welcome' })) console.log(`DM: sent the welcome message to ${member.user.tag}`)
    } catch (err) {
        console.error(`DM: couldn't send the welcome message to ${member.user.tag}:`, err)
    }
}

/**
 * Sends the birthday DM to every member whose birthday is today (server time) and who hasn't got
 * it this year. `birthdayDmYear` is set before sending, in one operation that only succeeds once,
 * so two runs (or a restart) can't send it twice. When sending fails for a reason other than
 * closed DMs, it is cleared again so the next run tries again.
 */
async function sendBirthdayDms(guild, { now = new Date(), Users = User } = {}) {
    const { year, hour } = serverTime(now)
    if (hour < BIRTHDAY_DM_FROM_HOUR) return { sent: 0, closed: 0, failed: 0 }

    const candidates = await Users.find(
        { birthday: { $ne: null }, rank: { $gte: 1 }, birthdayDmYear: { $ne: year } },
        { discordId: 1, birthday: 1, primaryLanguage: 1 },
    ).lean()
    const count = { sent: 0, closed: 0, failed: 0 }
    for (const userDb of candidates) {
        if (!rules.isBirthday(now, userDb.birthday)) continue

        const member = await guild.members.fetch(userDb.discordId).catch((err) => {
            if (err?.code === UNKNOWN_MEMBER) return null // left the server
            throw err
        })
        if (!member || member.user.bot) continue

        const claimed = await Users.updateOne({ discordId: userDb.discordId, birthdayDmYear: { $ne: year } }, { $set: { birthdayDmYear: year } })
        if (!claimed.modifiedCount) continue // another run got it first

        try {
            if (await sendDm(member.user, birthdayMessage(userDb, { supporter: isSupporter(member) }), { guild, kind: 'birthday' })) {
                count.sent++
                console.log(`DM: sent the birthday message to ${member.user.tag}`)
            } else count.closed++
        } catch (err) {
            count.failed++
            console.error(`DM: couldn't send the birthday message to ${member.user.tag}, trying again later:`, err)
            await Users.updateOne({ discordId: userDb.discordId, birthdayDmYear: year }, { $unset: { birthdayDmYear: 1 } })
        }
    }
    return count
}

module.exports = { welcomeMessage, birthdayMessage, sendDm, trySendDm, sendWelcomeDm, sendBirthdayDms, serverTime, BIRTHDAY_DM_FROM_HOUR }
