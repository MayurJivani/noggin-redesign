# Integration

## The boundary

The original repo holds frontend (`src/`) and relay (`server/`) together, but the relay never imports from `src/`. That makes the split clean:

- **Relay**: `backend/` submodule, pinned to a commit of `github.com/MayurJivani/Noggin`. Not edited in this repo. All game rules, scoring, rooms, auth and persistence live there.
- **Frontend**: `src/` here. Talks to the relay only over HTTP and one WebSocket. Holds no game rules beyond display logic (who may press, what to show).

The relay serves whatever `dist/` it finds at `NOGGIN_DIST_DIR` (default `./dist`). Shipping the redesign is therefore "build `dist/` here, put it next to the relay". The Dockerfile does that.

`tests/contract.test.js` boots the pinned relay and plays a clue through real sockets: lobby, start, select, arm, buzz, judge, score. If a relay upgrade renames a field the screens read, that test fails.

## Origin and ports

`src/lib/mediaUrl.js` resolves the relay:

- Page on `:4331` (Astro dev): relay is the same host on `:4332`.
- Anything else: relay is the page's own origin (production, one port).

WebSocket URL is the relay origin with `ws(s)://`.

## Frontend stack

Astro 7 (static pages, one React island per page), React 19, Tailwind 4, Motion 12 (`motion/react`), `qrcode`. No router, no state library: each page holds one socket via `useRoom`.

## Relay stack

Node 22, `ws`, optional `postgres`. File storage under `/app/data` when `DATABASE_URL` is empty. Community boards and the question pool need Postgres and answer 503 without it.

## Sessions and auth

- Hosts: email + password (or magic link), cookie session from `/auth/*` (`signup`, `login`, `logout`, `me`, `forgot`, `reset`, `reset-request`, `reset-link`, `magic`, `magic-request`). Requests use `credentials: "include"`.
- Players: no account. The relay assigns a `playerId` on join; the phone stores `{ playerId, name, code, teamId }` in `localStorage` (`noggin.player`) and sends it back on reconnect to reclaim the same seat and score.
- Display and spectator screens join by room code only.

## HTTP

| Path | Use |
| --- | --- |
| `/net` | LAN addresses, so a localhost host can print a scannable QR |
| `/health` | Liveness |
| `/api/lobby?code=` | Teams before joining (no socket yet) |
| `/api/survey` | Public survey collection |
| `/boards`, `/boards/:id` | Board CRUD (host cookie) |
| `/rooms`, `/rooms/:code` | Host's saved rooms |
| `/results`, `/results/:id` | Finished games |
| `/clues`, `/upload`, `/files/*` | Clue bank and media |
| `/auth/*` | See above |

## WebSocket

One socket per page. Every message is JSON `{ type, ...payload }`.

First message is `join`: `{ type: "join", role, code?, name?, playerId?, teamId? }` with role `host | display | player | controller | spectator`. The relay answers `joined` (`code`, `playerId`) then `state`.

After that the relay pushes `{ type: "state", state, effects }` on every change. `state` is the full projection for that role (players never receive answers before the reveal). `effects` are one-shot events for sound and animation: `buzz-in`, `buzz-early`, `correct`, `wrong`, `nitro`, `survey-strike` and others. Reactions arrive as their own `react` messages. Errors as `{ type: "error", code, message }`.

Typed shapes: `src/lib/protocol.d.ts`.

Player verbs: `buzz`, `react`, `lifeline:request`, `final:wager`, `final:answer`, `survey:say`, `rtt`.

Host verbs (desk and controller): `board:set`, `game:start|pause|resume|reset`, `clue:select|reveal|close`, `judge`, `judge:undo`, `buzzer:arm|lock|reopen|reset|check|check-stop`, `wager:who|set`, `score:set|adjust`, `round:next`, `timer:start|stop|hold|release`, `lifeline:grant|start|end|restore`, `final:open|start|lock|reveal|judge|up`, `survey:open|show|turn|say|mark|strike|reveal|next|endturn|close`, `tiebreak:open|judge|again|award`, `team:create|rename|delete|assign|autofill`, `player:kick|rename`, `settings:set`, `music:set`, `sfx:play`, `media:control`, `join:show`, `controller:invite|revoke`, `room:save|forget|delete`.

## Room lifecycle

`lobby` then `board` (with `wager` for a Nitro tile and `clue` for an open tile, back to `board`), `intermission` between rounds, then optional `final`, optional `tiebreak` for a contested survey seat, optional `survey`, then `ended`. Rooms survive relay restarts on disk and expire after `NOGGIN_ROOM_TTL_MS`. A dropped player keeps their seat for `NOGGIN_PLAYER_GRACE_MS`.

## Environment

All read by the relay. This repo adds none.

| Variable | Meaning |
| --- | --- |
| `NOGGIN_PORT` | Port, default 4332 |
| `NOGGIN_DIST_DIR` | Built site to serve, default `./dist` |
| `DATABASE_URL` | Postgres. Empty means file storage |
| `NOGGIN_DATA_DIR`, `NOGGIN_ROOM_DIR`, `NOGGIN_RESULT_DIR`, `NOGGIN_CLUE_DIR`, `NOGGIN_USER_DIR`, `NOGGIN_UPLOAD_DIR` | File storage locations |
| `NOGGIN_ALLOW_SIGNUP` | `1` to allow new host accounts |
| `PUBLIC_URL` | Origin used in mailed links |
| `BREVO_API_KEY`, `MAIL_FROM` | Password reset and magic link mail |
| `NOGGIN_MAIL_PER_HOUR` | Mail rate limit |
| `NOGGIN_TRUST_PROXY` | Trust `X-Forwarded-For` for rate limits |
| `NOGGIN_ROOM_TTL_MS`, `NOGGIN_PLAYER_GRACE_MS` | Room expiry, reconnect grace |
| `NOGGIN_MAX_UPLOAD` | Upload size cap |
| `NOGGIN_DISCOVERY` | Community board discovery switch |

## Migrating production to this frontend

No schema or protocol change is involved. Two options:

1. Point the existing deployment's image at this repo's Dockerfile (same port, same volumes, same env).
2. Or build `dist/` here and mount it into the existing container at `NOGGIN_DIST_DIR`.

Rolling back is swapping the image or the mount back. Rooms in progress keep running because state lives in the relay.

## Updating the relay

```sh
git -C backend fetch && git -C backend checkout <commit>
npm --prefix backend ci --omit=dev
npm test
```

Commit the new submodule pointer only when `contract.test.js` passes.
