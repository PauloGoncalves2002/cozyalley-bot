'use strict'

// CozyAlley Bot web panel. No framework: every page is built with h(), which only ever puts
// text in the page with textContent, so names, messages and log lines can't inject HTML.

const app = document.getElementById('app')
const SNOWFLAKE = /^\d{15,21}$/
let me = null // { user, role: 'admin' | 'mod' | 'member' | 'plex', id, avatar, plexId, full }
// The recap on its own (/recap, or the recap's own address): no sidebar, only the recap pages
let recapOnly = location.pathname.startsWith('/recap')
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
    map.items = [] // every channel and role, in Discord's order, for the settings pickers
    const typeName = { 0: 'canal de texto', 2: 'canal de voz', 4: 'categoria', 5: 'anúncios', 13: 'palco', 15: 'fórum' }
    for (const g of guilds) {
        map.set(g.id, { name: g.name, kind: 'servidor' })
        for (const c of g.channels) {
            const item = { id: c.id, name: c.type === 4 ? c.name : `#${c.name}`, kind: typeName[c.type] ?? 'canal', type: c.type === 4 ? 'category' : 'channel', typeCode: c.type, guild: g.name }
            map.set(c.id, item)
            map.items.push(item)
        }
        for (const r of g.roles) {
            const item = { id: r.id, name: r.name === '@everyone' ? r.name : `@${r.name}`, kind: 'cargo', type: 'role', color: r.color, guild: g.name }
            map.set(r.id, item)
            map.items.push(item)
        }
    }
    lookupCache = map
    setTimeout(() => (lookupCache = null), 60_000)
    return map
}

// ---- Login & layout ------------------------------------------------------------------------

const LOGIN_ERRORS = {
    'not-member': 'Essa conta do Discord não está no servidor.',
    cancelled: 'O login com o Discord foi cancelado.',
    expired: 'O login demorou demasiado. Tenta outra vez.',
    offline: 'O bot não está ligado ao Discord neste momento. Tenta daqui a pouco.',
    unavailable: 'O login com o Discord não está configurado.',
    failed: 'O Discord não aceitou o login. Tenta outra vez.',
    'plex-unavailable': 'O login com Plex não está ligado.',
    'plex-failed': 'O Plex não aceitou o login. Tenta outra vez.',
    'plex-not-user': 'Essa conta Plex não usa o servidor da CozyAlley.',
    'plex-link-login': 'Para ligar o Plex, entra primeiro com o Discord.',
}

/** The reason the Discord login sent the browser back (?login=...), once. */
function takeLoginError() {
    const params = new URLSearchParams(location.search)
    const reason = params.get('login')
    if (!reason) return null
    history.replaceState(null, '', location.pathname + location.hash)
    return LOGIN_ERRORS[reason] ?? 'O login falhou.'
}

async function renderLogin(error) {
    if (cleanup) cleanup(), (cleanup = null)
    error ??= takeLoginError()
    let options = { password: true, discord: false, plex: false }
    try {
        options = await api('GET', '/api/auth/options')
    } catch {}
    if (options.recapOnly) recapOnly = true
    const errorEl = h('p', { class: 'error-text small' }, error ?? '')
    const discord = options.discord && h('a', { class: 'button discord', href: recapOnly ? '/api/auth/discord?to=recap' : '/api/auth/discord' }, 'Entrar com Discord')
    const plex = options.plex && h('a', { class: 'button plex', href: '/api/auth/plex' }, 'Entrar com Plex')
    if (recapOnly) {
        app.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card login-box recap-login' },
            h('div', { class: 'recap-kicker' }, 'COZYALLEY RECAP'),
            h('h1', {}, 'O teu ano na CozyAlley'),
            h('p', { class: 'muted small' }, options.plex ? 'Entra com o Discord, com o Plex, ou com os dois: cada um mostra a sua parte do ano.' : 'Entra com o Discord para veres o teu ano.'),
            discord,
            plex,
            !discord && !plex && h('p', { class: 'muted small' }, 'O login não está configurado.'),
            errorEl,
        )))
        return
    }
    if (!options.password) {
        app.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card login-box' }, h('h1', {}, 'CozyAlley Bot'), h('p', { class: 'muted small' }, 'Painel do servidor'), discord, plex && h('p', { class: 'muted small or' }, 'Só usas o Plex? Vê o teu recap:'), plex, errorEl)))
        return
    }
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
                    await api('POST', '/api/login', { user: user.value, password: password.value })
                    me = await api('GET', '/api/me')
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
        discord,
        plex,
        (discord || plex) && h('p', { class: 'muted small or' }, 'ou com utilizador e password'),
        h('label', {}, 'Utilizador', user),
        h('label', {}, 'Password', password),
        button,
        errorEl,
    )
    app.replaceChildren(h('div', { class: 'login' }, form))
    if (!discord) password.focus()
}

const PAGES = [
    ['status', 'Estado'],
    ['db', 'Base de dados'],
    ['stats', 'Estatísticas'],
    ['recap', 'Recap'],
    ['perfil', 'Perfis'],
    ['config', 'Configurações'],
    ['backups', 'Backups'],
    ['logs', 'Logs'],
]

const MEMBER_PAGES = [['recap', 'Recap'], ['perfil', 'O meu perfil']] // what members who aren't mods can open

function logoutButton() {
    return h('button', {
        onclick: async () => {
            await api('POST', '/api/logout').catch(() => {})
            me = null
            renderLogin()
        },
    }, 'Sair')
}

function layout(active, content) {
    if (recapOnly || me?.role === 'plex') {
        app.replaceChildren(
            h('div', { class: 'recap-layout' },
                h('header', { class: 'recap-top' },
                    h('a', { class: 'recap-brand', href: '#/recap' }, 'CozyAlley ', h('span', {}, 'Recap')),
                    h('div', { class: 'row' },
                        me?.avatar && h('img', { src: me.avatar, width: 24, height: 24, alt: '', class: 'recap-me' }),
                        h('span', { class: 'muted small' }, me?.user ?? ''),
                        me?.role === 'plex' && h('span', { class: 'badge plex' }, 'Plex'),
                        me?.id && me?.role !== 'plex' && h('a', { class: 'button', href: '#/perfil' }, 'Perfil'),
                        me?.full && !location.host.startsWith('recap.') && h('a', { class: 'button', href: '/#/status' }, 'Painel'),
                        logoutButton(),
                    ),
                ),
                h('main', {}, content),
            ),
        )
        return
    }
    const pages = me?.full ? PAGES : MEMBER_PAGES
    const nav = h('nav', { class: 'nav' }, pages.map(([id, label]) => h('a', { href: `#/${id}`, class: id === active ? 'active' : null }, label)))
    const logout = logoutButton()
    app.replaceChildren(
        h('div', { class: 'layout' },
            h('aside', { class: 'sidebar' },
                h('div', { class: 'brand' }, h('div', {}, 'CozyAlley Bot', h('small', {}, 'Painel'))),
                nav,
                h('div', { class: 'spacer' }),
                h('div', { class: 'who' },
                    me?.avatar && h('img', { src: me.avatar, width: 20, height: 20, alt: '' }),
                    h('span', {}, `Sessão: ${me?.user ?? ''}`),
                    me?.role === 'mod' && h('span', { class: 'badge accent' }, 'mod'),
                ),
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
            me = await api('GET', '/api/me')
        } catch {
            return
        }
    }
    const [page, ...rest] = location.hash.replace(/^#\/?/, '').split('/')
    const recapPages = { recap: recapPage, plexano: plexServerPage, perfil: profilePage }
    const pages = me.full && !recapOnly
        ? { status: statusPage, db: dbPage, stats: statsPage, ...recapPages, config: configPage, backups: backupsPage, logs: logsPage }
        : recapPages
    const render = pages[page] ?? (me.full && !recapOnly ? statusPage : recapPage)
    try {
        await render(rest.map(decodeURIComponent))
    } catch (err) {
        if (me) layout(page, h('div', { class: 'card error-text' }, err.message))
    }
}

// ---- Profiles: your own, or anyone's for mods (lib/profile.js) -------------------------------

const PROFILE_GENDERS = [['', '—'], ['m', 'Masculino'], ['f', 'Feminino']]
const PROFILE_LANGUAGES = [['', '—'], ['pt', 'Português'], ['en', 'English']]

/** Mods: a box to find a member by name and open their profile. */
function profileSearch() {
    const results = h('div', { class: 'row wrap', style: 'margin-top:8px' })
    let timer
    const input = h('input', { type: 'search', placeholder: 'Procurar membro pelo nome ou ID…', style: 'width:100%;max-width:420px' })
    input.addEventListener('input', () => {
        clearTimeout(timer)
        timer = setTimeout(async () => {
            const q = input.value.trim()
            if (q.length < 2) return results.replaceChildren()
            const found = await api('GET', `/api/profile-search?q=${encodeURIComponent(q)}`).catch((err) => (toast(err.message, 'error'), []))
            results.replaceChildren(...(found.length
                ? found.map((m) => h('a', { class: 'button', href: `#/perfil/${m.id}` }, m.avatar && h('img', { src: m.avatar, width: 18, height: 18, alt: '', style: 'border-radius:50%;margin-right:6px;vertical-align:middle' }), m.name))
                : [h('span', { class: 'muted small' }, 'Ninguém encontrado')]))
        }, 300)
    })
    return h('div', { class: 'card' }, h('div', { class: 'field-label' }, h('span', {}, 'Editar o perfil de outro membro')), input, results)
}

async function profilePage([id] = []) {
    const target = id ?? (me?.id ? 'me' : null)
    const mod = Boolean(me?.full)
    const head = h('h1', {}, mod && id ? 'Perfil' : 'O meu perfil')
    if (!target) return layout('perfil', [h('h1', {}, 'Perfis'), profileSearch(), h('p', { class: 'muted' }, 'Esta sessão não tem conta do Discord: procura o membro cujo perfil queres editar.')])

    const data = await api('GET', `/api/profile/${encodeURIComponent(target)}`)
    const p = data.profile
    const draft = { ...p }
    const set = (key) => (v) => (draft[key] = v)
    const select = (key, options) => {
        const el = h('select', {}, options.map(([value, label]) => h('option', { value }, label)))
        el.value = p[key] ?? ''
        el.addEventListener('change', () => (draft[key] = el.value || null))
        return el
    }
    const birthdayLocked = !data.mod && Boolean(p.birthday)
    const birthday = h('input', { type: 'date', value: p.birthday ?? '', max: new Date().toISOString().slice(0, 10), disabled: birthdayLocked })
    birthday.addEventListener('input', () => (draft.birthday = birthday.value || null))
    const counter = h('span', { class: 'muted small' })
    const description = textArea(p.description ?? '', (v) => {
        draft.description = v.trim() ? v : null
        counter.textContent = `${v.length}/${data.limits.description}`
    }, { maxlength: data.limits.description, rows: 5 })
    counter.textContent = `${(p.description ?? '').length}/${data.limits.description}`

    const save = h('button', {
        class: 'primary',
        onclick: async () => {
            const changes = {}
            for (const key of Object.keys(p)) if ((draft[key] ?? null) !== (p[key] ?? null)) changes[key] = draft[key] ?? '-'
            if (!Object.keys(changes).length) return toast('Não há nada para guardar')
            save.disabled = true
            try {
                await api('PUT', `/api/profile/${encodeURIComponent(target)}`, { changes })
                toast('Perfil guardado')
                await profilePage(id ? [id] : [])
            } catch (err) {
                toast(err.message, 'error')
                save.disabled = false
            }
        },
    }, 'Guardar')

    const who = h('div', { class: 'row' },
        data.avatar && h('img', { src: data.avatar, width: 40, height: 40, alt: '', style: 'border-radius:50%' }),
        h('div', {}, h('strong', {}, data.name), h('div', { class: 'muted small' }, data.self ? 'O teu perfil' : `Perfil de outro membro (${data.id})`)),
    )
    const form = data.started
        ? h('div', { class: 'card' },
            who,
            h('div', { class: 'fields', style: 'margin-top:12px' },
                field('Género', null, select('gender', PROFILE_GENDERS)),
                field('De onde és', null, textInput(p.location ?? '', (v) => set('location')(v.trim() || null), { maxlength: data.limits.location })),
                field('Data de nascimento', birthdayLocked ? 'Já está definida: só um mod a pode mudar (dá o bónus de XP de aniversário)' : 'Dá o bónus de XP de aniversário', birthday),
                field('Idioma', 'O idioma das DMs do bot', select('language', PROFILE_LANGUAGES)),
                field('Linktree', 'O nome de utilizador ou o link', textInput(p.linktree ?? '', (v) => set('linktree')(v.trim() || null), { placeholder: 'ex.: o.meu.nome' })),
            ),
            field('Descrição', 'Aparece no !profile', h('div', {}, description, counter)),
            h('div', { class: 'row', style: 'margin-top:12px' }, save, h('span', { class: 'muted small' }, `Também no Discord: !editprofile <campo> <valor>${data.mod ? ' (mods: !editprofile @membro <campo> <valor>)' : ''}`)),
        )
        : h('div', { class: 'card' }, who, h('p', { class: 'muted' }, 'Ainda não começou o inquérito de boas-vindas, por isso não tem perfil.'))

    layout('perfil', [head, mod && profileSearch(), form])
}

// ---- Status --------------------------------------------------------------------------------

async function statusPage() {
    const container = h('div')
    layout('status', [h('div', { class: 'row between' }, h('h1', {}, 'Estado'), restartButton()), container, configCheckCard()])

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

/** "Configuração": checks that the channels, categories, roles and permissions in config.js still work. */
function configCheckCard() {
    const body = h('div', {}, h('p', { class: 'muted' }, 'A verificar…'))
    const button = h('button', { onclick: () => run() }, 'Verificar outra vez')
    const LEVEL = { error: ['error', 'erro'], warn: ['warn', 'aviso'], ok: ['ok', 'OK'] }
    const row = (r) => h('tr', {},
        h('td', {}, h('span', { class: `badge ${LEVEL[r.level][0]}` }, LEVEL[r.level][1])),
        h('td', {}, h('code', {}, r.where)),
        h('td', {}, r.text),
    )
    const table = (rows) => h('div', { class: 'table-wrap' }, h('table', {}, h('tbody', {}, rows.map(row))))

    async function run() {
        button.disabled = true
        try {
            const r = await api('GET', '/api/config/check')
            const problems = r.results.filter((x) => x.level !== 'ok')
            const ok = r.results.filter((x) => x.level === 'ok')
            const errors = problems.filter((x) => x.level === 'error').length
            body.replaceChildren(
                h('p', {}, problems.length
                    ? h('span', {}, h('span', { class: `dot ${errors ? 'error' : ''}` }), `${problems.length} problema(s) em ${r.results.length} verificações`)
                    : h('span', {}, h('span', { class: 'dot ok' }), `Tudo bem: ${r.results.length} verificações${r.guild ? ` em ${r.guild}` : ''}`),
                h('span', { class: 'muted small' }, ` · ${fmtDate(r.checkedAt)}`)),
                problems.length ? table(problems) : null,
                ok.length ? h('details', { class: 'import-card' }, h('summary', { class: 'muted' }, `Ver as ${ok.length} que estão OK`), table(ok)) : null,
            )
        } catch (err) {
            body.replaceChildren(h('p', { class: 'warn-text' }, err.message))
        } finally {
            button.disabled = false
        }
    }
    run()
    return h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('h2', {}, 'Configuração'), button),
        h('p', { class: 'muted small' }, 'Confirma que os canais, categorias e cargos do config.js existem e são do tipo certo, que o bot tem as permissões de que precisa, que os cargos de rank estão abaixo do cargo do bot e que nada está perto dos limites do Discord. Também corre no arranque e uma vez por dia, e os problemas vão para o canal de erros.'),
        body,
    )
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

// Each section of config.js is edited with a form built from its shape: switches for true/false,
// number boxes, colour picker, and dropdowns of the server's channels, categories and roles for
// IDs. Changes stay in a draft until "Guardar" saves every changed section at once. Any section
// can still be edited as JSON ("Editar JSON"), for shapes the form doesn't know.

const CONFIG_TABS = [
    ['general', 'Geral'],
    ['commands', 'Comandos'],
    ['discord', 'Canais e cargos'],
    ['xp', 'XP e ranks'],
    ['survey', 'Inquérito'],
    ['recap', 'Recap'],
    ['backups', 'Backups'],
    ['logs', 'Logs e arquivos'],
    ['env', 'Ambiente'],
]

// The "Logs e arquivos" tab: a matrix, one row per kind of log and one column per destination
// (the console, then Discord channels). Each cell is a switch. Kinds not listed here (added to
// config.js later) still show, in a last group.
const LOG_ROWS = [
    ['Membros', {
        memberJoin: ['Entradas no servidor', 'Quem entra (as notícias públicas continuam)'],
        memberLeave: ['Saídas do servidor', 'Quem sai (as notícias públicas continuam)'],
        memberNick: ['Nicknames', 'Mudanças de nickname'],
        memberRoles: ['Cargos dados/tirados'],
        memberTimeout: ['Timeouts'],
        memberBan: ['Bans e unbans', 'Feitos por qualquer pessoa, também fora do bot'],
        inviteUsed: ['Convite usado ao entrar', 'Quem convidou quem'],
    }],
    ['Mensagens', {
        messageSent: ['Mensagens enviadas', 'Cada mensagem nos canais de texto'],
        messageEdit: ['Mensagens editadas', 'Antes e depois'],
        messageDelete: ['Mensagens apagadas', 'Incluindo apagar em massa'],
    }],
    ['Chamadas', {
        voiceMove: ['Entrar, sair e mudar de call'],
        voiceState: ['Mute, deafen, stream e câmara'],
        dynamicCalls: ['Calls dinâmicas', 'Criadas e apagadas'],
        music: ['Música', 'O que toca, a fila e a saída do bot'],
    }],
    ['Servidor', {
        serverChannels: ['Canais e threads', 'Criados, renomeados e apagados'],
        serverRoles: ['Cargos', 'Criados e apagados'],
        serverInvites: ['Convites', 'Criados e apagados'],
    }],
    ['Moderação e comandos', {
        moderation: ['Ban e kick pelo bot', 'Sem nenhum canal, a confirmação aparece onde se usou o comando'],
        modXp: ['XP dado/tirado por mods', '!award e !warn'],
        modEdits: ['Alts, "convidado por" e perfis', 'Alts e convites alterados por mods, e perfis editados (!editprofile e painel)'],
        commands: ['Comandos usados', 'Quem usou o quê'],
        commandDenied: ['Comandos negados', 'Sem permissão'],
    }],
    ['XP e ranks', {
        xpGain: ['XP ganho', 'No chat e em calls (muitas linhas)'],
        rankChange: ['Mudanças de rank'],
        rankSummary: ['Resumo diário dos ranks'],
    }],
    ['Inquérito', {
        survey: ['Inquérito', 'Começado, respostas e concluído'],
        surveyKick: ['Expulsos sem inquérito', 'Não o acabaram a tempo'],
    }],
    ['DMs', {
        dmSent: ['DMs enviadas pelo bot', 'Boas-vindas, aniversários, recap, avisos de descida de rank e !dm (uma linha por DM)'],
        dmFailed: ['DMs que não chegaram', 'DMs fechadas ou desligadas'],
        dmReceived: ['DMs recebidas', 'O que os membros escrevem ao bot'],
    }],
    ['Painel web', {
        webLogin: ['Logins', 'Password e Discord, incluindo os falhados'],
        webSettings: ['Definições alteradas', 'No painel e com !status, exportar e importar, e pedidos de reinício'],
        webDb: ['Edições à base de dados', 'Adicionar, editar e apagar documentos, convites e alts'],
        backups: ['Backups', 'Criar, enviar, restaurar e apagar'],
    }],
    ['Sistema', {
        system: ['Arranque e ligações', 'Arranque, Discord, MongoDB, importações e limpezas'],
        version: ['Versão e atualizações'],
        rateLimits: ['Rate limits', 'Esperas por causa dos limites do Discord'],
        warnings: ['Avisos', 'Coisas que falharam mas não são erros'],
        errors: ['Erros', 'Na consola aparecem sempre'],
    }],
    ['Arquivos (cópias em texto)', {
        archiveSurveys: ['Inquéritos acabados', 'Um .txt por inquérito. Sem nenhum canal, o canal é apagado sem cópia'],
        archiveCalls: ['Chats de calls apagadas', 'Um .txt por chat. Sem nenhum canal, o chat é apagado sem cópia'],
        archiveDms: ['DMs (conversa completa)', 'Cada DM enviada e recebida, por inteiro'],
    }],
]
// Mods-only channels the bot finds or creates by name ("auto:" in config.js)
const AUTO_CHANNELS = { 'auto:dm-log': '📬│dm-log', 'auto:survey-backups': '📁│survey-backups', 'auto:call-backups': '📁│call-backups' }
const noConsole = (key) => key.startsWith('archive')

/** logging: the matrix. */
function editLogging(section, draft, onChange, ctx) {
    const known = new Set(LOG_ROWS.flatMap(([, keys]) => Object.keys(keys)))
    const rest = Object.fromEntries(Object.keys(draft).filter((k) => !known.has(k)).map((k) => [k, [k]]))
    const groups = (Object.keys(rest).length ? [...LOG_ROWS, ['Outros', rest]] : LOG_ROWS)
        .map(([title, keys]) => [title, Object.entries(keys).filter(([key]) => key in draft)])
        .filter(([, rows]) => rows.length)
    const extra = [] // columns added here that no row uses yet
    const el = h('div', { class: 'log-matrix' })
    const nameOf = (ref) => AUTO_CHANNELS[ref] ?? ctx.lookup.get?.(ref)?.name ?? null

    function columns() {
        const refs = []
        for (const [, rows] of groups) for (const [key] of rows) for (const ref of draft[key].channels) if (!refs.includes(ref)) refs.push(ref)
        for (const ref of extra) if (!refs.includes(ref)) refs.push(ref)
        return refs
    }
    function emit() {
        onChange(draft)
        render()
    }
    function setCell(key, ref, on) {
        const route = draft[key]
        if (ref === 'console') route.console = on
        else route.channels = on ? [...route.channels.filter((r) => r !== ref), ref] : route.channels.filter((r) => r !== ref)
        emit()
    }
    function removeColumn(ref) {
        const used = Object.values(draft).filter((r) => r.channels.includes(ref)).length
        if (used && !confirm(`Tirar ${nameOf(ref) ?? ref} de ${used} tipo(s) de log?`)) return
        for (const route of Object.values(draft)) route.channels = route.channels.filter((r) => r !== ref)
        extra.splice(0, extra.length, ...extra.filter((r) => r !== ref))
        emit()
    }
    function addPicker(cols) {
        const textChannels = (ctx.lookup.items ?? []).filter((i) => i.type === 'channel' && [0, 5].includes(i.typeCode ?? 0) && !cols.includes(i.id))
        const select = h('select', { class: 'picker', 'aria-label': 'Adicionar canal como coluna' },
            h('option', { value: '' }, '+ Adicionar canal…'),
            Object.entries(AUTO_CHANNELS).filter(([ref]) => !cols.includes(ref)).map(([ref, name]) => h('option', { value: ref }, `${name} (só mods, criado se faltar)`)),
            textChannels.map((i) => h('option', { value: i.id }, i.name)),
            h('option', { value: '__other__' }, 'Outro ID…'),
        )
        select.addEventListener('change', () => {
            let ref = select.value
            if (ref === '__other__') {
                ref = prompt('ID do canal:')?.trim() ?? ''
                if (ref && !SNOWFLAKE.test(ref)) {
                    toast('ID inválido', 'error')
                    ref = ''
                }
            }
            if (ref) {
                extra.push(ref)
                render()
            } else select.value = ''
        })
        return select
    }
    function cell(key, ref, label) {
        const route = draft[key]
        if (ref === 'console' && noConsole(key)) return h('td', { class: 'na', title: 'Os arquivos não têm linha na consola' }, '—')
        const locked = ref === 'console' && key === 'errors'
        const on = ref === 'console' ? route.console : route.channels.includes(ref)
        const input = h('input', { type: 'checkbox', checked: on, disabled: locked, 'aria-label': `${label} → ${ref === 'console' ? 'consola' : (nameOf(ref) ?? ref)}`, onchange: () => setCell(key, ref, input.checked) })
        return h('td', {}, h('label', { class: `switch${locked ? ' locked' : ''}`, title: locked ? 'Os erros aparecem sempre na consola' : null }, input, h('span', { class: 'slider', 'aria-hidden': 'true' })))
    }
    function render() {
        const cols = columns()
        const head = h('tr', {},
            h('th', { class: 'what' }, 'Tipo de informação'),
            h('th', {}, h('div', { class: 'col' }, 'Consola', h('span', { class: 'muted small' }, '+ página Logs'))),
            cols.map((ref) => {
                const name = nameOf(ref)
                return h('th', { title: ref }, h('div', { class: 'col' },
                    name ? h('span', {}, name) : h('span', { class: 'error-text' }, `⚠ ${ref}`),
                    h('span', { class: 'muted small' }, ref in AUTO_CHANNELS ? 'só mods' : name ? 'canal' : 'canal desconhecido'),
                    h('button', { class: 'link-btn', onclick: () => removeColumn(ref) }, 'remover'),
                ))
            }),
            h('th', { class: 'num' }, 'Destinos'),
        )
        const body = groups.flatMap(([title, rows]) => [
            h('tr', { class: 'group' }, h('td', { class: 'what' }, title), h('td', { colspan: cols.length + 2 })),
            ...rows.map(([key, [label, hint]]) => {
                const route = draft[key]
                const channelCount = route.channels.length
                const total = channelCount + (route.console && !noConsole(key) ? 1 : 0)
                return h('tr', {},
                    h('td', { class: 'what' }, h('span', { class: 'label' }, label), hint && h('span', { class: 'muted small' }, hint)),
                    cell(key, 'console', label),
                    cols.map((ref) => cell(key, ref, label)),
                    h('td', { class: `num ${channelCount > 1 ? 'warn-text' : 'muted'}`, title: channelCount > 1 ? 'Vai para mais do que um canal' : null }, total ? String(total) : 'desligado'),
                )
            }),
        ])
        el.replaceChildren(
            h('div', { class: 'row between', style: 'margin-bottom:10px' },
                h('span', { class: 'muted small' }, 'Cada linha é um tipo de informação, cada coluna um destino. Uma linha pode ir para vários canais.'),
                addPicker(cols),
            ),
            h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, head), h('tbody', {}, body))),
        )
    }
    render()
    return { el }
}

