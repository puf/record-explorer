import assert from "node:assert/strict";
import { test } from "node:test";
import { JoseKey, NodeOAuthClient, requestLocalLock, TokenInvalidError } from "@atproto/oauth-client-node";
import { clientMetadata, createApp } from "./app.ts";
import { openStores } from "./storage.ts";
import type { ExplorerOAuth } from "./app.ts";

const ownerDid = "did:plc:r5shvvsyaq3kfatc3novwud6";
const origin = "https://record-explorer.puf.casa";
const day = 24 * 60 * 60 * 1000;
const signingKey = await JoseKey.generate(["ES256"], "test-client");
const uri = `at://${ownerDid}/buzz.bookhive.book/example`;

const json = (value: unknown, status = 200) => Response.json(value, { status });

function fixture(fetchHandler: ExplorerOAuthSession["fetchHandler"] = async () => json({})) {
  const stores = openStores(":memory:");
  let appState = "";
  let did = ownerDid;
  let clientDid = "";
  let restoreError: Error | undefined;
  const oauth: ExplorerOAuth = {
    async authorize(input, options) {
      assert.equal(options.scope, "atproto");
      clientDid = input;
      appState = options.state;
      return new URL("https://authorization.example/authorize");
    },
    async callback() {
      return { session: { did, fetchHandler }, state: appState };
    },
    async restore() {
      if (restoreError) throw restoreError;
      return { did, fetchHandler };
    },
    async browserState(state) {
      return state === "server-state" ? appState : undefined;
    },
  };
  const client = new NodeOAuthClient({
    clientMetadata: clientMetadata(origin),
    keyset: [signingKey],
    stateStore: stores.stateStore,
    sessionStore: stores.sessionStore,
    requestLock: requestLocalLock,
  });
  const app = createApp({
    origin, metadata: client.clientMetadata, ownerDid, ownerHandle: "puf.io", stores, oauth,
  });
  const cookie = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] ?? "";

  async function beginLogin() {
    return app.request("/login", {
      method: "POST",
      headers: { origin },
    });
  }
  async function finishLogin(login: Response) {
    return app.request("/oauth/callback?code=code&state=server-state", {
      headers: { cookie: cookie(login) },
    });
  }
  async function signIn() {
    const callback = await finishLogin(await beginLogin());
    assert.equal(callback.status, 303);
    return callback.headers.getSetCookie()
      .find((value) => value.startsWith("__Host-record-explorer-session="))
      ?.split(";")[0] ?? "";
  }
  return {
    app,
    stores,
    beginLogin,
    finishLogin,
    signIn,
    clientDid: () => clientDid,
    setDid(value: string) { did = value; },
    failRestore(error: Error) { restoreError = error; },
  };
}

type ExplorerOAuthSession = Awaited<ReturnType<ExplorerOAuth["restore"]>>;

test("OAuth metadata advertises confidential auth and only the public signing key", async () => {
  const { app } = fixture();
  const response = await app.request("/client-metadata.json", { headers: { host: "ignored.example" } });
  assert.equal(response.status, 200);
  const metadata = await response.json();
  assert.equal(metadata.client_id, `${origin}/client-metadata.json`);
  assert.deepEqual(metadata.redirect_uris, [`${origin}/oauth/callback`]);
  assert.equal(metadata.scope, "atproto");
  assert.equal(metadata.token_endpoint_auth_method, "private_key_jwt");
  assert.equal(metadata.token_endpoint_auth_signing_alg, "ES256");
  assert.equal(metadata.jwks.keys.length, 1);
  const [key] = metadata.jwks.keys;
  assert.equal(key.kty, "EC");
  assert.equal(key.crv, "P-256");
  assert.equal(typeof key.kid, "string");
  assert.equal(Object.hasOwn(key, "d"), false);
  assert.equal((await app.request("/api/books")).status, 401);
});

