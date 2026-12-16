// A small stand-in for the Gemini API, so tests use the real @google/genai client without calling Google.
const http = require('node:http');

/** Explains every song it is given */
function explainAll({ songs }) {
    return {
        status: 'ok',
        summary: 'They share a theme.',
        songs: songs.map(({ id, name }) => ({ id, reason: `Why ${ name } fits` })).reverse()
    };
}

async function startFakeGemini() {
    const gemini = {
        calls: [],
        /** Set to change the answer. It gets the parsed input, and may return { httpStatus, message }. */
        answer: explainAll
    };

    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        const input = JSON.parse(typeof body.input === 'string' ? body.input : body.input[0].text);
        gemini.calls.push({ body, input });

        const answer = gemini.answer(input);
        res.setHeader('Content-Type', 'application/json');
        if (answer.httpStatus) {
            res.statusCode = answer.httpStatus;
            return res.end(JSON.stringify({ error: { code: answer.httpStatus, message: answer.message } }));
        }
        res.end(JSON.stringify({
            id: 'test',
            object: 'interaction',
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }]
        }));
    });
    server.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));

    gemini.url = `http://127.0.0.1:${ server.address().port }`;
    gemini.reset = () => { gemini.calls.length = 0; gemini.answer = explainAll; };
    gemini.close = () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    return gemini;
}

module.exports = { startFakeGemini };