/** presence: the bot's status in Discord. */
const PRESENCE_LABELS = {
    status: [['online', 'Online'], ['idle', 'Ausente'], ['dnd', 'Não incomodar'], ['invisible', 'Invisível']],
    activity: [['playing', 'A jogar…'], ['watching', 'A ver…'], ['listening', 'A ouvir…'], ['competing', 'A competir em…'], ['custom', 'Estado personalizado (só o texto)'], ['none', 'Nenhuma']],
}
function editPresence(section, draft, onChange) {
    const set = (key) => (value) => {
        draft[key] = value
        onChange(draft)
    }
    const select = (key) => {
        const el = h('select', {}, PRESENCE_LABELS[key].map(([value, label]) => h('option', { value }, label)))
        el.value = draft[key]
        el.addEventListener('change', () => set(key)(el.value))
        return el
    }
    return {
        el: h('div', { class: 'fields' },
            field('Estado', null, select('status')),
            field('Atividade', null, select('activity')),
            field('Texto', 'Ex.: cozyalley.net. Também se muda com !status', textInput(draft.text, set('text'), { maxlength: 128 })),
        ),
    }
}

// Labels for the keys inside sections: [label, hint]. Keys not listed show the key itself.
const FIELD_LABELS = {
    plex: {
        enabled: ['Plex no recap', 'Desligado, o recap fica só com o Discord'],
        url: ['Endereço do Tautulli', 'Onde o bot lê o histórico do Plex (na rede local)'],
        apiKey: ['Chave da API do Tautulli', 'Tautulli → Settings → Web Interface → API Key. Fica escondida depois de guardada'],
        plexLogin: ['Entrar com Plex', 'Quem só usa o Plex pode entrar com a conta Plex e ver o seu recap'],
        serverPage: ['Página do servidor', '"O ano da CozyAlley no Plex": o top de filmes, séries e de quem mais viu'],
        minHours: ['Mínimo de horas no ano', 'Abaixo disto a pessoa não tem a parte do Plex'],
        libraries: ['Bibliotecas que contam', 'Tudo marcado = todas, incluindo as que se criarem depois'],
    },
    features: {
        'dynamic-calls': ['Chamadas dinâmicas', 'Cria e apaga chamadas, chats e cargos'],
        survey: ['Inquérito de boas-vindas', 'Canais de inquérito para novos membros'],
        'server-log': ['Logs do servidor', 'Notícias de entradas/saídas e logs de mensagens, chamadas e convites'],
        xp: ['XP', 'XP de chat e de chamadas'],
        'activity-log': ['Registo de atividade', 'Escreve membros, mensagens, voz, etc. nos logs da consola'],
        backup: ['Backups automáticos', 'Backup periódico da base de dados'],
        'dm-log': ['Log de DMs recebidas', 'Regista as DMs que os membros enviam ao bot (onde, em Logs e arquivos)'],
    },
    channels: {
        goodNews: ['Boas notícias', 'Onde se anunciam as entradas'],
        badNews: ['Más notícias', 'Onde se anunciam as saídas'],
        createCall: ['Criar chamada', 'Canal de voz que cria uma chamada nova ao entrar'],
        reportsName: ['Nome do canal de reports', 'Nome (não ID) do canal de reports e sugestões'],
    },
    categories: {
        createCall: ['Criar chamada', 'Categoria do canal "criar chamada"'],
        calls: ['Chamadas', 'Onde ficam as chamadas criadas'],
        thematicChats: ['Chats temáticos'],
        survey: ['Inquéritos', 'Onde ficam os canais de inquérito'],
    },
    roles: {
        everyone: ['@everyone'],
        mod: ['Moderadores'],
        ranks: ['Cargos dos ranks'],
    },
    rankStreak: {
        enabled: ['Ligado'],
        perDay: ['Bónus por dia', '0.003 = +0,3% de XP por cada dia sem descer de rank'],
        max: ['Multiplicador máximo', '1.3 = no máximo +30% de XP'],
        fromRank: ['A partir do rank', '3 = Silver. Abaixo disto não há streak'],
    },
    rankWarning: {
        enabled: ['Ligado', 'Envia a DM de aviso na atualização diária dos ranks'],
        fromRank: ['A partir do rank', '2 = Bronze. Abaixo disto não há aviso'],
        daysAhead: ['Dias de antecedência', 'Avisa se vai descer nas próximas N atualizações diárias (1-7)'],
        paceDays: ['Ritmo dos últimos (dias)', 'O ritmo é a média de XP por dia neste período (1-30)'],
        cooldownDays: ['Intervalo entre avisos (dias)', 'No máximo um aviso a cada N dias por membro (1-90)'],
    },
    survey: {
        kickAfterDays: ['Expulsar ao fim de (dias)', 'Quem não acabar o inquérito neste tempo é expulso (pode voltar com um convite). 0 = nunca'],
        channelName: ['Nome do canal', 'O canal privado de cada membro novo, na categoria dos inquéritos'],
        modsCanSee: ['Mods veem o canal', 'O cargo de moderador vê e escreve nos canais do inquérito'],
        jokes: ['Resposta a brincar', 'Se alguém escrever literalmente "qualquer coisa para acabar", o bot goza um bocadinho'],
    },
    recap: {
        enabled: ['Recap ligado', 'Os membros veem os seus recaps no painel e com /recap'],
        openDay: ['Abre no dia (dezembro)', 'O recap do ano abre neste dia de dezembro. Até lá só os mods o veem'],
        openHour: ['Abre à hora', 'Hora do servidor (Lisboa)'],
        dm: ['DM a 1 de janeiro', 'Envia o recap por DM'],
        dmHour: ['Hora da DM', 'A partir desta hora de 1 de janeiro (as que falharem seguem até dia 7)'],
        dmMinRank: ['Rank mínimo para a DM', '3 = Silver. Abaixo disto só recebe quem a ligar com /recap dm:on'],
        minMessages: ['Mínimo de mensagens', 'Só há DM para um ano com pelo menos estas mensagens…'],
        minCallHours: ['Mínimo de horas em call', '…ou estas horas em call'],
    },
    daily: {
        xp: ['XP por !daily'],
        birthdayMultiplier: ['Multiplicador no dia de anos'],
        supporterMultiplier: ['Multiplicador para apoiantes', 'CozyAlley Plus e Nitro Boosters. Com o de anos, multiplicam-se'],
        perDay: ['Um por dia de calendário', 'Ligado: reinicia todos os dias à hora abaixo. Desligado: de X em X horas desde o último'],
        timeZone: ['Fuso horário', 'Para o "um por dia". Ex.: Europe/Lisbon, Europe/London, America/Sao_Paulo'],
        resetHour: ['Hora a que o dia começa', 'Para o "um por dia". 0 = meia-noite'],
        cooldownHours: ['Horas entre !daily', 'Quando não é "um por dia"'],
        streak: ['Bónus por dias seguidos', 'XP extra para quem faz o !daily em dias seguidos. Falhar um dia recomeça a série'],
        streakXp: ['XP extra por dia seguido', '5 = +5 no 2.º dia, +10 no 3.º… Os multiplicadores não se aplicam ao bónus'],
        streakMaxXp: ['Máximo do bónus (XP)', 'O bónus para de crescer aqui. 0 = sem limite'],
    },
    eightBall: {
        complicatedChance: ['"Complicado" (%)', 'Percentagem de respostas "Complicado". O resto divide-se entre Sim e Não'],
        cooldownSeconds: ['Espera (segundos)', 'Para todo o servidor, depois de cada resposta'],
    },
    bet: {
        amount: ['XP apostado', 'Quanto põe cada jogador para receber cartas, e outra vez para ficar. 0 = o valor de um !daily'],
        joinSeconds: ['Tempo para entrar (segundos)', 'Para entrar na aposta e para carregar em "Dobrar"'],
        maxPlayers: ['Máximo de jogadores', 'Até 20, para as cartas chegarem e a mesa caber na mensagem'],
        decideSeconds: ['Tempo para decidir (segundos)', 'Para ver as cartas e ficar ou desistir. Quem não responder desiste'],
        maxDoubles: ['Máximo de vezes a dobrar', 'Seguidas, na mesma aposta. 0 = não se pode dobrar'],
        cooldownSeconds: ['Espera (segundos)', 'Para todo o servidor, depois de cada aposta'],
    },
    whoSaid: {
        minLength: ['Tamanho mínimo (caracteres)', 'Só mensagens com pelo menos isto, para não aparecerem frases curtas'],
        reward: ['Prémio (XP)', 'Para o primeiro que acertar. 0 = sem XP'],
        seconds: ['Tempo para adivinhar (segundos)'],
        minAgeDays: ['Mensagens com mais de (dias)', 'Só aparecem mensagens mais antigas do que isto'],
        cooldownSeconds: ['Espera (segundos)', 'Para todo o servidor, depois de cada jogo'],
        hideRemoved: ['Esconder mensagens removidas', 'Não mostra "One message removed from a suspended account" nem mensagens de contas apagadas'],
        authorCanPlay: ['O autor também pode adivinhar', 'Desligado: quem escreveu a mensagem não pode responder'],
    },
    wyr: {
        seconds: ['Tempo para votar (segundos)'],
        cooldownSeconds: ['Espera (segundos)', 'Para todo o servidor, depois de cada votação'],
    },
    backup: {
        intervalHours: ['Intervalo (horas)', '24 = diário, 168 = semanal'],
        keep: ['Backups guardados', 'Os mais antigos são apagados'],
    },
}
const fieldLabel = (section, key) => FIELD_LABELS[section]?.[key] ?? [key]

// What each ID field picks from: 'channel', 'category' or 'role'.
const ID_SECTIONS = { channels: 'channel', categories: 'category', roles: 'role' }

const clone = (v) => structuredClone(v)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ---- Field widgets: each takes the current value and an onChange(newValue) callback ----

function field(label, hint, control, opts = {}) {
    return h('div', { class: `field${opts.inline ? ' inline' : ''}` },
        h('div', { class: 'field-label' }, h('span', {}, label), hint && h('span', { class: 'muted small' }, hint)),
        h('div', { class: 'field-control' }, control),
    )
}

function toggleInput(value, onChange) {
    const input = h('input', { type: 'checkbox', checked: value, onchange: () => onChange(input.checked) })
    return h('label', { class: 'switch' }, input, h('span', { class: 'slider', 'aria-hidden': 'true' }))
}

function textInput(value, onChange, attrs = {}) {
    return h('input', { type: 'text', value: value ?? '', ...attrs, oninput: (e) => onChange(e.target.value) })
}

/** A number box. Empty gives `undefined` when `optional`, else the box is marked invalid. */
function numberInput(value, onChange, { optional = false, placeholder, min, step = 'any', title } = {}) {
    const input = h('input', { type: 'number', class: 'num', value: value ?? '', placeholder, min, step, title })
    input.addEventListener('input', () => {
        const raw = input.value.trim()
        if (raw === '') {
            input.classList.toggle('invalid', !optional)
            return onChange(optional ? undefined : NaN)
        }
        const n = Number(raw)
        input.classList.toggle('invalid', !Number.isFinite(n))
        onChange(n)
    })
    return input
}

function colorInput(value, onChange) {
    const hex = (n) => `#${Number(n).toString(16).padStart(6, '0')}`
    const text = h('input', { type: 'text', class: 'mono', value: hex(value), size: 8, maxlength: 7 })
    const picker = h('input', { type: 'color', value: hex(value) })
    picker.addEventListener('input', () => {
        text.value = picker.value
        text.classList.remove('invalid')
        onChange(parseInt(picker.value.slice(1), 16))
    })
    text.addEventListener('input', () => {
        const ok = /^#?[0-9a-f]{6}$/i.test(text.value.trim())
        text.classList.toggle('invalid', !ok)
        if (!ok) return onChange(NaN)
        const v = text.value.trim().replace(/^#?/, '#')
        picker.value = v
        onChange(parseInt(v.slice(1), 16))
    })
    return h('div', { class: 'row' }, picker, text)
}

/**
 * A dropdown of the server's channels, categories or roles. Keeps unknown IDs (shown as such),
 * lets you type any other ID, and falls back to a text box when the bot can't list the server.
 */
function idPicker(value, type, onChange, lookup, { nullable = false } = {}) {
    const items = (lookup.items ?? []).filter((item) => item.type === type)
    if (!items.length) {
        const input = textInput(value, (v) => {
            const id = v.trim()
            input.classList.toggle('invalid', id ? !SNOWFLAKE.test(id) : !nullable)
            onChange(id || (nullable ? null : ''))
        }, { class: 'mono', placeholder: nullable ? '(nenhum)' : 'ID' })
        return input
    }
    const multiGuild = new Set(items.map((i) => i.guild)).size > 1
    const OTHER = '__other__'
    const select = h('select', { class: 'picker' })

    function fill(current) {
        const options = []
        if (nullable) options.push(h('option', { value: '' }, '(nenhum)'))
        if (current && !lookup.has(current)) options.push(h('option', { value: current }, `⚠ ID desconhecido: ${current}`))
        if (!current && !nullable) options.push(h('option', { value: '' }, '(escolhe…)'))
        const groups = new Map()
        for (const item of items) {
            const group = multiGuild ? item.guild : ''
            if (!groups.has(group)) groups.set(group, [])
            const extra = type === 'channel' && item.kind !== 'canal de texto' ? ` (${item.kind})` : ''
            groups.get(group).push(h('option', { value: item.id }, item.name + extra))
        }
        for (const [group, list] of groups) options.push(group ? h('optgroup', { label: group }, list) : list)
        options.push(h('option', { value: OTHER }, 'Outro ID…'))
        select.replaceChildren(...options.flat())
        select.value = current ?? ''
        select.classList.toggle('invalid', Boolean(current) && !lookup.has(current))
    }
    fill(value)
    select.addEventListener('change', () => {
        if (select.value === OTHER) {
            const id = prompt('ID do Discord:', value ?? '')?.trim()
            if (id && SNOWFLAKE.test(id)) value = id
            else if (id) toast('ID inválido', 'error')
            fill(value)
        } else value = select.value || (nullable ? null : '')
        onChange(value)
    })
    return select
}

// ---- Section editors: each returns { el, value() } where value() gives the value to save ----

function editScalar(section, draft, onChange) {
    const set = (v) => onChange(v)
    if (typeof draft === 'boolean') return { el: field(section.title, section.description, toggleInput(draft, set), { inline: true }) }
    if (section.key === 'color') return { el: field(section.title, section.description, colorInput(draft, set)) }
    if (typeof draft === 'number') return { el: field(section.title, section.description, numberInput(draft, set, { min: 0 })) }
    return { el: field(section.title, section.description, textInput(draft, set, { class: section.key === 'prefix' ? 'mono short' : '' })) }
}

/** An object of plain values: one field per key. */
function editObject(section, draft, onChange, ctx) {
    const idType = ID_SECTIONS[section.key]
    const fields = Object.entries(draft).map(([key, value]) => {
        const [label, hint] = fieldLabel(section.key, key)
        const set = (v) => {
            draft[key] = v
            onChange(draft)
        }
        let control
        if (typeof value === 'boolean') return field(label, hint, toggleInput(value, set), { inline: true })
        if (typeof value === 'number') {
            const whole = key === 'keep' || section.key === 'recap' || GAME_SECTIONS.includes(section.key)
            control = numberInput(value, set, { min: section.key === 'recap' || GAME_SECTIONS.includes(section.key) ? 0 : 1, step: whole ? 1 : 'any' })
        }
        else if (Array.isArray(value) && idType) control = editIdList(section, value, idType, set, ctx)
        else if (idType && (value === null || SNOWFLAKE.test(value))) control = idPicker(value, idType, set, ctx.lookup, { nullable: value === null })
        else if (typeof value === 'string') control = textInput(value, set)
        else return field(label, hint, h('span', { class: 'muted small' }, 'Edita em JSON'))
        return field(label, hint, control)
    })
    return { el: h('div', { class: section.key === 'features' ? 'fields switches' : 'fields' }, fields) }
}

/** roles.ranks: one role per rank, labelled with the rank names. */
function editIdList(section, list, type, onChange, ctx) {
    const names = ctx.rankNames
    return h('div', { class: 'fields nested' }, list.map((id, i) =>
        field(names[i] ?? `Rank ${i + 1}`, null, idPicker(id, type, (v) => {
            list[i] = v
            onChange(list)
        }, ctx.lookup)),
    ))
}

/** rankRequirements: a table, one row per rank. Empty boxes leave the requirement out. */
function editRanks(section, draft, onChange) {
    const cols = [
        ['total', 'XP total'],
        ['call', 'XP chamadas'],
        ['chat', 'XP chat'],
        ['recent.xp', 'XP recente'],
        ['recent.days', 'nos últimos (dias)'],
    ]
    const get = (rank, path) => path.split('.').reduce((o, k) => o?.[k], rank)
    function set(rank, path, v) {
        const [a, b] = path.split('.')
        if (!b) {
            if (v === undefined) delete rank[a]
            else rank[a] = v
        } else {
            rank[a] = { ...rank[a] }
            if (v === undefined) delete rank[a][b]
            else rank[a][b] = v
            if (!Object.keys(rank[a]).length) delete rank[a]
        }
        onChange(draft)
    }
    const rows = draft.map((rank, i) => h('tr', { style: 'cursor:default' },
        h('td', { class: 'muted' }, String(i + 1)),
        h('td', {}, textInput(rank.name, (v) => ((rank.name = v), onChange(draft)), { class: 'name' })),
        cols.map(([path]) => h('td', {}, numberInput(get(rank, path), (v) => set(rank, path, v), { optional: true, min: 0, step: 1, placeholder: '—' }))),
    ))
    return {
        el: h('div', {},
            h('div', { class: 'table-wrap' },
                h('table', { class: 'form-table' },
                    h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Nome'), cols.map(([, label]) => h('th', {}, label)))),
                    h('tbody', {}, rows),
                ),
            ),
            h('p', { class: 'muted small' }, 'Deixa vazio o que o rank não exige. "XP recente" e "dias" vão juntos.'),
        ),
        value() {
            for (const rank of draft) {
                if (!rank.name?.trim()) throw new Error('Todos os ranks precisam de nome')
                if (rank.recent && (rank.recent.xp === undefined) !== (rank.recent.days === undefined)) throw new Error(`${rank.name}: preenche "XP recente" e "dias", ou nenhum`)
            }
            return draft
        },
    }
}

/** xpChannels: rows of channel, key and XP, with add/remove. */
function editXpChannels(section, draft, onChange, ctx) {
    const rows = Object.entries(draft).map(([id, info]) => ({ id, ...info }))
    const body = h('tbody')
    const emit = () => onChange(rows)
    function render() {
        body.replaceChildren(...rows.map((row, i) => h('tr', { style: 'cursor:default' },
            h('td', {}, idPicker(row.id, 'channel', (v) => ((row.id = v), emit()), ctx.lookup)),
            h('td', {}, textInput(row.key, (v) => ((row.key = v.trim()), emit()), { class: 'mono', placeholder: 'ex.: mainChat' })),
            h('td', {}, numberInput(row.xp, (v) => {
                if (v === undefined) delete row.xp
                else row.xp = v
                emit()
            }, { optional: true, min: 0, step: 1, placeholder: String(ctx.thematicXp ?? '—'), title: 'Vazio: usa o XP dos chats temáticos' })),
            h('td', {}, h('button', { class: 'danger', title: 'Remover', onclick: () => (rows.splice(i, 1), render(), emit()) }, '✕')),
        )))
    }
    render()
    return {
        el: h('div', {},
            h('div', { class: 'table-wrap' },
                h('table', { class: 'form-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Canal'), h('th', {}, 'Chave'), h('th', {}, 'XP/mensagem'), h('th', {}, ''))), body),
            ),
            h('div', { class: 'row', style: 'margin-top:8px' },
                h('button', { onclick: () => (rows.push({ id: '', key: '' }), render(), emit()) }, '+ Adicionar canal'),
                h('span', { class: 'muted small' }, 'Sem XP: usa o XP dos chats temáticos.'),
            ),
        ),
        value() {
            const out = {}
            for (const { id, ...info } of rows) {
                if (!SNOWFLAKE.test(id)) throw new Error('Escolhe o canal em todas as linhas')
                if (!/^[A-Za-z][A-Za-z0-9]*$/.test(info.key ?? '')) throw new Error(`Chave inválida "${info.key ?? ''}" (só letras e números, a começar por letra)`)
                if (id in out) throw new Error(`O canal ${ctx.lookup.get(id)?.name ?? id} aparece duas vezes`)
                out[id] = info
            }
            const keys = Object.values(out).map((i) => i.key)
            const dup = keys.find((k, i) => keys.indexOf(k) !== i)
            if (dup) throw new Error(`A chave "${dup}" está repetida`)
            return out
        },
    }
}

const GAME_SECTIONS = ['daily', 'eightBall', 'bet', 'whoSaid', 'wyr']

/** wyr: the plain settings, and the questions as a list with two boxes each, add and remove. */
function editWyr(section, draft, onChange, ctx) {
    const { questions = [], ...plain } = draft
    const rows = questions.map((q) => ({ ...q }))
    const emit = () => onChange({ ...plain, questions: rows })
    const top = editObject(section, plain, (v) => (Object.assign(plain, v), emit()), ctx)
    const body = h('tbody')
    function render() {
        body.replaceChildren(...rows.map((q, i) => h('tr', { style: 'cursor:default' },
            h('td', { class: 'muted' }, String(i + 1)),
            h('td', {}, textInput(q.a, (v) => ((q.a = v), emit()), { maxlength: 80, placeholder: 'Opção A', style: 'width:100%' })),
            h('td', {}, textInput(q.b, (v) => ((q.b = v), emit()), { maxlength: 80, placeholder: 'Opção B', style: 'width:100%' })),
            h('td', {}, h('button', { class: 'danger', title: 'Remover', onclick: () => (rows.splice(i, 1), render(), emit()) }, '✕')),
        )))
    }
    render()
    return {
        el: h('div', {},
            top.el,
            h('h3', { style: 'margin:14px 0 6px' }, `Perguntas`),
            h('div', { class: 'table-wrap' },
                h('table', { class: 'form-table' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, '🅰️ Would you rather…'), h('th', {}, '🅱️ …or'), h('th', {}, ''))), body),
            ),
            h('div', { class: 'row', style: 'margin-top:8px' },
                h('button', { onclick: () => (rows.push({ a: '', b: '' }), render(), emit()) }, '+ Adicionar pergunta'),
                h('span', { class: 'muted small' }, 'Cada pergunta tem duas opções, até 80 caracteres cada.'),
            ),
        ),
        value() {
            const list = rows.map((q) => ({ a: (q.a ?? '').trim(), b: (q.b ?? '').trim() }))
            const bad = list.findIndex((q) => !q.a || !q.b)
            if (bad >= 0) throw new Error(`Pergunta ${bad + 1}: preenche as duas opções`)
            if (!list.length) throw new Error('Precisa de pelo menos uma pergunta')
            return { ...plain, questions: list }
        },
    }
}

const SURVEY_QUESTIONS = { gender: 'Género', location: 'De onde és', birthday: 'Data de nascimento (dá o XP de aniversário)', description: 'Descrição (aparece no !profile)' }
const SURVEY_LANGS = [['pt', 'Português'], ['en', 'English']]

/** A text box that grows with its text, for the survey's texts. */
function textArea(value, onChange, attrs = {}) {
    const lines = Math.min(Math.max(String(value ?? '').split('\n').length, 1), 6)
    const area = h('textarea', { rows: lines, spellcheck: 'true', style: 'width:100%', ...attrs }, value ?? '')
    area.addEventListener('input', () => onChange(area.value))
    return area
}

