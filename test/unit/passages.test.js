const { it } = require('node:test');
const assert = require('node:assert/strict');
const { mergePassageRequests } = require('../../src/utils/passages');

const passage = (book, startChapter, startVerse, endChapter, endVerse) =>
    ({ book, startChapter, startVerse, endChapter, endVerse });
const merge = (...passages) => mergePassageRequests(passages)
    .map(p => `${ p.book } ${ p.startChapter }:${ p.startVerse }-${ p.endChapter }:${ p.endVerse }`);

it('joins overlapping passages', () => {
    assert.deepEqual(merge(passage('John', '3', '10', '3', '20'), passage('John', '3', '1', '3', '16')), ['John 3:1-3:20']);
});
it('drops a passage inside another', () => {
    assert.deepEqual(merge(passage('John', '3', '1', '4', '10'), passage('John', '3', '16', '3', '17')), ['John 3:1-4:10']);
});
it('keeps separate passages apart, in order', () => {
    assert.deepEqual(
        merge(passage('John', '5', '1', '5', '2'), passage('John', '3', '1', '3', '2'), passage('Titus', '1', '1', '1', '2')),
        ['John 3:1-3:2', 'John 5:1-5:2', 'Titus 1:1-1:2']
    );
});
it('treats book names as the same whatever their case', () => {
    assert.equal(merge(passage('john', '3', '1', '3', '5'), passage('John ', '3', '2', '3', '9')).length, 1);
});
it('needs a book', () => {
    assert.throws(() => mergePassageRequests([{ startChapter: '1' }]), /Book parameter is required/);
});
