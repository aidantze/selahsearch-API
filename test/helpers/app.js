// Loads the app for integration tests, with the NLP worker replaced by a stub.
// Set before the app loads, as .env never overrides variables that already exist.
process.env.HF_SPACE_URL = 'http://127.0.0.1:1'; // nothing listens here, so no test can reach a real worker
process.env.HF_TOKEN = '';
process.env.NLP_CONNECTION_RETRY_DELAY = '0';
process.env.GEMINI_API_KEY = 'test-key';
process.env.GOOGLE_GEMINI_BASE_URL = 'http://127.0.0.1:1';
process.env.GEMINI_MODEL = '';

const { mock } = require('node:test');
for (const method of ['log', 'warn', 'error']) mock.method(console, method, () => {});

const { Client } = require('@gradio/client');
const app = require('../../src/app');
const nlpCache = require('../../src/utils/nlpCache');

/** Starts the app on a free port. Returns a function for calling it, and one for closing it. */
async function startApp() {
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${ server.address().port }`;

    const call = async (path, body, headers) => {
        const response = await fetch(base + path, body && {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body)
        });
        return { status: response.status, headers: response.headers, body: await response.json() };
    };
    return { call, close: () => new Promise(resolve => server.close(resolve)) };
}

/** Makes the NLP worker answer with `answer(endpoint, input)`. Returns the mocked connection. */
function stubWorker(answer) {
    nlpCache.clear();
    mock.method(Client, 'connect', async () => ({
        predict: async (endpoint, input) => ({ data: [await answer(endpoint, input)] })
    }));
    return Client.connect.mock;
}

module.exports = { startApp, stubWorker };