/** survey: the plain settings, each question with its switches and texts, and the other messages. */
function editSurvey(section, draft, onChange, ctx) {
    const { questions = {}, texts = {}, ...plain } = clone(draft)
    const emit = () => onChange({ ...plain, questions, texts })
    const top = editObject(section, plain, (v) => (Object.assign(plain, v), emit()), ctx)

    const langTable = (rows, obj) => h('div', { class: 'table-wrap' },
        h('table', { class: 'form-table' },
            h('thead', {}, h('tr', {}, h('th', {}, ''), SURVEY_LANGS.map(([, name]) => h('th', {}, name)))),
            h('tbody', {}, rows.map(([key, label, multi]) => h('tr', { style: 'cursor:default' },
                h('td', { class: 'muted small', style: 'white-space:nowrap' }, label),
                SURVEY_LANGS.map(([lang]) => {
                    obj[lang] ??= {}
                    const set = (v) => ((obj[lang][key] = v), emit())
                    return h('td', { style: 'min-width:240px' }, multi ? textArea(obj[lang][key], set) : textInput(obj[lang][key], set, { style: 'width:100%' }))
                }),
            ))),
        ),
    )

    const questionBlocks = Object.entries(SURVEY_QUESTIONS).map(([id, name], i) => {
        const q = (questions[id] ??= { enabled: true, skippable: true, pt: {}, en: {} })
        const set = (key) => (v) => ((q[key] = v), emit())
        return h('div', { class: 'card', style: 'margin:10px 0;padding:10px' },
            h('h4', { style: 'margin:0 0 6px' }, `${i + 1}. ${name}`),
            h('div', { class: 'fields switches' },
                field('Ligada', 'Desligada: o inquérito passa à frente', toggleInput(q.enabled, set('enabled')), { inline: true }),
                field('Pode saltar', 'Desligado: a pergunta é obrigatória', toggleInput(q.skippable, set('skippable')), { inline: true }),
            ),
            langTable([['title', 'Pergunta', true], ['hint', 'Instruções (caixa de código)', true], ['example', 'Exemplo']], q),
        )
    })

    return {
        el: h('div', {},
            top.el,
            h('h3', { style: 'margin:14px 0 6px' }, 'Perguntas'),
            h('p', { class: 'muted small' }, 'Vêm por esta ordem, depois da escolha do idioma. O número "(2/5)" é posto pelo bot conforme as perguntas ligadas. As respostas aceites (M/F, datas…) não mudam.'),
            questionBlocks,
            h('h3', { style: 'margin:14px 0 6px' }, 'Mensagens'),
            langTable([
                ['language', 'Escolha do idioma'],
                ['skipHint', 'Como saltar uma pergunta'],
                ['doneTitle', 'Mensagem final ({o} → a/o)'],
                ['doneHint', 'Dica final'],
            ], texts),
        ),
        value() {
            for (const [id, name] of Object.entries(SURVEY_QUESTIONS)) {
                for (const [lang, langName] of SURVEY_LANGS) if (!questions[id]?.[lang]?.title?.trim()) throw new Error(`${name}: falta a pergunta em ${langName}`)
            }
            for (const [lang, langName] of SURVEY_LANGS) {
                if (!texts[lang]?.language?.trim()) throw new Error(`Falta a escolha do idioma em ${langName}`)
                if (!texts[lang]?.doneTitle?.trim()) throw new Error(`Falta a mensagem final em ${langName}`)
            }
            if (!plain.channelName?.trim()) throw new Error('O canal precisa de nome')
            for (const q of Object.values(questions)) for (const [lang] of SURVEY_LANGS) for (const key of ['title', 'hint', 'example']) q[lang][key] ??= ''
            for (const [lang] of SURVEY_LANGS) for (const key of ['skipHint', 'doneHint']) texts[lang][key] ??= ''
            return { ...plain, questions, texts }
        },
    }
}

// ---- Commands tab ----

const COMMAND_CATEGORIES = {
    misc: 'Gerais',
    profile: 'Perfil e XP',
    fun: 'Jogos',
    music: 'Música',
    call: 'Chamadas',
    mod: 'Moderação',
    members: 'Gerir XP e membros',
    bot: 'Bot',
    dev: 'Testes (bot dev)',
}
const CALL_CHATS = 'calls' // the dynamic calls' chats, in a command's channels
const COMMAND_NAME = /^[a-z0-9_-]{1,32}$/
const COMMAND_ALIAS = /^[^\s<>@#`]{1,32}$/
// The games' own settings sections, shown inside their command
const GAME_OF_COMMAND = { daily: 'daily', '8ball': 'eightBall', bet: 'bet', whosaid: 'whoSaid', wyr: 'wyr' }
const openCommands = new Set() // rows left open, kept when the page redraws after saving

/** A list of chips (channels, roles…) with ✕, and a dropdown to add one. */
function chipList(ids, { nameOf, options, onChange, empty, label }) {
    const chips = ids.map((id) => h('span', { class: 'badge chip', title: id },
        nameOf(id) ?? `⚠ ${id}`, ' ',
        h('button', { class: 'link-btn', title: 'Tirar', onclick: () => onChange(ids.filter((x) => x !== id)) }, '✕'),
    ))
    const picker = h('select', { class: 'picker', 'aria-label': label },
        h('option', { value: '' }, ids.length ? '+ adicionar' : empty),
        options.filter(([id]) => !ids.includes(id)).map(([id, name]) => h('option', { value: id }, name)),
        h('option', { value: '__other__' }, 'Outro ID…'),
    )
    picker.addEventListener('change', () => {
        let id = picker.value
        if (id === '__other__') {
            id = prompt('ID:')?.trim() ?? ''
            if (id && !SNOWFLAKE.test(id)) {
                toast('ID inválido', 'error')
                id = ''
            }
        }
        if (id) onChange([...ids, id])
        else picker.value = ''
    })
    return h('div', { class: 'row wrap' }, chips, picker)
}

/**
 * commands: one row per command (on/off, name, aliases, description) and an arrow that opens its
 * settings: name, aliases and description, who can use it, in which chats, the wait, and the
 * game's own settings for the games.
 */
function editCommands(section, draft, onChange, ctx) {
    const list = ctx.commands
    const p = ctx.prefix
    const el = h('div', { class: 'commands-table' })
    const search = h('input', { type: 'search', placeholder: 'Procurar comando…', style: 'max-width:240px', oninput: () => render() })
    const items = ctx.lookup.items ?? []

    const idOf = (c) => c.id ?? c.name
    // What a command is called with the draft: saved values, else its file's
    function identity(c) {
        const s = draft[idOf(c)] ?? {}
        const d = c.defaults ?? c
        return { name: s.name || d.name, aliases: Array.isArray(s.aliases) ? s.aliases : d.aliases ?? [], description: s.description || d.description || '' }
    }
    const settingsOf = (c) => ({ enabled: true, access: 'everyone', roles: [], channels: [], cooldownSeconds: 0, ...draft[idOf(c)] })

    // Only what differs from the defaults is saved
    function set(c, key, value, { redraw = true } = {}) {
        const id = idOf(c)
        const d = c.defaults ?? c
        const defaults = { enabled: true, access: 'everyone', roles: [], channels: [], cooldownSeconds: 0, name: d.name, aliases: d.aliases ?? [], description: d.description ?? '' }
        const entry = { ...draft[id], [key]: value }
        if (same(entry[key], defaults[key]) || entry[key] === '' || entry[key] === null || entry[key] === undefined) delete entry[key]
        if (entry.access !== 'roles') delete entry.roles
        if (Object.keys(entry).length) draft[id] = entry
        else delete draft[id]
        onChange(draft)
        if (redraw) render()
    }
    function setAll(cmds, on) {
        for (const c of cmds) set(c, 'enabled', on, { redraw: false })
        render()
    }

    const channelOptions = () => [
        [CALL_CHATS, '💬 Chats das calls (criadas pelo bot)'],
        ...items.filter((i) => i.type === 'category').map((i) => [i.id, `📁 ${i.name} (categoria inteira)`]),
        ...items.filter((i) => i.type === 'channel').map((i) => [i.id, i.name]),
    ]
    const channelName = (ref) => (ref === CALL_CHATS ? '💬 Chats das calls' : ctx.lookup.get?.(ref)?.name ?? null)
    const roleOptions = () => items.filter((i) => i.type === 'role' && i.name !== '@everyone').map((i) => [i.id, i.name])

    // A text box that changes the draft as you type and redraws the table when you leave it
    function liveText(value, onInput, attrs) {
        const input = textInput(value, onInput, attrs)
        input.addEventListener('change', () => render())
        return input
    }

    function details(c) {
        const s = settingsOf(c)
        const id = idOf(c)
        const d = c.defaults ?? c
        const who = h('select', {},
            h('option', { value: 'everyone' }, 'Todos'),
            h('option', { value: 'mods' }, 'Só mods'),
            h('option', { value: 'roles' }, 'Só alguns cargos (e mods)'),
        )
        who.value = s.access
        who.addEventListener('change', () => set(c, 'access', who.value))
        const name = liveText(identity(c).name, (v) => set(c, 'name', v.trim().toLowerCase(), { redraw: false }), { class: 'mono short', maxlength: 32 })
        const aliases = liveText(identity(c).aliases.join(', '), (v) => set(c, 'aliases', v.split(/[\s,]+/).map((a) => a.trim().toLowerCase()).filter(Boolean), { redraw: false }), { class: 'mono', style: 'width:100%' })
        const description = liveText(identity(c).description, (v) => set(c, 'description', v.trim(), { redraw: false }), { maxlength: 100, style: 'width:100%' })
        const cooldown = numberInput(s.cooldownSeconds, (v) => {
            if (Number.isInteger(v) && v >= 0 && v <= 86400) set(c, 'cooldownSeconds', v, { redraw: false })
            else cooldown.classList.add('invalid')
        }, { min: 0, step: 1 })
        const game = GAME_OF_COMMAND[id] && ctx.gameCards?.[GAME_OF_COMMAND[id]]
        const textRows = Object.entries(c.texts ?? {}).map(([key, original]) => {
            const saved = s.texts?.[key]
            const changed = typeof saved === 'string' && saved !== original
            const vars = [...new Set([...original.matchAll(/\{(\w+)\}/g)].map((m) => `{${m[1]}}`))]
            const setText = (v) => {
                const texts = { ...settingsOf(c).texts }
                if (v === original || !v.trim()) delete texts[key]
                else texts[key] = v
                set(c, 'texts', Object.keys(texts).length ? texts : undefined, { redraw: false })
            }
            const area = textArea(changed ? saved : original, setText, { maxlength: 2000 })
            area.addEventListener('change', () => render())
            return h('tr', { style: 'cursor:default' },
                h('td', { class: 'mono small', style: 'white-space:nowrap;vertical-align:top' }, key, changed && h('span', { class: 'badge accent', style: 'margin-left:6px' }, 'alterado')),
                h('td', { style: 'width:100%' }, area,
                    h('div', { class: 'muted small' },
                        vars.length ? `Usa: ${vars.join(' ')}` : '',
                        changed && h('button', { class: 'link-btn', style: 'margin-left:8px', onclick: () => {
                            const texts = { ...settingsOf(c).texts }
                            delete texts[key]
                            set(c, 'texts', Object.keys(texts).length ? texts : undefined)
                        } }, 'repor o original'),
                    ),
                ),
            )
        })
        return h('div', { class: 'command-details' },
            h('div', { class: 'fields' },
                field('Nome', `Sem ${p} nem espaços. Original: ${d.name}`, name),
                field('Aliases', `Outros nomes, separados por vírgulas. Originais: ${(d.aliases ?? []).join(', ') || 'nenhum'}`, aliases),
                field('Descrição', 'No !help e no menu / (até 100 caracteres)', description),
                field('Quem pode usar', c.permissions ? 'Além disto, precisa de uma permissão do Discord (é um comando de moderação)' : 'Os mods podem sempre', who),
                s.access === 'roles' && field('Cargos', null, chipList(s.roles, { nameOf: (r) => ctx.lookup.get?.(r)?.name ?? null, options: roleOptions(), onChange: (v) => set(c, 'roles', v), empty: 'Escolhe um cargo…', label: 'Cargos' })),
                field('Em que chats', 'Vazio = em todos. Uma categoria inclui todos os canais dela. Os mods podem usar em qualquer lado', chipList(s.channels, { nameOf: channelName, options: channelOptions(), onChange: (v) => set(c, 'channels', v), empty: 'Todos (escolhe para limitar)', label: 'Chats' })),
                field('Espera por membro (segundos)', 'Entre dois usos do mesmo membro. 0 = sem espera. Os mods não esperam', cooldown),
                c.usage && field('Como se usa', null, h('span', { class: 'mono muted' }, `${p}${identity(c).name} ${c.usage}`)),
            ),
            game && h('div', { class: 'command-game' }, game),
            textRows.length && h('div', { class: 'command-texts' },
                h('h3', { style: 'margin:14px 0 4px' }, 'Textos'),
                h('p', { class: 'muted small', style: 'margin:0 0 6px' }, 'O que o comando escreve. As palavras entre chavetas, como {member}, são trocadas pelo valor certo. Vazio = o texto original.'),
                h('div', { class: 'table-wrap' }, h('table', { class: 'form-table' }, h('tbody', {}, textRows))),
            ),
        )
    }

    function render() {
        const q = search.value.trim().toLowerCase().replace(/^[!/?]/, '')
        const match = (c) => {
            const { name, aliases, description } = identity(c)
            return !q || [name, idOf(c), ...aliases].some((n) => n.includes(q)) || description.toLowerCase().includes(q)
        }
        const order = Object.keys(COMMAND_CATEGORIES)
        const groups = new Map()
        for (const c of [...list].sort((a, b) => identity(a).name.localeCompare(identity(b).name))) {
            if (!match(c)) continue
            if (!groups.has(c.category)) groups.set(c.category, [])
            groups.get(c.category).push(c)
        }
        const cats = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
        const off = list.filter((c) => settingsOf(c).enabled === false).length
        const body = cats.flatMap((cat) => {
            const cmds = groups.get(cat)
            return [
                h('tr', { class: 'group' },
                    h('td', { colspan: 2 }),
                    h('td', { colspan: 3 }, COMMAND_CATEGORIES[cat] ?? cat, ' ',
                        h('span', { class: 'muted small', style: 'font-weight:400' },
                            h('button', { class: 'link-btn', onclick: () => setAll(cmds, true) }, 'ligar todos'), ' · ',
                            h('button', { class: 'link-btn', onclick: () => setAll(cmds, false) }, 'desligar todos'),
                        ),
                    ),
                ),
                ...cmds.flatMap((c) => {
                    const id = idOf(c)
                    const s = settingsOf(c)
                    const { name, aliases, description } = identity(c)
                    const open = openCommands.has(id)
                    const toggle = () => {
                        if (open) openCommands.delete(id)
                        else openCommands.add(id)
                        render()
                    }
                    const tags = [
                        s.access === 'mods' && 'só mods',
                        s.access === 'roles' && 'alguns cargos',
                        s.channels.length && `${s.channels.length} chat${s.channels.length === 1 ? '' : 's'}`,
                        s.cooldownSeconds && `espera ${s.cooldownSeconds} s`,
                    ].filter(Boolean)
                    const row = h('tr', { class: `command-row${open ? ' open' : ''}${s.enabled === false ? ' off' : ''}` },
                        h('td', {}, h('button', { class: 'small-btn arrow', 'aria-expanded': String(open), title: open ? 'Fechar' : 'Abrir as definições', onclick: toggle }, open ? '▾' : '▸')),
                        h('td', {}, toggleInput(s.enabled !== false, (v) => set(c, 'enabled', v))),
                        h('td', { class: 'mono name', onclick: toggle }, `${p}${name}`),
                        h('td', { class: 'mono muted small aliases' }, aliases.join(', ')),
                        h('td', { class: 'small' }, description, tags.map((t) => h('span', { class: 'badge', style: 'margin-left:6px' }, t))),
                    )
                    return open ? [row, h('tr', { class: 'details' }, h('td', { colspan: 5 }, details(c)))] : [row]
                }),
            ]
        })
        el.replaceChildren(
            h('div', { class: 'row between', style: 'margin-bottom:10px' },
                h('span', { class: 'muted small' }, `${list.length} comandos, ${off ? `${off} desligado${off === 1 ? '' : 's'}` : 'todos ligados'}. A seta abre as definições de cada um.`),
                search,
            ),
            list.length
                ? h('div', { class: 'table-wrap' }, h('table', { class: 'form-table' },
                    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Ligado'), h('th', {}, 'Comando'), h('th', {}, 'Aliases'), h('th', {}, 'Descrição'))),
                    h('tbody', {}, body),
                ))
                : h('p', { class: 'muted' }, 'O bot não mandou a lista de comandos. Edita em JSON.'),
        )
    }
    render()
    return {
        el,
        value() {
            const owner = new Map()
            for (const c of list) {
                const { name, aliases, description } = identity(c)
                if (!COMMAND_NAME.test(name)) throw new Error(`${p}${name}: o nome só pode ter letras minúsculas, números, - e _ (até 32)`)
                const bad = aliases.find((a) => !COMMAND_ALIAS.test(a))
                if (bad) throw new Error(`${p}${name}: alias inválido "${bad}"`)
                if (description.length > 100) throw new Error(`${p}${name}: a descrição tem mais de 100 caracteres`)
                if (settingsOf(c).access === 'roles' && !settingsOf(c).roles.length) throw new Error(`${p}${name}: escolhe pelo menos um cargo`)
                for (const word of [name, ...aliases]) {
                    if (owner.has(word) && owner.get(word) !== name) throw new Error(`"${word}" é usado por ${p}${owner.get(word)} e ${p}${name}`)
                    owner.set(word, name)
                }
            }
            return draft
        },
    }
}

function editJson(section, draft, onChange) {
    const text = JSON.stringify(draft, null, 2)
    const textarea = h('textarea', { class: 'code', spellcheck: 'false', rows: Math.min(Math.max(text.split('\n').length, 2), 24) }, text)
    textarea.addEventListener('input', () => onChange(textarea.value))
    return {
        el: textarea,
        value() {
            try {
                return JSON.parse(textarea.value)
            } catch (err) {
                throw new Error(`JSON inválido: ${err.message}`, { cause: err })
            }
        },
    }
}

function editorFor(section, draft, onChange, ctx) {
    if (section.key === 'rankRequirements') return editRanks(section, draft, onChange, ctx)
    if (section.key === 'xpChannels') return editXpChannels(section, draft, onChange, ctx)
    if (section.key === 'logging') return editLogging(section, draft, onChange, ctx)
    if (section.key === 'presence') return editPresence(section, draft, onChange, ctx)
    if (section.key === 'wyr') return editWyr(section, draft, onChange, ctx)
    if (section.key === 'plex') return editPlex(section, draft, onChange, ctx)
    if (section.key === 'survey') return editSurvey(section, draft, onChange, ctx)
    if (section.key === 'commands') return editCommands(section, draft, onChange, ctx)
    if (draft !== null && typeof draft === 'object' && !Array.isArray(draft)) return editObject(section, draft, onChange, ctx)
    if (draft === null || typeof draft !== 'object') return editScalar(section, draft, onChange, ctx)
    return editJson(section, draft, onChange, ctx)
}

/** plex: Tautulli's address and key, what counts, and the Plex accounts linked to members. */
function editPlex(section, draft, onChange, ctx) {
    const set = (key) => (v) => {
        draft[key] = v
        onChange(draft)
    }
    const fieldOf = (key, control, opts) => field(...fieldLabel('plex', key), control, opts)
    const libs = h('div', { class: 'row wrap' }, h('span', { class: 'muted small' }, 'A carregar as bibliotecas…'))
    const testOut = h('span', { class: 'muted small' })
    const test = h('button', {
        onclick: async () => {
            testOut.textContent = 'A testar…'
            try {
                const t = await api('POST', '/api/plex/test')
                testOut.textContent = `Ligado: ${fmtNumber(t.users)} utilizadores e ${fmtNumber(t.plays)} reproduções. (Guarda primeiro se mudaste o endereço ou a chave.)`
            } catch (err) {
                testOut.textContent = err.message
            }
        },
    }, 'Testar ligação')
    api('GET', '/api/plex/libraries').then((list) => {
        const chosen = new Set(draft.libraries.map(String))
        libs.replaceChildren(
            ...list.filter((l) => ['movie', 'show', 'artist'].includes(l.type)).map((l) => {
                const box = h('input', {
                    type: 'checkbox',
                    checked: !chosen.size || chosen.has(l.id),
                    onchange: () => {
                        const all = [...libs.querySelectorAll('input')]
                        const on = all.filter((i) => i.checked).map((i) => i.dataset.id)
                        set('libraries')(on.length === all.length ? [] : on)
                    },
                })
                box.dataset.id = l.id
                return h('label', { class: 'check' }, box, `${l.name} `, h('span', { class: 'muted small' }, { movie: 'filmes', show: 'séries', artist: 'música' }[l.type]))
            }),
        )
    }).catch((err) => libs.replaceChildren(h('span', { class: 'muted small' }, `Não deu para ler as bibliotecas: ${err.message}`)))

    return {
        el: h('div', { class: 'fields' },
            fieldOf('enabled', toggleInput(draft.enabled, set('enabled')), { inline: true }),
            fieldOf('url', textInput(draft.url, set('url'), { placeholder: 'http://192.168.1.64:8181', class: 'mono' })),
            fieldOf('apiKey', textInput(draft.apiKey, set('apiKey'), { placeholder: 'Tautulli → Settings → Web Interface → API Key', class: 'mono', autocomplete: 'off' })),
            field('Ligação', null, h('div', { class: 'row' }, test, testOut)),
            fieldOf('plexLogin', toggleInput(draft.plexLogin, set('plexLogin')), { inline: true }),
            fieldOf('serverPage', toggleInput(draft.serverPage, set('serverPage')), { inline: true }),
            fieldOf('minHours', numberInput(draft.minHours, set('minHours'), { min: 0 })),
            fieldOf('libraries', libs),
            plexAccounts(),
        ),
    }
}

/** The Plex accounts and the member each is linked to. Changes apply at once. */
function plexAccounts() {
    const box = h('div', { class: 'plex-accounts' }, h('p', { class: 'muted small' }, 'A carregar as contas Plex…'))
    async function load() {
        let d
        try {
            d = await api('GET', '/api/plex/users')
        } catch (err) {
            return box.replaceChildren(h('p', { class: 'muted small' }, err.message))
        }
        const save = async (id, body, message) => {
            try {
                await api('PUT', `/api/plex/users/${id}`, body)
                toast(message)
                load()
            } catch (err) {
                toast(err.message, 'error')
            }
        }
        const nameOf = (id) => d.members[id]?.name ?? id
        const rows = d.users.map((u) => {
            const suggestion = !u.discordId && d.suggestions[u._id]
            const input = h('input', { class: 'mono', placeholder: 'ID do Discord', style: 'width:170px' })
            return h('tr', { style: 'cursor:default' },
                h('td', {}, h('strong', {}, u.name ?? u._id), u.username && u.username !== u.name && h('div', { class: 'muted small' }, u.username), u.gone && h('span', { class: 'badge' }, 'já não está no Tautulli')),
                h('td', {}, u.discordId
                    ? h('span', {}, nameOf(u.discordId), h('span', { class: 'muted small' }, u.linkedBy === 'self' ? ' (ligou ele próprio)' : ' (ligado por um mod)'))
                    : h('span', { class: 'muted' }, '—')),
                h('td', {}, u.hidden && h('span', { class: 'badge warn' }, 'escondido')),
                h('td', {}, h('div', { class: 'row' },
                    u.discordId
                        ? h('button', { class: 'small-btn', onclick: () => save(u._id, { discordId: null }, 'Conta desligada') }, 'Desligar')
                        : [
                            suggestion && h('button', { class: 'small-btn primary', onclick: () => save(u._id, { discordId: suggestion }, `Ligada a ${nameOf(suggestion)}`) }, `Ligar a ${nameOf(suggestion)}?`),
                            input,
                            h('button', { class: 'small-btn', onclick: () => (SNOWFLAKE.test(input.value.trim()) ? save(u._id, { discordId: input.value.trim() }, 'Conta ligada') : toast('Escreve o ID do Discord do membro', 'error')) }, 'Ligar'),
                        ],
                    h('a', { class: 'small-btn button', href: `#/recap//plex-${u._id}` }, 'Recap'),
                )),
            )
        })
        box.replaceChildren(...[
            h('h3', {}, 'Contas Plex e membros do Discord'),
            h('p', { class: 'muted small' }, 'Cada pessoa pode ligar a sua conta no recap ("Ligar o meu Plex"). Aqui os mods ligam as que faltam: as sugestões vêm de nomes parecidos.'),
            d.error && h('p', { class: 'error-text small' }, d.error),
            !d.configured && h('p', { class: 'muted small' }, 'Põe o endereço e a chave do Tautulli e guarda para veres as contas.'),
            rows.length > 0 && h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Conta Plex'), h('th', {}, 'Membro do Discord'), h('th', {}, ''), h('th', {}, ''))), h('tbody', {}, rows))),
        ].filter(Boolean)) // replaceChildren would write "false" for the parts left out
    }
    load()
    return box
}

/** Throws on boxes left invalid: numbers that aren't numbers and, in ID sections, IDs not picked. */
function checkValue(value, ids) {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Há números inválidos ou vazios')
    if (ids && value === '') throw new Error('Falta escolher um canal, categoria ou cargo')
    if (value && typeof value === 'object') for (const v of Object.values(value)) checkValue(v, ids)
}

/** One section: header with badges, the editor, and its own reset/JSON buttons. */
function sectionEditor(section, ctx, onDirty) {
    let json = false
    let editor
    let draft
    const body = h('div')
    const error = h('p', { class: 'error-text small', style: 'margin:6px 0 0' })
    const pendingRestart = !same(section.value, section.running)

    const controller = {
        section,
        dirty: false,
        value() {
            const value = editor.value ? editor.value() : draft
            checkValue(value, Boolean(ID_SECTIONS[section.key]))
            return value
        },
        showError(message) {
            error.textContent = message ?? ''
            if (message) card.scrollIntoView({ behavior: 'smooth', block: 'center' })
        },
        discard() {
            build(clone(section.value))
        },
    }
    function changed(next) {
        draft = next
        error.textContent = ''
        let isDirty = true
        try {
            isDirty = !same(controller.value(), section.value)
        } catch {}
        controller.dirty = isDirty
        card.classList.toggle('dirty', isDirty)
        onDirty()
    }
    function build(start) {
        draft = start
        editor = json ? editJson(section, draft, (v) => changed(v)) : editorFor(section, draft, (v) => changed(v), ctx)
        body.replaceChildren(editor.el)
        controller.dirty = false
        card.classList.remove('dirty')
        error.textContent = ''
        onDirty()
    }
    const jsonButton = h('button', { class: 'small-btn', title: 'Alternar entre formulário e JSON' }, 'JSON')
    jsonButton.addEventListener('click', () => {
        let current
        try {
            current = controller.value()
        } catch (err) {
            return controller.showError(err.message)
        }
        const wasDirty = controller.dirty
        json = !json
        jsonButton.classList.toggle('active', json)
        build(clone(current))
        if (wasDirty) changed(draft)
    })
    const reset = async () => {
        if (!confirm(`Repor "${section.title}" com o valor do config.js?`)) return
        try {
            const result = await api('DELETE', `/api/config/${section.key}`)
            toast(`"${section.title}" reposto`)
            ctx.reload(result.sections)
        } catch (err) {
            controller.showError(err.message)
        }
    }

    const scalar = section.value === null || typeof section.value !== 'object'
    const card = h('div', { class: `card setting${scalar ? ' scalar' : ''}` },
        h('div', { class: 'section-head' },
            h('div', {},
                !scalar && h('h2', { style: 'margin-bottom:2px' }, section.title),
                !scalar && h('div', { class: 'muted small' }, section.description),
            ),
            h('div', { class: 'row' },
                section.saved !== null ? h('span', { class: 'badge accent', title: 'Valor guardado na base de dados' }, 'alterado') : h('span', { class: 'badge', title: 'Valor do config.js' }, 'padrão'),
                section.live ? h('span', { class: 'badge ok' }, 'aplica-se logo') : h('span', { class: 'badge' }, 'requer reinício'),
                pendingRestart && h('span', { class: 'badge warn', title: 'O bot ainda está a usar o valor antigo' }, 'reinício pendente'),
                section.saved !== null && h('button', { class: 'small-btn', onclick: reset, title: 'Voltar ao valor do config.js' }, 'Repor'),
                jsonButton,
            ),
        ),
        body,
        error,
    )
    build(clone(section.value))
    controller.el = card
    return controller
}

let configTab = 'general'

/** Offers text as a file to save. */
function downloadText(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = h('a', { href: url, download: name })
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** One changed value in the import dialog: "path: before → after", with names next to IDs. */
function importDiff(d, lookup) {
    const show = (v) => {
        if (v === undefined) return h('span', { class: 'muted' }, 'por definir')
        if (v === '') return h('span', { class: 'muted' }, 'vazio')
        const text = typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? lookup.get(x)?.name ?? x : JSON.stringify(x))).join(', ') || 'nenhum' : JSON.stringify(v)
        const named = lookup.get(text)?.name ?? text
        return h('span', { title: named }, named.length > 160 ? `${named.slice(0, 159)}…` : named)
    }
    const path = d.path.split('.').slice(1).map((part) => lookup.get(part)?.name ?? part).join(' › ')
    return h('li', {}, path && h('code', {}, path), path && ' ', h('span', { class: 'import-from' }, show(d.from)), ' → ', h('span', { class: 'import-to' }, show(d.to)))
}

