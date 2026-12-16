// Runs the real script on a temporary store, so the songs in src/store are never touched.
const { afterEach, beforeEach, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '../../src/tools/move_song.js');
let root;

const file = (...parts) => path.join(root, 'src/store', ...parts);
const metadata = key => JSON.parse(fs.readFileSync(file(key, 'metadata.json'), 'utf8'));
const summary = key => metadata(key).songs.map(s => `${ s.id } ${ s.name }`);
const move = (...lines) => spawnSync(process.execPath, [SCRIPT], { cwd: root, input: lines.join('\n'), encoding: 'utf8' });

function addCollection(key, names) {
    fs.mkdirSync(file(key, 'lyrics'), { recursive: true });
    const songs = names.map((name, i) => {
        const slug = name.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/ /g, '_');
        fs.writeFileSync(file(key, 'lyrics', `${ slug }.txt`), `Words of ${ name } in ${ key }`);
        return { id: String(i + 1), slug, name, artist: 'Someone', year: '2000', filename: `${ slug }.txt` };
    });
    fs.writeFileSync(file(key, 'metadata.json'), JSON.stringify({ collectionKey: key, totalSongs: songs.length, songs }));
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'selah-move-'));
    addCollection('new', ['Rejoice', 'Praise The King', 'From Everlasting (psalm 90)']);
    addCollection('main', ['Amazing Grace', 'Rejoice']);
});
afterEach(() => fs.rmSync(root, { recursive: true }));

it('moves the lyrics and metadata, in any case, and renumbers the songs left behind', () => {
    const { status, stdout } = move('NEW', 'praise the KING', 'Main');
    assert.equal(status, 0);
    assert.match(stdout, /Moved "Praise The King" from new to main/);

    assert.deepEqual(summary('new'), ['1 Rejoice', '2 From Everlasting (psalm 90)']);
    assert.deepEqual(summary('main'), ['1 Amazing Grace', '2 Rejoice', '3 Praise The King']);
    assert.equal(metadata('new').totalSongs, 2);
    assert.equal(metadata('main').totalSongs, 3);
    assert.equal(metadata('main').songs[2].artist, 'Someone');

    assert.equal(fs.existsSync(file('new', 'lyrics/praise_the_king.txt')), false);
    assert.equal(fs.readFileSync(file('main', 'lyrics/praise_the_king.txt'), 'utf8'), 'Words of Praise The King in new');
});

for (const [name, lines, message] of [
    ['a song already in the other collection', ['new', 'Rejoice', 'main'], /already exists in main/],
    ['an unknown collection', ['new', 'Rejoice', 'nope'], /"nope" does not exist. Choose from: main, new/],
    ['a path instead of a collection', ['../store/new', 'Rejoice', 'main'], /does not exist/],
    ['the same collection twice', ['new', 'Praise The King', 'NEW'], /must be different/],
    ['an unknown song', ['new', 'Cats', 'main'], /no single song named "Cats" in new\.\n/],
    ['part of a name, but suggests the full one', ['new', 'From Everlasting', 'main'], /Did you mean: "From Everlasting \(psalm 90\)"/],
    ['missing lines', ['new', 'Rejoice'], /requires 3 lines/]
]) {
    it(`rejects ${ name }, and changes nothing`, () => {
        const before = ['new', 'main'].map(key => [metadata(key), fs.readdirSync(file(key, 'lyrics'))]);
        const { status, stderr } = move(...lines);
        assert.equal(status, 1);
        assert.match(stderr, message);
        assert.deepEqual(['new', 'main'].map(key => [metadata(key), fs.readdirSync(file(key, 'lyrics'))]), before);
    });
}
