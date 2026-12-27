# 0008. Bureau is desktop-only

- Status: Proposed
- Date: 2026-12-27

## Context

Bureau was first built to run as a hosted web app. [ADR 0003](0003-single-owner-sign-in.md)
added sign-in for that, and [ADR 0004](0004-vercel-and-redis-storage.md) added a
Vercel entry point and Redis storage. [ADR 0005](0005-desktop-app.md) then made the
Electron app the main way to use Bureau: it runs the same server in-process, on a
loopback port, with no login.

Keeping a hosted version means carrying two storage backends, a sign-in stack, a
serverless entry point and a second place where API keys are saved without the
operating system's keychain. The owner uses the desktop app and does not want to
run a hosted deployment.

## Decision

We will ship Bureau as a desktop app only. We will remove the Vercel entry point,
the Redis store, sign-in through Better Auth and the sign-in screen. The server
listens on loopback only, with no login, and runs inside the desktop app, the
developer commands (`npm run dev`, `npm start`) and the MCP server.

Settings keep API keys in the operating system's keychain when the desktop app
runs them. The developer commands still store keys as they are, in the local
data folder.

## Consequences

- Nothing is reachable from outside the machine, so the sign-in allowlist, the
  session secret and the `HOST` override are gone.
- Only the file store remains. Data from a Redis deployment has to be exported
  and imported by hand before that deployment is removed.
- Anything that needs a stable address, such as a calendar subscription, has to
  go through the desktop app or another route chosen in a later ADR.
- [ADR 0003](0003-single-owner-sign-in.md) and [ADR 0004](0004-vercel-and-redis-storage.md)
  are superseded by this decision.