/** Shows what a settings file would change, section by section, and imports the ones left ticked. */
function importDialog(file, p, lookup, onDone) {
    const good = p.changes.filter((c) => !c.error)
    const boxes = good.map((c) => ({ key: c.key, input: h('input', { type: 'checkbox', checked: true }) }))
    const body = h('div', { class: 'import-body' },
        h('p', { class: 'muted small' }, [
            p.exportedAt && !Number.isNaN(Date.parse(p.exportedAt)) && `Exportado a ${fmtDate(p.exportedAt)}`,
            p.version && `versão ${p.version}`,
            p.mode && `bot em modo ${p.mode.toUpperCase()}`,
        ].filter(Boolean).join(' · ')),
        p.otherMode && h('p', { class: 'warn-text' }, '⚠ Este ficheiro é de um bot noutro modo. O prefixo, as funcionalidades e os logs costumam ser diferentes: confirma antes de importar.'),
        good.length
            ? h('p', {}, 'Só as secções marcadas mudam. As que já estão iguais ficam como estão.')
            : h('p', {}, p.changes.length ? 'Não há nada que se possa importar.' : 'As definições já estão iguais às do ficheiro.'),
        good.map((c, i) => h('div', { class: 'import-section' },
            h('label', { class: 'row' }, boxes[i].input, h('strong', {}, c.title),
                h('span', { class: 'muted small' }, c.count === 1 ? '1 valor' : `${fmtNumber(c.count)} valores`),
                c.toDefault && h('span', { class: 'badge' }, 'volta ao padrão'),
                !c.live && h('span', { class: 'badge' }, 'requer reinício'),
                c.recalculatesXp && h('span', { class: 'badge warn' }, 'recalcula o XP antigo')),
            h('details', { open: c.count <= 5 }, h('summary', { class: 'muted small' }, 'O que muda'),
                h('ul', { class: 'import-diffs' }, c.diffs.map((d) => importDiff(d, lookup)), c.count > c.diffs.length && h('li', { class: 'muted' }, `e mais ${fmtNumber(c.count - c.diffs.length)}`))),
        )),
        p.changes.filter((c) => c.error).map((c) => h('div', { class: 'import-section' }, h('strong', {}, c.title), h('p', { class: 'error-text small' }, `Não dá para importar: ${c.error}`))),
        p.unknown.length > 0 && h('p', { class: 'muted small' }, `Ignorado, esta versão não conhece: ${p.unknown.join(', ')}`),
    )
    modal('Importar definições', body, (close) => [
        h('button', { onclick: close }, good.length ? 'Cancelar' : 'Fechar'),
        good.length > 0 && h('button', {
            class: 'primary',
            onclick: async (e) => {
                const sections = boxes.filter((b) => b.input.checked).map((b) => b.key)
                if (!sections.length) return toast('Escolhe pelo menos uma secção', 'error')
                e.target.disabled = true
                try {
                    const result = await api('POST', '/api/config/import', { file, sections })
                    close()
                    onDone(result.sections)
                    const before = `cozyalley-settings-antes-${new Date().toISOString().slice(0, 16).replace(':', '')}.json`
                    modal('Definições importadas', h('div', {},
                        h('p', {}, sections.length === 1 ? '1 secção mudou.' : `${sections.length} secções mudaram.`),
                        result.needsRestart.length > 0 && h('p', {}, `Reinicia o bot para aplicar: ${result.needsRestart.join(', ')}.`),
                        h('p', { class: 'muted small' }, 'Para poderes desfazer, descarrega as definições de antes: importar esse ficheiro volta a pô-las.')),
                    (closeDone) => [
                        h('button', { onclick: () => downloadText(`${JSON.stringify(result.previous, null, 2)}\n`, before) }, 'Descarregar as de antes'),
                        h('div', { class: 'row' }, result.needsRestart.length > 0 && restartButton(), h('button', { class: 'primary', onclick: closeDone }, 'Fechar')),
                    ])
                } catch (err) {
                    toast(err.message, 'error')
                    e.target.disabled = false
                }
            },
        }, 'Importar'),
    ].filter(Boolean))
}

async function configPage([tab]) {
    if (CONFIG_TABS.some(([id]) => id === tab)) configTab = tab
    const [data, lookup] = await Promise.all([api('GET', '/api/config'), discordLookup().catch(() => new Map())])
    let controllers = []
    const panels = new Map(CONFIG_TABS.map(([id]) => [id, h('div', { class: 'tab-panel' })]))
    const tabLinks = new Map()
    const saveBar = h('div', { class: 'save-bar' })

    function showTab(id) {
        configTab = id
        history.replaceState(null, '', `#/config/${id}`)
        for (const [key, panel] of panels) panel.hidden = key !== id
        for (const [key, link] of tabLinks) link.classList.toggle('active', key === id)
    }

    function updateSaveBar() {
        const dirty = controllers.filter((c) => c.dirty)
        for (const [id, link] of tabLinks) {
            const n = dirty.filter((c) => c.section.category === id).length
            link.querySelector('.count').textContent = n ? ` •${n}` : ''
        }
        saveBar.classList.toggle('show', dirty.length > 0)
        saveBar.replaceChildren(
            h('span', {}, `${dirty.length} ${dirty.length === 1 ? 'secção alterada' : 'secções alteradas'}`, h('span', { class: 'muted small' }, ` (${dirty.map((c) => c.section.title).join(', ')})`)),
            h('div', { class: 'row' },
                h('button', { onclick: () => dirty.forEach((c) => c.discard()) }, 'Descartar'),
                h('button', { class: 'primary', onclick: saveAll }, 'Guardar'),
            ),
        )
    }

    async function saveAll() {
        const dirty = controllers.filter((c) => c.dirty)
        const values = []
        for (const c of dirty) {
            try {
                values.push([c, c.value()])
            } catch (err) {
                showTab(c.section.category)
                return c.showError(err.message)
            }
        }
        let sections = null
        const needsRestart = []
        for (const [c, value] of values) {
            try {
                sections = (await api('PUT', `/api/config/${c.section.key}`, { value })).sections
                if (!c.section.live) needsRestart.push(c.section.title)
            } catch (err) {
                // sections saved before this one stay marked as changed; saving them again is harmless
                showTab(c.section.category)
                return c.showError(err.message)
            }
        }
        render(sections)
        toast(needsRestart.length ? `Guardado — reinicia o bot para aplicar: ${needsRestart.join(', ')}` : 'Guardado e aplicado')
    }

    function render(sections) {
        const byKey = Object.fromEntries(sections.map((s) => [s.key, s]))
        const ctx = {
            lookup,
            rankNames: (byKey.rankRequirements?.value ?? []).map((r) => r.name),
            thematicXp: byKey.thematicXp?.value,
            commands: data.commands ?? [],
            prefix: byKey.prefix?.running ?? '!',
            reload: render,
        }
        controllers = sections.map((section) => sectionEditor({ ...section, category: section.category ?? 'general', title: section.title ?? section.key }, ctx, updateSaveBar))
        // The games' settings show inside their command (Comandos), not as cards of their own
        const games = new Set(Object.values(GAME_OF_COMMAND))
        ctx.gameCards = Object.fromEntries(controllers.filter((c) => games.has(c.section.key)).map((c) => [c.section.key, c.el]))
        for (const [id, panel] of panels) {
            if (id === 'env') continue
            const list = controllers.filter((c) => c.section.category === id && !games.has(c.section.key))
            const scalars = list.filter((c) => c.el.classList.contains('scalar'))
            const others = list.filter((c) => !c.el.classList.contains('scalar'))
            panel.replaceChildren(
                scalars.length ? h('div', { class: 'scalars' }, scalars.map((c) => c.el)) : '',
                ...others.map((c) => c.el),
            )
        }
        updateSaveBar()
    }

    const env = Object.entries(data.env)
    panels.get('env').append(
        h('div', { class: 'card' },
            h('h2', {}, 'Variáveis de ambiente'),
            h('p', { class: 'muted small' }, 'Só de leitura: mudam-se no container (Unraid/docker-compose) e precisam de reiniciar. Segredos aparecem escondidos.'),
            h('div', { class: 'table-wrap' },
                h('table', { class: 'env' }, h('tbody', {}, env.map(([k, v]) => h('tr', { style: 'cursor:default' }, h('td', {}, k), h('td', {}, v ?? h('span', { class: 'muted' }, '(não definida)')))))),
            ),
        ),
    )

    const fileInput = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', 'aria-label': 'Ficheiro de definições' })
    const importButton = h('button', { title: 'Ler um ficheiro exportado e ver o que muda antes de aplicar' }, 'Importar…')
    importButton.addEventListener('click', () => {
        if (controllers.some((c) => c.dirty)) return toast('Guarda ou descarta primeiro as alterações pendentes', 'error')
        fileInput.click()
    })
    fileInput.addEventListener('change', async () => {
        const picked = fileInput.files[0]
        fileInput.value = ''
        if (!picked) return
        try {
            let file
            try {
                file = JSON.parse(await picked.text())
            } catch {
                throw new Error('O ficheiro não é JSON válido')
            }
            importDialog(file, await api('POST', '/api/config/import/preview', { file }), lookup, render)
        } catch (err) {
            toast(err.message, 'error')
        }
    })

    layout('config', [
        h('div', { class: 'row between' }, h('h1', {}, 'Configurações'), h('div', { class: 'row' },
            h('a', { class: 'button', href: '/api/config/export', download: '', title: 'Todas as definições guardadas, num ficheiro JSON. A chave do Tautulli não vai incluída' }, 'Exportar'),
            importButton, fileInput, restartButton())),
        h('p', { class: 'muted small', style: 'margin-top:-4px' },
            'Guardado na base de dados (só para o bot em modo ', h('strong', {}, data.mode.toUpperCase()),
            ') por cima do config.js. "Aplica-se logo" muda sem reiniciar; o resto precisa de reiniciar o bot.',
        ),
        h('div', { class: 'tabs' }, CONFIG_TABS.map(([id, label]) => {
            const link = h('a', { href: `#/config/${id}`, onclick: (e) => (e.preventDefault(), showTab(id)) }, label, h('span', { class: 'count' }))
            tabLinks.set(id, link)
            return link
        })),
        [...panels.values()],
        saveBar,
    ])
    render(data.sections)
    showTab(configTab)

    const warn = (e) => {
        if (controllers.some((c) => c.dirty)) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    cleanup = () => window.removeEventListener('beforeunload', warn)
}

// ---- Statistics ----------------------------------------------------------------------------

const STATS = [
    ['timeline', 'Timeline', timelineStats],
    ['invites', 'Árvore de convites', invitesStats],
]

async function statsPage([tab]) {
    const current = STATS.find(([id]) => id === tab) ?? STATS[0]
    const content = h('div')
    layout('stats', [
        h('h1', {}, 'Estatísticas'),
        h('div', { class: 'tabs' }, STATS.map(([id, label]) => h('a', { href: `#/stats/${id}`, class: id === current[0] ? 'active' : null }, label))),
        content,
    ])
    await current[2](content)
}

/** Builds the invite forest: roots are members with no known inviter (or in a loop). */
/**
 * The invite forest for one view: "normal" is how the XP counts (main accounts only, a
 * secondary account's invites count for its main, nobody's invitees under the server owner);
 * "real" is who was saved as each account's inviter, secondary accounts included.
 */
function buildInviteTree(list, mode) {
    const nodes = mode === 'real'
        ? list.map((n) => ({ ...n, invitedBy: n.realInviter }))
        : list.filter((n) => !n.alt).map((n) => ({ ...n, invitedBy: n.xpInviter }))
    const byId = new Map(nodes.map((n) => [n.id, { ...n, children: [] }]))
    for (const node of byId.values()) {
        const parent = node.invitedBy && byId.get(node.invitedBy)
        if (parent) parent.children.push(node)
    }
    const visited = new Set()
    const walk = (node) => {
        visited.add(node.id)
        node.children = node.children.filter((c) => !visited.has(c.id))
        node.total = 0
        node.counted = 0
        for (const child of node.children) {
            walk(child)
            node.total += 1 + child.total
            if (child.counts) node.counted++
        }
        node.children.sort((a, b) => b.total - a.total)
        return node
    }
    const roots = [...byId.values()].filter((n) => !n.invitedBy || !byId.has(n.invitedBy)).map(walk)
    // Anyone not reached is in a loop (A invited B, B invited A): show them as roots too
    for (const node of byId.values()) if (!visited.has(node.id)) roots.push(Object.assign(walk(node), { loop: true }))
    roots.sort((a, b) => b.total - a.total)
    return { roots, byId }
}

let inviteMode = 'normal'
const inviteView = { search: '', zoom: 1 } // kept when the tree is drawn again after an edit

async function invitesStats(container) {
    container.replaceChildren(h('p', { class: 'muted' }, 'A carregar…'))
    let data = await api('GET', '/api/stats/invites')
    const draw = () => drawInvites(container, data, inviteMode, (mode) => {
        inviteMode = mode
        draw()
    }, async () => {
        data = await api('GET', '/api/stats/invites')
        draw()
    })
    draw()
}

/** Text box to pick someone by name or ID (a datalist of everyone the tree knows). */
function personPicker(value, people, nameOf) {
    const listId = `people-${Math.random().toString(36).slice(2)}`
    const datalist = h('datalist', { id: listId }, people.map((id) => h('option', { value: `${nameOf(id)} · ${id}` })))
    const input = h('input', { class: 'grow', list: listId, placeholder: 'Nome ou ID do Discord…', value: value ? `${nameOf(value)} · ${value}` : '' })
    const byName = new Map()
    for (const id of people) byName.set(nameOf(id).toLowerCase(), byName.has(nameOf(id).toLowerCase()) ? null : id) // a name two have is ambiguous
    /** The ID picked, '' for empty, or undefined when it can't tell. */
    input.pickedId = () => {
        const text = input.value.trim()
        if (!text) return ''
        const id = text.match(/\d{17,20}/)?.[0]
        if (id) return id
        return byName.get(text.toLowerCase()) ?? undefined
    }
    return h('span', { class: 'row grow person-picker' }, input, datalist)
}

/**
 * Someone in the invite tree: who invited them and whose secondary account they are, with
 * buttons to change either (PUT /api/people/:id/inviter and /main, the !invitedby and !alt rules).
 */
function personDialog(node, data, nameOf, onSaved, showBranch) {
    const m = data.members[node.id]
    const people = data.nodes.map((n) => n.id).filter((id) => id !== node.id).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
    const altsHere = data.nodes.filter((n) => n.altOf === node.id)
    let close
    const save = async (path, body, done) => {
        try {
            await api('PUT', `/api/people/${node.id}/${path}`, body)
            toast(done)
            close()
            await onSaved()
        } catch (e) {
            toast(e.message, 'error')
        }
    }
    function row(label, hint, current, path, key, doneSet, doneClear) {
        const picker = personPicker(current, people, nameOf)
        const input = picker.querySelector('input')
        const apply = () => {
            const id = input.pickedId()
            if (id === undefined) return toast('Não encontrei essa pessoa: escolhe da lista ou escreve o ID', 'error')
            if (!id) return current ? save(path, { [key]: null }, doneClear) : null
            if (id === current) return toast('Já está assim')
            return save(path, { [key]: id }, doneSet(id))
        }
        input.addEventListener('keydown', (e) => e.key === 'Enter' && apply())
        return h('div', { class: 'person-field' },
            h('label', {}, h('strong', {}, label), h('span', { class: 'muted small' }, ` ${hint}`)),
            h('div', { class: 'row' }, picker,
                h('button', { class: 'primary', onclick: apply }, 'Guardar'),
                current && h('button', { onclick: () => save(path, { [key]: null }, doneClear) }, 'Remover')),
        )
    }
    const body = h('div', { class: 'person-dialog' },
        h('div', { class: 'row' },
            m?.avatar ? h('img', { class: 'org-avatar big', src: m.avatar, alt: '' }) : h('span', { class: 'org-avatar big empty', 'aria-hidden': 'true' }, (nameOf(node.id)[0] ?? '?').toUpperCase()),
            h('div', {},
                h('div', { class: 'org-name' }, nameOf(node.id)),
                h('div', { class: 'muted small mono' }, [m?.username, node.id].filter(Boolean).join(' · ')),
                m && !m.inServer && h('span', { class: 'badge' }, 'saiu'),
            ),
        ),
        row('Convidado por', node.inviterUnknown ? '(o bot não conseguiu saber)' : node.realInviter ? '' : '(nenhum guardado: conta como convidado pelo dono)',
            node.realInviter, 'inviter', 'inviter', (id) => `${nameOf(node.id)} foi convidado por ${nameOf(id)}`, 'Convidante removido'),
        altsHere.length
            ? h('div', { class: 'person-field' },
                h('strong', {}, 'Contas secundárias desta conta'),
                h('div', { class: 'muted small' }, 'Por isso não pode ser ela própria secundária. ', altsHere.map((a) => nameOf(a.id)).join(', ')))
            : row('Conta secundária de', node.altOf ? '' : '(vazio: é uma conta principal)',
                node.altOf, 'main', 'main', (id) => `${nameOf(node.id)} é agora conta secundária de ${nameOf(id)}`, 'Voltou a ser conta principal'),
        h('p', { class: 'muted small' }, 'Uma conta secundária conta para o XP da principal e os convites dela contam para a principal. É o mesmo que ', h('code', {}, '!invitedby'), ' e ', h('code', {}, '!alt'), '.'),
    )
    close = modal('Convidante e conta principal', body, (c) => [
        h('button', { onclick: () => (c(), showBranch(node.id)) }, 'Ver ramo na árvore'),
        h('button', { onclick: c }, 'Fechar'),
    ])
    body.querySelector('input')?.focus()
}

function drawInvites(container, data, mode, setMode, reload) {
    const real = mode === 'real'
    const { roots: allRoots, byId } = buildInviteTree(data.nodes, mode)
    // Real view: whoever has no inviter saved is listed apart; the trees are those with invitees
    const noInviter = real ? [...byId.values()].filter((n) => !n.invitedBy && !n.missing) : []
    const roots = real ? allRoots.filter((r) => r.children.length || r.loop) : allRoots
    // Normal view: each main account's secondary accounts, shown on its card
    const altsOf = new Map()
    for (const n of data.nodes) if (n.alt && n.altOf) altsOf.set(n.altOf, [...(altsOf.get(n.altOf) ?? []), n.id])
    const members = data.members
    const nameOf = (id) => members[id]?.name ?? members[id]?.username ?? id

    const all = [...byId.values()]
    // Leaderboard numbers. In the normal view the owner's tree also holds everyone with no inviter
    // saved, so for the owner only those saved as invited by him or his secondary accounts count.
    const score = (n) => {
        const own = new Set([data.owner, ...(altsOf.get(data.owner) ?? [])])
        const invited = !real && n.id === data.owner ? n.children.filter((c) => own.has(c.realInviter)) : n.children
        return { invited: invited.length, counted: invited.filter((c) => c.counts).length, total: invited.reduce((sum, c) => sum + 1 + c.total, 0) }
    }
    const inviters = all
        .map((n) => ({ node: n, ...score(n) }))
        .filter((s) => s.invited > 0)
        .sort((a, b) => b.invited - a.invited || b.total - a.total)
    const stat = (label, value, extra) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), extra)

    const search = h('input', { class: 'grow', placeholder: 'Procurar membro (nome ou ID)…', value: inviteView.search })
    const tree = h('div', { class: 'org-forest' })
    const viewport = h('div', { class: 'org-viewport' }, tree)
    let openAll = null // null: default (first two levels open)
    const toggled = new Map() // id -> open, set by clicking a node's toggle
    let zoom = inviteView.zoom
    const LEAF_GROUP = 4 // more childless invitees than this: shown as a compact block

    const initial = (name) => (name?.trim()?.[0] ?? '?').toUpperCase()
    function avatar(id, size) {
        const m = members[id]
        return m?.avatar
            ? h('img', { class: `org-avatar ${size}`, src: m.avatar, alt: '' })
            : h('span', { class: `org-avatar ${size} empty`, 'aria-hidden': 'true' }, initial(m?.name ?? m?.username))
    }
    function flags(node) {
        const m = members[node.id]
        return [
            m && !m.inServer && h('span', { class: 'badge', title: 'Já saiu do servidor' }, 'saiu'),
            node.alt && h('span', { class: 'badge', title: `Conta secundária${node.altOf ? ` de ${nameOf(node.altOf)} (${node.altOf})` : ''}: não conta para o XP de afiliado` },
                node.altOf ? `secundária de ${nameOf(node.altOf)}` : 'secundária'),
            !node.rank && h('span', { class: 'badge warn', title: 'Não acabou o questionário: não conta para o XP de afiliado' }, 'sem questionário'),
            node.loop && h('span', { class: 'badge error', title: 'Faz parte de um loop de convites' }, 'loop'),
            !real && altsOf.has(node.id) && h('span', { class: 'badge', title: `Contas secundárias (os convites delas contam aqui): ${altsOf.get(node.id).map(nameOf).join(', ')}` },
                `+${altsOf.get(node.id).length} secundária${altsOf.get(node.id).length === 1 ? '' : 's'}`),
            real && !node.invitedBy && !node.missing && h('span', { class: 'badge warn', title: node.inviterUnknown ? 'O bot não conseguiu saber quem convidou' : 'Sem convidante guardado' }, node.inviterUnknown ? 'convidante desconhecido' : 'sem convidante'),
            node.id === data.owner && !real && h('span', { class: 'badge accent', title: 'Conta como convidante de quem não tem nenhum' }, 'dono'),
        ]
    }

    function card(node, matched) {
        const m = members[node.id]
        return h('div', { class: `org-card${matched ? ' match' : ''}${m && !m.inServer ? ' gone' : ''}`, title: `${m?.username ?? ''} · ${node.id}`, 'data-id': node.id },
            avatar(node.id, 'big'),
            h('div', { class: 'org-name' }, m?.name ?? h('span', { class: 'muted' }, node.id)),
            node.rank && h('span', { class: 'badge accent' }, node.rank),
            h('div', { class: 'org-flags' }, flags(node)),
            node.children.length > 0 && h('div', { class: 'org-stats' },
                h('span', { title: 'Convidados diretos' }, h('strong', {}, node.children.length), 'convidou'),
                !real && h('span', { title: 'Convidados que contam para o XP de afiliado' }, h('strong', {}, node.counted), 'p/ XP'),
                node.total > node.children.length && h('span', { title: 'Todos os que estão por baixo na árvore' }, h('strong', {}, node.total), 'no ramo'),
            ),
        )
    }

    function chip(node, matched) {
        const m = members[node.id]
        const owner = node.altOf ? ` · secundária de ${nameOf(node.altOf)}` : ''
        return h('div', { class: `org-chip${matched ? ' match' : ''}${m && !m.inServer ? ' gone' : ''}`, title: `${m?.username ?? ''} · ${node.id}${node.rank ? ` · ${node.rank}` : ''}${owner}${m && !m.inServer ? ' · saiu' : ''}${node.rank ? '' : ' · sem questionário'}`, 'data-id': node.id },
            avatar(node.id, 'small'),
            h('span', { class: 'org-chip-name' }, m?.name ?? node.id),
            node.altOf && h('span', { class: 'muted org-chip-alt' }, `↪ ${nameOf(node.altOf)}`),
            ((m && !m.inServer) || !node.rank || node.loop) && h('span', { class: 'org-dot', 'aria-hidden': 'true' }),
        )
    }

    function branch(node, depth, keep, matches) {
        const children = keep ? node.children.filter((c) => keep.has(c.id)) : node.children
        const open = toggled.get(node.id) ?? openAll ?? (keep ? true : depth < 2)
        const toggle = children.length > 0 && h('button', {
            class: 'org-toggle',
            'aria-expanded': String(open),
            title: open ? 'Fechar' : 'Abrir',
            onclick: () => {
                toggled.set(node.id, !open)
                render(false)
            },
        }, open ? '−' : `+${node.total}`)
        const li = h('li', {}, h('div', { class: 'org-node' }, card(node, matches.has(node.id)), toggle))
        if (!open || !children.length) return li
        const leaves = children.filter((c) => !c.children.length)
        const grouped = leaves.length > LEAF_GROUP
        const items = (grouped ? children.filter((c) => c.children.length) : children).map((c) => branch(c, depth + 1, keep, matches))
        if (grouped) {
            items.push(h('li', {}, h('div', { class: 'org-leaves' },
                h('div', { class: 'muted small org-leaves-title' }, `${leaves.length} convidados sem convidados`),
                h('div', { class: 'org-chips' }, leaves.map((c) => chip(c, matches.has(c.id)))),
            )))
        }
        li.append(h('ul', {}, items))
        return li
    }

    function render(scrollToMatch = true) {
        const q = search.value.trim().toLowerCase()
        let keep = null
        const matches = new Set()
        if (q) {
            // Keep every match, its whole chain of inviters and everyone below it
            keep = new Set()
            const addDown = (n) => {
                keep.add(n.id)
                n.children.forEach(addDown)
            }
            for (const n of all) {
                const m = members[n.id]
                if (![n.id, m?.name, m?.username].some((v) => v?.toLowerCase().includes(q))) continue
                matches.add(n.id)
                addDown(n)
                for (let up = n; up?.invitedBy && !keep.has(up.invitedBy); up = byId.get(up.invitedBy)) keep.add(up.invitedBy)
            }
        }
        const shown = keep ? allRoots.filter((r) => keep.has(r.id)) : roots
        // Trees with someone below them, big ones first; then the lone inviters' small trees
        tree.replaceChildren(
            ...(shown.length
                ? shown.map((r) => h('div', { class: 'org-tree' }, h('ul', {}, branch(r, 0, keep, matches))))
                : [h('p', { class: 'muted' }, q ? 'Ninguém encontrado.' : 'Ainda não há convites registados.')]),
        )
        // Bring the match, or else the biggest tree's top, into the middle of the view
        requestAnimationFrame(() => {
            const target = (scrollToMatch && matches.size && tree.querySelector('.match')) || (scrollToMatch && tree.querySelector('.org-card'))
            if (!target) return
            const view = viewport.getBoundingClientRect()
            const box = target.getBoundingClientRect()
            viewport.scrollTo({
                left: viewport.scrollLeft + box.left - view.left - (view.width - box.width) / 2,
                top: matches.size ? viewport.scrollTop + box.top - view.top - (view.height - box.height) / 2 : 0,
                behavior: matches.size ? 'smooth' : 'auto',
            })
        })
    }

    function setZoom(z) {
        zoom = Math.min(1.5, Math.max(0.3, Math.round(z * 10) / 10))
        inviteView.zoom = zoom
        tree.style.zoom = String(zoom)
        zoomLabel.textContent = `${Math.round(zoom * 100)}%`
    }
    const zoomLabel = h('span', { class: 'muted small', style: 'min-width:38px;text-align:center' }, '100%')
    viewport.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return
        e.preventDefault()
        setZoom(zoom - Math.sign(e.deltaY) * 0.1)
    }, { passive: false })
    // Drag the empty space to move around
    let drag = null
    viewport.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button, .org-card, .org-chip, input')) return
        drag = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop }
        viewport.setPointerCapture(e.pointerId)
        viewport.classList.add('dragging')
    })
    viewport.addEventListener('pointermove', (e) => {
        if (!drag) return
        viewport.scrollLeft = drag.left - (e.clientX - drag.x)
        viewport.scrollTop = drag.top - (e.clientY - drag.y)
    })
    const endDrag = () => {
        drag = null
        viewport.classList.remove('dragging')
    }
    viewport.addEventListener('pointerup', endDrag)
    viewport.addEventListener('pointercancel', endDrag)
    // Clicking someone opens them: who invited them, whose secondary account they are
    const nodeById = new Map(data.nodes.map((n) => [n.id, n]))
    const showBranch = (id) => {
        search.value = id
        inviteView.search = id
        openAll = null
        toggled.clear()
        render()
        viewport.scrollIntoView({ behavior: 'smooth' })
    }
    const open = (id) => nodeById.has(id) ? personDialog(nodeById.get(id), data, nameOf, () => ((inviteView.search = id), reload()), showBranch) : showBranch(id)
    tree.addEventListener('click', (e) => {
        const el = e.target.closest('.org-card, .org-chip')
        if (!el || drag) return
        open(el.dataset.id)
    })

    search.addEventListener('input', () => {
        inviteView.search = search.value
        openAll = null
        toggled.clear()
        render()
    })

    container.replaceChildren(...[
        h('div', { class: 'row between', style: 'margin-bottom:12px' },
            h('div', { class: 'segmented', role: 'group' },
                [['normal', 'Normal'], ['real', 'Real']].map(([key, label]) => h('button', { class: key === mode ? 'active' : null, 'aria-pressed': String(key === mode), onclick: () => key !== mode && setMode(key) }, label))),
            h('span', { class: 'muted small', style: 'flex:1;min-width:240px' }, real
                ? 'Real: o convidante guardado de cada conta, com as contas secundárias. Quem não tem convidante aparece à parte.'
                : 'Normal: como o XP conta. Só contas principais; os convites de uma conta secundária contam para a principal, e quem não tem convidante conta como convidado pelo dono do servidor.'),
        ),
        h('div', { class: 'stats' },
            real
                ? stat('Contas com convidante', fmtNumber(all.filter((n) => n.invitedBy).length), h('div', { class: 'muted small' }, 'contas secundárias incluídas'))
                : stat('Contas principais', fmtNumber(all.filter((n) => !n.missing).length)),
            stat('Quem convidou alguém', fmtNumber(inviters.length)),
            real
                ? stat('Sem convidante', fmtNumber(noInviter.length), h('div', { class: 'muted small' }, `${fmtNumber(data.unknown)} com convidante desconhecido`))
                : stat('Contam como convidados pelo dono', fmtNumber(byId.get(data.owner)?.children.filter((c) => !c.realInviter).length ?? 0), h('div', { class: 'muted small' }, 'não têm convidante guardado')),
        ),
        inviters.length > 0 && h('div', { class: 'card' },
            h('h2', {}, 'Quem mais convidou'),
            h('div', { class: 'table-wrap' }, h('table', {},
                h('thead', {}, h('tr', {}, ['#', 'Membro', 'Convidados', ...(real ? [] : ['Contam p/ XP']), 'No ramo'].map((c) => h('th', { class: c === 'Membro' ? null : 'num' }, c)))),
                h('tbody', {}, inviters.slice(0, 10).map((s, i) => h('tr', {
                    onclick: () => showBranch(s.node.id),
                },
                h('td', { class: 'num' }, i + 1),
                h('td', {}, memberCell(s.node.id, members)),
                h('td', { class: 'num' }, fmtNumber(s.invited)),
                !real && h('td', { class: 'num' }, fmtNumber(s.counted)),
                h('td', { class: 'num' }, fmtNumber(s.total)))))),
            ),
        ),
        h('div', { class: 'card' },
            h('div', { class: 'row between', style: 'margin-bottom:8px' },
                h('h2', { style: 'margin:0' }, 'Árvore'),
                h('div', { class: 'row grow', style: 'justify-content:flex-end' },
                    search,
                    h('button', { onclick: () => ((search.value = ''), (inviteView.search = ''), toggled.clear(), (openAll = null), render()) }, 'Limpar'),
                    h('button', { onclick: () => ((openAll = true), toggled.clear(), render(false)) }, 'Abrir tudo'),
                    h('button', { onclick: () => ((openAll = false), toggled.clear(), render(false)) }, 'Fechar tudo'),
                    h('div', { class: 'segmented' },
                        h('button', { title: 'Afastar (Ctrl + roda)', onclick: () => setZoom(zoom - 0.1) }, '−'),
                        zoomLabel,
                        h('button', { title: 'Aproximar (Ctrl + roda)', onclick: () => setZoom(zoom + 0.1) }, '+'),
                    ),
                ),
            ),
            h('p', { class: 'muted small' }, 'De cima para baixo: cada membro por baixo de quem o convidou. Clica num membro para mudar quem o convidou ou de quem é conta secundária (ou ver só o ramo dele); arrasta o fundo para mexer, Ctrl + roda para zoom. ',
                real ? '' : 'Só contam para o XP de afiliado os convidados que acabaram o questionário.'),
            viewport,
        ),
        real && noInviter.length > 0 && h('div', { class: 'card' },
            h('h2', {}, `Sem convidante (${fmtNumber(noInviter.length)})`),
            h('p', { class: 'muted small' }, 'Contas sem convidante guardado. As que convidaram alguém também aparecem na árvore. Clica numa para lhe dar um convidante.'),
            h('div', { class: 'org-chips' }, noInviter.sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id))).map((n) => {
                const el = chip(n, false)
                el.addEventListener('click', () => open(n.id))
                if (n.inviterUnknown) el.title += ' · convidante desconhecido'
                return el
            })),
        ),
    ].filter(Boolean)) // the cards left out (false) would show as the text "false"
    if (zoom !== 1) setZoom(zoom)
    render()
}

