#!/usr/bin/env node

/*
Workflow tool to Move a Song, with its lyrics and metadata, from one collection to another.

For humans: run via the following command
node src/tools/move_song.js

It will guide you through a step by step process for moving a song:
1. collection to move from (e.g. marsfield_cc_new)
2. song name (e.g. Praise the King)
3. collection to move to (e.g. marsfield_cc)
4. confirmation step (y to confirm, anything else to deny)
After this it will move the song, and repeat the steps above.
Enter Ctrl+C to terminate the program.

Note: upper and lower case, and punctuation in song names, don't matter.
If no song has the exact name, part of a name works too, as long as only one song has it.
A song is never moved over one with the same name in the other collection.


For AI automation agents (needs the full song name, and doesn't ask for confirmation):
node src/tools/move_song.js << 'EOF'
marsfield_cc_new
Praise the King
marsfield_cc
EOF
*/


const fs = require('fs');
const path = require('path');
const readline = require('readline');

const REPO_ROOT = process.cwd();
const STORE_DIR = path.join(REPO_ROOT, 'src', 'store');

function createSlug(text) {
    return text
        .toString()
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s_]/g, '')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_');
}

function askQuestion(query) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    return new Promise((resolve) => {
        rl.on('SIGINT', () => process.exit(0));
        rl.question(query, (answer) => {
            rl.close();
            resolve(answer.trim());
        });
    });
}

/**
 * Loads a collection by its folder name under src/store, in any case.
 */
function loadCollection(name) {
    const collections = fs.readdirSync(STORE_DIR)
        .filter(dir => fs.existsSync(path.join(STORE_DIR, dir, 'metadata.json')));
    const key = collections.find(dir => dir.toLowerCase() === name.trim().toLowerCase());
    if (!key) {
        throw new Error(`Collection "${ name }" does not exist. Choose from: ${ collections.join(', ') }.`);
    }
    const metadataPath = path.join(STORE_DIR, key, 'metadata.json');
    return {
        key,
        metadataPath,
        lyricsDir: path.join(STORE_DIR, key, 'lyrics'),
        metadata: JSON.parse(fs.readFileSync(metadataPath, 'utf8'))
    };
}

/**
 * Finds a song by name, in any case. Can also accept part of a name if only one song has it.
 */
function findSong({ key, metadata }, name, allowPartial) {
    const slug = createSlug(name);
    if (!slug) throw new Error('Song name cannot be empty.');

    const exact = metadata.songs.filter(s => s.slug === slug || createSlug(s.name) === slug);
    if (exact.length === 1) return exact[0];

    const similar = exact.length > 1 ? exact : metadata.songs.filter(s => createSlug(s.name).includes(slug));
    if (allowPartial && similar.length === 1) return similar[0];

    const hint = similar.length > 0 ? ` Did you mean: ${ similar.map(s => `"${ s.name }"`).join(', ') }?` : '';
    throw new Error(`Found no single song named "${ name }" in ${ key }.${ hint }`);
}

function saveMetadata({ metadataPath, metadata }) {
    metadata.totalSongs = metadata.songs.length;
    fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');
}

/**
 * Checks that a song can be moved, without changing anything.
 */
function planMove({ fromName, songName, toName, allowPartial = false }) {
    const from = loadCollection(fromName);
    const song = findSong(from, songName, allowPartial);
    const to = loadCollection(toName);

    if (from.key === to.key) {
        throw new Error('The two collections must be different.');
    }
    if (!fs.existsSync(path.join(from.lyricsDir, song.filename))) {
        throw new Error(`The lyrics file "${ song.filename }" is missing from ${ from.key }.`);
    }
    const clash = to.metadata.songs.some(s => s.slug === song.slug || createSlug(s.name) === createSlug(song.name));
    if (clash || fs.existsSync(path.join(to.lyricsDir, song.filename))) {
        throw new Error(`"${ song.name }" already exists in ${ to.key }.`);
    }
    return { from, song, to };
}

/**
 * Moves a song. The original is removed last, so a failure part way through can't lose it.
 */
function moveSong({ from, song, to }) {
    const oldPath = path.join(from.lyricsDir, song.filename);
    const newPath = path.join(to.lyricsDir, song.filename);

    fs.mkdirSync(to.lyricsDir, { recursive: true });
    fs.copyFileSync(oldPath, newPath, fs.constants.COPYFILE_EXCL);

    to.metadata.songs.push({ ...song, id: (to.metadata.songs.length + 1).toString() });
    saveMetadata(to);

    // Closes the gap in the ids, as add_new_song.js uses the number of songs to choose the next one
    from.metadata.songs = from.metadata.songs
        .filter(s => s !== song)
        .map((s, i) => ({ ...s, id: (i + 1).toString() }));
    saveMetadata(from);

    fs.unlinkSync(oldPath);
}

/**
 * Handles automated non-interactive piped input (heredoc / CI pipelines).
 */
function runNonInteractiveMode() {
    const lines = fs.readFileSync(0, 'utf8').trim().split(/\r?\n/).map(line => line.trim());
    if (lines.length !== 3 || lines.includes('')) {
        console.error('❌ Error: Non-interactive input requires 3 lines: From Collection, Song Name, and To Collection.');
        process.exit(1);
    }

    try {
        const [fromName, songName, toName] = lines;
        const plan = planMove({ fromName, songName, toName });
        moveSong(plan);
        console.log(`✅ [Automated] Moved "${ plan.song.name }" from ${ plan.from.key } to ${ plan.to.key }.`);
    } catch (err) {
        console.error(`❌ Automated Move Error: ${ err.message }`);
        process.exit(1);
    }
}

/**
 * Handles interactive human workflow in the terminal.
 */
async function runInteractiveLoop() {
    console.log('\n===================================================================');
    console.log('                   SelahSearch Internal Song Move                   ');
    console.log('===================================================================');
    console.log('Tip: Press [Ctrl+C] during any text prompt to exit.\n');

    while (true) {
        try {
            // Each answer is checked straight away, so a typo doesn't waste the later steps
            const fromName = await askQuestion('1. Move from collection (folder name under src/store): ');
            const from = loadCollection(fromName);

            const songName = await askQuestion('2. Song Name: ');
            findSong(from, songName, true);

            const toName = await askQuestion('3. Move to collection (folder name under src/store): ');
            const plan = planMove({ fromName, songName, toName, allowPartial: true });

            console.log('\n-------------------------------------------------------------------');
            console.log('                        REVIEW SONG MOVE                           ');
            console.log('-------------------------------------------------------------------');
            console.log(` Name        : ${ plan.song.name }`);
            console.log(` Artist      : ${ plan.song.artist }`);
            console.log(` Year        : ${ plan.song.year || 'N/A' }`);
            console.log(` From        : ${ plan.from.key }`);
            console.log(` To          : ${ plan.to.key }`);
            console.log('-------------------------------------------------------------------');

            const confirm = (await askQuestion('Move this song? (y/yes to confirm): ')).toLowerCase();
            if (confirm !== 'y' && confirm !== 'yes') {
                console.log('🛑 Action rejected. Nothing was moved.');
            } else {
                moveSong(plan);
                console.log(`\n✅ Successfully moved "${ plan.song.name }" to ${ plan.to.key }!`);
            }
        } catch (error) {
            console.error(`\n❌ ${ error.message }`);
        }

        console.log('\n\n');
    }
}

// Detection Switch: Run non-interactive if piped input exists or explicit flag is passed
if (!process.stdin.isTTY || process.argv.includes('--non-interactive')) {
    runNonInteractiveMode();
} else {
    runInteractiveLoop();
}
