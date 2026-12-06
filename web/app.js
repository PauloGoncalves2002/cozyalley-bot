'use strict'

// CozyAlley Bot web panel. No framework: every page is built with h(), which only ever puts
// text in the page with textContent, so names, messages and log lines can't inject HTML.

const app = document.getElementById('app')
const SNOWFLAKE = /^\d{15,21}$/
let me = null
let cleanup = null // stops timers/streams of the page being left
let lookupCache = null

// ---- Helpers -------------------------------------------------------------------------------

function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs ?? {})) {
        if (value == null || value === false) continue
        if (key.startsWith('on')) el.addEventListener(key.slice(2), value)
        else if (key === 'class') el.className = value
        else if (key === 'style') el.style.cssText = value // CSSOM: allowed by the CSP, unlike a style attribute
        else if (key === 'value') el.value = value
        else if (key === 'checked') el.checked = value
        else el.setAttribute(key, value === true ? '' : value)
    }
    for (const child of children.flat(Infinity)) {
        if (child == null || child === false) continue
        el.append(child instanceof Node ? child : document.createTextNode(String(child)))
    }
    return el
}

async function api(method, path, body) {
    const res = await fetch(path, {
        method,
        headers: { 'x-requested-with': 'cozyalley-panel', ...(body !== undefined && { 'content-type': 'application/json' }) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
    })
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
    if (res.status === 401 && path !== '/api/login') {
        me = null
        renderLogin()
        throw new Error('Sessão terminada')
    }
    if (!res.ok) throw new Error(data?.error ?? `Erro ${res.status}`)
    return data
}

let toastTimer
function toast(message, kind = 'ok') {
    document.querySelector('.toast')?.remove()
    const el = h('div', { class: `toast ${kind}`, role: 'status' }, message)
    document.body.append(el)
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3000)
}

const fmtNumber = (n) => new Intl.NumberFormat('pt-PT').format(n)
const fmtDate = (d) => new Date(d).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'medium' })
function fmtBytes(n) {
    const units = ['B', 'KB', 'MB', 'GB']
    let i = 0
    while (n >= 1024 && i < units.length - 1) (n /= 1024), i++
    return `${n.toFixed(i ? 1 : 0)} ${units[i]}`
}
function fmtDuration(seconds) {
    const d = Math.floor(seconds / 86400)
    const hh = Math.floor((seconds % 86400) / 3600)
    const mm = Math.floor((seconds % 3600) / 60)
    return d ? `${d}d ${hh}h` : hh ? `${hh}h ${mm}m` : `${mm}m ${Math.floor(seconds % 60)}s`
}

function modal(title, body, actions) {
    const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close() })
    const close = () => {
        bg.remove()
        document.removeEventListener('keydown', onKey)
    }
    const onKey = (e) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    bg.append(h('div', { class: 'modal', role: 'dialog', 'aria-label': title }, h('h2', {}, title), body, h('div', { class: 'row between' }, actions(close))))
    document.body.append(bg)
    return close
}

async function discordLookup() {
    if (lookupCache) return lookupCache
    const { guilds } = await api('GET', '/api/discord')
    const map = new Map()
    const typeName = { 0: 'canal de texto', 2: 'canal de voz', 4: 'categoria', 5: 'anúncios', 13: 'palco', 15: 'fórum' }
    for (const g of guilds) {
        map.set(g.id, { name: g.name, kind: 'servidor' })
        for (const c of g.channels) map.set(c.id, { name: c.type === 4 ? c.name : `#${c.name}`, kind: typeName[c.type] ?? 'canal' })
        for (const r of g.roles) map.set(r.id, { name: `@${r.name}`, kind: 'cargo', color: r.color })
    }
    lookupCache = map
    setTimeout(() => (lookupCache = null), 60_000)
    return map
}

// ---- Login & layout ------------------------------------------------------------------------