// ---- Timeline ------------------------------------------------------------------------------

// Small charts stacked on one time axis, from the server's start until now. Hovering any of
// them shows the same period in all of them. Data: /api/stats/timeline (lib/timeline.js).

const SVG_NS = 'http://www.w3.org/2000/svg'
function svg(tag, attrs = {}, ...children) {
    const el = document.createElementNS(SVG_NS, tag)
    for (const [key, value] of Object.entries(attrs)) if (value != null && value !== false) el.setAttribute(key, value)
    for (const child of children.flat(Infinity)) if (child != null && child !== false) el.append(child instanceof Node ? child : document.createTextNode(String(child)))
    return el
}

const TIMELINE_SERIES = [
    { key: 'active', label: 'Membros ativos', hint: 'Contas principais com mensagens, chamadas ou !daily no período (as secundárias contam como a principal)', kind: 'area', height: 170, smooth: true },
    { key: 'messages', label: 'Mensagens', kind: 'area', height: 110, smooth: true },
    { key: 'callHours', label: 'Horas em chamada', kind: 'area', height: 110, unit: ' h', smooth: true },
    { key: 'inServer', label: 'Membros no servidor', hint: 'Contas principais no servidor no fim do período, pelo log de entradas e saídas', kind: 'area', height: 110 },
    { key: 'joins', label: 'Novos membros', hint: 'Primeira entrada no servidor (só contas principais)', kind: 'bar', height: 110 },
    { key: 'leaves', label: 'Saídas', hint: 'Contas principais que saíram, pelo log de entradas e saídas', kind: 'bar', height: 110 },
    { key: 'members', label: 'Entradas acumuladas', hint: 'Soma das primeiras entradas; quem saiu continua a contar', kind: 'line', height: 110 },
]
/** The charts with any data in these periods (e.g. no "Saídas" before the history import). */
const shownSeries = (buckets) => TIMELINE_SERIES.filter((s) => buckets.some((b) => b[s.key] != null))
const TIMELINE_BUCKETS = [['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']]
const TIMELINE_RANGES = [['all', 'Tudo'], ['730', '2 anos'], ['365', '1 ano'], ['90', '90 dias']]
const TIMELINE_SMOOTH = [['1', 'Não'], ['3', '3'], ['7', '7'], ['30', '30']]
const timelineState = { bucket: 'week', range: 'all', table: false, metric: 'active', picked: null, smooth: '1' }

/**
 * Centred moving average over `window` periods, for the "Suavizar" option. Periods with no data
 * stay empty and are left out of their neighbours' averages, and so is the current period (it
 * isn't over, so it would pull the curve down); it keeps its own value.
 */
function smoothValues(values, window) {
    if (!(window > 1)) return values
    const half = Math.floor(window / 2)
    const last = values.length - 1
    return values.map((v, i) => {
        if (v == null || i === last) return v
        let sum = 0
        let count = 0
        for (let j = Math.max(0, i - half); j <= Math.min(last - 1, i + half); j++) {
            if (values[j] != null) (sum += values[j]), count++
        }
        return count ? sum / count : v
    })
}
const fmtSmooth = (v) => fmtNumber(Math.round(v * 10) / 10)

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
function fmtPeriod(t, bucket) {
    const d = new Date(t)
    const month = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
    if (bucket === 'month') return month
    if (bucket === 'week') return `semana de ${d.getUTCDate()} ${month}`
    return `${d.getUTCDate()} ${month}`
}
const fmtCompact = (n) => new Intl.NumberFormat('pt-PT', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

/** A round maximum for the y axis and its 3 steps. */
function niceMax(max) {
    if (!(max > 3)) return 3 // counts: no 0,3 / 0,7 steps
    const step = max / 3
    const pow = 10 ** Math.floor(Math.log10(step))
    const nice = (pow >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10]).map((m) => m * pow).find((s) => s >= step)
    return nice * 3
}

/** Bucket indexes to label on the x axis: the first of each year, or of each month, ~8 at most. */
function xTicks(buckets) {
    const n = buckets.length
    if (!n) return []
    const years = new Set(buckets.map((b) => new Date(b.t).getUTCFullYear())).size
    const keyOf = years >= 3 ? (t) => new Date(t).getUTCFullYear() : (t) => `${new Date(t).getUTCFullYear()}-${new Date(t).getUTCMonth()}`
    let ticks = []
    for (let i = 0; i < n; i++) if (i === 0 || keyOf(buckets[i].t) !== keyOf(buckets[i - 1].t)) ticks.push(i)
    if (ticks.length > 1 && ticks[1] - ticks[0] < (ticks[2] - ticks[1] || Infinity) / 2) ticks.shift() // a cut-off first period
    const every = Math.ceil(ticks.length / 8)
    ticks = ticks.filter((_, i) => i % every === 0)
    return ticks.map((i) => {
        const d = new Date(buckets[i].t)
        return { i, label: years >= 3 ? String(d.getUTCFullYear()) : `${MONTHS[d.getUTCMonth()]}${d.getUTCMonth() === 0 || i === ticks[0] ? ` ${d.getUTCFullYear()}` : ''}` }
    })
}

