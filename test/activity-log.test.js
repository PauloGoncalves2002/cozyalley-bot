const test = require('node:test')
const assert = require('node:assert')
const { voiceChange, short } = require('../features/activity-log')

const member = { user: { tag: 'ana', id: '1' } }
const state = (channel, extra = {}) => ({ channel, channelId: channel?.id ?? null, member, selfMute: false, selfDeaf: false, streaming: false, selfVideo: false, ...extra })
const a = { id: '10', name: 'geral' }
const b = { id: '11', name: 'jogos' }

test('describes joining, leaving and moving between calls', () => {
    assert.strictEqual(voiceChange(state(null), state(a)), 'Voice: ana (1) joined #geral')
    assert.strictEqual(voiceChange(state(a), state(null)), 'Voice: ana (1) left #geral')
    assert.strictEqual(voiceChange(state(a), state(b)), 'Voice: ana (1) moved #geral -> #jogos')
})

test('describes mute, deafen and stream changes in the same call', () => {
    assert.strictEqual(voiceChange(state(a), state(a, { selfMute: true, streaming: true })), 'Voice: ana (1) muted, started streaming in #geral')
    assert.strictEqual(voiceChange(state(a), state(a)), null)
})

test('keeps message text on one short line', () => {
    assert.strictEqual(short('olá\n\nmundo'), 'olá ⏎ mundo')
    assert.strictEqual(short('x'.repeat(400)).length, 300)
})