function renderLogin(error) {
    if (cleanup) cleanup(), (cleanup = null)
    const errorEl = h('p', { class: 'error-text small' }, error ?? '')
    const user = h('input', { name: 'user', autocomplete: 'username', required: true, value: 'admin' })
    const password = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })
    const button = h('button', { class: 'primary', type: 'submit' }, 'Entrar')
    const form = h(
        'form',
        {
            class: 'card',
            onsubmit: async (e) => {
                e.preventDefault()
                button.disabled = true
                errorEl.textContent = ''
                try {
                    const data = await api('POST', '/api/login', { user: user.value, password: password.value })
                    me = data.user
                    if (!location.hash || location.hash === '#/') location.hash = '#/status'
                    route()
                } catch (err) {
                    errorEl.textContent = err.message === 'Wrong user or password' ? 'Utilizador ou password errados' : err.message
                    button.disabled = false
                    password.select()
                }
            },
        },
        h('h1', {}, 'CozyAlley Bot'),
        h('p', { class: 'muted small' }, 'Painel de administração'),
        h('label', {}, 'Utilizador', user),
        h('label', {}, 'Password', password),
        button,
        errorEl,
    )
    app.replaceChildren(h('div', { class: 'login' }, form))
    password.focus()
}

const PAGES = [
    ['status', 'Estado'],
    ['db', 'Base de dados'],
    ['config', 'Configurações'],
    ['logs', 'Logs'],
]

function layout(active, content) {
    const nav = h('nav', { class: 'nav' }, PAGES.map(([id, label]) => h('a', { href: `#/${id}`, class: id === active ? 'active' : null }, label)))
    const logout = h('button', {
        onclick: async () => {
            await api('POST', '/api/logout').catch(() => {})
            me = null
            renderLogin()
        },
    }, 'Sair')
    app.replaceChildren(
        h('div', { class: 'layout' },
            h('aside', { class: 'sidebar' },
                h('div', { class: 'brand' }, h('div', {}, 'CozyAlley Bot', h('small', {}, 'Painel'))),
                nav,
                h('div', { class: 'spacer' }),
                h('div', { class: 'who' }, `Sessão: ${me}`),
                logout,
            ),
            h('main', {}, content),
        ),
    )
}

async function route() {
    if (cleanup) cleanup(), (cleanup = null)
    if (!me) {
        try {
            me = (await api('GET', '/api/me')).user
        } catch {
            return
        }
    }
    const [page, ...rest] = location.hash.replace(/^#\/?/, '').split('/')
    const pages = { status: statusPage, db: dbPage, config: configPage, logs: logsPage }
    const render = pages[page] ?? statusPage
    try {
        await render(rest.map(decodeURIComponent))
    } catch (err) {
        if (me) layout(page, h('div', { class: 'card error-text' }, err.message))
    }
}

// ---- Status --------------------------------------------------------------------------------

async function statusPage() {
    const container = h('div')
    layout('status', [h('div', { class: 'row between' }, h('h1', {}, 'Estado'), restartButton()), container])

    async function refresh() {
        const s = await api('GET', '/api/status')
        const stat = (label, value, extra) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), extra)
        const dbOk = s.database.state === 'connected'
        container.replaceChildren(
            h('div', { class: 'stats' },
                stat('Bot', h('span', {}, h('span', { class: `dot ${s.ready ? 'ok' : 'error'}` }), s.bot?.tag ?? 'a ligar…')),
                stat('Modo', `${s.mode.toUpperCase()} · prefixo ${s.prefix}`, s.adminsOnly ? h('div', { class: 'muted small' }, 'só administradores') : null),
                stat('Versão', `v${s.version.number}`, h('div', { class: 'muted small' }, s.version.commit)),
                stat('Ligado há', fmtDuration(s.uptime), h('div', { class: 'muted small' }, fmtDate(s.startedAt))),
                stat('Latência', s.ping >= 0 ? `${s.ping} ms` : '—'),
                stat('Base de dados', h('span', {}, h('span', { class: `dot ${dbOk ? 'ok' : 'error'}` }), s.database.state), h('div', { class: 'muted small' }, s.database.name ?? '')),
                stat('Memória', fmtBytes(s.memory.rss), h('div', { class: 'muted small' }, `heap ${fmtBytes(s.memory.heapUsed)}`)),
                stat('Em chamada', fmtNumber(s.voiceMembers), h('div', { class: 'muted small' }, `${s.music} fila(s) de música`)),
                stat('Comandos', fmtNumber(s.commands), h('div', { class: 'muted small' }, `Node ${s.node}`)),
            ),
            h('div', { class: 'card' },
                h('h2', {}, 'Servidores'),
                s.guilds.length
                    ? s.guilds.map((g) => h('div', { class: 'row' }, g.icon && h('img', { src: g.icon, width: 24, height: 24, alt: '', style: 'border-radius:50%' }), h('strong', {}, g.name), h('span', { class: 'muted' }, `${fmtNumber(g.members)} membros`)))
                    : h('p', { class: 'muted' }, 'Nenhum (o bot ainda não ligou ao Discord?)'),
            ),
            h('div', { class: 'card' },
                h('h2', {}, 'Funcionalidades'),
                h('div', { class: 'row' },
                    s.features.enabled.map((f) => h('span', { class: 'badge ok' }, `${f} ✓`)),
                    s.features.disabled.map((f) => h('span', { class: 'badge' }, `${f} ✗`)),
                ),
                h('p', { class: 'muted small' }, 'Ligam-se/desligam-se em Configurações → features (requer reinício).'),
            ),
        )
    }
    await refresh()
    const timer = setInterval(() => refresh().catch(() => {}), 10_000)
    cleanup = () => clearInterval(timer)
}

