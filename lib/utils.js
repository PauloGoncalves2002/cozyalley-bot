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

/** Finds a member by mention, ID or (part of) name. Falls back to the author. */
function getMember(message, toFind = '') {
    const query = toFind.toLowerCase()
    return (
        message.guild.members.cache.get(toFind) ||
        message.mentions.members?.first() ||
        (query &&
            message.guild.members.cache.find(
                (m) => m.displayName.toLowerCase().includes(query) || m.user.tag.toLowerCase().includes(query),
            )) ||
        message.member
    )
}

/** Sends a reply and deletes it after `ms`. */
async function replyTemp(message, content, ms = 5000) {
    const reply = await message.channel.send(content)
    setTimeout(() => reply.delete().catch(() => {}), ms)
    return reply
}

/** Displays a member's role colour, or white when they have none. */
const memberColor = (member) => (member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)

module.exports = { sleep, numberWithSpaces, msToTime, getAge, getMember, replyTemp, memberColor }