function timelineChart(series, buckets, width, x, hover, ticks, markers, showAxis) {
    const pad = { top: 10, right: 12, bottom: showAxis ? 24 : 6, left: 48 }
    const height = series.height + pad.bottom
    const plotH = series.height - pad.top
    const values = buckets.map((b) => b[series.key])
    const max = niceMax(values.reduce((m, v) => (v != null && v > m ? v : m), 0))
    const y = (v) => pad.top + plotH - (v / max) * plotH
    const base = pad.top + plotH
    const step = buckets.length > 1 ? x(1) - x(0) : width - pad.left - pad.right

    const grid = [0, 1, 2, 3].map((k) => {
        const v = (max / 3) * k
        return svg('g', {},
            svg('line', { class: k ? 'grid' : 'baseline', x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v) }),
            svg('text', { class: 'axis-label', x: pad.left - 8, y: y(v) + 4, 'text-anchor': 'end' }, fmtCompact(v)),
        )
    })

    // Periods with no data: shaded, so they don't read as zero
    const noData = []
    for (let i = 0; i < buckets.length; i++) {
        if (values[i] != null) continue
        let j = i
        while (j + 1 < buckets.length && values[j + 1] == null) j++
        const x1 = Math.max(pad.left, x(i) - step / 2)
        const x2 = Math.min(width - pad.right, x(j) + step / 2)
        noData.push(svg('rect', { class: 'no-data', x: x1, y: pad.top, width: Math.max(0, x2 - x1), height: plotH }))
        if (x2 - x1 > 90) noData.push(svg('text', { class: 'no-data-label', x: (x1 + x2) / 2, y: pad.top + plotH / 2 + 4, 'text-anchor': 'middle' }, 'sem dados'))
        i = j
    }

    let marks
    if (series.kind === 'bar') {
        const w = Math.max(1, step - (step > 4 ? 2 : 0))
        marks = values.map((v, i) => (v ? svg('rect', { class: 'mark-bar', x: x(i) - w / 2, y: y(v), width: w, height: Math.max(0, base - y(v)), rx: Math.min(2, w / 2) }) : null))
    } else {
        // one path per run of known values
        const runs = []
        let run = null
        values.forEach((v, i) => {
            if (v == null) return (run = null)
            if (!run) runs.push((run = []))
            run.push([x(i), y(v)])
        })
        const lastIndex = values.length - 1
        marks = runs.map((pts) => {
            const path = (list) => list.map(([px, py], k) => `${k ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('')
            const line = path(pts)
            const area = series.kind === 'area' ? svg('path', { class: 'mark-area', d: `${line}L${pts.at(-1)[0].toFixed(1)},${base}L${pts[0][0].toFixed(1)},${base}Z` }) : null
            // the run that reaches the current period: its last step is dashed, the period isn't over
            const current = pts.length > 1 && pts.at(-1)[0] === x(lastIndex)
            const solid = current ? pts.slice(0, -1) : pts
            return [
                area,
                svg('path', { class: 'mark-line', d: solid.length > 1 ? path(solid) : `${path(solid)}h0.01` }),
                current && svg('path', { class: 'mark-line partial', d: path(pts.slice(-2)) }),
            ]
        })
    }

    const markerEls = markers.map((m) => svg('line', { class: 'marker', x1: m.x, x2: m.x, y1: pad.top, y2: base }))
    const axis = showAxis
        ? ticks.map(({ i, label }) => svg('text', { class: 'axis-label', x: x(i), y: base + 17, 'text-anchor': 'middle' }, label))
        : []
    const cross = svg('line', { class: 'crosshair', y1: pad.top, y2: base, visibility: 'hidden' })
    const dot = svg('circle', { class: 'hover-dot', r: 4, visibility: 'hidden' })
    hover.add((i) => {
        if (i == null) return cross.setAttribute('visibility', 'hidden'), dot.setAttribute('visibility', 'hidden')
        cross.setAttribute('x1', x(i))
        cross.setAttribute('x2', x(i))
        cross.setAttribute('visibility', 'visible')
        const v = values[i]
        if (v == null || series.kind === 'bar') return dot.setAttribute('visibility', 'hidden')
        dot.setAttribute('cx', x(i))
        dot.setAttribute('cy', y(v))
        dot.setAttribute('visibility', 'visible')
    })

    const known = values.filter((v) => v != null)
    const last = known.at(-1)
    return h('div', { class: 'tl-chart' },
        h('div', { class: 'tl-head' },
            h('span', { class: 'tl-title', title: series.hint ?? null }, series.label, series.hint && h('span', { class: 'muted' }, ' ⓘ'), series.note && h('span', { class: 'muted' }, ` (${series.note})`)),
            last != null && h('span', { class: 'muted small' }, `${values.at(-1) != null ? 'período atual (em curso)' : 'último período'}: ${fmtNumber(last)}${series.unit ?? ''}`),
        ),
        svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `${series.label} ao longo do tempo` },
            noData, grid, markerEls, marks, axis, cross, dot,
        ),
    )
}

// One line per member (main accounts; secondary accounts count as their main). Every member is a
// faint grey line for context; up to 8 picked ones get a colour, a legend and the tooltip.
// Categorical colours, fixed order, checked for colour blindness against the panel's background.
const MEMBER_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
const MEMBER_METRICS = [
    ['active', 'Dias ativos', 1, 'activeFrom'],
    ['messages', 'Mensagens', 2, 'messagesFrom'],
    ['callHours', 'Horas em chamada', 3, 'callsFrom'],
]

function memberChart(data, buckets, geo, state, onChange) {
    const [metric, metricLabel, column, from] = MEMBER_METRICS.find(([key]) => key === state.metric) ?? MEMBER_METRICS[0]
    const { width, x, ticks, markers, left, right, plotW } = geo
    const n = buckets.length
    const offset = data.buckets.length - n
    const known = buckets.map((b, i) => data[from] != null && (data.buckets[offset + i + 1]?.t ?? Infinity) > data[from])
    const name = (id) => data.names?.[id]?.name ?? data.names?.[id]?.username ?? id

    // dense series over the visible periods: 0 when nothing, null when there's no data at all
    const series = data.members.map((m) => {
        const values = known.map((k) => (k ? 0 : null))
        for (const p of m.points) if (p[0] >= offset && known[p[0] - offset]) values[p[0] - offset] = p[column]
        return { id: m.id, raw: values, values: smoothValues(values, Number(state.smooth)), total: values.reduce((a, v) => a + (v ?? 0), 0) }
    }).filter((s) => s.total > 0)
    const byId = new Map(series.map((s) => [s.id, s]))
    const ranked = [...series].sort((a, b) => b.total - a.total)
    const picked = (state.picked ?? ranked.slice(0, 5).map((s) => s.id)).filter((id) => byId.has(id)).slice(0, MEMBER_COLORS.length)
    // a member keeps their colour while picked: the slot follows the order they were added
    const colorOf = new Map(picked.map((id, i) => [id, MEMBER_COLORS[i]]))

    const pad = { top: 10, bottom: 24 }
    const plotH = 220
    const height = pad.top + plotH + pad.bottom
    const base = pad.top + plotH
    // a loop, not Math.max(...): days × members can be more values than a call takes
    const max = niceMax(series.reduce((m, s) => s.values.reduce((mm, v) => (v != null && v > mm ? v : mm), m), 0))
    const y = (v) => base - (v / max) * plotH
    const path = (values) => {
        let d = ''
        let open = false
        values.forEach((v, i) => {
            if (v == null) return (open = false)
            d += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
            open = true
        })
        return d
    }

    const grid = [0, 1, 2, 3].map((k) => svg('g', {},
        svg('line', { class: k ? 'grid' : 'baseline', x1: left, x2: width - right, y1: y((max / 3) * k), y2: y((max / 3) * k) }),
        svg('text', { class: 'axis-label', x: left - 8, y: y((max / 3) * k) + 4, 'text-anchor': 'end' }, fmtCompact((max / 3) * k)),
    ))
    const step = n > 1 ? x(1) - x(0) : plotW
    const firstKnown = known.indexOf(true)
    const noData = firstKnown !== 0
        ? svg('rect', { class: 'no-data', x: left, y: pad.top, width: Math.max(0, (firstKnown < 0 ? n : firstKnown) * step), height: plotH })
        : null
    const context = series.filter((s) => !colorOf.has(s.id)).map((s) => svg('path', { class: 'member-context', d: path(s.values) }))
    const lines = picked.map((id) => svg('path', { class: 'member-line', d: path(byId.get(id).values), stroke: colorOf.get(id) }))
    const axis = ticks.map(({ i, label }) => svg('text', { class: 'axis-label', x: x(i), y: base + 17, 'text-anchor': 'middle' }, label))
    const markerEls = markers.map((m) => svg('line', { class: 'marker', x1: m.x, x2: m.x, y1: pad.top, y2: base }))
    const cross = svg('line', { class: 'crosshair', y1: pad.top, y2: base, visibility: 'hidden' })
    const dots = picked.map((id) => svg('circle', { class: 'hover-dot', r: 4, fill: colorOf.get(id), visibility: 'hidden' }))
    const chart = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `${metricLabel} por membro ao longo do tempo` },
        noData, grid, markerEls, context, lines, axis, cross, dots)

    const tip = h('div', { class: 'tl-tip', hidden: true })
    const wrap = h('div', { class: 'tl-chart', style: 'position:relative' }, chart, tip)
    const show = (i) => {
        if (i == null) {
            tip.hidden = true
            cross.setAttribute('visibility', 'hidden')
            return dots.forEach((d) => d.setAttribute('visibility', 'hidden'))
        }
        cross.setAttribute('x1', x(i))
        cross.setAttribute('x2', x(i))
        cross.setAttribute('visibility', 'visible')
        picked.forEach((id, k) => {
            const v = byId.get(id).values[i]
            dots[k].setAttribute('visibility', v == null ? 'hidden' : 'visible')
            if (v != null) dots[k].setAttribute('cx', x(i)), dots[k].setAttribute('cy', y(v))
        })
        // the real values, sorted; with smoothing on, the average shown next to them
        const smoothing = Number(state.smooth) > 1
        const top = series.filter((s) => s.raw[i] > 0).sort((a, b) => b.raw[i] - a.raw[i])
        const rows = picked.map((id) => [id, byId.get(id).raw[i], byId.get(id).values[i]]).sort((a, b) => (b[1] ?? -1) - (a[1] ?? -1))
        tip.replaceChildren(
            h('div', { class: 'tl-tip-title' }, fmtPeriod(buckets[i].t, data.bucket), i === n - 1 && h('span', { class: 'muted' }, ' (em curso)')),
            ...rows.map(([id, v, avg]) => h('div', { class: 'tl-tip-row' },
                h('span', {}, h('span', { class: 'swatch', style: `background:${colorOf.get(id)}` }), name(id)),
                h('span', {}, h('strong', {}, v == null ? 'sem dados' : fmtNumber(v)), smoothing && avg != null && h('span', { class: 'muted' }, ` · média ${fmtSmooth(avg)}`)))),
            top[0] && !colorOf.has(top[0].id) && h('div', { class: 'tl-tip-row muted' }, h('span', {}, `Mais: ${name(top[0].id)}`), h('span', {}, fmtNumber(top[0].raw[i]))),
            h('div', { class: 'muted small', style: 'margin-top:4px' }, `${top.length} ${top.length === 1 ? 'membro' : 'membros'} com atividade`),
        )
        tip.hidden = false
        const px = x(i)
        tip.style.left = `${px + 12 + 240 > width ? px - 12 - tip.offsetWidth : px + 12}px`
    }
    wrap.addEventListener('pointermove', (e) => {
        const px = e.clientX - wrap.getBoundingClientRect().left
        if (px < left || px > width - right) return show(null)
        show(Math.min(n - 1, Math.max(0, Math.floor(((px - left) / plotW) * n))))
    })
    wrap.addEventListener('pointerleave', () => show(null))

    // Picking members: legend chips (× removes), a search box, and shortcuts
    const setPicked = (ids) => onChange({ picked: ids })
    const listId = `members-${Math.random().toString(36).slice(2)}`
    const search = h('input', { type: 'search', list: listId, placeholder: picked.length >= MEMBER_COLORS.length ? 'Máximo de 8 membros' : 'Adicionar membro…', disabled: picked.length >= MEMBER_COLORS.length })
    const options = h('datalist', { id: listId }, ranked.filter((s) => !colorOf.has(s.id)).map((s) => h('option', { value: name(s.id) }, `${fmtNumber(s.total)} ${metricLabel.toLowerCase()}`)))
    search.addEventListener('change', () => {
        const q = search.value.trim().toLowerCase()
        if (!q) return
        const found = ranked.find((s) => name(s.id).toLowerCase() === q || s.id === q) ?? ranked.find((s) => !colorOf.has(s.id) && name(s.id).toLowerCase().includes(q))
        if (found && !colorOf.has(found.id)) setPicked([...picked, found.id])
        else if (!found) toast('Membro não encontrado', 'error')
    })
    const legend = h('div', { class: 'member-legend' },
        picked.map((id) => h('span', { class: 'member-chip' },
            h('span', { class: 'swatch', style: `background:${colorOf.get(id)}` }),
            name(id),
            h('span', { class: 'muted small' }, fmtNumber(byId.get(id).total)),
            h('button', { class: 'chip-x', title: 'Tirar do gráfico', 'aria-label': `Tirar ${name(id)}`, onclick: () => setPicked(picked.filter((p) => p !== id)) }, '×'),
        )),
        search, options,
        h('button', { class: 'small-btn', onclick: () => setPicked(ranked.slice(0, 5).map((s) => s.id)) }, 'Top 5'),
        h('button', { class: 'small-btn', onclick: () => setPicked(ranked.slice(0, 8).map((s) => s.id)) }, 'Top 8'),
        picked.length > 0 && h('button', { class: 'small-btn', onclick: () => setPicked([]) }, 'Limpar'),
    )

    return h('div', { class: 'tl-stack', style: 'margin-top:16px' },
        h('div', { class: 'tl-head', style: 'flex-wrap:wrap' },
            h('span', { class: 'tl-title' }, `Atividade por membro · ${metricLabel.toLowerCase()} por período`, Number(state.smooth) > 1 ? h('span', { class: 'muted' }, ` (média de ${state.smooth})`) : ''),
            h('div', { class: 'segmented', role: 'group' }, MEMBER_METRICS.map(([key, label]) =>
                h('button', { class: key === metric ? 'active' : null, 'aria-pressed': String(key === metric), onclick: () => onChange({ metric: key }) }, label))),
        ),
        h('p', { class: 'muted small tl-sub' }, `${series.length} membros com atividade neste intervalo (linhas cinzentas). As contas secundárias contam como a principal.`),
        legend,
        wrap,
    )
}

/** The history import from Discord: what it is, where it is, and the button. */
function historyImportCard(st, onStart) {
    const p = st.progress
    let state
    if (st.running) {
        state = h('span', {}, h('span', { class: 'badge accent' }, 'a importar'), ' ',
            `canal ${p?.done ?? 0}/${p?.total || '?'}${p?.channel ? ` (#${p.channel})` : ''} · ${fmtNumber(p?.messages ?? 0)} mensagens lidas`,
            p?.oldest ? ` · a ler ${fmtPeriod(p.oldest, 'day')}` : '')
    } else if (st.finishedAt) {
        state = h('span', {}, h('span', { class: 'badge ok' }, 'importado'), ` em ${fmtDate(st.finishedAt)} · ${fmtNumber(st.messages)} mensagens de membros`,
            st.failed?.length ? h('span', { class: 'error-text' }, ` · sem acesso a: ${st.failed.join(', ')}`) : '')
    } else if (st.startedAt) {
        state = h('span', {}, h('span', { class: 'badge warn' }, 'interrompido'), ` · ${st.channelsDone} canais lidos; continua onde parou`)
    } else state = h('span', { class: 'badge' }, 'por importar')
    if (st.finishedAt && !st.running) {
        return h('details', { class: 'card small import-card' },
            h('summary', {}, 'Histórico do Discord: ', state),
            h('p', { class: 'muted' }, 'Mensagens de todos os canais, horas em chamada pelo log de chamadas e entradas/saídas pelo log de entradas e saídas, de antes do registo de eventos do XP. Não mexe no XP nem nos ranks.'),
            h('button', { onclick: onStart, title: 'O que já foi lido não muda: só lê canais e threads que ainda não tinham sido lidos' }, 'Procurar canais novos'),
        )
    }
    return h('div', { class: 'card import-card' },
        h('div', { class: 'row between' },
            h('div', {},
                h('strong', {}, 'Histórico do Discord'),
                h('div', { class: 'muted small' }, 'Lê as mensagens de todos os canais, o log de chamadas e o log de entradas e saídas para preencher o passado (antes do registo de eventos do XP). Não mexe no XP nem nos ranks. Pode demorar bastante; se o bot reiniciar, continua onde parou.'),
                h('div', { class: 'small', style: 'margin-top:6px' }, state, st.error ? h('span', { class: 'error-text' }, ` · erro: ${st.error}`) : ''),
            ),
            !st.running && h('button', { class: 'primary', onclick: onStart }, st.startedAt ? 'Continuar importação' : 'Importar histórico'),
        ),
    )
}

async function timelineStats(container) {
    let data = null
    let lastWidth = 0
    const controls = h('div', { class: 'row tl-controls' })
    const body = h('div', { class: 'tl-body' })
    const importBox = h('div')
    container.replaceChildren(importBox, controls, body)

    function segmented(options, current, onPick) {
        return h('div', { class: 'segmented', role: 'group' }, options.map(([value, label]) =>
            h('button', { class: value === current ? 'active' : null, 'aria-pressed': String(value === current), onclick: () => onPick(value) }, label)))
    }
    function renderControls() {
        controls.replaceChildren(
            segmented(TIMELINE_RANGES, timelineState.range, (v) => ((timelineState.range = v), renderControls(), render())),
            segmented(TIMELINE_BUCKETS, timelineState.bucket, (v) => ((timelineState.bucket = v), renderControls(), load())),
            h('div', { class: 'row', style: 'gap:6px', title: 'Média móvel de N períodos, para ver a tendência em vez do ruído' },
                h('span', { class: 'muted small' }, 'Suavizar'),
                segmented(TIMELINE_SMOOTH, timelineState.smooth, (v) => ((timelineState.smooth = v), renderControls(), render())),
            ),
            h('div', { class: 'grow' }),
            h('button', { onclick: () => ((timelineState.table = !timelineState.table), renderControls(), render()) }, timelineState.table ? 'Ver gráficos' : 'Ver tabela'),
        )
    }

    async function load() {
        body.replaceChildren(h('p', { class: 'muted' }, 'A carregar…'))
        try {
            data = await api('GET', `/api/stats/timeline?bucket=${timelineState.bucket}`)
        } catch (err) {
            return body.replaceChildren(h('p', { class: 'error-text' }, err.message))
        }
        render()
    }

    function visibleBuckets() {
        if (timelineState.range === 'all') return data.buckets
        const from = Date.now() - Number(timelineState.range) * 86_400_000
        return data.buckets.filter((b, i) => (data.buckets[i + 1]?.t ?? Infinity) > from)
    }

    function renderTable(buckets) {
        return h('div', { class: 'table-wrap', style: 'max-height:70vh' },
            h('table', {},
                h('thead', {}, h('tr', {}, h('th', {}, 'Período'), shownSeries(buckets).map((s) => h('th', { class: 'num' }, s.label)))),
                h('tbody', {}, [...buckets].reverse().map((b) => h('tr', { style: 'cursor:default' },
                    h('td', {}, fmtPeriod(b.t, data.bucket)),
                    shownSeries(buckets).map((s) => h('td', { class: 'num' }, b[s.key] == null ? h('span', { class: 'muted' }, '—') : fmtNumber(b[s.key]))),
                ))),
            ),
        )
    }

    function render() {
        if (!data) return
        const buckets = visibleBuckets()
        if (!buckets.length) return body.replaceChildren(h('p', { class: 'muted' }, 'Sem dados.'))
        const since = (label, t) => t != null && `${label} desde ${fmtPeriod(t, 'day')}`
        const notes = h('p', { class: 'muted small' },
            data.serverStart ? `Servidor criado em ${fmtPeriod(data.serverStart, 'day')}. ` : '',
            [since('Membros ativos', data.activeFrom), since('mensagens', data.messagesFrom), since('chamadas', data.callsFrom), since('entradas e saídas', data.membersFrom)].filter(Boolean).join(', ') || 'Ainda não há dados de atividade',
            '. ',
            data.detailedFrom ? `A linha tracejada é o início do registo de eventos do XP (${fmtPeriod(data.detailedFrom, 'day')}); antes disso os dados vêm do histórico do Discord.` : '',
        )
        if (timelineState.table) return body.replaceChildren(notes, renderTable(buckets))

        const width = Math.max(320, body.clientWidth || container.clientWidth || 800)
        const left = 48
        const right = 12
        const n = buckets.length
        const plotW = width - left - right
        const x = (i) => left + (n > 1 ? ((i + 0.5) / n) * plotW : plotW / 2)
        const ticks = xTicks(buckets)
        const indexOfTime = (t) => buckets.findIndex((b, i) => t >= b.t && t < (buckets[i + 1]?.t ?? Infinity))
        const markers = [data.detailedFrom].filter(Boolean).map((t) => indexOfTime(t)).filter((i) => i >= 0).map((i) => ({ x: x(i) - plotW / n / 2 }))

        const listeners = new Set()
        const hover = { add: (fn) => listeners.add(fn) }
        const series = shownSeries(buckets)
        const window = Number(timelineState.smooth)
        // what the charts draw: the smoothed values where smoothing applies, the real ones elsewhere
        const drawn = buckets.map((b) => ({ ...b }))
        if (window > 1) {
            for (const s of series.filter((x) => x.smooth)) smoothValues(buckets.map((b) => b[s.key]), window).forEach((v, i) => (drawn[i][s.key] = v))
        }
        const charts = series.map((s, k) => timelineChart(window > 1 && s.smooth ? { ...s, note: `média de ${window}` } : s, drawn, width, x, hover, ticks, markers, k === series.length - 1))
        const tip = h('div', { class: 'tl-tip', hidden: true })
        const stack = h('div', { class: 'tl-stack' }, charts, tip)

        const show = (i) => {
            listeners.forEach((fn) => fn(i))
            if (i == null) return (tip.hidden = true)
            const b = buckets[i]
            tip.replaceChildren(
                h('div', { class: 'tl-tip-title' }, fmtPeriod(b.t, data.bucket), i === n - 1 && h('span', { class: 'muted' }, ' (em curso)')),
                ...series.map((s) => h('div', { class: 'tl-tip-row' }, h('span', { class: 'muted' }, s.label),
                    h('span', {},
                        h('strong', {}, b[s.key] == null ? 'sem dados' : `${fmtNumber(b[s.key])}${s.unit ?? ''}`),
                        window > 1 && s.smooth && drawn[i][s.key] != null && h('span', { class: 'muted' }, ` · média ${fmtSmooth(drawn[i][s.key])}`)))),
            )
            tip.hidden = false
            const px = x(i)
            tip.style.left = `${px + 12 + 220 > width ? px - 12 - tip.offsetWidth : px + 12}px`
        }
        stack.addEventListener('pointermove', (e) => {
            const rect = stack.getBoundingClientRect()
            const px = e.clientX - rect.left
            if (px < left || px > width - right) return show(null)
            show(Math.min(n - 1, Math.max(0, Math.floor(((px - left) / plotW) * n))))
        })
        stack.addEventListener('pointerleave', () => show(null))
        const geo = { width, x, ticks, markers, left, right, plotW }
        const members = h('div')
        const drawMembers = () => members.replaceChildren(memberChart(data, buckets, geo, timelineState, (change) => {
            Object.assign(timelineState, change)
            drawMembers()
        }))
        drawMembers()
        body.replaceChildren(notes, stack, members)
        lastWidth = body.clientWidth
    }

    renderControls()
    const observer = new ResizeObserver(() => {
        const w = body.clientWidth
        if (Math.abs(w - lastWidth) > 4 && data && !timelineState.table) (lastWidth = w), render()
    })
    observer.observe(body)
    let poll = null
    async function refreshImport(reloadWhenDone = false) {
        let st
        try {
            st = await api('GET', '/api/stats/history')
        } catch {
            return
        }
        clearTimeout(poll)
        importBox.replaceChildren(historyImportCard(st, async () => {
            try {
                await api('POST', '/api/stats/history/import')
                refreshImport(true)
            } catch (err) {
                toast(err.message, 'error')
            }
        }))
        if (st.running) poll = setTimeout(() => refreshImport(true), 3000)
        else if (reloadWhenDone) load()
    }
    refreshImport()
    cleanup = () => {
        observer.disconnect()
        clearTimeout(poll)
    }
    await load()
}

// ---- Yearly recap ----------------------------------------------------------------------------

// The member's year (lib/recap.js): an introduction in slides, the stats of each year, and an
// image to share, drawn here on a canvas. Members see their own; mods can open anyone's.

const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const MONTHS_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
const WEEKDAYS_PT = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const PERSONALITIES = {
    callKing: ['Lenda da call', 'Passaste mais tempo em call do que quase toda a gente. A call sem ti não é a mesma.'],
    chatterbox: ['Tagarela oficial', 'Poucos escreveram tanto como tu. O chat nunca esteve parado contigo.'],
    nightOwl: ['Coruja noturna', 'A tua melhor hora é quando os outros dormem.'],
    regular: ['Sempre presente', 'Dias e dias seguidos por cá. A casa é tua.'],
    earlyBird: ['Madrugador', 'Bom dia, CozyAlley! Chegas antes de toda a gente.'],
    weekender: ['Fã de fins de semana', 'Sábado e domingo são contigo.'],
    cozy: ['Alma cozy', 'Discreto mas sempre por perto. É disso que a CozyAlley é feita.'],
}
const RECAP_COLORS = ['#ffb3eb', '#8fb8ff', '#7fd8a4', '#f3c969']
const HOUR_MS = 3_600_000

const hoursOf = (ms) => Math.round(ms / HOUR_MS)
const fmtDay = (iso) => {
    const d = new Date(`${iso}T12:00:00Z`)
    return `${d.getUTCDate()} de ${MONTHS_LONG[d.getUTCMonth()]}`
}
const recapSeenKey = (r) => `recapSeen:${r.id ?? `plex-${r.plex?.id}`}:${r.year}`

/** Whose recap the address asks for (mods): a Discord member ID, or "plex-<ID>" for a Plex account. */
function recapAsked(idArg) {
    if (!me.full || !idArg) return null
    if (SNOWFLAKE.test(idArg)) return { arg: idArg, q: `?u=${idArg}` }
    const plex = /^plex-(\d{1,20})$/.exec(idArg)
    return plex ? { arg: idArg, q: `?p=${plex[1]}` } : null
}

/** "?plex=linked" after linking the Plex account: said once. */
function takePlexNotice() {
    const params = new URLSearchParams(location.search)
    if (params.get('plex') !== 'linked') return
    history.replaceState(null, '', location.pathname + location.hash)
    toast('Conta Plex ligada! 🍿')
}

async function recapPage(args) {
    const [yearArg, idArg] = args
    const asked = recapAsked(idArg)
    const q = asked?.q ?? ''
    const container = h('div', { class: 'recap' })
    layout('recap', container)
    takePlexNotice()

    const list = await api('GET', `/api/recap${q}`)
    const header = h('div', { class: 'row between recap-head' }, h('div', {}, h('h1', {}, 'Recap'), h('p', { class: 'muted' }, 'O teu ano na CozyAlley, um recap por ano.')))
    if (me.full) header.append(recapMemberPicker(asked?.arg, yearArg))
    if (!list.enabled && !me.full) return container.replaceChildren(header, h('div', { class: 'card' }, h('p', { class: 'muted' }, 'O recap está desligado de momento.')))
    if (!list.id && !list.plex?.id) return container.replaceChildren(header, h('div', { class: 'card muted' }, 'Escolhe um membro para veres o recap dele (a sessão por palavra-passe não tem conta do Discord).'))
    const plexBar = recapPlexBar(list, () => recapPage(args))
    if (!list.years.length) {
        return container.replaceChildren(header, plexBar ?? '', h('div', { class: 'card' },
            h('h2', {}, list.self ? 'Ainda não há recap para ti' : 'Ainda não há recap'),
            h('p', { class: 'muted' }, `O recap do ano abre a 31 de dezembro à noite. Até lá, continua a aparecer nas calls, nos chats e no Plex! 👀`),
        ))
    }
    const year = list.years.some((y) => String(y.year) === yearArg) ? Number(yearArg) : list.years.find((y) => y.open)?.year ?? list.years[0].year
    const latestOpen = list.years.find((y) => y.open)?.year
    const tabs = h('div', { class: 'segmented recap-years', role: 'tablist', 'aria-label': 'Ano' },
        list.years.map((y) => h('button', {
            role: 'tab',
            'aria-selected': String(y.year === year),
            class: y.year === year ? 'active' : null,
            onclick: () => (location.hash = `#/recap/${y.year}${asked ? `/${asked.arg}` : ''}`),
        }, String(y.year), y.year === latestOpen && y.year !== year && h('span', { class: 'badge accent' }, 'novo'), !y.open && h('span', { class: 'badge warn' }, 'pré-visualização'))),
    )
    header.append(tabs)
    const body = h('div', {}, h('p', { class: 'muted' }, 'A carregar…'))
    container.replaceChildren(header, plexBar ?? '', body)

    const r = await api('GET', `/api/recap/${year}${q}`)
    body.replaceChildren(recapView(r, { latest: year === latestOpen, self: r.self, serverPage: list.plex?.serverPage }))
    // The first time someone opens their newest recap, the introduction plays by itself
    if (r.self && r.open && year === latestOpen && !localStorage.getItem(recapSeenKey(r))) recapIntro(r)
}

/** The person's Plex account: link it, hide its part of the recap, unlink it. */
function recapPlexBar(list, reload) {
    const p = list.plex
    if (!p?.on || !list.self) return null
    const save = async (body, message) => {
        try {
            await api('PUT', '/api/recap/plex', body)
            toast(message)
            reload()
        } catch (err) {
            toast(err.message, 'error')
        }
    }
    if (!p.id) {
        if (!p.canLink) return null
        return h('div', { class: 'card recap-plexbar' },
            h('span', { class: 'plex-dot', 'aria-hidden': 'true' }, '▶'),
            h('div', { class: 'grow' }, h('strong', {}, 'Usas o Plex da CozyAlley?'), h('div', { class: 'muted small' }, 'Liga a tua conta Plex e o teu recap ganha as horas vistas, os filmes, as séries e a música do ano.')),
            h('a', { class: 'button plex', href: '/api/auth/plex?link=1' }, 'Ligar o meu Plex'),
        )
    }
    return h('div', { class: 'card recap-plexbar' },
        h('span', { class: 'plex-dot', 'aria-hidden': 'true' }, '▶'),
        h('div', { class: 'grow' },
            h('strong', {}, p.hidden ? 'A tua parte do Plex está escondida' : `Plex ligado${p.name ? `: ${p.name}` : ''}`),
            h('div', { class: 'muted small' }, p.hidden ? 'Não aparece no teu recap, no /recap nem no top do servidor.' : 'O que viste no Plex aparece no teu recap.'),
        ),
        p.serverPage && !p.hidden && h('a', { class: 'button', href: `#/plexano` }, 'O ano do servidor'),
        h('button', { onclick: () => save({ hidden: !p.hidden }, p.hidden ? 'O Plex voltou ao teu recap' : 'Parte do Plex escondida') }, p.hidden ? 'Mostrar outra vez' : 'Esconder'),
        p.canLink && h('button', { class: 'link', onclick: () => confirm('Desligar a tua conta Plex do Discord?') && save({ unlink: true }, 'Conta Plex desligada') }, 'Desligar'),
    )
}

/** Mods: whose recap to see (by Discord ID, or plex-ID for a Plex account). */
function recapMemberPicker(asked, yearArg) {
    const input = h('input', { placeholder: 'ID do membro ou plex-ID…', value: asked ?? '', class: 'mono', style: 'width: 220px' })
    const go = () => {
        const id = input.value.trim()
        if (id && !SNOWFLAKE.test(id) && !/^plex-\d{1,20}$/.test(id)) return toast('Escreve o ID do Discord do membro (ou plex-ID de uma conta Plex)', 'error')
        location.hash = `#/recap/${yearArg ?? ''}${id ? `/${id}` : ''}`
    }
    input.addEventListener('keydown', (e) => e.key === 'Enter' && go())
    return h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Ver recap de:'), input, h('button', { onclick: go }, 'Ver'), asked && h('button', { onclick: () => (location.hash = `#/recap/${yearArg ?? ''}`) }, 'O meu'))
}

const PLEX_TAGS = {
    couchKing: ['Rei do sofá', 'Mais horas no Plex do que em call. O sofá já tem a tua forma.'],
    cinephile: ['Cinéfilo', 'Filme atrás de filme. Os críticos que se cuidem.'],
    binger: ['Maratonista', 'Um episódio só? Nunca ouviste falar disso.'],
    melomane: ['Melómano', 'O teu ano teve banda sonora, e foste tu que a escolheste.'],
    couch: ['Alma de sofá', 'Manta, pipocas e play. É assim que se faz.'],
}
const plexOk = (r) => Boolean(r.plex && !r.plex.unavailable)

/** The tag that sums up the year: from Discord, from Plex, or "Rei do sofá" when Plex wins. */
function recapTag(r) {
    const p = plexOk(r) ? r.plex : null
    const plexHours = p ? p.ms / HOUR_MS : 0
    if (r.discord && p && plexHours >= 50 && p.ms > r.callMs) return PLEX_TAGS.couchKing
    if (r.discord) return PERSONALITIES[r.personality] ?? null
    if (!p) return null
    const video = p.byType.movie + p.byType.episode
    if (p.byType.track > video) return PLEX_TAGS.melomane
    if (p.byType.movie > p.byType.episode && plexHours >= 50) return PLEX_TAGS.cinephile
    if (p.binge?.episodes >= 8) return PLEX_TAGS.binger
    return PLEX_TAGS.couch
}

function recapView(r, { latest, self, serverPage }) {
    const name = r.name ?? r.people?.[r.id]?.name ?? r.id
    const tag = recapTag(r)
    const p = plexOk(r) ? r.plex : null
    const rankName = (n) => (n ? r.rankNames[n - 1] ?? `rank ${n}` : null)
    const top = r.discord && (r.position.call.top <= r.position.messages.top ? { n: r.position.call.top, what: 'em horas de call' } : { n: r.position.messages.top, what: 'em mensagens' })
    const badges = [
        top && top.n <= 50 && [`Top ${top.n}%`, top.what],
        r.discord && (r.rank.to && r.rank.from && r.rank.to !== r.rank.from ? [rankName(r.rank.to), `${r.rank.to > r.rank.from ? 'subiste' : 'estavas'} de ${rankName(r.rank.from)}`] : r.rank.now && r.partial && [rankName(r.rank.now), 'o teu rank']),
        r.discord && r.memberSince && [memberFor(r.memberSince, r.year), 'na CozyAlley'],
        p && [`${fmtNumber(hoursOf(p.ms))} h`, 'no Plex'],
    ].filter(Boolean)
    const hero = h('section', { class: `card recap-hero${latest ? ' latest' : ''}` },
        h('div', { class: 'recap-hero-text' },
            h('div', { class: 'recap-kicker' }, latest ? (self ? 'O TEU RECAP MAIS RECENTE' : 'RECAP MAIS RECENTE') : `RECAP DE ${r.year}`),
            h('h2', {}, self ? `O teu ${r.year} na CozyAlley` : `O ${r.year} de ${name} na CozyAlley`),
            h('p', { class: 'muted' }, tag ? `${tag[0]}. ${tag[1]}` : ''),
            r.partial && h('p', { class: 'small warn-text' }, 'O ano ainda não acabou: os números vão mudando até 31 de dezembro.'),
            h('div', { class: 'row' },
                h('button', { class: 'primary', onclick: () => recapIntro(r) }, '▶ Ver a introdução outra vez'),
                h('button', { onclick: () => downloadRecapImage(r) }, '⬇ Descarregar imagem'),
                p && serverPage && h('a', { class: 'button', href: `#/plexano/${r.year}` }, '🍿 O ano do servidor no Plex'),
            ),
        ),
        h('div', { class: 'recap-badges' }, badges.map(([value, label]) => h('div', { class: 'recap-badge' }, h('strong', {}, value), h('span', {}, label)))),
    )
    return h('div', { class: 'recap-body' },
        hero,
        r.discord && recapDiscord(r),
        p && plexSection(p, r),
        r.plex?.unavailable && h('section', { class: 'card muted' }, 'O Plex não respondeu agora. A parte do Plex volta a aparecer quando o servidor estiver de volta.'),
    )
}

