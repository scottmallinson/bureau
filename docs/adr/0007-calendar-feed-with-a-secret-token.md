# 0007. Calendar feed with a secret token

- Status: Proposed
- Date: 2026-11-30

## Context

People want the publishing schedule in the calendar they already use, so a
post due on Tuesday shows up next to their meetings. Calendar apps subscribe to
an iCalendar (`.ics`) URL and fetch it on their own schedule, with no cookies
and no way to sign in.

Bureau's API needs a session on every route except health and sign-in
([ADR 0003](0003-single-owner-sign-in.md)), so a calendar app cannot reach it
as things stand. The feed therefore needs its own credential, and that
credential has to travel in a URL.

## Decision

We will serve the feed at `GET /api/calendar.ics`, and it answers only when the
request carries `token` equal to `BUREAU_CALENDAR_TOKEN`.

- The token is an environment variable, at least 32 characters. It is not
  stored in Bureau's state and not derived from `BETTER_AUTH_SECRET`, so it can
  be revoked on its own and changing it never signs anyone out.
- With no token set, the route answers 404, so the feed is off by default.
- The comparison hashes both values and uses a constant-time check.
- The route sits ahead of the session guard, so the token is its only check.
  The rest of the API keeps its sign-in requirement.
- Each post's event UID is its Bureau id, so the same post stays the same
  event when it moves, and removed posts drop out of the feed.
- The feed is generated per request with `Cache-Control: no-cache`. Bureau
  does not persist event history or sequence numbers.
- The feed is read-only. It never changes a publishing time.

No dependency is added: the serializer is a small pure function in
`src/core/calendar.ts`, shared like the rest of the domain logic.

## Consequences

- The token sits in the URL, so it can appear in server and proxy logs and in
  the calendar app's own settings. Anyone holding it can read post titles and
  excerpts. Bureau states this in the README. Revoking means changing the
  variable and subscribing again.
- Calendar apps choose how often to refetch, so edits reach the calendar
  with a delay that Bureau does not control. Google Calendar in particular
  refetches only every few hours.
- A separate token is one more secret to manage, but it keeps the feed's
  exposure apart from the sign-in secret.
- If Bureau later needs per-user feeds, or a token revocable from the UI, that
  is a new ADR that supersedes this one.
