// A small stand-in for the Hugging Face NLP worker. It speaks enough of the Gradio protocol for the
// real @gradio/client to connect to it, so e2e tests cover everything except the model itself.
const http = require('node:http');

const ENDPOINTS = [
    { id: 1, api_name: 'predict', inputs: [1, 2], outputs: [3], parameters: ['passage_text', 'songs_json'] },
    { id: 2, api_name: 'extract_themes', inputs: [1], outputs: [3], parameters: ['input_text'] }
];

const THEMES = [{ theme: 'Grace', score: 0.8 }, { theme: 'Joy', score: 0.1 }];

function answer(id, data) {
    if (id === 2) return THEMES;
    return JSON.parse(data[1]).map((song, i) => ({ name: song.name, score: 1 / (i + 1), themes: ['Grace'] }));
}

async function startFakeWorker() {
    const calls = [];
    const streams = new Map();

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        const json = body => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(body));
        };

        if (url.pathname === '/config') {
            return json({
                version: '5.0.0',
                protocol: 'sse_v3',
                api_prefix: '/gradio_api',
                root: `http://127.0.0.1:${ server.address().port }`,
                components: [1, 2, 3].map(id => ({ id, type: id === 3 ? 'json' : 'textbox', props: {} })),
                dependencies: ENDPOINTS.map(({ parameters, ...endpoint }) => ({
                    ...endpoint, targets: [], queue: true, types: { generator: false, cancel: false }
                }))
            });
        }
        if (url.pathname === '/gradio_api/info') {
            return json({
                named_endpoints: Object.fromEntries(ENDPOINTS.map(({ api_name, parameters }) => [`/${ api_name }`, {
                    parameters: parameters.map(name => ({
                        label: name, parameter_name: name, parameter_has_default: false,
                        type: { type: 'string' }, component: 'Textbox'
                    })),
                    returns: [{ label: 'output', type: {}, component: 'Json' }]
                }])),
                unnamed_endpoints: {}
            });
        }
        if (url.pathname === '/gradio_api/queue/join') {
            let body = '';
            for await (const chunk of req) body += chunk;
            const { fn_index, data, session_hash } = JSON.parse(body);
            const event_id = `event-${ calls.length }`;
            calls.push({ endpoint: ENDPOINTS.find(e => e.id === fn_index).api_name, data });
            streams.set(session_hash, {
                msg: 'process_completed', event_id, success: true,
                output: { data: [answer(fn_index, data)], is_generating: false }
            });
            return json({ event_id });
        }
        if (url.pathname === '/gradio_api/queue/data') {
            const message = streams.get(url.searchParams.get('session_hash'));
            res.writeHead(200, { 'Content-Type': 'text/event-stream' });
            for (const event of [message, { msg: 'close_stream' }]) res.write(`data: ${ JSON.stringify(event) }\n\n`);
            return res.end();
        }
        res.statusCode = 404;
        json({});
    });

    server.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    return {
        url: `http://127.0.0.1:${ server.address().port }`,
        calls,
        close: () => {
            server.closeAllConnections();
            return new Promise(resolve => server.close(resolve));
        }
    };
}

module.exports = { startFakeWorker };
