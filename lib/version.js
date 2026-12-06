const { execFileSync } = require('node:child_process')
const { version: packageVersion } = require('../package.json')

// The version is "<major>.<minor from package.json>.<number of commits>", so every commit raises it.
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
const count = process.env.GIT_COMMIT_COUNT || git('rev-list', '--count', 'HEAD')
const date = process.env.GIT_COMMIT_DATE || git('log', '-1', '--format=%cI')
const [major, minor] = packageVersion.split('.')

const version = {
    number: count ? `${major}.${minor}.${count}` : `${packageVersion}-unknown`,
    commit: commit || null,
    shortCommit: commit ? commit.slice(0, 7) : 'unknown',
    date: date ? new Date(date) : null,
    repo: REPO,
}

/**
 * How many commits the main branch is ahead of the running commit, from the GitHub API.
 * Returns null when it can't tell (unknown commit, no network, rate limit).
 */
async function commitsBehind() {
    if (!version.commit) return null
    try {
        const res = await fetch(`https://api.github.com/repos/${REPO}/compare/${version.commit}...main`, {
            headers: { accept: 'application/vnd.github+json', 'user-agent': 'cozyalley-bot' },
            signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) return null
        const { ahead_by: behind, commits } = await res.json()
        return { behind, latest: commits.at(-1)?.sha ?? version.commit }
    } catch {
        return null
    }
}

module.exports = { version, commitsBehind }
