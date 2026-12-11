// All server-specific IDs and settings live here, so they can be changed in one place.

// BOT_MODE=main (default) is the real bot. BOT_MODE=dev is a test bot that can live in the
// same server without bothering anyone: different prefix, only answers administrators and
// leaves out every feature that posts to channels, creates channels or changes roles.
const mode = process.env.BOT_MODE === 'dev' ? 'dev' : 'main'
const isDev = mode === 'dev'

/** Reads a true/false environment variable, falling back to `fallback` when unset. */
function flag(name, fallback) {
    const value = process.env[name]?.trim().toLowerCase()
    if (value === undefined || value === '') return fallback
    return ['1', 'true', 'yes', 'on'].includes(value)
}

module.exports = {
    mode,
    isDev,
    prefix: process.env.PREFIX?.trim() || (isDev ? '?' : '!'),
    // In dev, only members with Administrator can use commands (ADMINS_ONLY=false to allow everyone).
    adminsOnly: flag('ADMINS_ONLY', isDev),
    // Every command also as a slash command (/play, /about...). SLASH_COMMANDS=false to turn off.
    slashCommands: flag('SLASH_COMMANDS', true),

    // Feature folders/files in ./features that can be switched off. Each can be
    // overridden with an environment variable, e.g. DYNAMIC_CALLS=false.
    features: {
        'dynamic-calls': flag('DYNAMIC_CALLS', !isDev), // creates/deletes calls, chats and roles
        survey: flag('SURVEY', !isDev), // welcome survey channels for new members
        'server-log': flag('SERVER_LOG', !isDev), // join/leave news and message/call/invite logs
        xp: flag('XP', !isDev), // chat and call XP
        'activity-log': flag('ACTIVITY_LOG', true), // writes members, messages, voice etc. to the console logs
        backup: flag('BACKUPS', !isDev), // daily database backup (see lib/backup.js)
        'dm-log': flag('DM_LOG', !isDev), // copies the DMs members send to the bot to the DM log channel
    },
    color: 0xffb3eb,

    // Each kind of log, on its own: console lines, posts in the Discord log channels, errors and
    // the text archives. All on by default; switched in the web panel (Configurações → Logs),
    // without a restart. A feature that is off logs nothing, whatever these say.
    logging: {
        // Console (and the web panel's logs)
        consoleMembers: true, // joins, leaves, nicknames, roles, timeouts, bans
        consoleMessages: true, // messages sent, edited and deleted
        consoleVoice: true, // joins/leaves/moves, mute, stream, camera
        consoleServer: true, // channels, threads, roles and invites created/deleted
        consoleDms: true, // DMs members send to the bot
        consoleRateLimits: true, // Discord rate limit waits
        // Discord log channels
        channelJoinsLeaves: true, // joinsAndLeavesLog
        channelMessages: true, // messagesLog
        channelCalls: true, // callLog
        channelInvites: true, // inviteLog
        channelBot: true, // botLog: moderation, rank changes, daily rank summary, DMs sent
        // Errors
        errorsChannel: true, // every console error posted to the errors channel
        // Archives (text copies in the mods-only channels)
        archiveSurveys: true, // 📁│survey-backups (the survey channel is deleted either way)
        archiveCalls: true, // 📁│call-backups (the call chat is deleted either way)
        archiveDms: true, // 📬│dm-log
    },

    // Automatic database backups (features/backup.js). Also editable in the web panel.
    backup: {
        intervalHours: Number(process.env.BACKUP_INTERVAL_HOURS) || 168, // every 7 days
        keep: Number(process.env.BACKUP_KEEP) || 8, // automatic backups kept (older ones are deleted)
    },

    // Welcome survey (features/survey.js). Also editable in the web panel.
    survey: {
        // Members who haven't finished the survey this many days after joining are kicked. 0 = never.
        kickAfterDays: process.env.SURVEY_KICK_DAYS ? Number(process.env.SURVEY_KICK_DAYS) : 7,
    },

    // Yearly recap (lib/recap.js, features/recap.js, the Recap page in the web panel). Also
    // editable in the web panel. Times are server time (Europe/Lisbon).
    recap: {
        enabled: true, // members see their recaps in the panel and with /recap
        openDay: 31, // the year's recap opens on this day of December...
        openHour: 20, // ...at this hour (until then only mods can see it)
        dm: true, // a DM with the recap on 1 January
        dmHour: 12, // from this hour on 1 January (late ones go out until the 7th)
        dmMinRank: 3, // only to this rank and up (3 = Silver), unless the member turns it on with /recap dm:on
        minMessages: 50, // a DM only for a year with at least this many messages...
        minCallHours: 2, // ...or this many hours in calls
    },

    channels: {
        botLog: '782340550141280315',
        goodNews: '782340549268209676',
        badNews: '782340549268209677',
        joinsAndLeavesLog: '795687642645790740',
        messagesLog: '782340550141280312',
        callLog: '782340550141280313',
        inviteLog: '782340550141280314',
        errors: '782340550342344705',
        createCall: '805808994551726131',
        // Where finished welcome surveys are saved as text files. Unset: a mods-only
        // "📁│survey-backups" channel is found or created by name.
        surveyBackup: process.env.SURVEY_BACKUP_CHANNEL?.trim() || null,
        // Where the chats of deleted dynamic calls are saved as text files. Unset: a mods-only
        // "📁│call-backups" channel is found or created by name.
        callBackup: process.env.CALL_BACKUP_CHANNEL?.trim() || null,
        // Where the DMs the bot sends and receives are copied. Unset: a mods-only
        // "📬│dm-log" channel is found or created by name.
        dmLog: process.env.DM_LOG_CHANNEL?.trim() || null,
        reportsName: '⛔│reports-and-suggests',
    },

    categories: {
        createCall: '805808801386725387',
        calls: '782340549733515316',
        thematicChats: '782340549495619617',
        survey: '782340551483588611',
    },

    roles: {
        everyone: '782340543350308894',
        mod: '782340543526862915',
        plus: '792500074919624734', // CozyAlley Plus: x2 XP and x5 !daily, like Nitro Boosters (null: only boosters)
        // Rank roles, index 0 = rank 1 (copper) ... index 6 = rank 7 (diamond)
        ranks: [
            '791285917952245760', // copper
            '782340543526862909', // bronze
            '782340543526862910', // silver
            '782340543526862911', // gold
            '782340543526862912', // emerald
            '782340543526862913', // ruby
            '782340543526862914', // diamond
        ],
    },

    // What each rank needs, index 0 = rank 1 (copper). Copper is given for finishing the welcome
    // survey. `recent` is XP gained (from every source) in the last `days` days.
    rankRequirements: [
        { name: 'Copper' },
        { name: 'Bronze', total: 1_000, recent: { xp: 1_000, days: 365 } },
        { name: 'Silver', total: 5_000, call: 1_000, chat: 1_000, recent: { xp: 1_000, days: 30 } },
        { name: 'Gold', total: 25_000, call: 5_000, chat: 5_000, recent: { xp: 1_000, days: 7 } },
        { name: 'Emerald', total: 50_000, call: 10_000, chat: 10_000, recent: { xp: 1_000, days: 2 } },
        { name: 'Ruby', total: 100_000, call: 20_000, chat: 20_000, recent: { xp: 2_000, days: 2 } },
        { name: 'Diamond', total: 200_000, call: 50_000, chat: 50_000, recent: { xp: 1_500, days: 1 } },
    ],

    // XP per message by channel. `key` is the field prefix in the userXp model
    // (e.g. 'mainChat' -> mainChatXp / mainChatN / mainChatLast).
    xpChannels: {
        '782340549495619614': { key: 'mainChat', xp: 10 },
        '782340549495619615': { key: 'botChat', xp: 5 },
        '782340549495619616': { key: 'findAGroup', xp: 50 },
        '782340549495619622': { key: 'funny' },
        '782340549495619620': { key: 'music' },
        '782340549495619619': { key: 'games' },
        '782340549495619621': { key: 'tech' },
        '782340549495619618': { key: 'anime' },
        '782347436441600036': { key: 'movies' },
        '782347990940647465': { key: 'sports' },
        '782340549733515314': { key: 'politics' },
        '808363098368639076': { key: 'promotion' },
        '832527123285671966': { key: 'money' },
        '832527893334720552': { key: 'cars' },
        '845204563338592267': { key: 'interesting' },
    },
    thematicXp: 20,
    callChatXp: 2,
    otherChatXp: 1,
}