/** The Discord part: messages, calls, channels, call buddies. */
function recapDiscord(r) {
    const stat = (label, value, sub) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub && h('div', { class: 'muted small' }, sub))
    const stats = h('div', { class: 'stats' },
        stat('Mensagens', fmtNumber(r.messages), r.bestMonth !== null && `mais em ${MONTHS_LONG[r.bestMonth]}`),
        stat('Horas em call', `${fmtNumber(hoursOf(r.callMs))} h`, r.longestSessionMs ? `maior sessão: ${fmtHours(r.longestSessionMs)}` : null),
        stat('Dias ativos', fmtNumber(r.activeDays), `de ${r.days.length}`),
        stat('Maior sequência', `${fmtNumber(r.streak)} dias`, 'seguidos com atividade'),
        stat('XP ganho', fmtNumber(r.xp), r.xpEstimated ? 'estimado (parte do ano antes do registo de XP)' : null),
        r.favHour !== null && stat('Hora favorita', `${r.favHour}h`, PERSONALITIES[r.personality]?.[0]),
    )

    const people = r.partners.map((p, i) => {
        const info = r.people?.[p.id] ?? {}
        return h('div', { class: 'recap-person' },
            info.avatar ? h('img', { src: info.avatar, alt: '', width: 40, height: 40 }) : h('span', { class: 'recap-avatar', style: `background:${RECAP_COLORS[i]}` }, (info.name ?? '?').slice(0, 1).toUpperCase()),
            h('div', { class: 'grow' }, h('strong', {}, info.name ?? p.id), h('div', { class: 'muted small' }, i === 0 ? 'A tua dupla do ano' : `${i + 1}.º lugar`)),
            h('strong', { class: 'recap-big' }, `${fmtNumber(hoursOf(p.ms))} h`),
        )
    })
    const maxCh = r.channels[0]?.n || 1
    const more = [
        r.bestDay && ['Dia mais ativo', `${fmtDay(r.bestDay.day)} (${fmtNumber(r.bestDay.messages)} mensagens)`],
        r.favWeekday !== null && ['Dia da semana favorito', WEEKDAYS_PT[r.favWeekday]],
        r.bestCallMonth !== null && ['Mês com mais call', MONTHS_LONG[r.bestCallMonth]],
        ['Pessoas que convidaste', fmtNumber(r.invites)],
        ['Awards recebidos', fmtNumber(r.awards)],
        r.dailies > 0 && ['!daily feitos', fmtNumber(r.dailies)],
        r.position.messages.pos && ['Posição em mensagens', `#${r.position.messages.pos} de ${r.position.messages.of}`],
        r.position.call.pos && ['Posição em horas de call', `#${r.position.call.pos} de ${r.position.call.of}`],
        r.memberSince && ['Membro desde', new Date(r.memberSince).toLocaleDateString('pt-PT', { dateStyle: 'long' })],
    ].filter(Boolean)

    return h('div', { class: 'recap-part' },
        h('h2', { class: 'recap-part-title' }, 'No Discord'),
        stats,
        h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h2', {}, 'Atividade ao longo do ano'), recapLegend()), recapHeatmap(r)),
        h('div', { class: 'recap-grid' },
            h('section', { class: 'card' }, h('h2', {}, 'Por mês'), recapMonths(r)),
            h('section', { class: 'card' },
                h('h2', {}, 'Canais onde mais escreveste'),
                r.channels.length
                    ? h('ol', { class: 'recap-channels' }, r.channels.map((c) => h('li', {},
                        h('div', { class: 'grow' }, h('strong', {}, c.name), h('div', { class: 'recap-bar' }, h('span', { style: `width:${Math.round((c.n / maxCh) * 100)}%` }))),
                        h('span', { class: 'muted' }, fmtNumber(c.n)))))
                    : h('p', { class: 'muted' }, 'Sem mensagens este ano.'),
                h('p', { class: 'muted small' }, 'Os chats de todas as calls contam como um só.'),
            ),
            h('section', { class: 'card' }, h('h2', {}, 'Com quem estiveste mais em call'), people.length ? people : h('p', { class: 'muted' }, 'Sem calls com outras pessoas este ano.')),
            h('section', { class: 'card' }, h('h2', {}, 'Mais do teu ano'), h('dl', { class: 'recap-more' }, more.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
        ),
    )
}

function fmtHours(ms) {
    const minutes = Math.round(ms / 60_000)
    return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}` : `${minutes} min`
}

/** "2 anos", "8 meses"... a member had been in the server at the end of `year`. */
function memberFor(since, year) {
    const end = Math.min(Date.now(), Date.UTC(year + 1, 0, 1))
    const months = Math.floor((end - new Date(since)) / (30.44 * 86_400_000))
    if (months >= 12) return `${Math.floor(months / 12)} ano${months >= 24 ? 's' : ''}`
    return months >= 1 ? `${months} ${months === 1 ? 'mês' : 'meses'}` : 'novo'
}

const HEAT_LEVELS = ['var(--panel-2)', '#5a3a58', '#8f5584', '#c97ab5', '#ffb3eb']
function recapLegend() {
    return h('div', { class: 'recap-legend muted small' }, 'menos', HEAT_LEVELS.map((c) => h('span', { style: `background:${c}` })), 'mais')
}

/** One square per day, a column per week (Monday first), darker = more messages and call time. */
function recapHeatmap(r) {
    const score = r.days.map(([m, min]) => m + min / 10)
    const nonZero = score.filter(Boolean).sort((a, b) => a - b)
    const q = (p) => nonZero[Math.min(nonZero.length - 1, Math.floor(p * nonZero.length))] ?? 0
    const cuts = [q(0.25), q(0.5), q(0.75)]
    const level = (v) => (!v ? 0 : v <= cuts[0] ? 1 : v <= cuts[1] ? 2 : v <= cuts[2] ? 3 : 4)
    const first = new Date(Date.UTC(r.year, 0, 1))
    const pad = (first.getUTCDay() + 6) % 7
    const cells = []
    for (let i = 0; i < pad; i++) cells.push(h('span', { class: 'empty' }))
    r.days.forEach(([m, min], i) => {
        const d = new Date(first.getTime() + i * 86_400_000)
        cells.push(h('span', { title: `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}: ${fmtNumber(m)} mensagens, ${fmtNumber(min)} min em call`, style: `background:${HEAT_LEVELS[level(score[i])]}` }))
    })
    return h('div', { class: 'recap-heat-wrap' },
        h('div', { class: 'recap-heat', role: 'img', 'aria-label': 'Mapa de calor da atividade: um quadrado por dia' }, cells),
        h('div', { class: 'recap-heat-months muted small' }, MONTHS_SHORT.map((m) => h('span', {}, m))),
    )
}

function recapMonths(r) {
    const width = 340
    const height = 180
    const bottom = 20
    const maxM = Math.max(1, ...r.months.map((m) => m.messages))
    const maxC = Math.max(1, ...r.months.map((m) => m.callMs))
    const col = width / 12
    const bar = Math.max(4, col * 0.32)
    const usable = height - bottom - 6
    return h('div', {},
        h('div', { class: 'recap-legend muted small' }, h('span', { style: 'background:#ffb3eb' }), 'Mensagens', h('span', { style: 'background:#8fb8ff; margin-left: 10px' }), 'Horas em call'),
        svg('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', role: 'img', 'aria-label': 'Mensagens e horas em call por mês' },
            r.months.map((m, i) => {
                const x = i * col + col / 2
                const hm = (m.messages / maxM) * usable
                const hc = (m.callMs / maxC) * usable
                return svg('g', {},
                    svg('rect', { x: x - bar - 1, y: height - bottom - hm, width: bar, height: hm, rx: 2, fill: '#ffb3eb' }, svg('title', {}, `${MONTHS_LONG[i]}: ${fmtNumber(m.messages)} mensagens`)),
                    svg('rect', { x: x + 1, y: height - bottom - hc, width: bar, height: hc, rx: 2, fill: '#8fb8ff' }, svg('title', {}, `${MONTHS_LONG[i]}: ${fmtNumber(hoursOf(m.callMs))} h em call`)),
                    svg('text', { x, y: height - 5, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--muted)' }, MONTHS_SHORT[i]),
                )
            }),
        ),
    )
}

// ---- The Plex part (lib/plexRecap.js) ----

const PLEX_COLOR = '#e5a00d'
const PLEX_HEAT = ['var(--panel-2)', '#4d3a17', '#7d5c18', '#b38214', '#e5a00d']
const DEVICES = { tv: 'TV', mobile: 'Telemóvel', pc: 'Computador', web: 'Browser', other: 'Outros' }
const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const pct = (share) => `${Math.round(share * 100)}%`
const posterUrl = (key) => (/^\d+$/.test(String(key ?? '')) ? `/api/recap/poster/${key}` : null)

/** A poster (or a coloured box with the first letter, when Plex has none). */
function poster(key, title, cls = 'poster') {
    const url = posterUrl(key)
    const box = h('span', { class: `${cls} poster-empty` }, (title ?? '?').slice(0, 1).toUpperCase())
    if (!url) return box
    const img = h('img', { class: cls, src: url, alt: '', loading: 'lazy' })
    img.addEventListener('error', () => img.replaceWith(box))
    return img
}

/** A list of titles with posters: [{ key, title, sub, value }]. */
function posterList(items) {
    return h('ol', { class: 'poster-list' }, items.map((t) => h('li', {},
        poster(t.key, t.title),
        h('div', { class: 'grow' }, h('strong', {}, t.title), t.sub && h('div', { class: 'muted small' }, t.sub)),
        h('span', { class: 'recap-big' }, t.value),
    )))
}

/** Horizontal bars: [{ label, value (0-1), text }]. */
function shareBars(items, color = PLEX_COLOR) {
    const max = Math.max(...items.map((i) => i.value), 0.0001)
    return h('div', { class: 'share-bars' }, items.map((i) => h('div', { class: 'share-row' },
        h('span', { class: 'share-label' }, i.label),
        h('span', { class: 'share-track' }, h('span', { style: `width:${Math.max(2, Math.round((i.value / max) * 100))}%;background:${color}` })),
        h('span', { class: 'share-text muted small' }, i.text),
    )))
}

/** Vertical bars with a label under each: [{ label, value, title, hot }]. */
function columnBars(items, { height = 150, color = PLEX_COLOR, hot = '#ffb3eb' } = {}) {
    const width = Math.max(240, items.length * 28)
    const bottom = 20
    const max = Math.max(1, ...items.map((i) => i.value))
    const col = width / Math.max(1, items.length)
    const bar = Math.max(4, Math.min(22, col * 0.6))
    return svg('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', role: 'img' },
        items.map((it, i) => {
            const x = i * col + col / 2
            const hh = (it.value / max) * (height - bottom - 6)
            return svg('g', {},
                svg('rect', { x: x - bar / 2, y: height - bottom - hh, width: bar, height: hh, rx: 2, fill: it.hot ? hot : color }, svg('title', {}, it.title)),
                svg('text', { x, y: height - 5, 'text-anchor': 'middle', 'font-size': 11, fill: it.hot ? hot : 'var(--muted)' }, it.label),
            )
        }),
    )
}

/** Minutes watched per day: one square per day, a column per week. */
function plexHeatmap(year, days) {
    const nonZero = days.filter(Boolean).sort((a, b) => a - b)
    const q = (p) => nonZero[Math.min(nonZero.length - 1, Math.floor(p * nonZero.length))] ?? 0
    const cuts = [q(0.25), q(0.5), q(0.75)]
    const level = (v) => (!v ? 0 : v <= cuts[0] ? 1 : v <= cuts[1] ? 2 : v <= cuts[2] ? 3 : 4)
    const first = new Date(Date.UTC(year, 0, 1))
    const pad = (first.getUTCDay() + 6) % 7
    const cells = []
    for (let i = 0; i < pad; i++) cells.push(h('span', { class: 'empty' }))
    days.forEach((min, i) => {
        const d = new Date(first.getTime() + i * 86_400_000)
        cells.push(h('span', { title: `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}: ${fmtHours(min * 60_000)}`, style: `background:${PLEX_HEAT[level(min)]}` }))
    })
    return h('div', { class: 'recap-heat-wrap' },
        h('div', { class: 'recap-heat', role: 'img', 'aria-label': 'Horas no Plex: um quadrado por dia' }, cells),
        h('div', { class: 'recap-heat-months muted small' }, MONTHS_SHORT.map((m) => h('span', {}, m))),
    )
}

/** Weekday x hour: when they watch. */
function plexClock(grid) {
    const max = Math.max(1, ...grid.flat())
    const order = [1, 2, 3, 4, 5, 6, 0] // Monday first
    return h('div', { class: 'plex-clock-wrap' },
        h('div', { class: 'plex-clock', role: 'img', 'aria-label': 'Quando vês: dias da semana por hora' },
            h('span'), Array.from({ length: 24 }, (_, hr) => h('span', { class: 'muted small clock-h' }, hr % 3 === 0 ? `${hr}h` : '')),
            order.map((wd) => [
                h('span', { class: 'muted small' }, WEEKDAYS_SHORT[wd]),
                grid[wd].map((min, hr) => h('span', { class: 'clock-cell', title: `${WEEKDAYS_PT[wd]} às ${hr}h: ${fmtHours(min * 60_000)}`, style: `background:${min ? PLEX_COLOR : 'var(--panel-2)'};opacity:${min ? 0.2 + 0.8 * (min / max) : 1}` })),
            ]),
        ),
    )
}

/** The Plex card of a recap. */
function plexSection(p, r) {
    const stat = (label, value, sub) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub && h('div', { class: 'muted small' }, sub))
    const split = [['Filmes', p.byType.movie, '#e5a00d'], ['Séries', p.byType.episode, '#8fb8ff'], ['Música', p.byType.track, '#ffb3eb']].filter(([, ms]) => ms > 0)
    const soulName = p.soulmate ? r.people?.[p.soulmate.discordId]?.name ?? p.soulmate.name : null
    const card = (title, ...content) => h('section', { class: 'card' }, h('h2', {}, title), ...content)
    return h('div', { class: 'recap-part plex-part' },
        h('h2', { class: 'recap-part-title' }, h('span', { class: 'plex-dot', 'aria-hidden': 'true' }, '▶'), 'No Plex'),
        h('div', { class: 'stats' },
            stat('Horas vistas', `${fmtNumber(hoursOf(p.ms))} h`, `${fmtNumber(Math.round(p.ms / 86_400_000))} dias de ecrã`),
            p.movieCount > 0 && stat('Filmes', fmtNumber(p.movieCount), p.movies[0] && `o mais visto: ${p.movies[0].title}`),
            p.episodeCount > 0 && stat('Episódios', fmtNumber(p.episodeCount), p.shows[0] && `mais de ${p.shows[0].title}`),
            p.music && stat('Música', `${fmtNumber(hoursOf(p.music.ms))} h`, p.music.artists[0] && `mais de ${p.music.artists[0].title}`),
            stat('Dias com Plex', fmtNumber(p.activeDays), `de ${p.days.length}`),
            p.position.pos && stat('No servidor', `#${p.position.pos}`, `de ${p.position.of} em horas vistas`),
        ),
        card('Atividade ao longo do ano', plexHeatmap(r.year, p.days)),
        h('div', { class: 'recap-grid' },
            card('Horas por mês', columnBars(p.months.map((ms, i) => ({ label: MONTHS_SHORT[i], value: ms, title: `${MONTHS_LONG[i]}: ${fmtHours(ms)}`, hot: i === p.bestMonth })))),
            card('Quando vês', plexClock(p.grid), p.favHour !== null && h('p', { class: 'muted small' }, `A tua hora: ${p.favHour}h, sobretudo à ${WEEKDAYS_PT[p.favWeekday]}.`)),
            split.length > 1 && card('Filmes, séries e música',
                h('div', { class: 'split-bar' }, split.map(([label, ms, color]) => h('span', { style: `flex:${ms};background:${color}`, title: `${label}: ${fmtHours(ms)}` }))),
                h('div', { class: 'recap-legend muted small' }, split.map(([label, ms, color]) => [h('span', { style: `background:${color};margin-left:8px` }), `${label} ${pct(ms / p.ms)}`])),
            ),
            p.genres.length > 0 && card('Géneros', shareBars(p.genres.map((g) => ({ label: g.name, value: g.share, text: pct(g.share) })))),
            p.decades.length > 0 && card('Décadas', columnBars(p.decades.map((d) => ({ label: `${String(d.decade).slice(2)}s`, value: d.ms, title: `Anos ${d.decade}: ${fmtHours(d.ms)}`, hot: d.ms === Math.max(...p.decades.map((x) => x.ms)) })))),
            p.releaseYears.length > 2 && card('Anos de lançamento',
                columnBars(p.releaseYears.slice(-24).map((y) => ({ label: y.year % 5 === 0 ? `'${String(y.year).slice(2)}` : '', value: y.ms, title: `${y.year}: ${fmtHours(y.ms)}`, hot: y.year === p.favReleaseYear }))),
                h('p', { class: 'muted small' }, `O teu ano favorito: ${p.favReleaseYear}. ${pct(p.newShare)} do que viste saiu este ano ou no anterior.`),
            ),
            p.movies.length > 0 && card('Filmes mais vistos', posterList(p.movies.map((m) => ({ key: m.key, title: m.title, sub: [m.year, m.plays > 1 ? `visto ${m.plays} vezes` : null].filter(Boolean).join(' · '), value: fmtHours(m.ms) })))),
            p.shows.length > 0 && card('Séries mais vistas', posterList(p.shows.map((sh) => ({ key: sh.key, title: sh.title, sub: `${fmtNumber(sh.episodes)} episódios`, value: `${fmtNumber(hoursOf(sh.ms))} h` })))),
            p.actors.length > 0 && card('Atores e realizadores',
                h('dl', { class: 'recap-more' }, p.actors.map((a) => [h('dt', {}, a.name), h('dd', {}, `${a.titles} títulos`)])),
                p.directors.length > 0 && h('p', { class: 'muted small' }, `Realização: ${p.directors.map((d) => `${d.name} (${d.titles})`).join(', ')}`),
            ),
            p.devices.length > 0 && card('Onde viste', shareBars(p.devices.map((d) => ({ label: DEVICES[d.name] ?? d.name, value: d.share, text: pct(d.share) })), '#8fb8ff')),
            p.music && card('Música',
                posterList(p.music.artists.slice(0, 3).map((a) => ({ key: a.key, title: a.title, sub: `${fmtNumber(a.plays)} faixas`, value: fmtHours(a.ms) }))),
                p.music.tracks[0] && h('p', { class: 'muted small' }, `Em repeat: ${p.music.tracks[0].title}${p.music.tracks[0].by ? ` (${p.music.tracks[0].by})` : ''}, ${fmtNumber(p.music.tracks[0].plays)} vezes.`),
                p.music.genres.length > 0 && shareBars(p.music.genres.map((g) => ({ label: g.name, value: g.share, text: pct(g.share) })), '#ffb3eb'),
            ),
            card('Mais do teu Plex', h('dl', { class: 'recap-more' }, [
                p.bestDay && ['Dia com mais Plex', `${fmtDay(p.bestDay.day)} (${fmtHours(p.bestDay.ms)})`],
                p.binge && ['Maior maratona', `${p.binge.episodes} episódios de ${p.binge.title} (${fmtDay(p.binge.day)})`],
                p.bestMonth !== null && ['Mês com mais Plex', MONTHS_LONG[p.bestMonth]],
                soulName && ['Alma gémea do Plex', `${soulName} (${p.soulmate.common} títulos em comum)`],
                ['Reproduções', fmtNumber(p.plays)],
            ].filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
        ),
    )
}

/** The Plex slides of the introduction: { bg, kicker, big, line, list, img }. */
function plexSlides(p, r) {
    const out = []
    const hours = hoursOf(p.ms)
    out.push({ bg: 'plex', kicker: r.discord ? 'E quando não estavas a falar…' : 'Manta, pipocas e play.', big: r.discord ? 'Estavas no Plex.' : `O teu ${r.year} no Plex.`, line: 'Bora ver o que andaste a ver.' })
    const days = Math.round(p.ms / 86_400_000)
    out.push({ bg: 'dark', kicker: 'No Plex viste', big: `${fmtNumber(hours)} ${hours === 1 ? 'hora' : 'horas'}`, line: days >= 2 ? `São ${fmtNumber(days)} dias seguidos de ecrã. As pipocas são por tua conta.` : 'Cada minuto valeu a pena.' })
    if (p.bestMonth !== null && p.months[p.bestMonth] >= 5 * HOUR_MS) out.push({ bg: 'plex', kicker: 'O teu mês de sofá', big: MONTHS_LONG[p.bestMonth], line: `${fmtNumber(hoursOf(p.months[p.bestMonth]))} horas nesse mês. Estava frio lá fora?` })
    if (p.movieCount > 0) {
        const [first, ...rest] = p.movies
        out.push({
            bg: 'yellow',
            kicker: 'Viste',
            big: `${fmtNumber(p.movieCount)} ${p.movieCount === 1 ? 'filme' : 'filmes'}`,
            img: first.key,
            line: first.plays > 1 ? `O teu favorito: ${first.title}, visto ${first.plays} vezes.` : `Para começar: ${first.title}.`,
            list: rest.slice(0, 2).map((m, i) => [`${i + 2}. ${m.title}`, m.plays > 1 ? `${m.plays}×` : fmtHours(m.ms)]),
        })
    }
    const show = p.shows[0]
    if (show && show.episodes >= 3) {
        out.push({
            bg: 'blue',
            kicker: 'A série que não largaste',
            big: show.title,
            img: show.key,
            line: `${fmtNumber(show.episodes)} episódios, ${fmtNumber(hoursOf(show.ms))} h. Já acabou ou ainda vais a meio?`,
            list: p.shows.slice(1, 4).map((s, i) => [`${i + 2}. ${s.title}`, `${s.episodes} ep.`]),
        })
    }
    if (p.binge) out.push({ bg: 'dark', kicker: 'A tua maior maratona', big: `${p.binge.episodes} episódios`, line: `de ${p.binge.title} num só dia (${fmtDay(p.binge.day)}). Dormir é para os fracos.` })
    const genre = p.genres[0]
    if (genre && genre.share >= 0.1) out.push({ bg: 'pink', kicker: 'O teu género do ano', big: genre.name, line: `${pct(genre.share)} do teu tempo.`, list: p.genres.slice(1, 4).map((g) => [g.name, pct(g.share)]) })
    const decade = [...p.decades].sort((a, b) => b.ms - a.ms)[0]
    if (p.newShare >= 0.7) out.push({ bg: 'green', kicker: 'Só coisas novas', big: pct(p.newShare), line: 'do que viste saiu este ano ou no anterior. Sempre em dia.' })
    else if (decade && decade.decade < r.year - 15) out.push({ bg: 'green', kicker: 'Viveste nos', big: `anos ${decade.decade >= 2000 ? decade.decade : String(decade.decade).slice(2)}`, line: `${pct(decade.ms / (p.byType.movie + p.byType.episode || 1))} do teu tempo foi em títulos dessa década. Clássico.` })
    else if (p.favReleaseYear) out.push({ bg: 'green', kicker: 'O teu ano favorito do cinema e da TV', big: String(p.favReleaseYear), line: 'Foi o ano de lançamento que mais viste.' })
    if (p.actors[0]) out.push({ bg: 'yellow', kicker: 'Quem mais te acompanhou', big: p.actors[0].name, line: `Aparece em ${p.actors[0].titles} títulos que viste.` })
    if (p.favHour !== null) {
        const hr = p.favHour
        out.push({ bg: 'dark', kicker: 'O teu horário de cinema', big: `${hr}h`, line: `${hr >= 22 || hr < 5 ? 'À noite é que sabe bem.' : hr < 12 ? 'De manhã? Respeito.' : hr < 19 ? 'Tarde de sofá, a melhor tarde.' : 'Depois do jantar, como manda a tradição.'} Sobretudo à ${WEEKDAYS_PT[p.favWeekday]}.` })
    }
    const device = p.devices[0]
    if (device && device.share >= 0.5 && device.name !== 'other') out.push({ bg: 'blue', kicker: 'Viste', big: pct(device.share), line: `${{ tv: 'na TV. Ecrã grande, como deve ser.', mobile: 'no telemóvel. Cinema de bolso.', pc: 'no computador. Uma aba para trabalhar, outra para o Plex.', web: 'no browser. Onde houver internet, há Plex.' }[device.name]}` })
    if (p.music?.artists[0]) out.push({ bg: 'pink', kicker: 'O teu artista do ano', big: p.music.artists[0].title, img: p.music.artists[0].key, line: p.music.tracks[0] ? `E em repeat: ${p.music.tracks[0].title}, ${fmtNumber(p.music.tracks[0].plays)} vezes.` : `${fmtNumber(hoursOf(p.music.ms))} horas de música.` })
    if (p.position.pos && p.position.top <= 25) out.push({ bg: 'plex', kicker: 'No Plex ficaste no', big: `Top ${p.position.top}%`, line: `do servidor em horas vistas. ${p.position.top <= 5 ? 'O Plex devia pagar-te renda.' : 'Nada mau!'}` })
    if (p.soulmate) {
        const name = r.people?.[p.soulmate.discordId]?.name ?? p.soulmate.name
        if (name) out.push({ bg: 'yellow', kicker: 'A tua alma gémea do Plex', big: name, line: `Viram ${p.soulmate.common} títulos em comum. Marquem uma maratona juntos.` })
    }
    return out
}

// ---- "O ano da CozyAlley no Plex": the whole server's year ----

