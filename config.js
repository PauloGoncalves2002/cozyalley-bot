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

    // The bot's status in Discord (features/bot-status.js). Also editable in the web panel
    // (Configurações → Geral) and with !status, without a restart. `status`: online, idle, dnd or
    // invisible. `activity`: playing, watching, listening, competing, custom (only the text) or none.
    presence: isDev
        ? { status: 'idle', activity: 'playing', text: `DEV mode (${process.env.PREFIX?.trim() || '?'}help)` }
        : { status: 'online', activity: 'watching', text: 'cozyalley.net' },

    // Where each kind of log goes: `console` (the console and the web panel's Logs page) and
    // `channels`, any number of Discord channels (an ID, or "auto:<name>" for a mods-only channel
    // the bot finds or creates by name). Edited in the web panel (Configurações → Logs e
    // arquivos), without a restart. A feature that is off logs nothing, whatever these say.
    // Archives (text copies) have no console line; errors always go to the console.
    logging: (() => {
        const ch = isDev
            ? {} // the dev bot posts nothing in the real server's log channels
            : {
                  bot: '782340550141280315',
                  joins: '795687642645790740',
                  messages: '782340550141280312',
                  calls: '782340550141280313',
                  invites: '782340550141280314',
                  errors: '782340550342344705',
              }
        const to = (...keys) => keys.map((k) => ch[k]).filter(Boolean)
        const route = (consoleOn, channels = []) => ({ console: consoleOn, channels })
        const archive = (env, auto) => route(false, [process.env[env]?.trim() || auto])
        return {
            // Members
            memberJoin: route(true, to('joins')),
            memberLeave: route(true, to('joins')),
            memberNick: route(true),
            memberRoles: route(true),
            memberTimeout: route(true),
            memberBan: route(true),
            inviteUsed: route(true),
            // Messages
            messageSent: route(true, to('messages')),
            messageEdit: route(true),
            messageDelete: route(true),
            // Calls
            voiceMove: route(true, to('calls')),
            voiceState: route(true),
            dynamicCalls: route(true),
            music: route(true),
            // Server
            serverChannels: route(true),
            serverRoles: route(true),
            serverInvites: route(true, to('invites')),
            // Moderation and commands
            moderation: route(true, to('bot')),
            modXp: route(true, to('bot')),
            modEdits: route(true),
            commands: route(true),
            commandDenied: route(true),
            // XP and ranks
            xpGain: route(true),
            rankChange: route(true, to('bot')),
            rankSummary: route(true, to('bot')),
            // Welcome survey
            survey: route(true),
            surveyKick: route(true),
            // DMs
            dmSent: route(true),
            dmFailed: route(true),
            dmReceived: route(true),
            // Web panel
            webLogin: route(true),
            webSettings: route(true),
            webDb: route(true),
            backups: route(true),
            // System
            system: route(true),
            version: route(true),
            rateLimits: route(true),
            warnings: route(true),
            errors: route(true, [process.env.ERROR_CHANNEL?.trim(), ...to('errors')].filter(Boolean)),
            // Archives: text copies in mods-only channels
            archiveSurveys: archive('SURVEY_BACKUP_CHANNEL', 'auto:survey-backups'),
            archiveCalls: archive('CALL_BACKUP_CHANNEL', 'auto:call-backups'),
            archiveDms: archive('DM_LOG_CHANNEL', 'auto:dm-log'),
        }
    })(),

    // Automatic database backups (features/backup.js). Also editable in the web panel.
    backup: {
        intervalHours: Number(process.env.BACKUP_INTERVAL_HOURS) || 168, // every 7 days
        keep: Number(process.env.BACKUP_KEEP) || 8, // automatic backups kept (older ones are deleted)
    },

    // Welcome survey (features/survey.js). Also editable in the web panel.
    survey: {
        // Members who haven't finished the survey this many days after joining are kicked. 0 = never.
        kickAfterDays: process.env.SURVEY_KICK_DAYS ? Number(process.env.SURVEY_KICK_DAYS) : 7,
        channelName: '📝│welcome-survey', // name of each member's survey channel
        modsCanSee: true, // the mod role can see the survey channels
        jokes: true, // a joke reply when someone literally writes "anything to finish"
        // The questions, in this order, after the language. Each can be turned off (`enabled`) or
        // made required (`skippable: false`). `hint` and `example` can be empty. The answers they
        // save are fixed: gender (M/F), location, birthday (birthday XP) and description (!about).
        questions: {
            gender: {
                enabled: true,
                skippable: true,
                pt: { title: 'Qual é o teu género?', hint: 'Escreve "M" para masculino\nEscreve "F" para feminino', example: '' },
                en: { title: "What's your gender?", hint: 'Type "M" for male\nType "F" for female', example: '' },
            },
            location: {
                enabled: true,
                skippable: true,
                pt: { title: 'De onde és?', hint: 'Escreve <País, Cidade> ou <País>', example: 'Ex: "Portugal, Lisboa"' },
                en: { title: 'Where are you from?', hint: 'Type <Country, City> or <Country>', example: 'Ex: "England, London"' },
            },
            birthday: {
                enabled: true,
                skippable: true,
                pt: { title: 'Quando nasceste?', hint: 'Escreve <mm-dd-aaaa> ou <mm/dd/aaaa>', example: 'Ex: "12-30-2000"' },
                en: { title: "What's your birthday?", hint: 'Type <mm-dd-yyyy> or <mm/dd/yyyy>', example: 'Ex: "12-30-2000"' },
            },
            description: {
                enabled: true,
                skippable: true,
                pt: { title: 'Faz um breve resumo em que te descrevas, tenta mostrar o que tens de diferente dos outros', hint: '', example: '' },
                en: { title: 'Write a small text talking about yourself, try to show what makes you different from the others', hint: '', example: '' },
            },
        },
        // The other texts. The question number, e.g. "(2/5)", is added by the bot. In doneTitle,
        // {o} becomes "a" or "o" by the member's gender (Portuguese).
        texts: {
            pt: {
                language: "Escreve 'PT' para definir o teu idioma principal para Português",
                skipHint: 'Escreve "S" para saltar a pergunta',
                doneTitle: 'Pronto, está tudo! Bem vind{o} ao CozyAlley!',
                doneHint: 'Escreve qualquer coisa para acabar',
            },
            en: {
                language: "Type 'EN' to set your main language to English",
                skipHint: 'Type "S" to skip the question',
                doneTitle: "Alright, that's everything! Welcome to CozyAlley!",
                doneHint: 'Write anything to finish',
            },
        },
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

    // The Plex part of the yearly recap (lib/plexRecap.js), from Tautulli's play history. Also
    // editable in the web panel (Configurações → Recap). The recap works with only Discord, only
    // Plex or both: each person sees the parts they used that year.
    plex: {
        enabled: true, // off: no Plex part anywhere
        url: process.env.TAUTULLI_URL?.trim() || '', // e.g. http://192.168.1.64:8181
        apiKey: process.env.TAUTULLI_API_KEY?.trim() || '', // Tautulli → Settings → Web Interface → API key
        plexLogin: true, // "Entrar com Plex" on the recap page (people who only use Plex)
        libraries: [], // IDs of the libraries that count; empty = all
        minHours: 1, // less than this watched in the year: no Plex part
        serverPage: true, // the page "O ano da CozyAlley no Plex"
    },

    // !daily (commands/misc/daily.js, lib/xpRules.js). Editable in the web panel (Configurações →
    // Jogos), without a restart. Changing the XP values recalculates every past !daily too.
    // Rank streak: each day without dropping a rank adds XP in chats and calls, until a drop starts
    // it again (a promotion keeps it). Editable in the web panel (Configurações → XP); changing it
    // recalculates the past XP too.
    rankStreak: {
        enabled: true,
        perDay: 0.003, // +0.3% XP per day
        max: 1.3, // the multiplier stops at x1.3 (after 100 days)
        fromRank: 3, // from Silver up: Copper and Bronze don't get it
    },

    // DM to a member who, at their current pace, will drop a rank in the next few days
    // (lib/rankWarning.js, sent by the daily rank update). Editable in the web panel
    // (Configurações → XP).
    rankWarning: {
        enabled: true,
        fromRank: 2, // from Bronze up (Copper can't drop)
        daysAhead: 1, // looks this many daily updates ahead
        paceDays: 7, // their pace is the average XP a day over this many days
        cooldownDays: 7, // at most one warning every this many days
    },

    // Settings per command, by its name (e.g. play, 8ball): `enabled` (false = off), `modsOnly`,
    // `cooldownSeconds` (per member, 0 = none) and `channels` (only works in these channel IDs;
    // empty = everywhere). Mods skip the channels and the wait. Commands not listed use those
    // defaults. Edited in the web panel (Configurações → Comandos), without a restart.
    commands: {},

    daily: {
        xp: 100, // XP per !daily
        birthdayMultiplier: 5, // x on the member's birthday
        supporterMultiplier: 5, // x for CozyAlley Plus and Nitro Boosters (both with birthday: x25)
        perDay: false, // true: once per calendar day (from resetHour in timeZone) instead of every cooldownHours
        timeZone: 'Europe/Lisbon',
        resetHour: 0, // with perDay: the hour the new day starts (0 = midnight)
        cooldownHours: 24, // without perDay: time between two !daily of the same member
    },

    // Fun commands (commands/fun). All editable in the web panel (Configurações → Jogos), without
    // a restart. They are switched on/off with the other commands, in `commands`. Cooldowns are for
    // the whole server: after a game, nobody can start the same game until it ends.
    eightBall: {
        complicatedChance: 5, // % of answers that are "Complicado" instead of Sim/Não
        cooldownSeconds: 10,
    },
    bet: {
        amount: 0, // XP each player bets. 0 = the value of a !daily
        joinSeconds: 30, // time to join a bet (and to press "Dobrar")
        maxPlayers: 10,
        maxDoubles: 3, // how many times in a row the players can double the bet
        cooldownSeconds: 120,
    },
    whoSaid: {
        minLength: 80, // only messages with at least this many characters (no short ones)
        reward: 50, // XP for the first right guess
        seconds: 30, // time to guess
        minAgeDays: 7, // only messages older than this
        cooldownSeconds: 120,
        authorCanPlay: false, // whether the one who wrote the message can guess too
        hideRemoved: true, // leave out "message removed from a suspended account" and deleted accounts
    },
    wyr: {
        seconds: 60, // time to vote
        cooldownSeconds: 60,
        questions: [
            { a: 'Nunca mais jogar', b: 'Nunca mais entrar numa chamada' },
            { a: 'Ter sempre lag', b: 'Ter sempre o micro com eco' },
            { a: 'Só poder falar por mensagens', b: 'Só poder falar por voz' },
            { a: 'Ver só anime para sempre', b: 'Ver só séries para sempre' },
            { a: 'Ser o melhor jogador do servidor', b: 'Ser o membro mais simpático do servidor' },
            { a: 'Viver sem internet um mês', b: 'Viver sem telemóvel um mês' },
            { a: 'Jogar só jogos single-player', b: 'Jogar só jogos multiplayer' },
            { a: 'Ter um gato que fala', b: 'Ter um cão que voa' },
            { a: 'Comer pizza todos os dias', b: 'Nunca mais comer pizza' },
            { a: 'Saber todas as línguas', b: 'Saber tocar todos os instrumentos' },
            { a: 'Viajar para o passado', b: 'Viajar para o futuro' },
            { a: 'Ser invisível', b: 'Conseguir voar' },
            { a: 'Ter sempre frio', b: 'Ter sempre calor' },
            { a: 'Acordar às 5h todos os dias', b: 'Só dormir depois das 4h' },
            { a: 'Jogar com o rato ao contrário', b: 'Jogar com o teclado ao contrário' },
            { a: 'Ter 1 000 000 € agora', b: 'Ter 5 000 € por mês para sempre' },
            { a: 'Só ouvir uma música para sempre', b: 'Nunca mais ouvir música' },
            { a: 'Ser o personagem principal de um anime', b: 'Ser o vilão de um jogo' },
            { a: 'Viver numa cidade grande', b: 'Viver no campo' },
            { a: 'Perder sempre no último segundo', b: 'Nunca chegar à final' },
            { a: 'Ter um PC topo de gama', b: 'Ter todas as consolas' },
            { a: 'Saber quando vais morrer', b: 'Saber como vais morrer' },
            { a: 'Ser famoso', b: 'Ser rico sem ninguém saber' },
            { a: 'Ler a mente das pessoas', b: 'Ver o futuro' },
            { a: 'Ter sempre o volume no máximo', b: 'Ter sempre o volume no mínimo' },
            { a: 'Viver no mundo de Minecraft', b: 'Viver no mundo de Pokémon' },
            { a: 'Não ter Discord', b: 'Não ter YouTube' },
            { a: 'Ir à praia', b: 'Ir à neve' },
            { a: 'Falar com animais', b: 'Falar com máquinas' },
            { a: 'Ganhar sempre ao pedra-papel-tesoura', b: 'Ganhar sempre ao cara ou coroa' },
        ],
    },

    // Channels the bot uses (log channels are set per kind of log in `logging`)
    channels: {
        goodNews: '782340549268209676',
        badNews: '782340549268209677',
        createCall: '805808994551726131',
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
