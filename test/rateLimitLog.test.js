const test = require('node:test')
const assert = require('node:assert/strict')
const { createRateLimitLog } = require('../lib/rateLimitLog')

test('rate limits: the first wait is shown, then one line per route per minute', () => {
    const lines = []
    let t = 0
    const rl = createRateLimitLog((l) => lines.push(l), () => t)
    const hit = (ms, route = '/channels/:id/messages') => rl.onRateLimited({ method: 'GET', route, timeToReset: ms })
    hit(4000)
    for (let i = 0; i < 7; i++) { t += 8000; hit(4000 + i * 100) }
    hit(29000, '/users/:id')
    assert.equal(lines.length, 2)
    t = 61_000
    rl.tick()
    assert.equal(lines.length, 3)
    assert.match(lines[2], /GET \/channels\/:id\/messages, 7 more wait\(s\) in the last 61 s \(longest 4\.6 s\)/)
    rl.tick() // nothing left for that route
    assert.equal(lines.length, 3)
})