function restartButton() {
    return h('button', {
        class: 'danger',
        onclick: async (e) => {
            if (!confirm('Reiniciar o bot? Fica offline alguns segundos (o Docker volta a arrancá-lo).')) return
            e.target.disabled = true
            try {
                await api('POST', '/api/restart')
                toast('A reiniciar… a página volta quando o bot estiver de novo online.')
                waitForRestart()
            } catch (err) {
                toast(err.message, 'error')
                e.target.disabled = false
            }
        },
    }, 'Reiniciar bot')
}

function waitForRestart() {
    let wasDown = false
    const started = Date.now()
    const timer = setInterval(async () => {
        try {
            const res = await fetch('/api/me', { credentials: 'same-origin' })
            if (wasDown && res.status < 500) {
                clearInterval(timer)
                location.reload()
            }
        } catch {
            wasDown = true
        }
        if (Date.now() - started > 120_000) {
            clearInterval(timer)
            toast('O bot ainda não voltou. Vê os logs do container.', 'error')
        }
    }, 1500)
}

// ---- Database ------------------------------------------------------------------------------

const PAGE_SIZE = 50
const dbState = { q: '', filter: '', sort: '', skip: 0, advanced: false }

function cellValue(value) {
    if (value == null) return h('span', { class: 'muted' }, '—')
    if (typeof value === 'object') {
        if ('$date' in value) return fmtDate(typeof value.$date === 'object' ? Number(value.$date.$numberLong) : value.$date)
        if ('$oid' in value) return h('code', { class: 'muted' }, value.$oid.slice(-8))
        if ('$numberLong' in value) return value.$numberLong
        return h('code', { class: 'muted' }, JSON.stringify(value).slice(0, 80))
    }
    if (typeof value === 'number') return fmtNumber(Math.round(value * 100) / 100)
    if (typeof value === 'boolean') return value ? '✓' : '✗'
    return String(value)
}

function memberCell(id, members) {
    const m = members?.[id]
    if (!m) return id
    if (!m.name) return h('span', { title: 'Já não está no servidor' }, h('span', { class: 'muted' }, id), ' ', h('span', { class: 'badge' }, 'saiu'))
    return h('span', { class: 'member', title: `${m.username ?? ''} · ${id}` }, m.avatar && h('img', { src: m.avatar, alt: '' }), m.name)
}

