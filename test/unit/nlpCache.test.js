const { afterEach, beforeEach, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const cache = require('../../src/utils/nlpCache');

const HOUR = 60 * 60 * 1000;

beforeEach(() => mock.timers.enable({ apis: ['Date'] }));
afterEach(() => {
    mock.timers.reset();
    cache.clear();
});

it('gives the same key for the same search only', () => {
    const key = cache.generateKey('a', '/predict/text', { text: 'Hope' });
    assert.equal(cache.generateKey('a', '/predict/text', { text: 'Hope' }), key);
    assert.notEqual(cache.generateKey('b', '/predict/text', { text: 'Hope' }), key);
    assert.notEqual(cache.generateKey('a', '/predict/text', { text: 'Joy' }), key);
});
it('forgets results after 2 hours', () => {
    cache.set('key', 'result');
    mock.timers.tick(2 * HOUR);
    assert.equal(cache.get('key'), 'result');
    mock.timers.tick(1);
    assert.equal(cache.get('key'), null);
});
it('prunes only expired results', () => {
    cache.set('old', 1);
    mock.timers.tick(2 * HOUR + 1);
    cache.set('new', 2);
    cache.prune();
    assert.deepEqual([...cache.cache.keys()], ['new']);
});
