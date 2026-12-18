import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import { isExpectedSessionError } from "@atproto/oauth-client-node";
import type { NodeOAuthClient, NodeOAuthClientOptions } from "@atproto/oauth-client-node";
import { BOOK_PROGRESS_SCOPE, bookRoutes } from "./books.ts";
import { LOGIN_TTL } from "./storage.ts";
import type { openStores } from "./storage.ts";

const OAUTH_SCOPE = "atproto";
const WRITE_SCOPE = `atproto ${BOOK_PROGRESS_SCOPE}` as const;

export interface ExplorerOAuthSession {
  did: string;
  getTokenInfo: (refresh?: boolean) => Promise<{ scope: string }>;
  fetchHandler: (path: string, init?: RequestInit) => Promise<Response>;
}

export interface ExplorerOAuth {
  authorize: (did: string, options: { state: string; scope: typeof OAUTH_SCOPE | typeof WRITE_SCOPE }) => Promise<URL>;
  callback: (params: URLSearchParams) => Promise<{ session: ExplorerOAuthSession; state: string | null }>;
  restore: (did: string) => Promise<ExplorerOAuthSession>;
  browserState: (state: string) => Promise<string | undefined>;
}

export function clientMetadata(origin: string): NodeOAuthClientOptions["clientMetadata"] {
  return {
    client_id: `${origin}/client-metadata.json`,
    client_name: "Record Explorer",
    client_uri: origin,
    redirect_uris: [`${origin}/oauth/callback`],
    scope: WRITE_SCOPE,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    application_type: "web",
    token_endpoint_auth_method: "private_key_jwt",
    token_endpoint_auth_signing_alg: "ES256",
    dpop_bound_access_tokens: true,
  };
}

interface AppOptions {
  origin: string;
  metadata: NodeOAuthClient["clientMetadata"];
  ownerDid: string;
  ownerHandle: string;
  oauth: ExplorerOAuth;
  stores: ReturnType<typeof openStores>;
}

const LOGIN_COOKIE = "__Host-record-explorer-login";
const SESSION_COOKIE = "__Host-record-explorer-session";
const COOKIE_OPTIONS = { path: "/", secure: true, httpOnly: true, sameSite: "Lax" } as const;

export function createApp({ origin, metadata, ownerDid, ownerHandle, oauth, stores }: AppOptions) {
  const app = new Hono<{ Variables: { session: ExplorerOAuthSession } }>();

  app.use("*", secureHeaders({
    referrerPolicy: "no-referrer",
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "https:", "data:"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
    },
  }));
  app.use("*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && c.req.header("origin") !== origin) {
      return c.json({ error: "Request origin is forbidden." }, 403);
    }
    await next();
  });

  app.onError((error, c) => {
    console.error("Record Explorer request failed", error.name);
    return c.json({ error: "Record Explorer could not complete this request." }, 500);
  });

  app.get("/api/health", (c) => c.json({ status: "ok" }));
  app.get("/client-metadata.json", (c) => c.json(metadata));

  app.post("/login", async (c) => {
    c.header("Cache-Control", "no-store");
    const token = stores.newLoginToken();
    try {
      const scope = c.req.query("progress") === "1" ? WRITE_SCOPE : OAUTH_SCOPE;
      const url = await oauth.authorize(ownerDid, { state: token, scope });
      setCookie(c, LOGIN_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: LOGIN_TTL });
      return c.json({ url: url.href });
    } catch (error) {
      console.error("Could not start owner authorization", (error as Error).name);
      return c.json({ error: "Could not start sign-in. Try again in a moment." }, 502);
    }
  });

  app.get("/oauth/callback", async (c) => {
    c.header("Cache-Control", "no-store");
    const browserToken = getCookie(c, LOGIN_COOKIE);
    const callbackUrl = new URL(c.req.url);
    if (callbackUrl.search.length > 4096) return c.text("Invalid sign-in callback.", 400);
    const params = callbackUrl.searchParams;
    const oauthState = params.get("state");
    if (!browserToken || !oauthState || await oauth.browserState(oauthState) !== browserToken) {
      return c.text("This sign-in has expired. Start again from the home page.", 400);
    }
    deleteCookie(c, LOGIN_COOKIE, COOKIE_OPTIONS);
    try {
      const { session, state } = await oauth.callback(params);
      if (state !== browserToken || session.did !== ownerDid) {
        return c.text("Record Explorer is restricted to the owner account.", 403);
      }
      const priorSession = getCookie(c, SESSION_COOKIE);
      if (priorSession) await stores.deleteBrowserSession(priorSession);
      const token = await stores.createBrowserSession(ownerDid);
      setCookie(c, SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: stores.sessionTtl });
      return c.redirect("/", 303);
    } catch (error) {
      console.error("Owner authorization callback failed", (error as Error).name);
      return c.text("Could not finish sign-in. Start again from the home page.", 400);
    }
  });

  app.use("/api/auth/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get("/api/auth/session", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token && await stores.getBrowserSession(token) === ownerDid) {
      return c.json({ valid: true, did: ownerDid, handle: ownerHandle });
    }
    return c.json({ valid: false });
  });
  app.post("/api/auth/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await stores.deleteBrowserSession(token);
    deleteCookie(c, SESSION_COOKIE, COOKIE_OPTIONS);
    return c.json({ valid: false });
  });

  app.use("/api/books/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const token = getCookie(c, SESSION_COOKIE);
    if (!token || await stores.getBrowserSession(token) !== ownerDid) {
      return c.json({ error: "Authentication required." }, 401);
    }

    let session: ExplorerOAuthSession;
    try {
      session = await oauth.restore(ownerDid);
    } catch (error) {
      if (!isExpectedSessionError(error)) {
        console.error("Could not restore owner OAuth session", error instanceof Error ? error.name : typeof error);
      }
      await stores.deleteBrowserSession(token);
      deleteCookie(c, SESSION_COOKIE, COOKIE_OPTIONS);
      return c.json({ error: "Please sign in again." }, 401);
    }
    if (session.did !== ownerDid || !stores.renewBrowserSession(token, ownerDid)) {
      return c.json({ error: "Authentication required." }, 401);
    }
    setCookie(c, SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: stores.sessionTtl });
    c.set("session", session);
    await next();
  });
  app.route("/api/books", bookRoutes());

  return app;
}
