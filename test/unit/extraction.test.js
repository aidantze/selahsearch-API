const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractPassage, formatBookName, getAllLyrics, getCollections, getLyrics } = require('../../src/extraction');

mock.method(console, 'log', () => {});

describe('formatBookName', () => {
    for (const [input, expected] of [
        ['john', 'John'],
        ['  1 CORINTHIANS ', '1 Corinthians'],
        ['song of songs', 'Song of Solomon'],
        ['Psalm', 'Psalm'],
        ['psalms', 'Psalm']
    ]) {
        it(`reads "${ input }" as ${ expected }`, () => assert.equal(formatBookName(input), expected));
    }
});

describe('extractPassage', () => {
    const resolved = (...args) => {
        const { startChapter, startVerse, endChapter, endVerse } = extractPassage(...args).resolved;
        return `${ startChapter }:${ startVerse }-${ endChapter }:${ endVerse }`;
    };

    it('returns the text of a single verse', () => {
        assert.equal(extractPassage('Genesis', '1', '1').text, 'In the beginning God created the heavens and the earth.');
    });
    it('finds Psalms under either name', () => {
        assert.match(extractPassage('Psalm', '23').text, /The LORD is my shepherd/);
        assert.equal(extractPassage('Psalms', '23').text, extractPassage('Psalm', '23').text);
    });
    it('fills in missing chapters and verses', () => {
        assert.equal(resolved('Titus'), '1:1-3:15');
        assert.equal(resolved('Psalm', '23'), '23:1-23:6');
        assert.equal(resolved('Romans', '6', '1', '7'), '6:1-7:25');
        assert.equal(resolved('Romans', '6', 'start', '6', 'end'), '6:1-6:23');
    });
    it('joins verses across chapters', () => {
        const { text } = extractPassage('Colossians', '3', '25', '4', '1');
        assert.equal(text, `${ extractPassage('Colossians', '3', '25').text } ${ extractPassage('Colossians', '4', '1').text }`);
    });

    for (const [name, args, message] of [
        ['an unknown book', ['Hezekiah'], /book does not exist/],
        ['a chapter past the end', ['Titus', '4', '1'], /do not exist in the bible/],
        ['a verse past the end', ['Psalm', '23', '1', '23', '7'], /do not exist in the bible/],
        ['chapters in the wrong order', ['Romans', '7', '1', '6', '1'], /endChapter must be greater/],
        ['verses in the wrong order', ['Romans', '6', '5', '6', '1'], /endVerse must be greater/],
        ['a verse without a chapter', ['Romans', undefined, '5'], /startChapter is required/]
    ]) {
        it(`rejects ${ name }`, () => assert.throws(() => extractPassage(...args), { message }));
    }
});

describe('getLyrics', () => {
    it('matches part of a name, ignoring case', () => {
        assert.deepEqual(getLyrics({ name: 'be thou my' }).map(song => song.name), ['Be Thou My Vision']);
    });
    it('only returns songs matching every field given', () => {
        assert.equal(getLyrics({ name: 'Be Thou My Vision', year: '1800' }), null);
    });
    it('returns nothing without a name, artist or year', () => assert.equal(getLyrics({}), null));
    it('rejects an unknown collection', () => {
        assert.throws(() => getLyrics({ name: 'Grace' }, 'nope'), /Collection metadata not found/);
    });
});

// Catches mistakes made when adding songs or collections.
describe('stored collections', () => {
    const collections = getCollections();

    it('have unique keys', () => {
        assert.equal(new Set(collections.map(c => c.key)).size, collections.length);
    });
    for (const { key } of collections) {
        it(`${ key } has a name, artist, year and lyrics for every song`, () => {
            const songs = getAllLyrics(key);
            assert.ok(songs.length > 0);
            const incomplete = songs.filter(s => !(s.name && s.artist && s.year && s.lyrics)).map(s => s.slug);
            assert.deepEqual(incomplete, []);
        });
        it(`${ key } has matching metadata and lyrics files, numbered in order`, () => {
            const dir = path.join(__dirname, '../../src/store', key);
            const { collectionKey, totalSongs, songs } = JSON.parse(fs.readFileSync(path.join(dir, 'metadata.json')));
            assert.equal(collectionKey, key);
            assert.equal(totalSongs, songs.length);
            assert.deepEqual(songs.map(s => s.id), songs.map((_, i) => String(i + 1)));
            assert.deepEqual(fs.readdirSync(path.join(dir, 'lyrics')).sort(), songs.map(s => s.filename).sort());
        });
        it(`${ key } has no repeated song names`, () => {
            const names = getAllLyrics(key).map(s => s.name);
            assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), []);
        });
    }
});
