import assert from "node:assert/strict";
import { test } from "node:test";
import { JoseKey, NodeOAuthClient, requestLocalLock, TokenInvalidError } from "@atproto/oauth-client-node";
import { clientMetadata, createApp } from "./app.ts";
import { BOOK_PROGRESS_SCOPE } from "./books.ts";
import { openStores } from "./storage.ts";
import type { ExplorerOAuth } from "./app.ts";

const ownerDid = "did:plc:r5shvvsyaq3kfatc3novwud6";
const origin = "https://record-explorer.puf.casa";
const day = 24 * 60 * 60 * 1000;
const signingKey = await JoseKey.generate(["ES256"], "test-client");
const uri = `at://${ownerDid}/buzz.bookhive.book/example`;

const json = (value: unknown, status = 200) => Response.json(value, { status });

function fixture(fetchHandler: ExplorerOAuthSession["fetchHandler"] = async () => json({}), scope = "atproto") {
  const stores = openStores(":memory:");
  let appState = "";
  let did = ownerDid;
  let clientDid = "";
  let requestedScope = "";
  const getTokenInfo = async () => ({ scope });
  let restoreError: Error | undefined;
  const oauth: ExplorerOAuth = {
    async authorize(input, options) {
      requestedScope = options.scope;
      clientDid = input;
      appState = options.state;
      return new URL("https://authorization.example/authorize");
    },
    async callback() {
      return { session: { did, fetchHandler, getTokenInfo }, state: appState };
    },
    async restore() {
      if (restoreError) throw restoreError;
      return { did, fetchHandler, getTokenInfo };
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

  async function beginLogin(progress = false) {
    return app.request(progress ? "/login?progress=1" : "/login", {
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
    requestedScope: () => requestedScope,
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
  assert.equal(metadata.scope, `atproto ${BOOK_PROGRESS_SCOPE}`);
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
  assert.deepEqual(await response.json(), { books: [1, 2], canEditProgress: false });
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

const prevCid = "bafyreifp7lzner2wqs5bwd32fupkp2xqoiaq7gt42h2qyktcxqw4h5jh6i";
const nextCid = "bafyreiaudfp2i77opr4vl3wa6lutcrgvqhrgmrydiqh4myihlktwnehnda";
const commitCid = "bafyreihnvg5ukeubbsweywrirl4zslgik7r72yyngm77rrpnourkkhmzzq";
const writeScope = `atproto ${BOOK_PROGRESS_SCOPE}`;
const savedUpdate = { results: [{ $type: "com.atproto.repo.applyWrites#updateResult", uri, cid: nextCid }] };
const readingBook = {
  $type: "buzz.bookhive.book",
  status: "buzz.bookhive.defs#reading",
  identifiers: { goodreadsId: "123" },
  review: "Keep this",
  bookProgress: { currentPage: 45, totalPages: 200, currentChapter: 3, updatedAt: "2026-12-08T20:00:00.000Z" },
};

const patch = (app: ReturnType<typeof createApp>, cookie: string, data: unknown,
    requestOrigin = origin, rkey = "example") => app.request(`/api/books/${rkey}/progress`, {
  method: "PATCH",
  headers: { cookie, origin: requestOrigin, "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

test("a progress sign-in asks for the exact update scope while regular sign-in stays read-only", async () => {
  const { beginLogin, requestedScope } = fixture();
  assert.equal((await beginLogin()).status, 200);
  assert.equal(requestedScope(), "atproto");
  assert.equal((await beginLogin(true)).status, 200);
  assert.equal(requestedScope(), "atproto repo:buzz.bookhive.book?action=update");
});

test("only an authorized owner can attempt a progress update", async () => {
  const denyFetch = async () => assert.fail("Must stop before contacting the PDS");
  const { app, signIn } = fixture(denyFetch);
  const input = { cid: prevCid, unit: "page", value: 85 };
  assert.equal((await patch(app, "", input)).status, 401);
  const cookie = await signIn();
  assert.equal((await patch(app, cookie, input, "https://elsewhere.example")).status, 403);
  assert.equal((await patch(app, cookie, input)).status, 403);
  const allowed = fixture(denyFetch, writeScope);
  const allowedCookie = await allowed.signIn();
  for (const wrong of [{ unit: "page", value: 0 }, { unit: "page", value: 1.5 },
    { unit: "page", value: "10" }, { unit: "percent", value: 101 },
    { unit: "percent", value: -1 }, { unit: "other", value: 20 }]) {
    assert.equal((await patch(allowed.app, allowedCookie, { cid: prevCid, ...wrong })).status, 400);
  }
  assert.equal((await patch(allowed.app, allowedCookie, input, origin, "bad%2Fkey")).status, 400);
});

test("update-only access saves progress with the repo commit guard and preserves unrelated fields", async () => {
  let readCommit = false;
  const { app, signIn } = fixture(async (path, options) => {
    if (path.startsWith("/xrpc/com.atproto.sync.getLatestCommit?")) {
      assert.equal(new URL(path, origin).searchParams.get("did"), ownerDid);
      readCommit = true;
      return json({ cid: commitCid });
    }
    if (path.startsWith("/xrpc/com.atproto.repo.getRecord?")) {
      assert.equal(readCommit, true, "the commit must be read before the current record");
      const url = new URL(path, origin);
      assert.equal(url.searchParams.get("repo"), ownerDid);
      assert.equal(url.searchParams.get("collection"), "buzz.bookhive.book");
      assert.equal(url.searchParams.get("rkey"), "example");
      return json({ uri, cid: prevCid, value: readingBook });
    }
    assert.equal(path, "/xrpc/com.atproto.repo.applyWrites");
    const body = JSON.parse(String(options?.body));
    const updatedAt = body.writes[0].value.bookProgress.updatedAt;
    assert.deepEqual(body, {
      repo: ownerDid,
      swapCommit: commitCid,
      writes: [{
        $type: "com.atproto.repo.applyWrites#update", collection: "buzz.bookhive.book", rkey: "example",
        value: { ...readingBook, bookProgress: { percent: 55, totalPages: 200, currentChapter: 3, updatedAt } },
      }],
    });
    assert.ok(Number.isFinite(Date.parse(updatedAt)));
    return json(savedUpdate);
  }, writeScope);
  const response = await patch(app, await signIn(), { cid: prevCid, unit: "percent", value: 55 });
  assert.equal(response.status, 200);
  const { record } = await response.json();
  assert.equal(record.cid, nextCid);
  assert.equal(record.value.bookProgress.percent, 55);
  assert.equal(record.value.bookProgress.currentPage, undefined);
});

test("saving a page replaces the percentage without dropping the total page count", async () => {
  const value = { ...readingBook, bookProgress: { percent: 20, totalPages: 200 } };
  const { app, signIn } = fixture(async (path, options) => {
    if (path.includes("getLatestCommit?")) return json({ cid: commitCid });
    if (path.includes("getRecord?")) return json({ uri, cid: prevCid, value });
    const { writes } = JSON.parse(String(options?.body));
    const { bookProgress } = writes[0].value;
    assert.equal(bookProgress.currentPage, 200);
    assert.equal(bookProgress.totalPages, 200);
    assert.equal(bookProgress.percent, undefined);
    return json(savedUpdate);
  }, writeScope);
  const response = await patch(app, await signIn(), { cid: prevCid, unit: "page", value: 200 });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).record.value.bookProgress.currentPage, 200);
});

test("progress writes reject stale or non-reading records and surface PDS swap races", async () => {
  let current = { uri, cid: nextCid, value: readingBook };
  let writes = 0;
  const { app, signIn } = fixture(async (path) => {
    if (path.includes("getLatestCommit?")) return json({ cid: commitCid });
    if (path.includes("getRecord?")) return json(current);
    writes++;
    return json({ error: "InvalidSwap" }, 400);
  }, writeScope);
  const cookie = await signIn();
  const input = { cid: prevCid, unit: "page", value: 125 };
  assert.equal((await patch(app, cookie, input)).status, 409);
  current = { uri, cid: prevCid, value: { ...readingBook, status: "buzz.bookhive.defs#finished" } };
  assert.equal((await patch(app, cookie, input)).status, 409);
  current = { uri, cid: prevCid, value: readingBook };
  assert.equal((await patch(app, cookie, { ...input, value: 201 })).status, 400);
  assert.equal(writes, 0);
  assert.equal((await patch(app, cookie, input)).status, 409);
  assert.equal(writes, 1);
});

test("progress writes stop when the PDS does not provide a repository version", async () => {
  const { app, signIn } = fixture(async (path) => {
    assert.match(path, /^\/xrpc\/com\.atproto\.sync\.getLatestCommit\?/);
    return json({});
  }, writeScope);
  const response = await patch(app, await signIn(), { cid: prevCid, unit: "page", value: 125 });
  assert.equal(response.status, 502);
});
