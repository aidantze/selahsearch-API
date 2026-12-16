// utils/gemini.js
// Asks Gemini to explain why songs matched a search. Its instructions are in src/prompts.
//
// Gemini is given no tools, so it can only read what is sent here and reply. Lyrics are copyrighted
// and are never sent.
const fs = require('fs');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');

const INSTRUCTIONS = fs.readFileSync(path.join(__dirname, '../prompts/explain-matches.md'), 'utf8');

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_TIMEOUT = 60000;
const MAX_SEARCH_LENGTH = 6000; // whole books are cut short, as their references are sent too
const MAX_EXPLAINED_SONGS = 5;

// Only blocks clear abuse, as the Bible itself has violent and sexual passages
const SAFETY_SETTINGS = ['harassment', 'hate_speech', 'sexually_explicit', 'dangerous_content']
    .map(type => ({ type, threshold: 'block_only_high' }));

const REFUSALS = {
    abusive: "We can't explain results for this search, as it looks abusive or harmful.",
    crisis: "We can't explain results for this search. If you or someone else may be in danger, please call your local emergency number now, or talk to someone you trust.",
    off_topic: "We can only explain how songs relate to a Bible passage, theme or sermon topic. Try searching for one of those."
};
const BLOCKED = "Google's safety filter stopped the AI from explaining this search. The song results aren't affected.";

const SCHEMA = {
    type: 'object',
    properties: {
        status: { type: 'string', enum: ['ok', ...Object.keys(REFUSALS)] },
        summary: { type: 'string' },
        songs: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'integer', description: 'The id of the song given in the input' },
                    reason: { type: 'string' }
                },
                required: ['id', 'reason']
            }
        }
    },
    required: ['status', 'summary', 'songs']
};

/** An error that can be shown to whoever called the API. `code` lets the website recognise it. */
function explanationError(statusCode, code, message) {
    return Object.assign(new Error(message), { statusCode, code });
}

function refuse(reason, message) {
    // The text itself stays out of the logs, as it may be personal
    console.warn(`[Flagged] Search not explained: ${ reason }`);
    return explanationError(422, 'refused', message);
}

function toExplanationError(error) {
    console.error("Gemini Error:", error.status ?? "", error.message);
    // Google also blocks some Bible passages, such as Judges 19, so this doesn't mean the search was abusive
    if (error.status === 400 && /safety|blocked|prohibited|jailbreak/i.test(error.message)) {
        return refuse('blocked by Google', BLOCKED);
    }
    if (error.status === 429) {
        return explanationError(429, 'rate_limited', "The limit for AI explanations has been reached. Please try again later.");
    }
    if (error.status === 503) {
        return explanationError(503, 'unavailable', "The AI service is busy. Please try again in a few minutes.");
    }
    return explanationError(502, 'unavailable', "We couldn't get an AI explanation. Please try again in a few minutes.");
}

/**
 * Explains why the best songs matched a search
 * @param {Object} search - What was searched for ({ references, text })
 * @param {Array} matches - Every match, best first ({ name, artist, score, themes })
 * @returns {Promise<{summary: string, songs: Array<{name, score, themes, reason}>}>}
 */
async function explainMatches(search, matches) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw explanationError(503, 'unavailable', "AI explanations aren't set up on this server.");
    }

    const songs = matches.slice(0, MAX_EXPLAINED_SONGS);
    let answer;
    try {
        const ai = new GoogleGenAI({ apiKey });
        const interaction = await ai.interactions.create({
            model: process.env.GEMINI_MODEL || DEFAULT_MODEL,
            system_instruction: INSTRUCTIONS,
            input: JSON.stringify({
                search: { ...search, text: String(search.text).slice(0, MAX_SEARCH_LENGTH) },
                songs: songs.map(({ name, artist, score, themes }, i) => ({ id: i + 1, name, artist, score, themes })),
                other_matches: matches.slice(MAX_EXPLAINED_SONGS).map(({ name, score, themes }) => ({ name, score, themes }))
            }),
            response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA },
            generation_config: { thinking_level: 'low' },
            safety_settings: SAFETY_SETTINGS,
            store: false
        }, {
            timeout_ms: GEMINI_TIMEOUT,
            retries: { strategy: 'none' } // each retry would use up more of the daily quota
        });
        answer = JSON.parse(interaction.output_text);
    } catch (error) {
        throw toExplanationError(error);
    }

    if (Object.hasOwn(REFUSALS, answer.status)) throw refuse(answer.status, REFUSALS[answer.status]);
    const reasons = new Map(answer.songs?.map(s => [s.id, s.reason]));
    if (!answer.summary || !songs.every((_, i) => reasons.get(i + 1))) {
        throw toExplanationError(new Error("the answer left out the summary or some of the songs"));
    }

    return {
        summary: answer.summary,
        songs: songs.map(({ name, score, themes }, i) => ({ name, score, themes, reason: reasons.get(i + 1) }))
    };
}

module.exports = { explainMatches };
