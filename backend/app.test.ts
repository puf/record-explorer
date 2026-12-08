import assert from "node:assert/strict";
import { test } from "node:test";
import { TokenInvalidError } from "@atproto/oauth-client-node";
import { createApp } from "./app.ts";
import { openStores } from "./storage.ts";
import type { ExplorerOAuth } from "./app.ts";

const ownerDid = "did:plc:r5shvvsyaq3kfatc3novwud6";
const origin = "https://record-explorer.puf.casa";
const uri = `at://${ownerDid}/buzz.bookhive.book/example`;
const status = "buzz.bookhive.defs#finished";

const json = (value: unknown, status = 200) => Response.json(value, { status });

function fixture(fetchHandler: ExplorerOAuthSession["fetchHandler"] = async () => json({})) {
  const stores = openStores(":memory:");
  let appState = "";
  let did = ownerDid;
  let clientDid = "";
  let restoreError: Error | undefined;
  const oauth: ExplorerOAuth = {
    async authorize(input, options) {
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
  const app = createApp({ origin, ownerDid, ownerHandle: "puf.io", stores, oauth });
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

test("OAuth metadata is public, stable, and requests BookHive update permission", async () => {
  const { app } = fixture();
  const response = await app.request("/client-metadata.json", { headers: { host: "ignored.example" } });
  assert.equal(response.status, 200);
  const metadata = await response.json();
  assert.equal(metadata.client_id, `${origin}/client-metadata.json`);
  assert.deepEqual(metadata.redirect_uris, [`${origin}/oauth/callback`]);
  assert.equal(metadata.scope, "atproto repo:buzz.bookhive.book?action=update");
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

test("book update preserves record fields and uses the current CID", async () => {
  const existing = { $type: "buzz.bookhive.book", status: "reading", format: "ebook" };
  const { app, signIn } = fixture(async (path, init) => {
    if (path.startsWith("/xrpc/com.atproto.repo.getRecord?")) return json({ value: existing, cid: "before" });
    assert.equal(path, "/xrpc/com.atproto.repo.putRecord");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      repo: ownerDid, collection: "buzz.bookhive.book", rkey: "example",
      record: { ...existing, status }, swapRecord: "before",
    });
    return json({ uri, cid: "after" });
  });
  const cookie = await signIn();
  const options = {
    method: "PUT",
    headers: { origin, cookie, "content-type": "application/json" },
    body: JSON.stringify({ status }),
  };
  const other = uri.replace("buzz.bookhive.book", "app.bsky.feed.post");
  assert.equal((await app.request(`/api/books/${encodeURIComponent(other)}/status`, options)).status, 403);
  const response = await app.request(`/api/books/${encodeURIComponent(uri)}/status`, options);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).cid, "after");
});

test("an invalid OAuth session clears the browser session and asks the owner to sign in", async () => {
  const { app, signIn, failRestore } = fixture();
  const cookie = await signIn();
  failRestore(new TokenInvalidError(ownerDid));
  assert.equal((await app.request("/api/books", { headers: { cookie } })).status, 401);
  const session = await app.request("/api/auth/session", { headers: { cookie } });
  assert.deepEqual(await session.json(), { valid: false });
});
