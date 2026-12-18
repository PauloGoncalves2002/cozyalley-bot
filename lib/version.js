const { execFileSync } = require('node:child_process')
const { version: packageVersion } = require('../package.json')

// The version is the one in package.json (semantic versioning, raised in each PR; see AGENTS.md).
// The Docker image gets the commit details as build arguments from CI (.github/workflows/docker.yml);
// a local checkout reads them from git.

const REPO = 'PauloGoncalves2002/cozyalley-bot'

function git(...args) {
    try {
        return execFileSync('git', args, { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
        return ''
    }
}

const commit = process.env.GIT_COMMIT || git('rev-parse', 'HEAD')
const date = process.env.GIT_COMMIT_DATE || git('log', '-1', '--format=%cI')

const version = {
    number: packageVersion,
    commit: commit || null,
    shortCommit: commit ? commit.slice(0, 7) : 'unknown',
    date: date ? new Date(date) : null,
    repo: REPO,
}

/** Compares two "X.Y.Z" versions: negative if a < b, 0 if equal, positive if a > b. */
function compareVersions(a, b) {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0)
    return 0
}

/**
 * The latest published release on GitHub and whether the running bot is on it.
 * Returns null when it can't tell (no network, rate limit, no release yet).
 */
async function latestRelease() {
    try {
        const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
            headers: { accept: 'application/vnd.github+json', 'user-agent': 'cozyalley-bot' },
            signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) return null
        const { tag_name: tag, html_url: url } = await res.json()
        const latest = String(tag).replace(/^v/, '')
        return { latest, url, upToDate: compareVersions(version.number, latest) >= 0 }
    } catch {
        return null
    }
}

module.exports = { version, latestRelease, compareVersions }
