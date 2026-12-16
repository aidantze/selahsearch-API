const { after, before, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, stubWorker } = require('../helpers/app');

const PSALM_23 = [{ book: 'Psalm', startChapter: '23', startVerse: '1', endChapter: '23', endVerse: '6' }];
const MATCHES = [{ name: 'Shepherd', score: 0.7, themes: ['Hope'] }];
const THEMES = [{ theme: 'Grace', score: 0.8 }, { theme: 'Joy', score: 0.1 }];

let api;
before(async () => { api = await startApp(); });
after(() => api.close());
beforeEach(() => stubWorker(() => { throw new Error('this test should not call the NLP worker'); }));

describe('routes that only read stored data', () => {
    it('GET /healthcheck', async () => {
        const { status, body } = await api.call('/healthcheck');
        assert.equal(status, 200);
        assert.deepEqual(body, { status: 'alive' });
    });

    it('GET /collections/v1 summarises each collection without its songs', async () => {
        const { status, headers, body } = await api.call('/collections/v1');
        assert.equal(status, 200);
        assert.equal(headers.get('access-control-allow-origin'), '*');
        assert.equal(body.total_collections, body.collections.length);
        assert.equal(body.collections[0].key, 'marsfield_cc');
        for (const collection of body.collections) {
            assert.deepEqual(Object.keys(collection), ['id', 'key', 'name', 'description', 'isActive', 'createdAt']);
        }
    });

    it('every collection listed can be opened with GET /songs/v1', async () => {
        const { body: { collections } } = await api.call('/collections/v1');
        for (const { key } of collections) {
            const { status, body } = await api.call(`/songs/v1?collection=${ key }`);
            assert.equal(status, 200);
            assert.equal(body.collection, key);
            assert.equal(body.total_songs, body.songs.length);
        }
    });

    it('GET /songs/v1 uses marsfield_cc by default, and rejects unknown collections', async () => {
        assert.equal((await api.call('/songs/v1')).body.collection, 'marsfield_cc');
        assert.equal((await api.call('/songs/v1?collection=nope')).status, 404);
    });

    it('POST /passages/contents/v1', async () => {
        const { status, body } = await api.call('/passages/contents/v1', { passages: PSALM_23 });
        assert.equal(status, 200);
        assert.equal(body.passages.length, 1);
        assert.match(body.passages[0].contents, /The LORD is my shepherd/);
    });

    it('POST /song/lyrics/v1', async () => {
        const { status, body } = await api.call('/song/lyrics/v1', { name: 'Be Thou My Vision' });
        assert.equal(status, 200);
        assert.equal(body[0].name, 'Be Thou My Vision');
        assert.deepEqual((await api.call('/song/lyrics/v1', { name: 'No such song' })).body, { response: null });
        assert.equal((await api.call('/song/lyrics/v1', {})).status, 400);
    });
});

describe('matching songs', () => {
    for (const [path, input] of [
        ['/songs/matches/v1', { passages: PSALM_23 }],
        ['/text/matches/v1', { text: 'Suffering' }]
    ]) {
        it(`POST ${ path } sends the chosen collection to the model, then caches the result`, async () => {
            const sent = [];
            stubWorker((endpoint, data) => { sent.push({ endpoint, ...data }); return MATCHES; });
            const request = { ...input, collection: 'marsfield_cc_new' };

            const first = await api.call(path, request);
            assert.equal(first.status, 200);
            assert.equal(first.body.collection, 'marsfield_cc_new');
            assert.equal(first.body.total_matches, 1);
            assert.deepEqual(first.body.matches, MATCHES);

            const { body: catalogue } = await api.call('/songs/v1?collection=marsfield_cc_new');
            assert.equal(sent[0].endpoint, '/predict');
            assert.match(sent[0].passage_text, /shepherd|Suffering/);
            assert.deepEqual(JSON.parse(sent[0].songs_json).map(s => s.name), catalogue.songs.map(s => s.name));

            assert.deepEqual((await api.call(path, request)).body, first.body);
            assert.equal(sent.length, 1);

            // Another collection must not get the first one's cached result.
            assert.equal((await api.call(path, input)).body.collection, 'marsfield_cc');
            assert.equal(sent.length, 2);
        });

        it(`POST ${ path } tries once more when the model is waking up`, async () => {
            let attempts = 0;
            stubWorker(() => { if (++attempts === 1) throw new Error('asleep'); return MATCHES; });
            assert.equal((await api.call(path, input)).status, 200);
            assert.equal(attempts, 2);
        });

        it(`POST ${ path } reports an error when the model stays down`, async () => {
            const connections = stubWorker(() => { throw new Error('still asleep'); });
            const { status, body } = await api.call(path, input);
            assert.ok(status >= 400);
            assert.equal(body.error, 'still asleep');
            assert.equal(connections.callCount(), 2);
        });

        it(`POST ${ path } passes on an error from the model`, async () => {
            stubWorker(() => ({ error: 'bad input' }));
            const { status, body } = await api.call(path, input);
            assert.equal(status, 422);
            assert.equal(body.details, 'bad input');
        });
    }
});

describe('themes', () => {
    it('POST /passages/themes/v1 and /text/themes/v1', async () => {
        stubWorker(() => THEMES);
        for (const [path, input] of [
            ['/passages/themes/v1', { passages: PSALM_23 }],
            ['/text/themes/v1', { text: 'Suffering' }]
        ]) {
            const { status, body } = await api.call(path, input);
            assert.equal(status, 200);
            assert.deepEqual(body.themes, THEMES);
        }
    });

    it('GET /songs/themes/v1 leaves out weak themes', async () => {
        stubWorker(() => THEMES);
        const { status, body } = await api.call('/songs/themes/v1');
        assert.equal(status, 200);
        assert.equal(body.length, (await api.call('/songs/v1')).body.total_songs);
        assert.equal(body[0].themes, 'Grace');
        assert.equal(body[0].total_matches, 1);
    });
});

describe('invalid input', () => {
    for (const path of ['/songs/matches/v1', '/passages/contents/v1', '/passages/themes/v1']) {
        it(`POST ${ path } needs valid passages`, async () => {
            for (const passages of [undefined, [], 'Psalm 23']) {
                assert.equal((await api.call(path, { passages })).status, 400);
            }
            const { status, body } = await api.call(path, { passages: [{ book: 'Hezekiah' }] });
            assert.equal(status, 404);
            assert.match(body.error, /book does not exist/);
        });
    }
    for (const path of ['/text/matches/v1', '/text/themes/v1']) {
        it(`POST ${ path } needs text`, async () => assert.equal((await api.call(path, {})).status, 400));
    }
});
