const { PermissionFlagsBits } = require('discord.js')

// "Login with Discord" for the web panel (OAuth2, authorization code flow, scope `identify`).
// Discord only tells us who the person is; whether they are in the server, and whether they are
// a mod, comes from the bot itself, so no extra scopes are needed.
//
// Needs, in the environment:
//   DISCORD_CLIENT_SECRET  the OAuth2 client secret of the bot's application (Developer Portal → OAuth2)
//   DISCORD_REDIRECT_URI   the panel's address + /api/auth/discord/callback, also added as a
//                          redirect in the Developer Portal (e.g. https://bot.example.com/api/auth/discord/callback)
//   DISCORD_CLIENT_ID      optional: the application ID (by default, the bot's own)

const API = 'https://discord.com/api/v10'
const AUTHORIZE = 'https://discord.com/oauth2/authorize'

/** Reads the Discord login settings from the environment; null when the login is off. */
function discordLoginConfig(env = process.env) {
    const clientSecret = env.DISCORD_CLIENT_SECRET?.trim()
    const redirectUri = env.DISCORD_REDIRECT_URI?.trim()
    if (!clientSecret || !redirectUri) return null
    return { clientId: env.DISCORD_CLIENT_ID?.trim() || null, clientSecret, redirectUri }
}

/** Where to send the browser to log in. */
function authorizeUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({ response_type: 'code', client_id: clientId, scope: 'identify', redirect_uri: redirectUri, state, prompt: 'none' })
    return `${AUTHORIZE}?${params}`
}

/** Trades the code Discord sent back for the user: { id, username, global_name, avatar }. */
async function fetchDiscordUser({ clientId, clientSecret, redirectUri, code }, fetchImpl = fetch) {
    const tokenRes = await fetchImpl(`${API}/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret }),
    })
    const token = await tokenRes.json().catch(() => ({}))
    if (!tokenRes.ok || !token.access_token) throw new Error(`Discord refused the login code (${tokenRes.status} ${token.error ?? ''})`.trim())
    const userRes = await fetchImpl(`${API}/users/@me`, { headers: { authorization: `${token.token_type ?? 'Bearer'} ${token.access_token}` } })
    const user = await userRes.json().catch(() => ({}))
    if (!userRes.ok || !user.id) throw new Error(`Discord didn't say who logged in (${userRes.status})`)
    // the token was only needed to know who this is
    fetchImpl(`${API}/oauth2/token/revoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: token.access_token, token_type_hint: 'access_token', client_id: clientId, client_secret: clientSecret }),
    }).catch(() => {})
    return user
}

/**
 * What a server member may do in the panel: 'mod' (everything) for members with Administrator
 * (like the mod commands) or the mod role (config.roles.mod), otherwise 'member'.
 */
function panelRole(member, modRoleId) {
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return 'mod'
    if (modRoleId && member.roles?.cache?.has(modRoleId)) return 'mod'
    return 'member'
}

module.exports = { discordLoginConfig, authorizeUrl, fetchDiscordUser, panelRole }
