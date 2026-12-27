# 0007. Calendar feed with a secret token, served by the desktop app

- Status: Proposed
- Date: 2026-12-27

## Context

People want the publishing schedule in the calendar they already use, so a post
due on Tuesday shows up next to their meetings. Calendar apps subscribe to an
iCalendar (`.ics`) URL and fetch it on their own schedule, with no cookies and no
way to sign in.

Bureau is desktop-only ([ADR 0008](0008-desktop-only.md)). Its server listens on
loopback and has no login, so a calendar app cannot reach it unless it has the
address and the server is running. A hosted feed is not an option.

## Decision

The desktop app serves the feed at `GET /api/calendar.ics?token=<token>` from its
own in-process server. The rest of the API is unchanged.

- The token is 32 random bytes, hex encoded. The desktop app creates it on first
  launch and keeps it in its data folder (`calendar-token`, readable only by this
  user), so the subscription address stays the same across launches.
- `npm start` and `npm run dev` take the same token from `BUREAU_CALENDAR_TOKEN`,
  which must be at least 32 characters. Without it the feed answers 404.
- The desktop app prefers a fixed loopback port, 8788, so the address survives
  restarts. If another program holds that port, it takes any free port and the
  address changes; Settings always shows the current one.
- The comparison hashes both values and uses a constant-time check. A wrong or
  missing token gets 401.
- The feed sits outside the same-origin guard, which covers writes. It is
  read-only and never changes a publishing time.
- Each post's event UID is its Bureau id, so the same post stays the same event
  when it moves, and removed posts drop out of the feed.
- The feed is generated per request with `Cache-Control: no-cache`. Bureau does
  not persist event history or sequence numbers.
- Settings shows the address with a copy button. `GET /api/calendar-link` returns
  only the path, and the page adds the server's own origin.

No dependency is added: the serializer is a small pure function in
`src/core/calendar.ts`, shared like the rest of the domain logic.

## Consequences

- The feed works only on the computer running Bureau, and only while Bureau is
  open. Calendar apps on a phone cannot reach it. Google Calendar's servers
  cannot reach it either, so it is not a substitute for a hosted feed.
- The token sits in the URL, so it can appear in calendar apps' settings and in
  any log that records requests. Anyone holding it can read post titles and
  excerpts. Revoking means deleting `calendar-token` and subscribing again.
- Calendar apps choose how often to refetch, so edits reach the calendar with a
  delay that Bureau does not control.
- If Bureau needs a feed that phones can reach, the options are a file export or
  a hosted relay. Either is a new ADR that supersedes this one.
