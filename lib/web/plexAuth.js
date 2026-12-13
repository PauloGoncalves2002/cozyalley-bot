const crypto = require('node:crypto')

// "Entrar com Plex" for the recap page, with Plex's own login (a PIN the person approves on
// app.plex.tv, so they never give their password to the bot). Plex only tells us who the person
// is; their Plex account ID is the same one Tautulli uses, so that is enough to find their plays.
// The token Plex gives is used once, to ask who they are, and then forgotten.

const PLEX = 'https://plex.tv/api/v2'
const PRODUCT = 'CozyAlley Recap'

/** A fixed ID for this bot as a Plex "client", from its secrets (Plex wants one per app). */
const clientId = (secret) => `cozyalley-${crypto.createHash('sha256').update(`plex\0${secret}`).digest('hex').slice(0, 24)}`

const headers = (client, token) => ({
    accept: 'application/json',
    'x-plex-product': PRODUCT,
    'x-plex-client-identifier': client,
    ...(token && { 'x-plex-token': token }),
})

/** Asks Plex for a login PIN: { id, code }. */
async function createPin(client, fetchImpl = fetch) {
    const res = await fetchImpl(`${PLEX}/pins?strong=true`, { method: 'POST', headers: headers(client) })
    const pin = await res.json().catch(() => ({}))
    if (!res.ok || !pin.id || !pin.code) throw new Error(`Plex did not give a login PIN (${res.status})`)
    return { id: pin.id, code: pin.code }
}

/** Where to send the browser to approve the PIN; Plex sends it back to `forwardUrl`. */
function authUrl({ client, code, forwardUrl }) {
    const params = new URLSearchParams({ clientID: client, code, forwardUrl, 'context[device][product]': PRODUCT })
    return `https://app.plex.tv/auth#?${params}`
}

/** Who approved the PIN: { id, name, username, thumb }, or null if it wasn't approved. */
async function pinUser(client, pinId, fetchImpl = fetch) {
    const res = await fetchImpl(`${PLEX}/pins/${encodeURIComponent(pinId)}`, { headers: headers(client) })
    const pin = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`Plex did not find the login PIN (${res.status})`)
    if (!pin.authToken) return null
    const userRes = await fetchImpl(`${PLEX}/user`, { headers: headers(client, pin.authToken) })
    const user = await userRes.json().catch(() => ({}))
    if (!userRes.ok || !user.id) throw new Error(`Plex didn't say who logged in (${userRes.status})`)
    return { id: String(user.id), name: user.title || user.friendlyName || user.username, username: user.username ?? null, thumb: user.thumb ?? null }
}

module.exports = { clientId, createPin, authUrl, pinUser }
