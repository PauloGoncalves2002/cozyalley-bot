// What `!help <command>` adds to a command's description, by command id (see lib/commandSettings.js):
// `details` explains it and `examples` are the words after the command's name ('' = on its own).
// No numbers that can be changed in the web panel, and no other command's name, since commands
// can be renamed there.

module.exports = {
    // General
    help: { details: 'On its own it lists the commands you can use. With a command (its name or an alias), it explains that one.', examples: ['', 'rank'] },
    ping: { details: 'Use it to see if the bot is slow or if it is just your connection.' },
    version: { details: 'Also says if there is a newer version than the one running.' },
    report: { details: 'The mods get your report with the reason you write.', examples: ['@Ana spam in the music chat'] },
    suggest: { details: 'Your idea is posted for the server to see.', examples: ['a movie night every Friday'] },

    // Profile and XP
    about: { details: "Shows age, location, description, Linktree, when they joined and who invited them. On its own it shows yours; you can write a mention or just the name.", examples: ['', '@Ana', 'ana'] },
    editprofile: {
        details: 'On its own it shows your current values.\nFields: `gender`, `location`, `birthday`, `description`, `language`, `linktree`. Write `-` as the value to remove one. Once your birthday is set, only a mod can change it.',
        examples: ['location Lisbon', 'birthday 30-12-2000', 'linktree cozyalley', 'description -'],
    },
    xp: { details: 'Splits the total by where it came from (chat, calls, daily, games, awards, warns, invites) and shows the messages in each chat and the time in calls. Admins also see the latest awards and warns, the invites and the secondary accounts.', examples: ['', '@Ana'] },
    rank: { details: 'Shows what you still need for the next rank, what you need to keep the one you have, and your rank streak. Ranks are updated once a day.', examples: ['', '@Ana'] },
    top: { details: 'Shows the 10 members with the most XP, and your place if you are not one of them. `chat` and `call` count only that XP.', examples: ['', 'chat', 'call'] },
    daily: { details: 'Gives you free XP once a day. It is worth more on your birthday, and for Plus members and Nitro Boosters, and taking it on days in a row adds a small bonus. If you already got it, it says how long to wait.' },
    recap: { details: 'Your year in the server. Write a year to see an older one. `dm on` or `dm off` chooses if you get it by DM on 1 January. Only mods can see the recap of someone else.', examples: ['', '2025', 'dm off'] },
    plex: { details: '`esconder` hides your Plex part of the recap and `mostrar` shows it again.', examples: ['', 'esconder', 'mostrar'] },

    // Games
    '8ball': { details: 'The same question from the same person always gets the same answer.', examples: ['will it rain tomorrow?'] },
    bet: { details: 'A mini poker. Everyone who joins puts in the same XP and gets 2 secret cards; 3 cards are on the table. Stay (paying the same again) or fold (losing what you put in). Then 2 more cards come out and the best hand of 5 takes the pot. After that, whoever wants can play again for double. Mention people to call them; anyone can join.', examples: ['', '@Ana @Rui'] },
    whosaid: { details: 'Shows an old message and four names. The first to pick who wrote it wins XP. One guess each.' },
    wyr: { details: 'Everyone votes with the buttons, and the result shows when the time is up.' },

    // Music
    play: { details: 'Join a voice channel first. If something is already playing, the song goes to the queue.', examples: ['never gonna give you up', 'https://youtu.be/dQw4w9WgXcQ'] },
    queue: { details: 'The songs that are playing and waiting.' },
    jump: { details: 'The position is the number of the song in the queue.', examples: ['3'] },
    seek: { details: 'The time counts from the start of the song.', examples: ['90'] },
    volume: { examples: ['50'] },
    repeat: { details: '`0` turns it off, `1` repeats the song and `2` repeats the queue. On its own it goes to the next mode.', examples: ['1', ''] },
    effect: { details: 'Effects: `3d`, `bassboost`, `echo`, `karaoke`, `nightcore`, `vaporwave`. Use the same effect again to turn it off, or `off` to turn them all off.', examples: ['nightcore', 'off'] },

    // Calls
    name: { details: 'Only works while you are in a call created by the bot.', examples: ['Movie night'] },
    limit: { details: 'Only works while you are in a call created by the bot. `auto` sets the limit to the people in it now and `remove` takes the limit off.', examples: ['5', 'auto', 'remove'] },

    // Moderation
    ban: { examples: ['@Ana advertising'] },
    kick: { examples: ['@Ana advertising'] },
    clean: { examples: ['10'] },

    // Manage XP and members
    award: { details: 'The award is announced in the server, with the reason.', examples: ['@Ana 500 helped with the event'] },
    warn: { details: 'Takes the XP from the member and records the reason.', examples: ['@Ana 200 spam'] },
    rankupdate: { details: 'Works like the daily update: ranks go up at once and drop one at a time. With `check` nothing is changed.', examples: ['@Ana check', 'all check', '@Ana'] },
    alt: { details: 'The XP of the secondary account counts for the main one. On its own it lists the secondary accounts; `remove` unlinks one.', examples: ['', '@AnaAlt @Ana', '@AnaAlt remove'] },
    invitedby: { details: 'With one member it shows who invited them. With two, the second becomes the inviter, who gets the invite XP. `remove` clears it.', examples: ['@Ana', '@Ana @Rui', '@Ana remove'] },

    // Bot
    say: { examples: ['Hello everyone!'] },
    dm: { details: 'The member gets it from the bot, and the DM log records who sent it.', examples: ['@Ana Hi! Can you check your ticket?'] },
    status: { details: 'On its own it shows the current one. `reset` goes back to the default.', examples: ['online watching cozyalley.net', 'dnd', 'reset'] },
    settings: { details: 'You get the file by DM, or in a private reply with the slash command. Secrets like the Tautulli API key are left out. To import a file, use the web panel, which shows what changes first.' },
    backup: { details: 'On its own it lists the backups. `now` makes one. `restore` only shows what it would do, until you add `confirm`.', examples: ['', 'now', 'restore 1'] },
}
