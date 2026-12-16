# SelahSearch API
*SelahSearch* is a Christian API designed to help Christian churches choose theologically-relevant worship songs for their church services (ones that best relate to the sermon passage). This API uses NLP, comparing similarity scores to determine matching themes in both worship song lyrics and passages directly from the bible. This is the backend API Gateway, with the main NLP worker logic deployed to huggingface in a separate repo.

[Access the deployed URL here](https://selahsearch.onrender.com)
*This service was deployed using Render*

## Preparation
If you would like to run a developer version, firstly, ensure you create a fork of the repository and clone it. Ensure you have `npm` installed.

Then run the following commands:

`npm install`

And then run

`npm start`

to run a local version of the backend.

## Environment Variables

In order to fully run the backend locally, you must also have `.env` file setup in the root directory, with the following contents:
- `PORT=3000` the port to run the backend on. Do not use port 8000 if you are also running the NLP worker locally
- `HF_SPACE_URL=<huggingface-space-URL>` the URL of the NLP worker, set to http://localhost:8000 if working locally
- `HF_TOKEN=<your-huggingface-token>` your access token for both the huggingface NLP worker and its transformer model. You should generate one for your account
- `GEMINI_API_KEY=<your-gemini-key>` needed only for AI explanations. Create one in [Google AI Studio](https://aistudio.google.com/apikey)

These are optional:
- `GEMINI_MODEL` the Gemini model to use (default `gemini-3.5-flash-lite`)
- `EXPLANATIONS_PER_VISITOR` explanations one visitor can request every 10 minutes (default 10)
- `EXPLANATIONS_PER_DAY` explanations everyone together can request each day (default 300)

Copy `.env.example` to `.env` to get started.

## Collections

`GET /collections/v1` lists the song collections, without their songs. It returns the entries in `src/store/collections.json`, so a collection added there appears on the website too. `GET /songs/v1?collection=<key>` returns the songs in one collection.

To change the songs, run these from the root directory and follow the prompts. Commit the changed files afterwards.
- `node src/tools/add_new_song.js` adds a song to a collection
- `node src/tools/move_song.js` moves a song, with its lyrics and metadata, from one collection to another

## AI explanations

`POST /songs/matches/explanation/v1` and `POST /text/matches/explanation/v1` explain why the five best songs suit a search. They take the same body as `/songs/matches/v1` and `/text/matches/v1`, and return a `summary` and a `reason` for each song, written by Google Gemini.

- **Instructions:** Gemini's rules are in `src/prompts/explain-matches.md`. They are sent as its system instruction, apart from the search, so text typed by a visitor can't replace them.
- **What Gemini gets:** the search, and each song's name, artist, score and themes. Lyrics are never sent. On Gemini's free tier, Google may use this data to improve its products.
- **No tools:** Gemini can only read the request and reply. It can't search the web or change anything.
- **Limits:** `src/utils/rateLimit.js` limits each visitor, and everyone together. Explanations are cached for 2 hours. Counts reset when the server restarts.

Errors from Gemini have a `code`: `refused` (422), `rate_limited` (429) or `unavailable` (502 or 503).

## Tests

| Command | What it runs |
| --- | --- |
| `npm test` | Everything below |
| `npm run test:unit` | Passage lookup, caching, moving songs, and checks that every stored song is complete |
| `npm run test:integration` | Every route, with the NLP worker and Gemini stubbed |
| `npm run test:e2e` | The real server process, against local stand-ins for the NLP worker and Gemini |

The tests need Node 22 or later, and never contact Hugging Face or Google. GitHub Actions runs them on every pull request and every push to `main` (`.github/workflows/ci.yml`).

## Acknowledgements

This project was made by myself and myself only. Various tutorials were used to develop the basics of the NLP model before adapting it to the needs of this API. The lyrics have been scraped manually, directly from each artist listed below. Deployment of this service to a production environment is sadly prohibited unless a formal license to use lyrics for copyrighted songs is acquired. 

The following artists have copyrighted song lyrics used by this API:
- Hillsong Worship
- CityAlight
- Emu Music
- Sovereign Grace
- Keith & Kristen Getty
- Matt Boswell & Matt Papa
- Paul Baloche
- Shane & Shane
- Phil Wickham
- Matt Redman
- Ben Fielding
- Trevor Hodge
- Vertical Worship
- North Point Worship
- We the Kingdom
- Dustin Kensrue
- Steward Towend
- Brooke Lightwood
- Chris Tomlin
