import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AtProtoRecord } from "../shared/types.ts";
import type { ExplorerOAuthSession } from "./app.ts";

const COLLECTION = "buzz.bookhive.book";
const XRPC = "/xrpc/com.atproto.repo.";
const UPDATE_WRITE = "com.atproto.repo.applyWrites#update";
const UPDATE_RESULT = "com.atproto.repo.applyWrites#updateResult";
const READING = "buzz.bookhive.defs#reading";
const CID_PATTERN = /^[A-Za-z0-9]{10,128}$/;
export const BOOK_PROGRESS_SCOPE = `repo:${COLLECTION}?action=update` as const;

async function canEditProgress(session: ExplorerOAuthSession): Promise<boolean> {
  const token = await session.getTokenInfo(false);
  return token.scope.split(/\s+/).includes(BOOK_PROGRESS_SCOPE);
}

export function bookRoutes() {
  const books = new Hono<{ Variables: { session: ExplorerOAuthSession } }>();

  books.get("/", async (c) => {
    const session = c.get("session");
    const params = new URLSearchParams({ repo: session.did, collection: COLLECTION, limit: "100" });
    const records: AtProtoRecord[] = [];
    const cursors = new Set<string>();
    while (true) {
      const response = await session.fetchHandler(`${XRPC}listRecords?${params}`);
      if (!response.ok) {
        if (response.status === 401) return c.json({ error: "Please sign in again." }, 401);
        return c.json({ error: "The PDS could not return the complete book list." }, 502);
      }

      const page = await response.json() as { records: AtProtoRecord[]; cursor?: string };
      records.push(...page.records);
      if (!page.cursor) return c.json({ books: records, canEditProgress: await canEditProgress(session) });
      if (cursors.has(page.cursor)) {
        return c.json({ error: "The PDS returned a repeated cursor." }, 502);
      }
      cursors.add(page.cursor);
      params.set("cursor", page.cursor);
    }
  });

  books.patch("/:rkey/progress", bodyLimit({ maxSize: 1024 }), async (c) => {
    const session = c.get("session");
    if (!await canEditProgress(session)) {
      return c.json({ error: "Authorize BookHive progress editing before saving." }, 403);
    }

    const rkey = c.req.param("rkey");
    const input = await c.req.json<{ cid?: unknown; unit?: unknown; value?: unknown }>()
      .catch(() => null);
    if (!/^[A-Za-z0-9._~:-]{1,512}$/.test(rkey) || rkey === "." || rkey === ".." ||
        typeof input?.cid !== "string" || !CID_PATTERN.test(input.cid)) {
      return c.json({ error: "Invalid book record or version." }, 400);
    }
    const { cid, unit, value } = input;
    if ((unit !== "page" && unit !== "percent") || typeof value !== "number" ||
        !Number.isSafeInteger(value) || (unit === "page" ? value < 1 : value < 0 || value > 100)) {
      return c.json({ error: "Enter a whole page number or a percentage from 0 to 100." }, 400);
    }

    const address = { repo: session.did, collection: COLLECTION, rkey };
    const requestedUri = `at://${address.repo}/${address.collection}/${address.rkey}`;

    // applyWrites checks the repo commit at write time. Read it before the record
    // so the CID check cannot miss a change between reading the record and writing it.
    const commitParams = new URLSearchParams({ did: address.repo });
    const latestCommit = await session.fetchHandler(`/xrpc/com.atproto.sync.getLatestCommit?${commitParams}`);
    if (!latestCommit.ok) return c.json({ error: "Could not read the current PDS repository version." }, 502);
    const commit = await latestCommit.json().catch(() => null) as { cid?: unknown } | null;
    const swapCommit = commit?.cid;
    if (typeof swapCommit !== "string" || !CID_PATTERN.test(swapCommit)) {
      return c.json({ error: "The PDS returned an invalid repository version." }, 502);
    }

    const existing = await session.fetchHandler(`${XRPC}getRecord?${new URLSearchParams(address)}`);
    if (!existing.ok) {
      return c.json({ error: "Could not read the current book record." }, existing.status === 404 ? 404 : 502);
    }
    const record = await existing.json() as AtProtoRecord;
    if (record.uri !== requestedUri || record.value?.$type !== COLLECTION) {
      return c.json({ error: "The PDS returned an unexpected book record." }, 502);
    }
    const conflict = "This book changed on the PDS. Refresh the page before saving again.";
    if (record.cid !== cid || record.value.status !== READING) {
      return c.json({ error: conflict }, 409);
    }

    const { totalPages } = record.value.bookProgress ?? {};
    if (unit === "page" && typeof totalPages === "number" && Number.isSafeInteger(totalPages) && totalPages > 0 && value > totalPages) {
      return c.json({ error: `Enter a page between 1 and ${totalPages}.` }, 400);
    }
    const bookProgress = { ...record.value.bookProgress, updatedAt: new Date().toISOString() };
    if (unit === "page") {
      bookProgress.currentPage = value;
      delete bookProgress.percent;
    } else {
      bookProgress.percent = value;
      delete bookProgress.currentPage;
    }
    const updated = { ...record.value, bookProgress };
    const saved = await session.fetchHandler(`${XRPC}applyWrites`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repo: address.repo,
        swapCommit,
        writes: [{ $type: UPDATE_WRITE, collection: COLLECTION, rkey, value: updated }],
      }),
    });
    if (!saved.ok) {
      const result = await saved.json().catch(() => null) as { error?: string } | null;
      if (saved.status === 409 || result?.error === "InvalidSwap") {
        return c.json({ error: "Your PDS changed while saving. Refresh the page before saving again." }, 409);
      }
      if (saved.status === 401 || saved.status === 403) {
        return c.json({ error: "The PDS declined the update. Authorize progress editing again." }, saved.status === 401 ? 401 : 403);
      }
      return c.json({ error: "The PDS could not save reading progress." }, 502);
    }
    const reply = await saved.json().catch(() => null) as { results?: { $type?: string; uri?: string; cid?: string }[] } | null;
    const results = reply?.results;
    const result = Array.isArray(results) && results.length === 1 ? results[0] : undefined;
    if (result?.$type !== UPDATE_RESULT || result.uri !== requestedUri || typeof result.cid !== "string") {
      return c.json({ error: "The PDS returned an unexpected result. Refresh the page before retrying." }, 502);
    }

    return c.json({ record: { ...record, cid: result.cid, value: updated } });
  });

  return books;
}