async function plexServerPage([yearArg]) {
    const container = h('div', { class: 'recap' })
    layout('recap', container)
    const now = new Date().getUTCFullYear()
    const year = /^\d{4}$/.test(yearArg ?? '') ? Number(yearArg) : now
    const header = h('div', { class: 'row between recap-head' },
        h('div', {}, h('h1', {}, `O ${year} da CozyAlley no Plex`), h('p', { class: 'muted' }, 'O que o servidor viu e ouviu, todos juntos.')),
        h('div', { class: 'row' },
            h('button', { onclick: () => (location.hash = `#/plexano/${year - 1}`) }, `‹ ${year - 1}`),
            year < now && h('button', { onclick: () => (location.hash = `#/plexano/${year + 1}`) }, `${year + 1} ›`),
            h('a', { class: 'button', href: `#/recap/${year}` }, 'O meu recap'),
        ),
    )
    container.replaceChildren(header, h('p', { class: 'muted' }, 'A carregar… (a primeira vez pode demorar um bocado)'))
    let d
    try {
        d = await api('GET', `/api/recap/${year}/plex-server`)
    } catch (err) {
        return container.replaceChildren(header, h('div', { class: 'card muted' }, err.message))
    }
    const stat = (label, value, sub) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub && h('div', { class: 'muted small' }, sub))
    const card = (title, ...content) => h('section', { class: 'card' }, h('h2', {}, title), ...content)
    const titles = (list, unit) => posterList(list.map((t) => ({ key: t.key, title: t.title, sub: [t.year, `${t.viewers} ${t.viewers === 1 ? 'pessoa' : 'pessoas'}`].filter(Boolean).join(' · '), value: unit(t) })))
    container.replaceChildren(header,
        d.partial ? h('p', { class: 'small warn-text' }, 'O ano ainda não acabou: os números vão mudando.') : '',
        h('div', { class: 'stats' },
            stat('Horas vistas', `${fmtNumber(hoursOf(d.ms))} h`, `${fmtNumber(Math.round(d.ms / 86_400_000))} dias seguidos`),
            stat('Reproduções', fmtNumber(d.plays)),
            stat('Pessoas', fmtNumber(d.people), 'que viram alguma coisa'),
            d.genres[0] && stat('Género do ano', d.genres[0].name, pct(d.genres[0].share)),
            d.devices[0] && stat('Ecrã favorito', DEVICES[d.devices[0].key] ?? d.devices[0].key, pct(d.devices[0].share)),
        ),
        card('Atividade ao longo do ano', plexHeatmap(year, d.days)),
        h('div', { class: 'recap-grid' },
            card('Horas por mês', columnBars(d.months.map((ms, i) => ({ label: MONTHS_SHORT[i], value: ms, title: `${MONTHS_LONG[i]}: ${fmtHours(ms)}`, hot: ms === Math.max(...d.months) && ms > 0 })))),
            d.top.length > 0 && card('Quem mais viu', h('ol', { class: 'recap-channels' }, d.top.map((t) => h('li', {},
                h('div', { class: 'grow' }, h('strong', {}, d.people?.[t.discordId]?.name ?? t.name ?? '?'), h('div', { class: 'recap-bar' }, h('span', { style: `width:${Math.round((t.ms / d.top[0].ms) * 100)}%;background:${PLEX_COLOR}` }))),
                h('span', { class: 'muted' }, `${fmtNumber(hoursOf(t.ms))} h`))))),
            d.movies.length > 0 && card('Filmes do ano', titles(d.movies, (t) => `${fmtNumber(t.plays)}×`)),
            d.shows.length > 0 && card('Séries do ano', titles(d.shows, (t) => `${fmtNumber(hoursOf(t.ms))} h`)),
            d.genres.length > 0 && card('Géneros', shareBars(d.genres.map((g) => ({ label: g.key, value: g.share, text: pct(g.share) })))),
            d.decades.length > 0 && card('Décadas', columnBars(d.decades.map((x) => ({ label: `${String(x.decade).slice(2)}s`, value: x.ms, title: `Anos ${x.decade}: ${fmtHours(x.ms)}` })))),
            d.devices.length > 0 && card('Onde se viu', shareBars(d.devices.map((x) => ({ label: DEVICES[x.key] ?? x.key, value: x.share, text: pct(x.share) })), '#8fb8ff')),
            d.artists.length > 0 && card('Artistas do ano', titles(d.artists.slice(0, 5), (t) => `${fmtNumber(hoursOf(t.ms))} h`)),
        ),
        h('p', { class: 'muted small' }, 'No top de quem mais viu só aparece quem tem a conta Plex ligada ou entrou com o Plex, e não escondeu a sua parte.'),
    )
}

// ---- The introduction: one thing per slide ----

/** The slides of a recap: { bg, kicker, big, line, list }, only those with something to say. */
function recapSlides(r) {
    const name = r.name ?? r.people?.[r.id]?.name ?? null
    const first = (name ?? '').split(/\s+/)[0]
    const self = r.self ?? r.id === me.id
    const slides = [{ bg: 'dark', kicker: self ? `Olá${first ? `, ${first}` : ''}.` : `O ano de ${name ?? r.id}`, big: r.partial ? `${r.year} está a acabar.` : `${r.year} acabou.`, line: 'Bora ver o que andaste a fazer por aqui? Toca para avançar.' }]
    if (r.discord) slides.push(...discordSlides(r))
    if (plexOk(r)) slides.push(...plexSlides(r.plex, r))
    if (r.discord) {
        const top = r.position.call.top <= r.position.messages.top ? { n: r.position.call.top, what: 'de quem passou mais tempo em call' } : { n: r.position.messages.top, what: 'de quem mais escreveu' }
        if (top.n <= 25) slides.push({ bg: 'green', kicker: 'Ficaste no', big: `Top ${top.n}%`, line: `${top.what} no servidor. ${top.n <= 5 ? 'Lenda.' : 'Nada mau!'}` })
        if (r.invites > 0) slides.push({ bg: 'yellow', kicker: 'Trouxeste', big: `${r.invites} ${r.invites === 1 ? 'pessoa' : 'pessoas'}`, line: 'para a CozyAlley. Obrigado por fazeres crescer a casa!' })
    }
    const tag = recapTag(r)
    if (tag) slides.push({ bg: 'pink', kicker: 'Se o teu ano fosse uma etiqueta', big: tag[0], line: tag[1] })
    slides.push({ bg: 'dark', last: true })
    return slides
}

/** The Discord slides: messages, calls, buddy, channels, hour, streak. */
function discordSlides(r) {
    const slides = []
    const hours = hoursOf(r.callMs)
    if (r.messages) {
        const line = r.messages >= 10_000 ? 'mensagens. Se fossem SMS, o teu tarifário estava a chorar.' : r.messages >= 2_000 ? 'mensagens. Os teclados agradecem o exercício.' : 'mensagens. Pouco mas bom: qualidade acima de quantidade.'
        slides.push({ bg: 'pink', kicker: 'Este ano escreveste', big: fmtNumber(r.messages), line })
    }
    if (r.bestDay && r.bestDay.messages >= 20) slides.push({ bg: 'blue', kicker: 'O teu dia mais falador foi', big: fmtDay(r.bestDay.day), line: `${fmtNumber(r.bestDay.messages)} mensagens num só dia. Estava tudo bem em casa?` })
    if (hours >= 1) {
        const line = hours >= 48 ? `em call. São ${fmtNumber(Math.round(hours / 24))} dias seguidos a falar, sem pausas para respirar.` : 'em call. Cada minuto contou.'
        slides.push({ bg: 'green', kicker: 'Passaste', big: `${fmtNumber(hours)} ${hours === 1 ? 'hora' : 'horas'}`, line })
    }
    if (r.longestSessionMs >= 3 * HOUR_MS) slides.push({ bg: 'dark', kicker: 'A tua maratona do ano', big: fmtHours(r.longestSessionMs), line: 'seguidas numa call. Alguém se lembrou de beber água?' })
    const buddy = r.partners[0]
    if (buddy && buddy.ms >= HOUR_MS) {
        const name = r.people?.[buddy.id]?.name ?? 'alguém'
        slides.push({
            bg: 'yellow',
            kicker: 'A tua dupla do ano',
            big: name,
            line: `${fmtNumber(hoursOf(buddy.ms))} horas juntos em call. Já dividem a renda?`,
            list: r.partners.slice(1).map((p, i) => [`${i + 2}. ${r.people?.[p.id]?.name ?? p.id}`, `${fmtNumber(hoursOf(p.ms))} h`]),
        })
    }
    if (r.channels.length) {
        const [top, ...rest] = r.channels
        slides.push({ bg: 'pink', kicker: 'Os teus cantinhos favoritos', big: top.name, line: `${fmtNumber(top.n)} mensagens no ${top.name}. A casa é tua.`, list: rest.slice(0, 3).map((c, i) => [`${i + 2}. ${c.name}`, fmtNumber(c.n)]) })
    }
    if (r.favHour !== null) {
        const hr = r.favHour
        const line = hr >= 23 || hr < 5 ? 'Coruja noturna certificada. O sono pode esperar.' : hr < 11 ? 'Madrugador! O café já estava feito?' : hr < 18 ? 'Hora de lanche, hora de conversa.' : 'Depois do jantar é que é.'
        slides.push({ bg: 'dark', kicker: 'A tua hora favorita', big: `${hr}h`, line })
    }
    if (r.streak >= 5) slides.push({ bg: 'blue', kicker: 'A tua maior sequência', big: `${fmtNumber(r.streak)} dias`, line: 'seguidos com atividade. Consistência é contigo.' })
    return slides
}

function recapIntro(r) {
    localStorage.setItem(recapSeenKey(r), '1')
    const slides = recapSlides(r)
    let i = 0
    let image = null
    const bars = h('div', { class: 'story-bars' }, slides.map(() => h('span')))
    const content = h('div', { class: 'story-content' })
    const counter = h('span', { class: 'small' })
    const close = () => {
        bg.remove()
        document.removeEventListener('keydown', onKey)
    }
    const show = (n) => {
        i = Math.max(0, Math.min(slides.length - 1, n))
        const s = slides[i]
        story.className = `story story-${s.bg}`
        ;[...bars.children].forEach((b, j) => b.classList.toggle('done', j <= i))
        counter.textContent = `${i + 1} / ${slides.length}`
        if (s.last) {
            image ??= recapImage(r)
            const img = h('img', { class: 'story-image', alt: `Imagem do recap de ${r.year}` })
            image.then((canvas) => (img.src = canvas.toDataURL('image/png'))).catch(() => img.remove())
            content.replaceChildren(
                h('div', { class: 'story-final' },
                    h('div', { class: 'story-kicker' }, `Isto foi o teu ${r.year}.`),
                    img,
                    h('button', { class: 'primary', onclick: () => downloadRecapImage(r) }, 'Descarregar imagem'),
                    h('button', { onclick: close }, 'Ver todas as estatísticas'),
                    h('button', { class: 'link', onclick: () => show(0) }, 'Ver outra vez'),
                ),
            )
        } else {
            content.replaceChildren(
                h('button', { class: 'story-tap', onclick: () => show(i + 1), 'aria-label': 'Seguinte' },
                    s.img && poster(s.img, String(s.big), 'story-poster'),
                    h('span', { class: 'story-kicker' }, s.kicker),
                    h('span', { class: `story-big${String(s.big).length > 18 ? ' longer' : String(s.big).length > 10 ? ' long' : ''}` }, s.big),
                    s.list?.length && h('span', { class: 'story-list' }, s.list.map(([a, b]) => h('span', {}, h('span', {}, a), h('span', {}, b)))),
                    h('span', { class: 'story-line' }, s.line),
                ),
            )
        }
    }
    const onKey = (e) => {
        if (e.key === 'Escape') close()
        else if (e.key === 'ArrowRight') show(i + 1)
        else if (e.key === 'ArrowLeft') show(i - 1)
    }
    const story = h('div', { class: 'story', role: 'dialog', 'aria-label': `Recap de ${r.year}` },
        bars,
        h('div', { class: 'story-top' }, h('span', {}, `COZYALLEY · ${r.year}`), h('button', { class: 'link', onclick: close }, 'Saltar')),
        content,
        h('div', { class: 'story-nav' },
            h('button', { 'aria-label': 'Anterior', onclick: () => show(i - 1) }, '‹'),
            counter,
            h('button', { 'aria-label': 'Seguinte', onclick: () => show(i + 1) }, '›'),
        ),
    )
    const bg = h('div', { class: 'story-bg', onclick: (e) => e.target === bg && close() }, story)
    document.body.append(bg)
    document.addEventListener('keydown', onKey)
    show(0)
}

// ---- The image to share (1080 × 1350), drawn on a canvas ----

function loadImage(src) {
    return new Promise((resolve) => {
        if (!src) return resolve(null)
        const img = new Image()
        img.crossOrigin = 'anonymous' // Discord's CDN allows it, so the canvas can still be saved
        img.onload = () => resolve(img)
        img.onerror = () => resolve(null)
        img.src = src.replace(/size=\d+/, 'size=256')
    })
}

async function recapImage(r) {
    const W = 1080
    const H = 1350
    const P = 72
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const c = canvas.getContext('2d')
    const font = (weight, size) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
    const person = r.people?.[r.id] ?? {}
    const name = r.name ?? person.name ?? r.id ?? '?'
    const p = plexOk(r) ? r.plex : null
    const round = (x, y, w, hh, rad, fill) => {
        c.beginPath()
        c.roundRect(x, y, w, hh, rad)
        c.fillStyle = fill
        c.fill()
    }
    const fit = (text, weight, size, max) => {
        let s = size
        c.font = font(weight, s)
        while (c.measureText(text).width > max && s > 20) c.font = font(weight, (s -= 2))
        return text
    }

    c.fillStyle = '#15131a'
    c.fillRect(0, 0, W, H)
    c.textBaseline = 'alphabetic'
    c.font = font(800, 26)
    c.fillStyle = '#ffb3eb'
    c.fillText('COZYALLEY RECAP', P, P + 26)
    c.fillStyle = '#9a93a8'
    c.textAlign = 'right'
    c.fillText(String(r.year), W - P, P + 26)
    c.textAlign = 'left'

    // Avatar and name
    const avatar = await loadImage(person.avatar)
    const ay = P + 70
    c.save()
    c.beginPath()
    c.arc(P + 72, ay + 72, 72, 0, Math.PI * 2)
    c.clip()
    if (avatar) c.drawImage(avatar, P, ay, 144, 144)
    else {
        c.fillStyle = '#ffb3eb'
        c.fillRect(P, ay, 144, 144)
        c.fillStyle = '#2a1024'
        c.font = font(900, 64)
        c.textAlign = 'center'
        c.fillText(name.slice(0, 1).toUpperCase(), P + 72, ay + 95)
        c.textAlign = 'left'
    }
    c.restore()
    c.fillStyle = '#ece8f2'
    fit(name, 900, 68, W - P * 2 - 180)
    c.fillText(name, P + 176, ay + 78)
    c.fillStyle = '#c9c2d6'
    c.font = font(500, 30)
    const tag = [r.discord && r.rank.now && r.partial ? r.rankNames[r.rank.now - 1] : null, recapTag(r)?.[0]].filter(Boolean).join(' · ')
    c.fillText(tag, P + 176, ay + 126)

    // Four big numbers
    const plexHours = p && [`${fmtNumber(hoursOf(p.ms))} h`, 'no Plex']
    const plexTop = p && (p.position.top <= 50 ? [`Top ${p.position.top}%`, 'no Plex'] : [fmtNumber(p.activeDays), 'dias com Plex'])
    const top = r.discord && (r.position.call.top <= r.position.messages.top ? [`Top ${r.position.call.top}%`, 'em horas de call'] : [`Top ${r.position.messages.top}%`, 'em mensagens'])
    const tiles = !r.discord
        ? [plexHours, [fmtNumber(p.movieCount), p.movieCount === 1 ? 'filme' : 'filmes'], [fmtNumber(p.episodeCount), 'episódios'], plexTop]
        : [[fmtNumber(r.messages), 'mensagens'], [`${fmtNumber(hoursOf(r.callMs))} h`, 'em call'], p ? plexHours : [fmtNumber(r.activeDays), 'dias ativos'], top]
    const gy = ay + 200
    const tw = (W - P * 2 - 24) / 2
    const th = 230
    tiles.forEach(([value, label], i) => {
        const x = P + (i % 2) * (tw + 24)
        const y = gy + Math.floor(i / 2) * (th + 24)
        round(x, y, tw, th, 28, RECAP_COLORS[i])
        c.fillStyle = '#15131a'
        fit(value, 900, 86, tw - 64)
        c.fillText(value, x + 32, y + 120)
        c.font = font(600, 32)
        c.fillText(label, x + 32, y + 178)
    })

    // Call buddy and favourite channel
    const by = gy + th * 2 + 48 + 24
    const plexBoxes = p && [
        ['SÉRIE DO ANO', p.shows[0]?.title ?? '—'],
        p.movies[0] ? ['FILME DO ANO', p.movies[0].title] : ['ARTISTA DO ANO', p.music?.artists[0]?.title ?? '—'],
        ['GÉNERO DO ANO', p.genres[0]?.name ?? '—'],
        ['HORA DE PLEX', p.favHour !== null ? `${p.favHour}h` : '—'],
    ]
    const discordBoxes = r.discord && [
        ['DUPLA DO ANO', r.partners[0] ? `${r.people?.[r.partners[0].id]?.name ?? '—'} · ${fmtNumber(hoursOf(r.partners[0].ms))} h` : '—'],
        ['CANAL FAVORITO', r.channels[0]?.name ?? '—'],
        ['HORA FAVORITA', r.favHour !== null ? `${r.favHour}h` : '—'],
        ['MAIOR SEQUÊNCIA', `${fmtNumber(r.streak)} dias`],
    ]
    const boxes = !p ? discordBoxes : !r.discord ? plexBoxes : [discordBoxes[0], discordBoxes[1], plexBoxes[0], plexBoxes[2]]
    boxes.forEach(([label, value], n) => {
        const i = n % 2
        const y = by + Math.floor(n / 2) * 174
        const x = P + i * (tw + 24)
        c.beginPath()
        c.roundRect(x, y, tw, 150, 24)
        c.strokeStyle = '#353042'
        c.lineWidth = 3
        c.stroke()
        c.fillStyle = '#9a93a8'
        c.font = font(700, 24)
        c.fillText(label, x + 32, y + 52)
        c.fillStyle = '#ece8f2'
        fit(value, 800, 36, tw - 64)
        c.fillText(value, x + 32, y + 110)
    })

    c.fillStyle = '#9a93a8'
    c.font = font(500, 26)
    c.fillText(location.host, P, H - P + 8)
    c.textAlign = 'right'
    c.fillText('O teu recap em /recap', W - P, H - P + 8)
    return canvas
}

async function downloadRecapImage(r) {
    try {
        const canvas = await recapImage(r)
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
        const url = URL.createObjectURL(blob)
        const a = h('a', { href: url, download: `cozyalley-recap-${r.year}.png` })
        document.body.append(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (err) {
        toast(`Não deu para criar a imagem: ${err.message}`, 'error')
    }
}

// ---- Backups -------------------------------------------------------------------------------

const BACKUP_KINDS = { auto: ['automático', 'ok'], manual: ['manual', 'accent'], 'pre-restore': ['antes de restauro', 'warn'], upload: ['enviado', ''] }

async function backupsPage() {
    const container = h('div')
    const create = h('button', { class: 'primary' }, 'Fazer backup agora')
    const fileInput = h('input', { type: 'file', accept: '.gz,application/gzip', style: 'display:none' })
    const upload = h('button', { onclick: () => fileInput.click() }, 'Enviar ficheiro…')
    layout('backups', [h('div', { class: 'row between' }, h('h1', {}, 'Backups'), h('div', { class: 'row' }, upload, create, fileInput)), container])

    create.addEventListener('click', async () => {
        create.disabled = true
        create.textContent = 'A fazer backup…'
        try {
            const b = await api('POST', '/api/backups')
            toast(`Backup feito: ${fmtNumber(b.documents)} documentos`)
            await load()
        } catch (err) {
            toast(err.message, 'error')
        } finally {
            create.disabled = false
            create.textContent = 'Fazer backup agora'
        }
    })

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0]
        fileInput.value = ''
        if (!file) return
        upload.disabled = true
        upload.textContent = 'A enviar…'
        try {
            const res = await fetch('/api/backups/upload', {
                method: 'POST',
                headers: { 'x-requested-with': 'cozyalley-panel', 'content-type': 'application/gzip' },
                body: file,
                credentials: 'same-origin',
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`)
            toast(`Ficheiro aceite: ${fmtNumber(data.documents)} documentos. Já o podes restaurar.`)
            await load()
        } catch (err) {
            toast(err.message, 'error')
        } finally {
            upload.disabled = false
            upload.textContent = 'Enviar ficheiro…'
        }
    })

    async function load() {
        const data = await api('GET', '/api/backups')
        const info = h('div', { class: 'card' },
            h('h2', {}, 'Onde e quando'),
            h('p', {}, 'Pasta: ', h('code', {}, data.dir)),
            !data.persistent && h('p', { class: 'error-text' }, '⚠ Esta pasta não está num volume do Docker: os backups perdem-se quando o container é recriado (a cada atualização). Monta um volume em ', h('code', {}, data.dir), ' (ver README).'),
            data.automatic
                ? h('p', {}, `Automático a cada ${fmtNumber(data.intervalHours)} h, guarda os últimos ${data.keep}. `,
                    h('span', { class: 'muted' }, data.lastAuto ? `Último: ${fmtDate(data.lastAuto)} · próximo: ~${fmtDate(data.nextAuto)}` : 'O primeiro é feito em breve.'))
                : h('p', { class: 'muted' }, 'Backups automáticos desligados (Configurações → features → backup).'),
            h('p', { class: 'muted small' }, 'O intervalo e quantos guardar mudam-se em Configurações → backup. ',
                data.discordCopy ? 'Cada backup automático também é enviado para o canal BACKUP_CHANNEL do Discord.' : 'Com a variável BACKUP_CHANNEL, cada backup automático também vai para um canal privado do Discord (cópia fora do servidor).',
                ' Os manuais e os enviados nunca são apagados automaticamente; dos "antes de restauro" ficam os últimos 5.'),
        )
        const rows = data.backups.map((b) => {
            const [kindLabel, kindClass] = BACKUP_KINDS[b.kind] ?? [b.kind, '']
            return h('tr', { onclick: b.error ? null : () => restoreDialog(b, load) },
                h('td', {}, b.createdAt ? fmtDate(b.createdAt) : '—'),
                h('td', {}, h('span', { class: `badge ${kindClass}` }, kindLabel)),
                h('td', { class: 'num' }, b.error ? h('span', { class: 'error-text' }, b.error) : fmtNumber(b.documents)),
                h('td', { class: 'num' }, fmtBytes(b.size)),
                h('td', { class: 'muted small' }, b.by ?? ''),
                h('td', { onclick: (e) => e.stopPropagation() },
                    h('div', { class: 'row' },
                        h('a', { class: 'button', href: `/api/backups/${encodeURIComponent(b.name)}/download`, download: b.name }, 'Descarregar'),
                        !b.error && h('button', { onclick: () => restoreDialog(b, load) }, 'Restaurar'),
                        h('button', {
                            class: 'danger',
                            onclick: async () => {
                                if (!confirm(`Apagar o backup ${b.name}? Não dá para desfazer.`)) return
                                try {
                                    await api('DELETE', `/api/backups/${encodeURIComponent(b.name)}`)
                                    toast('Backup apagado')
                                    await load()
                                } catch (err) {
                                    toast(err.message, 'error')
                                }
                            },
                        }, 'Apagar'),
                    ),
                ),
            )
        })
        container.replaceChildren(
            info,
            data.backups.length
                ? h('div', { class: 'table-wrap' }, h('table', {},
                    h('thead', {}, h('tr', {}, ['Data', 'Tipo', 'Documentos', 'Tamanho', 'Por', ''].map((c) => h('th', {}, c)))),
                    h('tbody', {}, rows)))
                : h('p', { class: 'muted' }, 'Ainda não há backups.'),
        )
    }
    await load()
}

function restoreDialog(b, reload) {
    const boxes = b.collections.map((c) => ({ name: c.name, input: h('input', { type: 'checkbox', checked: true }) }))
    const confirmInput = h('input', { placeholder: 'escreve RESTAURAR para confirmar' })
    const body = h('div', {},
        h('p', {}, `Backup de ${fmtDate(b.createdAt)}. As coleções escolhidas são `, h('strong', {}, 'substituídas'), ' pelos dados do backup; o que mudou desde então nelas perde-se. As outras ficam como estão.'),
        h('div', { class: 'row', style: 'flex-direction:column;align-items:start;gap:4px;margin:8px 0' },
            boxes.map((x) => h('label', { class: 'row' }, x.input, h('code', {}, x.name), h('span', { class: 'muted small' }, `${fmtNumber(b.collections.find((c) => c.name === x.name).count)} documentos`)))),
        h('p', { class: 'muted small' }, 'Antes de restaurar, os dados atuais são guardados num backup "antes de restauro", para poderes desfazer. No fim, reinicia o bot.'),
        confirmInput,
    )
    modal(`Restaurar backup`, body, (close) => [
        h('button', { onclick: close }, 'Cancelar'),
        h('button', {
            class: 'danger',
            onclick: async (e) => {
                const collections = boxes.filter((x) => x.input.checked).map((x) => x.name)
                if (!collections.length) return toast('Escolhe pelo menos uma coleção', 'error')
                if (confirmInput.value.trim().toUpperCase() !== 'RESTAURAR') return toast('Escreve RESTAURAR para confirmar', 'error')
                e.target.disabled = true
                e.target.textContent = 'A restaurar…'
                try {
                    const result = await api('POST', `/api/backups/${encodeURIComponent(b.name)}/restore`, { confirm: b.name, collections })
                    close()
                    await reload()
                    modal('Restauro feito', h('div', {},
                        h('p', {}, 'Restaurado: ', Object.entries(result.collections).map(([c, n]) => `${c} (${fmtNumber(n)})`).join(', ')),
                        h('p', { class: 'muted small' }, `Os dados de antes ficaram em ${result.safetyBackup}.`),
                        h('p', {}, 'Reinicia o bot agora, para nada continuar com dados antigos em memória.')),
                    (closeDone) => [h('button', { onclick: closeDone }, 'Depois'), restartButton()])
                } catch (err) {
                    toast(err.message, 'error')
                    e.target.disabled = false
                    e.target.textContent = 'Restaurar'
                }
            },
        }, 'Restaurar'),
    ])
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
