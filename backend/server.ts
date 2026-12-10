import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { JoseKey, NodeOAuthClient, requestLocalLock } from "@atproto/oauth-client-node";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { clientMetadata, createApp } from "./app.ts";
import { limitResponse } from "./upstream.ts";
import { openStores } from "./storage.ts";

const baseUrl = new URL(process.env.BASE_URL ?? "");
if (baseUrl.protocol !== "https:" || baseUrl.port || baseUrl.pathname !== "/" ||
    baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
  throw new Error("BASE_URL must be a bare HTTPS origin.");
}
const ownerDid = process.env.OWNER_DID;
if (!ownerDid || !/^did:(plc:[a-z2-7]+|web:[a-zA-Z0-9.:%-]+)$/.test(ownerDid)) {
  throw new Error("OWNER_DID must be the owner's AT Protocol DID.");
}
const ownerHandle = process.env.OWNER_HANDLE || ownerDid;
const port = Number(process.env.PORT || "8091");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be between 1 and 65535.");
}
const dist = fileURLToPath(new URL("../dist/", import.meta.url));

process.umask(0o077);
const dbPath = resolve(process.env.SQLITE_PATH || "data/sessions.sqlite");
mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
const stores = openStores(dbPath);
const client = new NodeOAuthClient({
  clientMetadata: clientMetadata(baseUrl.origin),
  keyset: [await JoseKey.fromJWK(stores.getOAuthSigningJwk())],
  stateStore: stores.stateStore,
  sessionStore: stores.sessionStore,
  requestLock: requestLocalLock,
  fetch: limitResponse(fetch),
});

const app = createApp({
  origin: baseUrl.origin,
  metadata: client.clientMetadata,
  ownerDid,
  ownerHandle,
  stores,
  oauth: {
    authorize: (did, options) => client.authorize(did, options),
    callback: (params) => client.callback(params),
    restore: (did) => client.restore(did),
    async browserState(state) {
      return (await stores.stateStore.get(state))?.appState;
    },
  },
});

app.get("/assets/*", serveStatic({ root: dist }));
app.get("/", serveStatic({ path: "index.html", root: dist }));
serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, ({ address, port }) => {
  console.log(`Record Explorer listening on http://${address}:${port}`);
});
