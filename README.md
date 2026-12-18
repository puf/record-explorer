# Record Explorer

Browse your AT Protocol records. The Books view lists BookHive records directly from the account’s personal data server. It puts current reads first, followed by finished books, and supports title and author search. Select a title to see the book’s reading details or inspect the original record.

The hosted app runs on the Mac mini behind Cloudflare Tunnel. Sign-in is limited to the configured AT Protocol account. [Record Explorer](https://record-explorer.puf.casa)

## Reading progress

Open **Progress options** on a currently reading book and choose **Authorize BookHive edits** to enable saving. Approve the permission once to update existing `buzz.bookhive.book` records, then use **Edit progress** to save a page number or percentage. If the record changes while you are editing it, refresh the list before trying again.

**Copy progress and open Goodreads** copies the number and opens the matching edition when the record has a Goodreads ID. Otherwise it opens a title and author search. Paste the number and submit it in Goodreads yourself. If the separate Goodreads → BookHive importer resumes, it can replace progress saved here when it imports history.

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

Books stay on the PDS. Regular sign-in requests the base `atproto` scope and uses confidential OAuth. The optional progress authorization adds `repo:buzz.bookhive.book?action=update`. SQLite stores the app's signing key, OAuth proof keys, and browser sessions. Successful authenticated visits renew the browser session for 180 days. The identity provider sets the lifetime of the OAuth grant, including any inactivity limit.

Keep the SQLite database private and carry it forward between releases. It contains the signing key that existing confidential OAuth sessions depend on. Only the public key is published in client metadata.

## Mac mini deployment

Build in the release directory, then save the configuration at `~/Library/Application Support/Record Explorer/record-explorer.env` with mode `0600`. Set `SQLITE_PATH` to an absolute path in that same private directory so the database survives release changes. The production origin is `https://record-explorer.puf.casa` on port `8091`. The tunnel can target `http://localhost:8091`.

Run `deploy/install-mac-mini.sh` as the Mac mini user with an active macOS login session. It uses Homebrew's Node and installs the `com.puf.record-explorer` LaunchAgent. Check `/api/health` locally and through the tunnel. Logs are in `~/Library/Application Support/Record Explorer`.

## Attribution

Tijs Teulings ([@tijs.org](https://bsky.app/profile/tijs.org)) created [Book Explorer](https://github.com/tijs/book-explorer). This project ports [puf’s Val Town remix](https://www.val.town/x/puf/book-explorer), including its search and sorting changes. Distributed under the [MIT license](LICENSE).
