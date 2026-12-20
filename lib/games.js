const crypto = require('node:crypto')
const xpStore = require('./xpStore')
const { msToTime } = require('./utils')
const log = require('./logRoutes')
const { fill } = require('./commandTexts')

// The texts every game has (editable per game in the panel)
const GAME_TEXTS = {
    busy: 'There is already one of these games going on in the server. Wait for it to end!',
    wait: 'Easy! The next one of these games can start in {time}.',
}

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

/**
 * The server-wide gate of each game: one game of a kind at a time in the server, and after one
 * ends (or after an answer, for quick ones) nobody can start that game for its cooldownSeconds.
 */
const serverCooldown = cooldowns()
const busy = new Set()
const gateKey = (guildId, game) => `${guildId}:${game}`

const servers = {
    /**
     * Why the game can't start now (a reply text), or null. `t` is the command's texts, with
     * `busy` and `wait` ({time}); see GAME_TEXTS.
     */
    blocked(guildId, game, { exclusive = true, t = (key, vars) => fill(GAME_TEXTS[key], vars) } = {}) {
        const key = gateKey(guildId, game)
        if (exclusive && busy.has(key)) return t('busy')
        const left = serverCooldown.left(key)
        return left ? t('wait', { time: waitText(left) }) : null
    },
    /** Marks the game as running in the server. */
    start(guildId, game) {
        busy.add(gateKey(guildId, game))
    },
    /** Marks it as over and starts its cooldown (seconds). */
    end(guildId, game, seconds) {
        const key = gateKey(guildId, game)
        busy.delete(key)
        serverCooldown.start(key, seconds * 1000)
    },
}

/** How long a cooldown still lasts, as h:mm:ss. */
function waitText(ms) {
    const s = Math.ceil(ms / 1000)
    if (s < 60) return `${s} s`
    if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`
    return msToTime(ms)
}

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

module.exports = { GAME_TEXTS, servers, cooldowns, waitText, chance, pick, stableRandom, recordGameXp }
