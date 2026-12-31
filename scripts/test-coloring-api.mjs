import test from "node:test";
import assert from "node:assert/strict";
import worker, { DailyLimiter } from "../worker.js";

function makeEnv(aiRun) {
  const values = new Map();
  const storage = {
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, structuredClone(value)); },
    async transaction(callback) {
      return callback({
        get: async key => values.get(key),
        put: async (key, value) => values.set(key, structuredClone(value))
      });
    }
  };
  const limiter = new DailyLimiter({ storage });
  const stub = { fetch: (url, init) => limiter.fetch(new Request(url, init)) };
  return {
    AI: { run: aiRun },
    DAILY_LIMITER: { idFromName: () => "test", get: () => stub },
    ASSETS: { fetch: async () => new Response("asset") },
    values
  };
}

function post(path, body) {
  return new Request("https://site.test" + path, {
    method: "POST",
    headers: { "content-type": "application/json", "CF-Connecting-IP": "198.51.100.8" },
    body: JSON.stringify(body)
  });
}

test("coloring endpoint validates prompt before consuming a credit", async () => {
  let calls = 0;
  const env = makeEnv(async () => { calls++; return { image: "abc" }; });
  const response = await worker.fetch(post("/api/generate", { prompt: " " }), env);
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});

test("coloring endpoint returns the generated image and remaining credits", async () => {
  const env = makeEnv(async (model, input) => {
    assert.equal(model, "@cf/black-forest-labs/flux-1-schnell");
    assert.match(input.prompt, /printable coloring-book page/);
    return { image: "base64-image" };
  });
  const response = await worker.fetch(post("/api/generate", {
    prompt: "A fox in a garden", style: "simple"
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    image: "data:image/jpeg;base64,base64-image", remaining: 2
  });
});

test("failed AI generation refunds the daily credit", async () => {
  const env = makeEnv(async () => { throw new Error("simulated AI outage"); });
  const response = await worker.fetch(post("/api/generate", {
    prompt: "A fox in a garden"
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /credit was refunded/);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
  assert.equal(usage.remaining, 3);
});

test("shirt and coloring endpoints share the same daily limit", async () => {
  const env = makeEnv(async () => ({ image: "test-image" }));
  for (let i = 0; i < 3; i++) {
    const response = await worker.fetch(post(i === 0 ? "/api/shirt-generate" : "/api/generate", {
      idea: "A cute fox", prompt: "A cute fox"
    }), env);
    assert.equal(response.status, 200);
  }
  const blocked = await worker.fetch(post("/api/generate", { prompt: "Another fox" }), env);
  assert.equal(blocked.status, 429);
});

test("missing Workers AI binding fails clearly without consuming a credit", async () => {
  const env = makeEnv(async () => ({ image: "unused" }));
  delete env.AI;
  const response = await worker.fetch(post("/api/generate", {
    prompt: "A fox in a garden"
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Workers AI binding/);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});

test("generation fails closed when limiter omits a reservation ID", async () => {
  let aiCalls = 0;
  const env = makeEnv(async () => { aiCalls++; return { image: "unused" }; });
  env.DAILY_LIMITER.get = () => ({
    fetch: async () => new Response(JSON.stringify({ allowed: true, remaining: 2 }), {
      status: 200, headers: { "content-type": "application/json" }
    })
  });
  const response = await worker.fetch(post("/api/generate", { prompt: "A fox in a garden" }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /valid reservation/);
  assert.equal(aiCalls, 0);
});

test("usage endpoint returns JSON 503 when Durable Object is unavailable", async () => {
  const env = makeEnv(async () => ({ image: "unused" }));
  env.DAILY_LIMITER.get = () => { throw new Error("simulated Durable Object lookup outage"); };
  const response = await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Could not read generation usage/);
});

test("shirt endpoint refunds its credit when AI returns no image", async () => {
  const env = makeEnv(async () => ({ image: "" }));
  const response = await worker.fetch(post("/api/shirt-generate", {
    idea: "A vintage mountain badge", style: "retro"
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /credit was refunded/);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
  assert.equal(usage.remaining, 3);
});

test("oversized generation request is rejected before AI or credit use", async () => {
  let calls = 0;
  const env = makeEnv(async () => { calls++; return { image: "unused" }; });
  const response = await worker.fetch(post("/api/generate", {
    prompt: "x".repeat(9000)
  }), env);
  assert.equal(response.status, 413);
  assert.equal(calls, 0);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});

test("shirt endpoint validates its idea before consuming a credit", async () => {
  let calls = 0;
  const env = makeEnv(async () => { calls++; return { image: "unused" }; });
  const response = await worker.fetch(post("/api/shirt-generate", {
    idea: "   ", style: "retro"
  }), env);
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});

test("shirt endpoint reports missing AI binding without consuming a credit", async () => {
  const env = makeEnv(async () => ({ image: "unused" }));
  delete env.AI;
  const response = await worker.fetch(post("/api/shirt-generate", {
    idea: "A vintage mountain badge"
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Workers AI binding/);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});

test("generation endpoints reject unsupported methods", async () => {
  const env = makeEnv(async () => ({ image: "unused" }));
  for (const endpoint of ["/api/generate", "/api/shirt-generate"]) {
    const response = await worker.fetch(new Request("https://site.test" + endpoint, {
      method: "GET"
    }), env);
    assert.equal(response.status, 405);
    assert.match((await response.json()).error, /Method not allowed/);
  }
});

test("malformed JSON is rejected before AI or credit use", async () => {
  let calls = 0;
  const env = makeEnv(async () => { calls++; return { image: "unused" }; });
  const response = await worker.fetch(new Request("https://site.test/api/shirt-generate", {
    method: "POST",
    headers: { "content-type": "application/json", "CF-Connecting-IP": "198.51.100.8" },
    body: "{not-json"
  }), env);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Invalid JSON/);
  assert.equal(calls, 0);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});

test("API rate-limit response includes a retry-after header", async () => {
  const env = makeEnv(async () => ({ image: "test-image" }));
  for (let i = 0; i < 3; i++) {
    const response = await worker.fetch(post("/api/generate", {
      prompt: "A fox in a garden"
    }), env);
    assert.equal(response.status, 200);
  }
  const blocked = await worker.fetch(post("/api/generate", {
    prompt: "Another fox"
  }), env);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.match((await blocked.json()).error, /Daily AI generation limit/);
});

test("invalid non-string AI image payload is rejected and refunded", async () => {
  const env = makeEnv(async () => ({ image: { bytes: [1, 2, 3] } }));
  const response = await worker.fetch(post("/api/generate", {
    prompt: "A fox in a garden"
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /credit was refunded/);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
  assert.equal(usage.remaining, 3);
});

test("JSON null and array bodies return 400 on both generation endpoints", async () => {
  let calls = 0;
  const env = makeEnv(async () => { calls++; return { image: "unused" }; });
  for (const endpoint of ["/api/generate", "/api/shirt-generate"]) {
    for (const body of ["null", "[]"]) {
      const response = await worker.fetch(new Request("https://site.test" + endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "CF-Connecting-IP": "198.51.100.8" },
        body
      }), env);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /JSON object/);
    }
  }
  assert.equal(calls, 0);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 0);
});


test("generation failure does not claim a refund when the refund operation fails", async () => {
  const env = makeEnv(async () => { throw new Error("simulated AI outage"); });
  const originalGet = env.DAILY_LIMITER.get;
  env.DAILY_LIMITER.get = id => {
    const original = originalGet(id);
    return { fetch: (url, init) => new URL(url).pathname === "/refund"
      ? Promise.resolve(new Response(JSON.stringify({ error: "simulated refund outage" }), { status: 503, headers: { "content-type": "application/json" } }))
      : original.fetch(url, init) };
  };
  const response = await worker.fetch(post("/api/generate", { prompt: "A fox in a garden" }), env);
  assert.equal(response.status, 503);
  const data = await response.json();
  assert.match(data.error, /could not confirm the credit refund/i);
  assert.doesNotMatch(data.error, /credit was refunded/i);
  const usage = await (await worker.fetch(new Request("https://site.test/api/usage", {
    headers: { "CF-Connecting-IP": "198.51.100.8" }
  }), env)).json();
  assert.equal(usage.used, 1);
});