test("login is pinned to the owner DID and callback requires its initiating browser", async () => {
  const { app, beginLogin, finishLogin, clientDid, setDid } = fixture();
  const crossOrigin = await app.request("/login", { method: "POST", headers: { origin: "https://other.example" } });
  assert.equal(crossOrigin.status, 403);
  const login = await beginLogin();
  assert.equal(login.status, 200);
  assert.equal(clientDid(), ownerDid);
  assert.match(login.headers.get("set-cookie") ?? "", /Secure/i);
  const missingCookie = await app.request("/oauth/callback?code=code&state=server-state");
  assert.equal(missingCookie.status, 400);
  setDid("did:plc:someone-else");
  assert.equal((await finishLogin(login)).status, 403);
});

test("sign-out deletes the server-side session", async () => {
  const { app, signIn } = fixture();
  const cookie = await signIn();
  const session = await app.request("/api/auth/session", { headers: { cookie } });
  assert.deepEqual(await session.json(), { valid: true, did: ownerDid, handle: "puf.io" });
  const logout = await app.request("/api/auth/logout", { method: "POST", headers: { cookie, origin } });
  assert.equal(logout.status, 200);
  assert.equal((await app.request("/api/books", { headers: { cookie } })).status, 401);
});

test("book listing fetches every PDS page", async () => {
  const { app, signIn } = fixture(async (path) => {
    const url = new URL(path, origin);
    assert.equal(url.searchParams.get("repo"), ownerDid);
    assert.equal(url.searchParams.get("collection"), "buzz.bookhive.book");
    return url.searchParams.has("cursor")
      ? json({ records: [2] })
      : json({ records: [1], cursor: "next" });
  });
  const response = await app.request("/api/books", { headers: { cookie: await signIn() } });
  assert.deepEqual(await response.json(), { books: [1, 2] });
});

test("the signed-in Books API has no status update route", async () => {
  const { app, signIn } = fixture(async () => {
    assert.fail("The retired route must not contact the PDS");
  });
  const response = await app.request(`/api/books/${encodeURIComponent(uri)}/status`, {
    method: "PUT",
    headers: {
      origin, cookie: await signIn(), "content-type": "application/json",
    },
    body: JSON.stringify({ status: "buzz.bookhive.defs#finished" }),
  });
  assert.equal(response.status, 404);
});

test("an invalid OAuth session clears the browser session and asks the owner to sign in", async () => {
  const { app, signIn, failRestore } = fixture();
  const cookie = await signIn();
  failRestore(new TokenInvalidError(ownerDid));
  assert.equal((await app.request("/api/books", { headers: { cookie } })).status, 401);
  const session = await app.request("/api/auth/session", { headers: { cookie } });
  assert.deepEqual(await session.json(), { valid: false });
});

test("an unexpected OAuth restore failure also sends the browser back to sign-in", async () => {
  const { app, signIn, failRestore } = fixture(async () => {
    assert.fail("Book fetching requires a restored OAuth session");
  });
  const cookie = await signIn();
  failRestore(new Error("OAuth token refresh failed"));

  const response = await app.request("/api/books", { headers: { cookie } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Please sign in again." });
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/i);
  const session = await app.request("/api/auth/session", { headers: { cookie } });
  assert.deepEqual(await session.json(), { valid: false });
});

test("opening Books renews a long-lived cookie and session", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-09T00:00:00Z") });
  const { app, signIn } = fixture(async () => json({ records: [] }));
  const cookie = await signIn();

  t.mock.timers.tick(75 * day);
  const openBooks = () => app.request("/api/books", { headers: { cookie } });
  const refreshed = await openBooks();
  assert.equal(refreshed.status, 200);
  assert.ok(refreshed.headers.getSetCookie().some((header) =>
    header.startsWith(cookie + ";") && header.includes("Max-Age=15552000")
  ));

  t.mock.timers.tick(106 * day);
  assert.equal((await openBooks()).status, 200);

  t.mock.timers.tick(180 * day);
  assert.equal((await openBooks()).status, 401);
});

test("renewal cannot recreate a browser session after sign-out", async () => {
  const stores = openStores(":memory:");
  const token = await stores.createBrowserSession(ownerDid);
  await stores.deleteBrowserSession(token);
  assert.equal(stores.renewBrowserSession(token, ownerDid), false);
  assert.equal(await stores.getBrowserSession(token), undefined);
});
