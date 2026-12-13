const crypto = require('node:crypto')
const xpStore = require('./xpStore')
const { msToTime } = require('./utils')
const log = require('./logRoutes')

// Shared bits of the fun commands (commands/fun): cooldowns, a fair random number and saving the
// XP a game gives or takes as an XP event, so it survives a rebuild of the XP like any other.

/** Cooldowns by key (member or channel), in memory: a restart clears them, which is fine for games. */
function cooldowns() {
    const until = new Map()
    return {
        /** Milliseconds left for `key`, or 0. */
        left(key, now = Date.now()) {
            const end = until.get(key)
            if (!end || end <= now) {
                until.delete(key)
                return 0
            }
            return end - now
        },
        start(key, ms, now = Date.now()) {
            if (ms > 0) until.set(key, now + ms)
        },
        clear(key) {
            until.delete(key)
        },
    }
}

/** How long a cooldown still lasts, as h:mm:ss. */
const waitText = (ms) => msToTime(Math.max(ms, 1000))

/** True `percent`% of the time. */
const chance = (percent, random = Math.random) => random() * 100 < percent

/** A random item of a list. */
const pick = (list, random = Math.random) => list[Math.floor(random() * list.length)]

/** A number in [0, 1) that is always the same for the same text (for answers that can't be rerolled). */
function stableRandom(text) {
    return crypto.createHash('sha256').update(text).digest().readUInt32BE(0) / 2 ** 32
}

/**
 * Saves XP won (positive) or lost (negative) in a game as an XP event and returns it.
 * `game`: 'aposta' or 'quemdisse'.
 */
async function recordGameXp(member, game, xp) {
    const event = { u: member.id, t: 'game', at: new Date(), g: game, xp }
    await xpStore.record(event)
    log('xpGain', `${member.user?.tag ?? member.id} ${xp >= 0 ? 'won' : 'lost'} ${Math.abs(xp)} XP in !${game}`)
    return xp
}

module.exports = { cooldowns, waitText, chance, pick, stableRandom, recordGameXp }
