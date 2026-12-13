const config = require('../config')

// A small client for Tautulli's API (https://github.com/Tautulli/Tautulli/wiki/Tautulli-API-Reference),
// for the Plex part of the yearly recap. Its address and API key are in config.plex (web panel,
// Configurações → Recap; or TAUTULLI_URL / TAUTULLI_API_KEY in the environment).

const TIMEOUT_MS = 30_000
const PAGE = 1000

/** Whether the bot knows where Tautulli is and has its key. */
const configured = (cfg = config.plex) => Boolean(cfg?.url?.trim() && cfg?.apiKey?.trim())

function endpoint(cmd, params = {}, cfg = config.plex) {
    const base = cfg.url.trim().replace(/\/+$/, '')
    const url = new URL(`${base}/api/v2`)
    url.searchParams.set('apikey', cfg.apiKey.trim())
    url.searchParams.set('cmd', cmd)
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
    return url
}

/** Calls one API command and returns its `data`. Errors never include the key. */
async function call(cmd, params = {}, { cfg = config.plex, fetchImpl = fetch } = {}) {
    if (!configured(cfg)) throw Object.assign(new Error('O Tautulli não está configurado (endereço e chave da API)'), { status: 503 })
    let res
    try {
        res = await fetchImpl(endpoint(cmd, params, cfg), { signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (err) {
        throw Object.assign(new Error(`Não deu para falar com o Tautulli (${err.cause?.code ?? err.name})`), { status: 502 })
    }
    const body = await res.json().catch(() => null)
    if (res.status === 401 || body?.response?.message?.toLowerCase?.().includes('invalid apikey')) throw Object.assign(new Error('O Tautulli recusou a chave da API'), { status: 502 })
    if (!res.ok || body?.response?.result !== 'success') throw Object.assign(new Error(`O Tautulli respondeu com erro (${res.status}${body?.response?.message ? `: ${body.response.message}` : ''})`), { status: 502 })
    return body.response.data
}

const ymd = (time) => new Date(time).toISOString().slice(0, 10)

/**
 * Every play between `from` and `to` (ms, `to` exclusive), oldest first, page by page. Resumes of
 * the same item are grouped into one play. `sections`: only these libraries (empty: all).
 */
async function history(from, to, { sections = [], ...opts } = {}) {
    const out = []
    for (const section of sections.length ? sections : [null]) {
        for (let start = 0; ; start += PAGE) {
            const data = await call('get_history', {
                grouping: 1,
                after: ymd(from),
                before: ymd(to - 1),
                section_id: section ?? undefined,
                order_column: 'date',
                order_dir: 'asc',
                start,
                length: PAGE,
            }, opts)
            const rows = data?.data ?? []
            out.push(...rows)
            if (rows.length < PAGE) break
        }
    }
    return out
}

/** When the oldest play on record started (ms), or null. */
async function firstPlay(opts) {
    const data = await call('get_history', { order_column: 'date', order_dir: 'asc', start: 0, length: 1 }, opts)
    const row = data?.data?.[0]
    return row ? Number(row.started ?? row.date) * 1000 : null
}

/** Plex users Tautulli knows: [{ id, name, username, thumb }]. */
async function users(opts) {
    const data = await call('get_users', {}, opts)
    return (data ?? [])
        .filter((u) => u.user_id && String(u.user_id) !== '0' && u.username !== 'Local')
        .map((u) => ({ id: String(u.user_id), name: u.friendly_name || u.username, username: u.username, thumb: u.thumb || null, active: u.is_active !== 0 }))
}

/** Libraries: [{ id, name, type }]. */
async function libraries(opts) {
    const data = await call('get_libraries', {}, opts)
    return (data ?? []).map((l) => ({ id: String(l.section_id), name: l.section_name, type: l.section_type }))
}

/** A title's genres, cast, directors and year, or null if Plex doesn't have it any more. */
async function metadata(ratingKey, opts) {
    const data = await call('get_metadata', { rating_key: ratingKey }, opts)
    if (!data || !data.rating_key) return null
    return {
        genres: data.genres ?? [],
        actors: (data.actors ?? []).slice(0, 10),
        directors: (data.directors ?? []).slice(0, 5),
        year: Number(data.year) || null,
        title: data.title ?? '',
        type: data.media_type ?? null,
    }
}

/** A title's poster, small: { type, body } (a Buffer), or null. */
async function poster(ratingKey, { cfg = config.plex, fetchImpl = fetch } = {}) {
    if (!configured(cfg)) return null
    const url = endpoint('pms_image_proxy', { rating_key: ratingKey, width: 300, height: 450, fallback: 'poster', img_format: 'jpg' }, cfg)
    try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
        const type = res.headers.get('content-type') ?? ''
        if (!res.ok || !type.startsWith('image/')) return null
        return { type, body: Buffer.from(await res.arrayBuffer()) }
    } catch {
        return null
    }
}

/** For the panel's "Testar ligação": how many users and plays Tautulli has. */
async function test(opts) {
    const [list, data] = await Promise.all([users(opts), call('get_history', { start: 0, length: 1 }, opts)])
    return { users: list.length, plays: Number(data?.recordsTotal ?? 0) }
}

module.exports = { configured, call, history, firstPlay, users, libraries, metadata, poster, test }
