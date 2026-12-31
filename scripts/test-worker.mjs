import test from "node:test";
import assert from "node:assert/strict";
import { DailyLimiter } from "../worker.js";

function makeLimiter(seed = {}) {
  const values = new Map(Object.entries(seed));
  const storage = {
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, structuredClone(value)); },
    async transaction(callback) {
      const tx = {
        get: async key => values.get(key),
        put: async (key, value) => values.set(key, structuredClone(value))
      };
      return callback(tx);
    }
  };
  return { limiter: new DailyLimiter({ storage }), values };
}

async function call(limiter, path, method = "POST", body) {
  return limiter.fetch(new Request("https://test.local" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }));
}

test("daily limiter allows three generations and blocks the fourth", async () => {
  const { limiter } = makeLimiter();
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await call(limiter, "/check"));
  assert.deepEqual(results.slice(0, 3).map(r => r.status), [200, 200, 200]);
  assert.equal(results[3].status, 429);
  const blocked = await results[3].json();
  assert.match(blocked.error, /Daily AI generation limit/);
});

test("usage reports the remaining daily credits", async () => {
  const { limiter } = makeLimiter();
  await call(limiter, "/check");
  await call(limiter, "/check");
  const response = await call(limiter, "/usage", "GET");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    remaining: 1, limit: 3, used: 2, reset: "UTC midnight"
  });
});

test("refund restores one daily credit", async () => {
  const { limiter } = makeLimiter();
  const reservation = await (await call(limiter, "/check")).json();
  const refund = await call(limiter, "/refund", "POST", { reservationId: reservation.reservationId });
  assert.equal(refund.status, 200);
  assert.deepEqual(await refund.json(), { refunded: true });
  const usage = await (await call(limiter, "/usage", "GET")).json();
  assert.equal(usage.used, 0);
  assert.equal(usage.remaining, 3);
});

test("minute protection remains active after refunded generations", async () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 4; i++) {
    const response = await call(limiter, "/check");
    assert.equal(response.status, 200);
    const reservation = await response.json();
    await call(limiter, "/refund", "POST", { reservationId: reservation.reservationId });
  }
  const blocked = await call(limiter, "/check");
  assert.equal(blocked.status, 429);
  assert.match((await blocked.json()).error, /Too many requests/);
});

test("unsupported methods are rejected", async () => {
  const { limiter } = makeLimiter();
  const response = await call(limiter, "/check", "GET");
  assert.equal(response.status, 405);
});

test("unknown limiter routes return 404 without consuming credits", async () => {
  const { limiter } = makeLimiter();
  const response = await call(limiter, "/unexpected");
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /Not found/);
  const usage = await (await call(limiter, "/usage", "GET")).json();
  assert.equal(usage.used, 0);
  assert.equal(usage.remaining, 3);
});

test("refund only releases its own reservation and cannot refund twice", async () => {
  const { limiter } = makeLimiter();
  const first = await (await call(limiter, "/check")).json();
  const second = await (await call(limiter, "/check")).json();
  const refund = await call(limiter, "/refund", "POST", { reservationId: first.reservationId });
  assert.deepEqual(await refund.json(), { refunded: true });
  const duplicate = await call(limiter, "/refund", "POST", { reservationId: first.reservationId });
  assert.deepEqual(await duplicate.json(), { refunded: false });
  const usage = await (await call(limiter, "/usage", "GET")).json();
  assert.equal(usage.used, 1);
  assert.equal(usage.remaining, 2);
  const completed = await call(limiter, "/complete", "POST", { reservationId: second.reservationId });
  assert.deepEqual(await completed.json(), { completed: true });
});
