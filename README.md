# Coloring Magic AI

A Cloudflare Worker serving static creative tools, two AI image-generation APIs, and an AI series-writing API.

## Architecture

- **Edge runtime:** Cloudflare Workers, entry point `worker.js`.
- **Static frontend:** files in `public/`, served through the `ASSETS` binding. The Worker runs first for `/api/*`.
- **AI inference:** Workers AI binding `AI`; image generation uses `@cf/black-forest-labs/flux-1-schnell`, and series writing uses `@cf/meta/llama-3.3-70b-instruct-fp8-fast`.
- **Usage protection:** SQLite-backed Durable Object `DailyLimiter`, bound as `DAILY_LIMITER`. No KV or D1 binding is configured.
- **Identity/quota key:** `CF-Connecting-IP` (fallback: `unknown`). This is a network/IP-based quota, not an authenticated user account.

## HTTP API

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/usage` | GET | Read the caller IP's current daily usage. |
| `/api/generate` | POST | Generate a black-and-white coloring-book page. |
| `/api/shirt-generate` | POST | Generate a T-shirt graphic concept. |\n| `/api/series-generate` | POST | Create a series bible/season plan or write the next connected episode. |

Both generation routes accept JSON and reserve a quota slot before calling Workers AI. A successful generation completes the reservation. A failed generation attempts a reservation-scoped refund. If refund cannot be confirmed, the API explicitly tells the client that the refund is unconfirmed. Invalid bodies, oversized requests, missing AI configuration, and unavailable quota protection are rejected before inference.

### Current limits

- 3 successful reservations per UTC day per IP, shared by all three generation routes.
- 4 generation attempts per minute per IP. Refunding a failed generation does not restore this short-window protection.
- Daily usage reports reset at UTC midnight.

These are application-level limits, not Cloudflare account billing limits. They do not provide per-user identity, per-tool analytics, or an administrative usage dashboard.

## Frontend export notes

The AI Series Studio creates a series bible with recurring characters and a season plan, then generates episode scripts in the selected language while passing a compact continuity context. It generates written development only; it does not render video, voiceover, images, or MP4 files.\n\nThe Shirt PNG Studio performs image processing and exports in the browser. It provides selectable output dimensions, writes a PNG `pHYs` chunk corresponding to 300 DPI, attempts edge-connected near-white background removal for AI artwork, overlays editable text, and packages generated variations with JSZip.

The export code's existence is not a guarantee of print-production quality. Inspect the downloaded PNG for dimensions, transparency/halos, text placement, and metadata in an image editor before commercial printing. ZIP output should likewise be opened and checked after download.

## Local validation

Requires Node.js 22 (the version used by GitHub Actions).

```sh
node --check worker.js
node scripts/check-inline-js.mjs
node --test scripts/test-worker.mjs scripts/test-coloring-api.mjs
```

The automated workflow validates Worker syntax, inline browser JavaScript syntax, and the Worker/API unit tests. It does not run a real browser, call the live Workers AI service, validate downloaded PNG/ZIP files, or deploy the Worker.

## Deployment

The Wrangler configuration is in `wrangler.jsonc`. Deployment requires an authorized Cloudflare account and the required Workers AI and Durable Objects configuration. No deployment is performed by the GitHub validation workflow.
