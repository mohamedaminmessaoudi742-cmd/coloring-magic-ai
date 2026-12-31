const MODEL = "@cf/black-forest-labs/flux-1-schnell";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/shirt-generate") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
      const idea = typeof body.idea === "string" ? body.idea.trim() : "";
      const style = typeof body.style === "string" ? body.style.slice(0, 60) : "bold colorful graphic";
      const headline = typeof body.headline === "string" ? body.headline.trim().slice(0, 40) : "";
      if (!idea || idea.length > 500) return json({ error: "Describe your design in 1–500 characters." }, 400);
      const prompt = "Create a premium standalone T-shirt print graphic, isolated centered composition, " + style + ". Concept: " + idea + ". " +
        (headline ? "Include this exact short readable text: " + headline + ". " : "Do not include any text. ") +
        "Highly polished commercial-quality illustration, rich coordinated colors, crisp clean edges, strong readable silhouette, intricate tasteful details, balanced composition, print-ready artwork. No mockup, no shirt, no person, no fabric, no scene, no watermark, no brand logo, no copyrighted character. Plain pure white background.";
      try {
        const result = await env.AI.run(MODEL, { prompt, steps: 4 });
        if (!result || !result.image) throw new Error("No image returned");
        return json({ image: "data:image/jpeg;base64," + result.image });
      } catch {
        return json({ error: "AI design generation is temporarily unavailable. Check your Cloudflare AI binding and usage limits." }, 503);
      }
    }
    if (url.pathname === "/api/generate") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      const style = body.style === "simple" ? "simple" : "detailed";
      if (!prompt || prompt.length > 700) return json({ error: "Please enter a prompt (maximum 700 characters)." }, 400);
      const detail = style === "simple" ? "simple large shapes, bold clean outlines, open spaces, low detail" : "intricate but clearly separated details, decorative patterns, rich composition suitable for adult coloring";
      const fullPrompt = "Create a printable coloring-book page. " + prompt + ". Cute polished illustration, black ink outlines on a pure white background, " + detail + ". Strict monochrome black and white line art only, no color, no grayscale, no shading, no gradients, no text, no watermark, no frame. Centered portrait composition with clean closed outlines and plenty of white space.";
      try {
        const result = await env.AI.run(MODEL, { prompt: fullPrompt, steps: 4 });
        if (!result || !result.image) throw new Error("No image returned");
        return json({ image: "data:image/jpeg;base64," + result.image, remaining: null });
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



/* Kept exported for the existing Durable Object binding in wrangler.jsonc.
   The generation endpoint no longer calls this object, so it does not impose a daily cap. */
export class DailyLimiter {
  constructor(state) { this.state = state; }
  async fetch() {
    return json({ allowed: true, remaining: null });
  }
}