async function dbPage([collection]) {
    const collections = await api('GET', '/api/db/collections')
    if (!collection) collection = ['users', 'userxps'].find((c) => collections.some((x) => x.name === c)) ?? collections[0]?.name
    if (dbState.collection !== collection) Object.assign(dbState, { collection, skip: 0, q: '', filter: '', sort: '' })

    const list = h('div', { class: 'card collections' },
        h('h3', {}, 'Coleções'),
        collections.map((c) => h('a', { href: `#/db/${encodeURIComponent(c.name)}`, class: c.name === collection ? 'active' : null }, h('span', {}, c.name), h('span', { class: 'muted small' }, fmtNumber(c.count)))),
        collections.length === 0 && h('p', { class: 'muted' }, 'Base de dados vazia ou desligada.'),
    )
    const results = h('div')
    const q = h('input', { class: 'grow', placeholder: 'Procurar membro (nome ou ID do Discord)', value: dbState.q })
    const filter = h('input', { class: 'grow', placeholder: 'Filtro JSON, ex.: {"rank": {"$gte": 3}}', value: dbState.filter })
    const sort = h('input', { placeholder: 'Ordem JSON, ex.: {"callXp": -1}', value: dbState.sort, style: 'min-width:220px' })
    const advanced = h('div', { class: 'row', style: dbState.advanced ? '' : 'display:none' }, filter, sort)
    const search = () => {
        Object.assign(dbState, { q: q.value.trim(), filter: filter.value.trim(), sort: sort.value.trim(), skip: 0 })
        load()
    }
    for (const input of [q, filter, sort]) input.addEventListener('keydown', (e) => e.key === 'Enter' && search())

    const toolbar = h('div', { class: 'card' },
        h('div', { class: 'row', style: 'margin-bottom:8px' },
            q,
            h('button', { class: 'primary', onclick: search }, 'Procurar'),
            h('button', {
                onclick: () => {
                    dbState.advanced = !dbState.advanced
                    advanced.style.display = dbState.advanced ? '' : 'none'
                },
            }, 'Filtro avançado'),
            h('button', { onclick: () => editDocument(collection, null, load) }, '+ Novo documento'),
        ),
        advanced,
    )

    layout('db', [h('h1', {}, 'Base de dados'), h('div', { class: 'db' }, list, h('div', {}, collection ? toolbar : null, results))])

    async function load() {
        if (!collection) return
        results.replaceChildren(h('p', { class: 'muted' }, 'A carregar…'))
        const params = new URLSearchParams({ skip: dbState.skip, limit: PAGE_SIZE })
        for (const key of ['q', 'filter', 'sort']) if (dbState[key]) params.set(key, dbState[key])
        let data
        try {
            data = await api('GET', `/api/db/c/${encodeURIComponent(collection)}?${params}`)
        } catch (err) {
            results.replaceChildren(h('div', { class: 'card error-text' }, err.message))
            return
        }
        const columns = []
        for (const doc of data.docs) for (const key of Object.keys(doc)) if (!columns.includes(key) && key !== '__v') columns.push(key)
        // discordId first, then the rest (up to 12 columns in the table; the editor shows everything)
        columns.sort((a, b) => (b === 'discordId') - (a === 'discordId') || (b === '_id') - (a === '_id'))
        const shown = columns.slice(0, 12)

        const table = h('table', {},
            h('thead', {}, h('tr', {}, shown.map((c) => h('th', {}, c)))),
            h('tbody', {}, data.docs.map((doc) =>
                h('tr', { onclick: () => editDocument(collection, doc, load, data.members) },
                    shown.map((c) => {
                        const value = doc[c]
                        if (c === 'discordId' && typeof value === 'string') return h('td', {}, memberCell(value, data.members))
                        return h('td', { class: typeof value === 'number' ? 'num' : null }, cellValue(value))
                    }),
                ),
            )),
        )
        const end = Math.min(data.skip + data.docs.length, data.total)
        results.replaceChildren(
            h('div', { class: 'row between', style: 'margin-bottom:8px' },
                h('span', { class: 'muted' }, data.total ? `${fmtNumber(data.skip + 1)}–${fmtNumber(end)} de ${fmtNumber(data.total)}` : 'Nenhum documento'),
                h('div', { class: 'row' },
                    h('button', { disabled: data.skip === 0, onclick: () => ((dbState.skip = Math.max(0, data.skip - PAGE_SIZE)), load()) }, '← Anterior'),
                    h('button', { disabled: end >= data.total, onclick: () => ((dbState.skip = data.skip + PAGE_SIZE), load()) }, 'Seguinte →'),
                ),
            ),
            data.docs.length ? h('div', { class: 'table-wrap' }, table) : null,
            columns.length > shown.length ? h('p', { class: 'muted small' }, `+${columns.length - shown.length} campos escondidos na tabela (abre um documento para ver todos).`) : '',
        )
    }
    await load()
}

