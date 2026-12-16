// Runs the real server the way `npm start` does, against a stand-in for the NLP worker.
const { after, before, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { startFakeGemini } = require('../helpers/fakeGemini');
const { startFakeWorker } = require('../helpers/fakeWorker');

let gemini;
let worker;
let server;
let base;
let output = '';

async function freePort() {
    const probe = net.createServer().listen(0);
    await new Promise(resolve => probe.once('listening', resolve));
    const { port } = probe.address();
    await new Promise(resolve => probe.close(resolve));
    return port;
}

async function call(route, body) {
    const response = await fetch(base + route, body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    assert.equal(response.status, 200, output);
    return response.json();
}

before(async () => {
    gemini = await startFakeGemini();
    worker = await startFakeWorker();
    const port = await freePort();
    base = `http://127.0.0.1:${ port }`;
    const root = path.join(__dirname, '../..');
    server = spawn(process.execPath, ['src/app.js'], {
        cwd: root,
        env: {
            ...process.env,
            PORT: port,
            HF_SPACE_URL: worker.url,
            HF_TOKEN: '',
            NLP_CONNECTION_RETRY_DELAY: '0',
            GEMINI_API_KEY: 'test-key',
            GOOGLE_GEMINI_BASE_URL: gemini.url
        }
    });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { output += chunk; });

    for (let attempt = 0; attempt < 100; attempt++) {
        if (server.exitCode !== null) break;
        if (await fetch(`${ base }/healthcheck`).then(r => r.ok, () => false)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`The server did not start:\n${ output }`);
});

after(async () => {
    server?.kill();
    await worker?.close();
    await gemini?.close();
});

it('finds songs for a passage, following the steps the website takes', async () => {
    const { collections } = await call('/collections/v1');
    const collection = collections.at(-1).key;
    const { songs } = await call(`/songs/v1?collection=${ collection }`);

    const passages = [{ book: 'Psalm', startChapter: '23', startVerse: '1', endChapter: '23', endVerse: '6' }];
    const preview = await call('/passages/contents/v1', { passages });
    const result = await call('/songs/matches/v1', { collection, passages });

    assert.equal(result.collection, collection);
    assert.deepEqual(result.matches.map(m => m.name), songs.map(s => s.name));
    const { endpoint, data } = worker.calls.at(-1);
    assert.equal(endpoint, 'predict');
    assert.equal(data[0], preview.passages[0].contents);
});

it('finds songs for text, and answers a repeat search from the cache', async () => {
    const first = await call('/text/matches/v1', { text: 'Suffering' });
    assert.equal(first.total_matches, (await call('/songs/v1')).total_songs);
    const callsSoFar = worker.calls.length;
    assert.deepEqual(await call('/text/matches/v1', { text: 'Suffering' }), first);
    assert.equal(worker.calls.length, callsSoFar);
});

it('finds themes for text', async () => {
    const { themes } = await call('/text/themes/v1', { text: 'Amazing grace' });
    assert.equal(themes[0].theme, 'Grace');
    assert.deepEqual(worker.calls.at(-1), { endpoint: 'extract_themes', data: ['Amazing grace'] });
});

it('explains the results of a search', async () => {
    const { matches } = await call('/text/matches/v1', { text: 'Suffering' });
    const { summary, songs } = await call('/text/matches/explanation/v1', { text: 'Suffering' });
    assert.equal(summary, 'They share a theme.');
    assert.deepEqual(songs.map(s => s.name), matches.slice(0, 5).map(m => m.name));
    assert.equal(gemini.calls.length, 1);
});
