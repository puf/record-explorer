import { Hono } from "hono";
import type { AtProtoRecord } from "../shared/types.ts";
import type { ExplorerOAuthSession } from "./app.ts";

const COLLECTION = "buzz.bookhive.book";
const XRPC = "/xrpc/com.atproto.repo.";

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

  return books;
}