function editDocument(collection, doc, reload, members) {
    const isNew = !doc
    const id = doc && JSON.stringify(doc._id)
    const editable = doc ? Object.fromEntries(Object.entries(doc).filter(([k]) => k !== '_id')) : {}
    const textarea = h('textarea', { class: 'code', spellcheck: 'false', rows: 20 }, JSON.stringify(editable, null, 2))
    const error = h('p', { class: 'error-text small' })
    const member = doc?.discordId && members?.[doc.discordId]
    const body = h('div', { style: 'display:flex;flex-direction:column;gap:8px;min-height:0;flex:1' },
        h('p', { class: 'muted small' },
            isNew ? `Novo documento em ${collection}.` : ['_id: ', h('code', {}, id), member?.name ? ` · ${member.name}` : ''],
            ' Datas: {"$date": "2026-01-31T12:00:00Z"}.',
        ),
        textarea,
        error,
    )
    modal(isNew ? 'Novo documento' : `Editar documento · ${collection}`, body, (close) => [
        isNew ? h('span') : h('button', {
            class: 'danger',
            onclick: async () => {
                if (!confirm('Apagar este documento? Não dá para desfazer.')) return
                try {
                    await api('DELETE', `/api/db/c/${encodeURIComponent(collection)}/doc?id=${encodeURIComponent(id)}`)
                    toast('Documento apagado')
                    close()
                    reload()
                } catch (err) {
                    error.textContent = err.message
                }
            },
        }, 'Apagar'),
        h('div', { class: 'row' },
            h('button', { onclick: close }, 'Cancelar'),
            h('button', {
                class: 'primary',
                onclick: async () => {
                    try {
                        JSON.parse(textarea.value)
                    } catch (err) {
                        error.textContent = `JSON inválido: ${err.message}`
                        return
                    }
                    try {
                        if (isNew) await api('POST', `/api/db/c/${encodeURIComponent(collection)}`, { document: textarea.value })
                        else await api('PUT', `/api/db/c/${encodeURIComponent(collection)}/doc?id=${encodeURIComponent(id)}`, { document: textarea.value })
                        toast(isNew ? 'Documento criado' : 'Documento guardado')
                        close()
                        reload()
                    } catch (err) {
                        error.textContent = err.message
                    }
                },
            }, 'Guardar'),
        ),
    ])
    textarea.focus()
}

// ---- Settings ------------------------------------------------------------------------------

function collectIds(value, out = new Set()) {
    if (typeof value === 'string' && SNOWFLAKE.test(value)) out.add(value)
    else if (Array.isArray(value)) value.forEach((v) => collectIds(v, out))
    else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
            if (SNOWFLAKE.test(k)) out.add(k)
            collectIds(v, out)
        }
    }
    return out
}

