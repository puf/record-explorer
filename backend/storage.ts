import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { NodeSavedSession, NodeSavedState } from "@atproto/oauth-client-node";

const SESSION_TTL = 24 * 60 * 60;
export const LOGIN_TTL = 10 * 60;

const randomToken = () => randomBytes(32).toString("base64url");
const cookieKey = (token: string) => createHash("sha256").update(token).digest("hex");

export function openStores(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS session_data (
      namespace TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      expires INTEGER NOT NULL,
      PRIMARY KEY (namespace, key)
    ) STRICT;
  `);

  const read = db.prepare("SELECT value FROM session_data WHERE namespace = ? AND key = ? AND expires > ?");
  const write = db.prepare(`
    INSERT INTO session_data (namespace, key, value, expires) VALUES (?, ?, ?, ?)
    ON CONFLICT (namespace, key) DO UPDATE SET value = excluded.value, expires = excluded.expires
  `);
  const remove = db.prepare("DELETE FROM session_data WHERE namespace = ? AND key = ?");
  const prune = db.prepare("DELETE FROM session_data WHERE expires <= ?");

  function namespace<T>(name: string, ttl: number) {
    return {
      async get(key: string): Promise<T | undefined> {
        const row = read.get(name, key, Date.now());
        return row ? JSON.parse(String(row.value)) as T : undefined;
      },
      async set(key: string, value: T): Promise<void> {
        const now = Date.now();
        prune.run(now);
        write.run(name, key, JSON.stringify(value), now + ttl * 1000);
      },
      async del(key: string): Promise<void> {
        remove.run(name, key);
      },
    };
  }

  const browser = namespace<string>("browser", SESSION_TTL);

  return {
    stateStore: namespace<NodeSavedState>("oauth-state", LOGIN_TTL),
    sessionStore: namespace<NodeSavedSession>("oauth-session", SESSION_TTL),
    sessionTtl: SESSION_TTL,
    newLoginToken: randomToken,
    async createBrowserSession(did: string) {
      const token = randomToken();
      await browser.set(cookieKey(token), did);
      return token;
    },
    getBrowserSession: (token: string) => browser.get(cookieKey(token)),
    deleteBrowserSession: (token: string) => browser.del(cookieKey(token)),
  };
}
