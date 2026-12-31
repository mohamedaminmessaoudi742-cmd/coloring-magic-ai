const MODEL = "@cf/black-forest-labs/flux-1-schnell";
const DAILY_FREE_LIMIT = 3;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/generate") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      const style = body.style === "simple" ? "simple" : "detailed";
      if (!prompt || prompt.length > 700) return json({ error: "Please enter a prompt (maximum 700 characters)." }, 400);
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
      const visitorKey = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
      const limiter = env.DAILY_LIMITER.get(env.DAILY_LIMITER.idFromName(visitorKey));
      const quota = await limiter.fetch("https://limiter/check", { method: "POST" });
      const quotaData = await quota.json();
      if (!quotaData.allowed) return json({ error: "You've used your 3 free pages for today. Please come back tomorrow.", remaining: 0 }, 429);
      const detail = style === "simple" ? "simple large shapes, bold clean outlines, open spaces, low detail" : "intricate but clearly separated details, decorative patterns, rich composition suitable for adult coloring";
      const fullPrompt = "Create a printable coloring-book page. " + prompt + ". Cute polished illustration, black ink outlines on a pure white background, " + detail + ". Strict monochrome black and white line art only, no color, no grayscale, no shading, no gradients, no text, no watermark, no frame. Centered portrait composition with clean closed outlines and plenty of white space.";
      try {
        const result = await env.AI.run(MODEL, { prompt: fullPrompt, steps: 4 });
        if (!result || !result.image) throw new Error("No image returned");
        return json({ image: "data:image/jpeg;base64," + result.image, remaining: quotaData.remaining });
      } catch {
        return json({ error: "Image generation is temporarily unavailable. Please try again later." }, 503);
      }
    }
    return env.ASSETS.fetch(request);
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export class DailyLimiter {
  constructor(state) { this.state = state; }
  async fetch() {
    const today = new Date().toISOString().slice(0, 10);
    const savedDay = await this.state.storage.get("day");
    const count = await this.state.storage.get("count");
    const used = savedDay === today ? (count || 0) : 0;
    if (used >= DAILY_FREE_LIMIT) return json({ allowed: false, remaining: 0 });
    const next = used + 1;
    await this.state.storage.put({ day: today, count: next });
    return json({ allowed: true, remaining: DAILY_FREE_LIMIT - next });
  }
}