async function configPage() {
    const [data, lookup] = await Promise.all([api('GET', '/api/config'), discordLookup().catch(() => new Map())])
    const sections = h('div')

    function renderSections(list) {
        sections.replaceChildren(...list.map((section) => sectionCard(section, lookup, renderSections)))
    }
    renderSections(data.sections)

    const env = Object.entries(data.env)
    layout('config', [
        h('div', { class: 'row between' }, h('h1', {}, 'Configurações'), restartButton()),
        h('div', { class: 'card' },
            h('p', { style: 'margin:0' },
                'Os valores guardados aqui ficam na base de dados (só para o bot em modo ', h('strong', {}, data.mode.toUpperCase()),
                ') e sobrepõem-se ao config.js. Secções marcadas "aplica-se logo" mudam sem reiniciar; as outras precisam de reiniciar o bot.',
            ),
        ),
        sections,
        h('div', { class: 'card' },
            h('h2', {}, 'Variáveis de ambiente'),
            h('p', { class: 'muted small' }, 'Só de leitura: mudam-se no container (Unraid/docker-compose) e precisam de reiniciar. Segredos aparecem escondidos.'),
            h('div', { class: 'table-wrap' },
                h('table', { class: 'env' }, h('tbody', {}, env.map(([k, v]) => h('tr', { style: 'cursor:default' }, h('td', {}, k), h('td', {}, v ?? h('span', { class: 'muted' }, '(não definida)')))))),
            ),
        ),
    ])
}

function sectionCard(section, lookup, rerender) {
    const pretty = (v) => JSON.stringify(v, null, 2)
    const text = pretty(section.value)
    const lines = text.split('\n').length
    const textarea = h('textarea', { class: 'code', spellcheck: 'false', rows: Math.min(Math.max(lines, 1), 24) }, text)
    const error = h('p', { class: 'error-text small', style: 'margin:4px 0 0' })
    const pendingRestart = JSON.stringify(section.value) !== JSON.stringify(section.running)
    const ids = [...collectIds(section.value)]
    const idList = h('div', { class: 'ids' })

    function renderIds(values) {
        idList.replaceChildren(...[...values].map((id) => {
            const found = lookup.get(id)
            return found
                ? h('div', { title: `${id} · ${found.kind}` }, h('span', { class: 'ok-text' }, '✓ '), h('code', { class: 'muted' }, id), ' ', found.name, h('span', { class: 'muted' }, ` (${found.kind})`))
                : h('div', { title: id }, h('span', { class: 'error-text' }, '✗ '), h('code', {}, id), h('span', { class: 'error-text' }, ' não encontrado'))
        }))
    }
    if (ids.length && lookup.size) {
        renderIds(ids)
        textarea.addEventListener('input', () => {
            try {
                renderIds(collectIds(JSON.parse(textarea.value)))
            } catch {}
        })
    }

    const save = async () => {
        let value
        try {
            value = JSON.parse(textarea.value)
        } catch (err) {
            error.textContent = `JSON inválido: ${err.message}`
            return
        }
        try {
            const result = await api('PUT', `/api/config/${section.key}`, { value })
            toast(section.live ? `"${section.key}" guardado e aplicado` : `"${section.key}" guardado — reinicia o bot para aplicar`)
            rerender(result.sections)
        } catch (err) {
            error.textContent = err.message
        }
    }
    const reset = async () => {
        if (!confirm(`Repor "${section.key}" com o valor do config.js?`)) return
        try {
            const result = await api('DELETE', `/api/config/${section.key}`)
            toast(`"${section.key}" reposto`)
            rerender(result.sections)
        } catch (err) {
            error.textContent = err.message
        }
    }

    return h('div', { class: 'card' },
        h('div', { class: 'section-head' },
            h('div', {},
                h('h2', { style: 'margin-bottom:2px' }, h('code', {}, section.key)),
                h('div', { class: 'muted small' }, section.description, section.key === 'color' ? ` · atual: #${Number(section.value).toString(16).padStart(6, '0')}` : ''),
            ),
            h('div', { class: 'row' },
                section.saved !== null ? h('span', { class: 'badge accent' }, 'guardado na BD') : h('span', { class: 'badge' }, 'config.js'),
                section.live ? h('span', { class: 'badge ok' }, 'aplica-se logo') : h('span', { class: 'badge' }, 'requer reinício'),
                pendingRestart && h('span', { class: 'badge warn', title: 'O bot ainda está a usar o valor antigo' }, 'reinício pendente'),
            ),
        ),
        textarea,
        error,
        idList,
        h('div', { class: 'row', style: 'margin-top:10px' },
            h('button', { class: 'primary', onclick: save }, 'Guardar'),
            h('button', { onclick: () => { textarea.value = text; error.textContent = '' } }, 'Desfazer alterações'),
            section.saved !== null && h('button', { onclick: reset }, 'Repor por omissão'),
        ),
    )
}

