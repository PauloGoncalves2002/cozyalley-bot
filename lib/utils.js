const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const numberWithSpaces = (x) => Math.round(x ?? 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

function msToTime(ms = 0) {
    const abs = Math.abs(ms)
    const h = Math.floor(abs / 3_600_000)
    const m = String(Math.floor(abs / 60_000) % 60).padStart(2, '0')
    const s = String(Math.floor(abs / 1000) % 60).padStart(2, '0')
    return `${ms < 0 ? '-' : ''}${h}:${m}:${s}`
}

function getAge(birthday) {
    const birth = new Date(birthday)
    if (Number.isNaN(birth.getTime())) return undefined

    const today = new Date()
    let age = today.getFullYear() - birth.getFullYear()
    const m = today.getMonth() - birth.getMonth()
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--
    return Math.max(age, 0)
}

/** Finds a member by mention, ID or (part of) name; the author when `toFind` is empty, null when nobody matches. */
function getMember(message, toFind = '') {
    const query = toFind.trim()
    if (!query) return message.member

    const id = query.match(/^<@!?(\d{17,20})>$|^(\d{17,20})$/)?.slice(1).find(Boolean)
    if (id) return message.guild.members.cache.get(id) ?? null

    // By name: the whole text (names can have spaces), an exact name first, then the start of
    // a name, then anywhere in it
    const lower = query.toLowerCase()
    const names = (m) => [m.displayName, m.user.globalName, m.user.username, m.user.tag].filter(Boolean).map((n) => n.toLowerCase())
    const members = [...message.guild.members.cache.values()]
    return (
        members.find((m) => names(m).includes(lower)) ??
        members.find((m) => names(m).some((n) => n.startsWith(lower))) ??
        members.find((m) => names(m).some((n) => n.includes(lower))) ??
        null
    )
}

// Discord errors that only mean the thing is already gone (unknown channel, member, message, user)
const GONE = new Set([10003, 10007, 10008, 10013])

/**
 * A .catch handler that logs the error (so it reaches the errors channel) and returns null.
 * With `ignoreGone`, "it no longer exists" errors are not logged, e.g. deleting a message that
 * someone already deleted, or looking up a member who left.
 */
function logError(what, { ignoreGone = false } = {}) {
    return (err) => {
        if (!(ignoreGone && GONE.has(err?.code))) console.error(`${what}:`, err)
        return null
    }
}

/** Sends a reply and deletes it after `ms`. */
async function replyTemp(message, content, ms = 5000) {
    const reply = await message.channel.send(content)
    setTimeout(() => reply.delete().catch(logError("couldn't delete a temporary reply", { ignoreGone: true })), ms)
    return reply
}

/** Displays a member's role colour, or white when they have none. */
const memberColor = (member) => (member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)

module.exports = {
    logError, sleep, numberWithSpaces, msToTime, getAge, getMember, replyTemp, memberColor }
