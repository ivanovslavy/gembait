If your Node.js service started failing with `ERR_STREAM_PREMATURE_CLOSE` right after a runtime upgrade, the server on the other end is probably fine. The error came from a collision between a Node.js security fix and an old heuristic inside node-fetch@2, a library many projects run without knowing it. This article explains the mechanism, which versions are affected, and what to change so the next security release does not take your service down.

## What the error looked like

The message points at the remote server:

```
FetchError: Invalid response body while trying to fetch https://www.googleapis.com/drive/v3/files: Premature close
  code: 'ERR_STREAM_PREMATURE_CLOSE'
```

The public report, [nodejs/node#63989](https://github.com/nodejs/node/issues/63989), showed independent code paths failing at once: Google Drive calls through `googleapis`, signed URLs from `@google-cloud/storage`, and `firebase-tools` login. They had one thing in common. All of them go through `gaxios`, which uses `node-fetch@2` with a keep-alive `http.Agent`, a pool that reuses TCP connections between requests. Pinning the runtime back to Node 24.16.0 made the error disappear. Node 24.17.0, part of the June 18, 2026 security release, brought it back.

## Why ERR_STREAM_PREMATURE_CLOSE appeared after a security patch

Two pieces of code, written years apart, collided:

| Layer | What it did | Why it was reasonable |
|---|---|---|
| Node.js 24.17.0 (fix for CVE-2026-48931) | attached a `'data'` listener to every idle keep-alive socket, so unexpected bytes on an idle socket destroy it | it closes "response queue poisoning", where early bytes from a server get matched to the next request |
| node-fetch@2 | counts extra `'data'` listeners on the socket to detect a truncated chunked response | a heuristic that worked for years, reported as a false-positive risk in [node-fetch#1767](https://github.com/node-fetch/node-fetch/issues/1767) in 2023 |

The new guard listener made node-fetch conclude that a complete response had been cut off, so it threw on responses that arrived byte for byte. Typically the first request on a fresh socket worked and later requests on the reused socket failed, which made the bug look intermittent in quiet services and constant in busy ones.

![Abstract isometric illustration of a node-fetch keep-alive connection where a small sensor on an idle pipe triggers a false break signal](/images/blog/node-fetch-err-stream-premature-close/mid.webp)

## The fix

Node core fixed it in [PR #64004](https://github.com/nodejs/node/pull/64004), merged on June 20, 2026. The guard stays, so the CVE stays fixed, but it now uses an internal read hook that other code cannot see or count. The repaired releases are:

- Node 24.x: **24.18.0** or later
- Node 22.x: **22.23.1** or later
- Node 26.x: **26.4.0** or later

Do not stay on 24.16.0. Downgrading hides the error but drops every fix from the June security release. If you cannot upgrade for a few days, there are two honest bridges:

```js
// 1) Temporarily disable keep-alive for the affected client (slower, still correct)
const { Agent } = require('node:http');
const agent = new Agent({ keepAlive: false });

// 2) Where you own the call site, use Node's built-in fetch (undici)
const res = await fetch(url);
```

The built-in `fetch` was never affected, because undici does not use the legacy `http.Agent` socket pool or node-fetch's listener check.

## The lesson: know which code opens your sockets

The analysis points to two habits worth adopting.

**Transitive HTTP clients are part of your attack and failure surface.** Hardly anyone chose node-fetch@2 here. It arrived through `gaxios`, inside `googleapis`, inside other tools. `npm ls node-fetch` takes seconds and tells you whether you are exposed to this class of bug.

**Stage runtime upgrades, even security ones.** Applying security patches quickly is correct. Applying them to everything at the same minute is the risk. Roll a new Node version to one service or one instance first, watch error rates for a day, then continue. The time cost is small compared with a fleet-wide outage.

| Check | Command or action |
|---|---|
| Is node-fetch@2 in the tree? | `npm ls node-fetch` or `pnpm why node-fetch` |
| Which Node runs in production? | `node --version` inside the deployed image, not on a laptop |
| Is the runtime pinned? | exact tag such as `node:24.18.0-slim`, not `node:24-slim` |
| Is there a canary step? | one service or instance gets new versions first |

## What to do tomorrow

1. Run `npm ls node-fetch` in every service and list where version 2 appears.
2. Check the Node version in your production images and move to 24.18.0, 22.23.1 or 26.4.0 or later.
3. Pin exact runtime versions in Dockerfiles so upgrades are deliberate.
4. Add a canary stage for runtime upgrades in your deployment pipeline.
5. Where you own the code, replace node-fetch@2 with the built-in `fetch`.

Dependency hygiene and safe upgrade paths are part of how we set up services in our [Node.js backend and API work](/en/pricing/backend-apis). Related reading: why a [node pg pool](/en/blog/node-postgres-connection-pool-exhaustion) can run out under load.

## FAQ

### Should I downgrade to Node 24.16.0?

Only for hours, not weeks. It removes the error but also removes the June 2026 security fixes. Upgrade forward to a repaired release instead.

### Does this affect Node's built-in fetch?

No. The built-in fetch uses undici, which does not share sockets with the legacy `http.Agent` pool and does not count listeners.

### How do I know whether I was affected?

You were exposed if node-fetch@2 is in your dependency tree, it uses a keep-alive agent, and production ran Node 24.17.0, 22.23.0 or 26.3.1.
