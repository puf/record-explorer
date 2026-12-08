import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { STATUS_LABELS } from "../shared/types.ts";
import type { AtProtoRecord, BookStatus } from "../shared/types.ts";
import type { ExplorerOAuthSession } from "./app.ts";

const COLLECTION = "buzz.bookhive.book";
const XRPC = "/xrpc/com.atproto.repo.";

export const BOOK_SCOPE = `atproto repo:${COLLECTION}?action=update` as const;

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
      if (!page.cursor) return c.json({ books: records });
      if (cursors.has(page.cursor)) {
        return c.json({ error: "The PDS returned a repeated cursor." }, 502);
      }
      cursors.add(page.cursor);
      params.set("cursor", page.cursor);
    }
  });

  books.put("/:uri/status", bodyLimit({ maxSize: 1024 }), async (c) => {
    const session = c.get("session");
    const uri = c.req.param("uri");
    const address = /^at:\/\/([^/]+)\/([^/]+)\/([a-zA-Z0-9._~:-]{1,512})$/.exec(uri);
    if (!address || address[3] === "." || address[3] === "..") {
      return c.json({ error: "Invalid book URI." }, 400);
    }
    const [, repo, collection, rkey] = address;
    if (repo !== session.did || collection !== COLLECTION) {
      return c.json({ error: "Only your own BookHive records can be edited." }, 403);
    }

    const body = await c.req.json<{ status?: unknown }>().catch(() => null);
    if (typeof body?.status !== "string" || !Object.hasOwn(STATUS_LABELS, body.status)) {
      return c.json({ error: "Invalid book status." }, 400);
    }
    const status = body.status as BookStatus;
    const params = new URLSearchParams({ repo, collection, rkey });
    const current = await session.fetchHandler(`${XRPC}getRecord?${params}`);
    if (!current.ok) {
      if (current.status === 401) return c.json({ error: "Please sign in again." }, 401);
      if (current.status === 404) return c.json({ error: "Book record not found." }, 404);
      return c.json({ error: "The PDS could not load this book." }, 502);
    }

    const { value, cid } = await current.json() as Pick<AtProtoRecord, "value" | "cid">;
    if (!cid || value?.$type !== COLLECTION) {
      return c.json({ error: "The PDS returned an invalid book record." }, 502);
    }
    const result = await session.fetchHandler(`${XRPC}putRecord`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo, collection, rkey, record: { ...value, status }, swapRecord: cid }),
    });
    if (!result.ok) {
      if (result.status === 401) return c.json({ error: "Please sign in again." }, 401);
      const error = await result.json().catch(() => null) as { error?: string } | null;
      if (error?.error === "InvalidSwap" || result.status === 409) {
        return c.json({ error: "This book changed on the PDS. Refresh and try again." }, 409);
      }
      return c.json({ error: "The PDS could not update this book." }, 502);
    }
    const saved = await result.json() as Pick<AtProtoRecord, "uri" | "cid">;
    return c.json({ success: true, uri: saved.uri, cid: saved.cid, newStatus: status });
  });

  return books;
}
