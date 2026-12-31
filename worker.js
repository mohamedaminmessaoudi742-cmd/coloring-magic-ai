const MODEL = "@cf/black-forest-labs/flux-1-schnell";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/usage") {
      if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
      return getAiUsage(request, env);
    }
    if (url.pathname === "/api/shirt-generate") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      let body;
      try { body = await readJsonLimited(request); } catch (error) { return json({ error: error.message || "Invalid JSON." }, error.status || 400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Request body must be a JSON object." }, 400);
      const idea = typeof body.idea === "string" ? body.idea.trim() : "";
      const style = typeof body.style === "string" ? body.style.slice(0, 60) : "bold colorful graphic";
      if (!idea || idea.length > 500) return json({ error: "Describe your design in 1–500 characters." }, 400);
      if (!env.AI || typeof env.AI.run !== "function") return json({ error: "Image generation is not configured on this deployment. Enable the Workers AI binding and redeploy." }, 503);
      let limit;
      try { limit = await enforceAiLimit(request, env, "shirt"); }
      catch { return json({ error: "Generation protection is temporarily unavailable. Please try again later." }, 503); }
      if (limit instanceof Response) return limit;
      const prompt = "Create a premium standalone T-shirt print graphic, isolated centered composition, " + style + ". Concept: " + idea + ". Do not include any text, letters, numbers, typography, logos or signatures. " +
        "Highly polished commercial-quality illustration, rich coordinated colors, crisp clean edges, strong readable silhouette, intricate tasteful details, balanced composition, print-ready artwork. No mockup, no shirt, no person, no fabric, no scene, no watermark, no brand logo, no copyrighted character. Plain pure white background.";
      try {
        const result = await env.AI.run(MODEL, { prompt, steps: 4 });
        if (!result || typeof result.image !== "string" || !result.image.trim()) throw new Error("No valid image returned");
        await completeAiLimit(request, env, limit.reservationId);
        return json({ image: "data:image/jpeg;base64," + result.image, remaining: limit.remaining });
      } catch {
        const refunded = await refundAiLimit(request, env, limit.reservationId);
        return json({ error: refunded ? "AI design generation is temporarily unavailable. Your daily generation credit was refunded." : "AI design generation failed. We could not confirm the credit refund; check your remaining credits before retrying." }, 503);
      }
    }
    if (url.pathname === "/api/generate") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      let body;
      try { body = await readJsonLimited(request); } catch (error) { return json({ error: error.message || "Invalid JSON." }, error.status || 400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Request body must be a JSON object." }, 400);
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      const style = body.style === "simple" ? "simple" : "detailed";
      if (!prompt || prompt.length > 700) return json({ error: "Please enter a prompt (maximum 700 characters)." }, 400);
      if (!env.AI || typeof env.AI.run !== "function") return json({ error: "Image generation is not configured on this deployment. Enable the Workers AI binding and redeploy." }, 503);
      let limit;
      try { limit = await enforceAiLimit(request, env, "coloring"); }
      catch { return json({ error: "Generation protection is temporarily unavailable. Please try again later." }, 503); }
      if (limit instanceof Response) return limit;
      const detail = style === "simple" ? "simple large shapes, bold clean outlines, open spaces, low detail" : "intricate but clearly separated details, decorative patterns, rich composition suitable for adult coloring";
      const fullPrompt = "Create a printable coloring-book page. " + prompt + ". Cute polished illustration, black ink outlines on a pure white background, " + detail + ". Strict monochrome black and white line art only, no color, no grayscale, no shading, no gradients, no text, no watermark, no frame. Centered portrait composition with clean closed outlines and plenty of white space.";
      try {
        const result = await env.AI.run(MODEL, { prompt: fullPrompt, steps: 4 });
        if (!result || typeof result.image !== "string" || !result.image.trim()) throw new Error("No valid image returned");
        await completeAiLimit(request, env, limit.reservationId);
        return json({ image: "data:image/jpeg;base64," + result.image, remaining: limit.remaining });
      } catch {
        const refunded = await refundAiLimit(request, env, limit.reservationId);
        return json({ error: refunded ? "Image generation is temporarily unavailable. Your daily generation credit was refunded." : "Image generation failed. We could not confirm the credit refund; check your remaining credits before retrying." }, 503);
      }
    }
    if (url.pathname === "/api/series-generate") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      let body;
      try { body = await readJsonLimited(request); } catch (error) { return json({ error: error.message || "Invalid JSON." }, error.status || 400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Request body must be a JSON object." }, 400);
      const task = body.task === "episode" ? "episode" : body.task === "bible" ? "bible" : "";
      const title = typeof body.title === "string" ? body.title.trim().slice(0,100) : "";
      const idea = typeof body.idea === "string" ? body.idea.trim().slice(0,1600) : "";
      if (!task || !title || !idea) return json({ error: "Please provide a task, series title and story idea." }, 400);
      if (!env.AI || typeof env.AI.run !== "function") return json({ error: "Cloudflare Workers AI is not configured on this deployment." }, 503);
      let limit;
      try { limit = await enforceAiLimit(request, env, "series"); } catch { return json({ error: "Generation protection is temporarily unavailable." }, 503); }
      if (limit instanceof Response) return limit;
      const language = typeof body.language === "string" ? body.language.slice(0,40) : "English";
      const genre = typeof body.genre === "string" ? body.genre.slice(0,40) : "Mystery";
      const count = Math.max(1, Math.min(12, Number(body.count) || 10));
      const minutes = Math.max(1, Math.min(15, Number(body.minutes) || 5));
      const system = "You are a professional television series writer. Write original, coherent, production-ready story development. Respect the requested language, keep character details and timeline consistent, and do not claim to create video or images. Use clear headings and plain text.";
      const user = task === "bible"
        ? "Create a detailed series bible and season plan. Title: " + title + ". Genre: " + genre + ". Language: " + language + ". Season episodes: " + count + ". Target episode length: " + minutes + " minutes. Premise: " + idea + ". Include: logline, world and story rules, 4-6 recurring characters with role/personality/appearance/motivation, season arc, and a numbered plan for exactly " + count + " episodes with title, summary and cliffhanger. Make the season arc progressive and connected."
        : "Write episode " + (Number(body.episodeNumber) || 1) + " of the series titled " + title + ". Genre: " + genre + ". Language: " + language + ". Target length: " + minutes + " minutes. Series bible: " + String(body.bible || "").slice(0,12000) + ". Previous episodes for continuity: " + JSON.stringify(Array.isArray(body.episodes) ? body.episodes.slice(-2) : []).slice(0,6000) + ". Episode plan: " + JSON.stringify(body.episodePlan || {}).slice(0,2000) + ". Include episode title, short recap, scene-by-scene screenplay with dialogue, visual direction and a strong ending/cliffhanger. Maintain all character traits and established facts.";
      try {
        const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", { messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: task === "bible" ? 3500 : 3000 });
        const text = typeof result?.response === "string" ? result.response : "";
        if (!text.trim()) throw new Error("No text returned");
        await completeAiLimit(request, env, limit.reservationId);
        const episodeTitle = task === "episode" ? (text.match(/(?:Episode title|Title):\\s*([^\\n]+)/i)?.[1]?.trim() || "Episode " + (Number(body.episodeNumber) || 1)) : undefined;
        return json({ text, title: episodeTitle, remaining: limit.remaining });
      } catch {
        const refunded = await refundAiLimit(request, env, limit.reservationId);
        return json({ error: refunded ? "Series writing is temporarily unavailable. Your daily generation credit was refunded." : "Series writing failed and the credit refund could not be confirmed." }, 503);
      }
    }
    return env.ASSETS.fetch(request);
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}



async function readJsonLimited(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  const maxBytes = 8192;
  if (declared > maxBytes) {
    const error = new Error("Request body is too large.");
    error.status = 413;
    throw error;
  }
  if (!request.body) {
    const error = new Error("Invalid JSON.");
    error.status = 400;
    throw error;
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        const error = new Error("Request body is too large.");
        error.status = 413;
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch {
    const error = new Error("Invalid JSON.");
    error.status = 400;
    throw error;
  }
}

async function getAiUsage(request, env) {
  try {
    if (!env.DAILY_LIMITER) return json({ error: "Generation protection is temporarily unavailable." }, 503);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const stub = env.DAILY_LIMITER.get(env.DAILY_LIMITER.idFromName(ip));
    const response = await stub.fetch("https://rate-limit/usage", { method: "GET" });
    if (!response.ok) return json({ error: "Could not read generation usage." }, 503);
    return json(await response.json());
  } catch {
    return json({ error: "Could not read generation usage. Please try again later." }, 503);
  }
}

async function enforceAiLimit(request, env, product) {
  if (!env.DAILY_LIMITER) return json({ error: "Generation protection is temporarily unavailable. Please try again later." }, 503);
  try {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const id = env.DAILY_LIMITER.idFromName(ip);
    const stub = env.DAILY_LIMITER.get(id);
    const response = await stub.fetch("https://rate-limit/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product })
    });
    if (response.status === 429) {
      const data = await response.json();
      return new Response(JSON.stringify(data), {
        status: 429,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "retry-after": String(data.retryAfter || 60) }
      });
    }
    if (!response.ok) return json({ error: "Generation protection is temporarily unavailable. Please try again later." }, 503);
    const data = await response.json();
    if (typeof data.reservationId !== "string" || !data.reservationId) return json({ error: "Generation protection did not create a valid reservation. Please try again later." }, 503);
    return { remaining: Number.isFinite(data.remaining) ? data.remaining : 0, reservationId: data.reservationId };
  } catch {
    return json({ error: "Generation protection is temporarily unavailable. Please try again later." }, 503);
  }
}

async function refundAiLimit(request, env, reservationId) {
  try {
    if (!env.DAILY_LIMITER || !reservationId) return false;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const stub = env.DAILY_LIMITER.get(env.DAILY_LIMITER.idFromName(ip));
    const response = await stub.fetch("https://rate-limit/refund", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId }) });
    return response.ok;
  } catch { return false; }
}
async function completeAiLimit(request, env, reservationId) {
  try {
    if (!env.DAILY_LIMITER || !reservationId) return false;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const stub = env.DAILY_LIMITER.get(env.DAILY_LIMITER.idFromName(ip));
    const response = await stub.fetch("https://rate-limit/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId }) });
    return response.ok;
  } catch { return false; }
}

/* Per-IP protection: 4 AI requests per minute and 3 per UTC day,
   shared across the coloring-page, shirt-design and series-writing generators. */
export class DailyLimiter {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/usage") {
      const saved = await this.state.storage.get("usage") || {};
      const day = new Date().toISOString().slice(0, 10);
      const daily = saved.day === day ? (saved.daily || 0) : 0;
      return json({ remaining: Math.max(0, 3 - daily), limit: 3, used: daily, reset: "UTC midnight" });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    if (path === "/refund" || path === "/complete") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid reservation." }, 400); }
      const reservationId = typeof body?.reservationId === "string" ? body.reservationId : "";
      if (!reservationId) return json({ error: "Reservation ID required." }, 400);
      try {
        const updated = await this.state.storage.transaction(async txn => {
          const saved = await txn.get("usage") || {};
          const reservations = saved.reservations || {};
          if (!reservations[reservationId]) return false;
          delete reservations[reservationId];
          if (path === "/refund" && saved.day === new Date().toISOString().slice(0, 10) && saved.daily > 0) saved.daily -= 1;
          saved.reservations = reservations;
          await txn.put("usage", saved);
          return true;
        });
        return json(path === "/refund" ? { refunded: updated } : { completed: updated });
      } catch { return json({ error: "Reservation update failed." }, 503); }
    }
    if (path !== "/check") return json({ error: "Not found." }, 404);
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const minute = Math.floor(now / 60000);
    try {
      const result = await this.state.storage.transaction(async txn => {
        const saved = await txn.get("usage") || {};
        const daily = saved.day === day ? (saved.daily || 0) : 0;
        const minuteCount = saved.minute === minute ? (saved.minuteCount || 0) : 0;
        if (minuteCount >= 4) return { allowed: false, retryAfter: 60 - Math.floor((now % 60000) / 1000), reason: "Too many requests. Please wait a minute and try again." };
        if (daily >= 3) return { allowed: false, retryAfter: Math.max(60, Math.ceil((Date.parse(day + "T00:00:00Z") + 86400000 - now) / 1000)), reason: "Daily AI generation limit reached for this network. Please try again tomorrow." };
        const reservations = saved.day === day && saved.reservations ? saved.reservations : {};
        const reservationId = crypto.randomUUID();
        reservations[reservationId] = true;
        await txn.put("usage", { day, daily: daily + 1, minute, minuteCount: minuteCount + 1, reservations });
        return { allowed: true, daily: daily + 1, remaining: Math.max(0, 3 - daily - 1), reservationId };
      });
      return result.allowed ? json({ allowed: true, daily: result.daily, remaining: result.remaining, reservationId: result.reservationId }) : json({ error: result.reason, retryAfter: result.retryAfter }, 429);
    } catch {
      return json({ error: "Could not verify generation limits." }, 503);
    }
  }
}
