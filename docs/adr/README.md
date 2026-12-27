# Architecture Decision Records

We record significant decisions as short ADRs, numbered sequentially
(`0001-title.md`). Never edit an accepted ADR's decision; supersede it with a
new one. Copy [`0000-template.md`](0000-template.md) to start.

| ADR                                               | Title                                                                             | Status             |
| ------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-record-architecture-decisions.md)     | Record architecture decisions                                                     | Accepted           |
| [0002](0002-stack-and-architecture.md)            | Stack and architecture for Bureau                                                 | Proposed           |
| [0003](0003-single-owner-sign-in.md)              | Single-owner sign-in through OAuth                                                | Superseded by 0008 |
| [0004](0004-vercel-and-redis-storage.md)          | Deploy to Vercel with Redis storage                                               | Superseded by 0008 |
| [0005](0005-desktop-app.md)                       | Desktop app with Electron, updates from GitHub Releases, integrations in Settings | Proposed           |
| [0006](0006-open-dispatch-from-the-schedule.md)   | Open Dispatch from the schedule with a dispatch link                              | Proposed           |
| [0007](0007-calendar-feed-with-a-secret-token.md) | Calendar feed with a secret token, served by the desktop app                      | Proposed           |
| [0008](0008-desktop-only.md)                      | Bureau is desktop-only                                                            | Proposed           |
