# Record Explorer

Browse and manage your AT Protocol records. The Books view lists BookHive records directly from the account’s personal data server and supports title and author search, sorting by recent reading activity, and individual and bulk status edits. The Tools view retains Book Explorer’s Goodreads CSV tools.

The hosted app runs on the Mac mini behind Cloudflare Tunnel. Sign-in is limited to the configured AT Protocol account. [Record Explorer](https://record-explorer.puf.casa)

## Run locally

Requires Node.js 24.4 or later.

```sh
npm ci
npm test
npm run check
npm run build
cp .env.example .env
# Set BASE_URL, OWNER_DID and OWNER_HANDLE in .env.
node --env-file=.env backend/server.ts
```

The server listens on IPv4 loopback. The home page and health endpoint can be checked there. OAuth needs the public HTTPS origin in `BASE_URL`, with `/client-metadata.json` reachable by the authorization server and `/oauth/callback` reachable by the browser. Resolve the owner’s handle to its DID before configuring the server. The DID is the account identifier checked during OAuth.

Books stay on the PDS. SQLite stores expiring browser and OAuth sessions, including OAuth proof keys. A fresh deployment starts with a fresh sign-in. Book status edits request update-only permission for `buzz.bookhive.book` and use the current record CID to detect concurrent edits.

## Mac mini deployment

Build in the release directory, then save the configuration at `~/Library/Application Support/Record Explorer/record-explorer.env` with mode `0600`. Set `SQLITE_PATH` to an absolute path in that same private directory so the database survives release changes. The production origin is `https://record-explorer.puf.casa` on port `8091`; the tunnel can target `http://localhost:8091`.

Run `deploy/install-mac-mini.sh` as the Mac mini user with an active macOS login session. It uses Homebrew's Node and installs the `com.puf.record-explorer` LaunchAgent. Check `/api/health` locally and through the tunnel. Logs are in `~/Library/Application Support/Record Explorer`.

## Attribution

Tijs Teulings ([@tijs.org](https://bsky.app/profile/tijs.org)) created [Book Explorer](https://github.com/tijs/book-explorer). This project ports [puf’s Val Town remix](https://www.val.town/x/puf/book-explorer), including its search and sorting changes. Distributed under the [MIT license](LICENSE).