// ---- Logs ----------------------------------------------------------------------------------

const MAX_LOG_LINES = 5000

async function logsPage() {
    const level = h('select', {}, h('option', { value: '' }, 'Todos os níveis'), h('option', { value: 'info' }, 'Info'), h('option', { value: 'warn' }, 'Avisos'), h('option', { value: 'error' }, 'Erros'))
    const search = h('input', { class: 'grow', placeholder: 'Procurar nos logs…' })
    const live = h('input', { type: 'checkbox', checked: true })
    const box = h('div', { class: 'logs', role: 'log', 'aria-live': 'off' })
    let first = null // oldest line shown, to load older ones
    let stream = null

    const filters = () => ({ level: level.value, q: search.value.trim() })
    const matches = (entry, f) => (!f.level || entry.level === f.level) && (!f.q || entry.msg.toLowerCase().includes(f.q.toLowerCase()))
    const line = (e) => h('div', { class: `log ${e.level}` }, h('time', { datetime: e.t }, fmtDate(e.t)), h('span', { class: 'lvl' }, e.level.toUpperCase()), e.msg)
    const nearBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 60

    async function load() {
        const f = filters()
        const params = new URLSearchParams({ limit: 500, ...(f.level && { level: f.level }), ...(f.q && { q: f.q }) })
        const lines = await api('GET', `/api/logs?${params}`)
        first = lines[0]?.t ?? null
        box.replaceChildren(...lines.map(line))
        if (!lines.length) box.append(h('div', { class: 'log muted' }, 'Sem linhas.'))
        box.scrollTop = box.scrollHeight
    }

    async function loadOlder() {
        if (!first) return
        const f = filters()
        const params = new URLSearchParams({ limit: 500, before: first, ...(f.level && { level: f.level }), ...(f.q && { q: f.q }) })
        const lines = await api('GET', `/api/logs?${params}`)
        if (!lines.length) return toast('Não há linhas mais antigas')
        first = lines[0].t
        const height = box.scrollHeight
        box.prepend(...lines.map(line))
        box.scrollTop += box.scrollHeight - height
    }

    function connect() {
        stream?.close()
        stream = null
        if (!live.checked) return
        stream = new EventSource('/api/logs/stream')
        stream.onmessage = (event) => {
            const entry = JSON.parse(event.data)
            if (!matches(entry, filters())) return
            const stick = nearBottom()
            box.querySelector('.log.muted:only-child')?.remove()
            box.append(line(entry))
            while (box.childElementCount > MAX_LOG_LINES) box.firstElementChild.remove()
            if (stick) box.scrollTop = box.scrollHeight
        }
    }

    let debounce
    search.addEventListener('input', () => {
        clearTimeout(debounce)
        debounce = setTimeout(() => load().catch((e) => toast(e.message, 'error')), 300)
    })
    level.addEventListener('change', () => load().catch((e) => toast(e.message, 'error')))
    live.addEventListener('change', connect)

    layout('logs', [
        h('h1', {}, 'Logs'),
        h('div', { class: 'row', style: 'margin-bottom:10px' },
            level,
            search,
            h('label', { class: 'row', style: 'gap:6px' }, live, 'Ao vivo'),
            h('button', { onclick: () => loadOlder().catch((e) => toast(e.message, 'error')) }, 'Carregar mais antigos'),
            h('button', { onclick: () => (box.scrollTop = box.scrollHeight) }, 'Ir para o fim'),
        ),
        box,
        h('p', { class: 'muted small' }, 'As linhas ficam guardadas na base de dados (coleção botLogs, ~50 MB), por isso os logs de antes de um reinício também aparecem.'),
    ])
    await load()
    connect()
    cleanup = () => stream?.close()
}

// ---- Start ---------------------------------------------------------------------------------

window.addEventListener('hashchange', route)
route()
