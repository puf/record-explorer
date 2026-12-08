import assert from "node:assert/strict";
import { test } from "node:test";
import { limitResponse } from "./upstream.ts";

test("the OAuth fetch wrapper preserves a bounded JSON response", async () => {
  const fetch = limitResponse(async () => Response.json({ issuer: "https://example.com" }));
  const response = await fetch("https://example.com/oauth");
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.deepEqual(await response.json(), { issuer: "https://example.com" });
});

test("the OAuth fetch wrapper limits streaming responses without a length header", async () => {
  const fetch = limitResponse(async () => new Response(new Uint8Array(128 * 1024 + 1)));
  const response = await fetch("https://example.com/oauth");
  await assert.rejects(response.arrayBuffer(), /exceeds its size limit/);
});
