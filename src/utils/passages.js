/**
 * Sorts the requested passages within each book and joins any that overlap
 */
function mergePassageRequests(passages) {
    // convert chapter/verse to a comparable absolute number (e.g., Ch 2, Vs 5 -> 2005)
    const getScore = (c, v, isEnd) => {
        let chap = parseInt(c) || (isEnd ? 999 : 1);
        let vers = (v === 'start' || !v) ? (isEnd ? 999 : 1) : (v === 'end' ? 999 : parseInt(v));
        return chap * 1000 + vers;
    };

    let grouped = {};

    // group by book and calculate scores
    for (const p of passages) {
        if (!p.book) throw new Error("Book parameter is required in all passage objects.");

        const bookName = p.book.toLowerCase().trim();
        if (!grouped[bookName]) grouped[bookName] = [];

        const startScore = getScore(p.startChapter, p.startVerse, false);
        // If endChapter isn't provided, assume it ends in the same chapter it started
        const endScore = getScore(p.endChapter || p.startChapter, p.endVerse, true);

        grouped[bookName].push({ ...p, startScore, endScore });
    }

    // sort and merge overlaps
    const mergedPassages = [];
    for (const book in grouped) {
        let reqs = grouped[book];
        reqs.sort((a, b) => a.startScore - b.startScore);

        let current = reqs[0];
        for (let i = 1; i < reqs.length; i++) {
            let next = reqs[i];

            // If the next passage starts before or right where the current one ends (Overlap!)
            if (next.startScore <= current.endScore) {
                // Extend the end bound if the next passage goes further
                if (next.endScore > current.endScore) {
                    current.endScore = next.endScore;
                    current.endChapter = next.endChapter || next.startChapter;
                    current.endVerse = next.endVerse;
                }
            } else {
                mergedPassages.push(current);
                current = next;
            }
        }
        mergedPassages.push(current);
    }
    return mergedPassages;
}

module.exports = { mergePassageRequests };
