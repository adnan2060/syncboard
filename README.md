# SyncBoard

A kanban board that two people can use at the same time. Move a card in one window and it moves in the other one instantly, with no refresh, because every change travels over a WebSocket and lands in SQLite before it is broadcast.

![SyncBoard board](docs/screenshots/board.png)

## What it does

- **Live board.** Cards are created, edited, moved between columns and deleted in real time. Every connected client sees the change immediately.
- **Presence.** The avatars in the header are the people currently on the board, and they disappear when someone closes the tab.
- **Live activity feed.** Who added, edited, moved or deleted what, as it happens.
- **"Meera is editing..."** When someone opens a card, everyone else sees who is looking at it.
- **Persisted.** The board is rebuilt from SQLite on every connection, so a reload or a dropped connection loses nothing.
- **Reconnects.** Socket.IO reconnects on its own and the client re-joins and re-syncs the whole board.

Two windows, one board. Meera sees Aarav's cards the moment he adds them:

![Two clients](docs/screenshots/live-update.png)

Aarav's window while Meera has a card open:

![Live editing indicator](docs/screenshots/live-editing.png)

![Card editor](docs/screenshots/card-editor.png)

## Run it

Needs Node 18 or newer, and nothing else. There is no native module to compile, so `npm install` works on a plain Windows or macOS machine with no build tools.

```bash
npm install
npm run build      # builds the React client into dist/
npm start          # http://localhost:3000
```

Open `http://localhost:3000` in two browser windows and give each one a different name in the "You" box in the header.

For development with hot reload, run the API and the Vite dev server together:

```bash
npm run dev        # server on :3000, client on :5173
```

Other scripts:

```bash
npm run smoke      # two socket clients prove events reach the other client
npm run shots      # regenerates the screenshots above with a headless browser
```

`npm run smoke` and `npm run shots` expect the server to be running already.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Server | Node + Express | Small HTTP surface: the JSON API, the health check, and the built client. |
| Real time | Socket.IO | Rooms, automatic reconnect and delivery acks without hand-rolling a protocol. |
| Storage | SQLite via Node's built-in `node:sqlite` | One file, synchronous, no separate database to run, and no native module to build. Node 18 and 20 do not have `node:sqlite`, so there it falls back to a JSON file with the same API. `GET /api/health` reports which one is in use. |
| Client | React 19 + Vite | Plain hooks and one `useBoard()` hook that owns the socket. |

## How the real-time part works

The client never writes to the board directly. It emits an intent, the server writes it to SQLite, and the server broadcasts the result to the room. That way the database and every screen agree, and the ack tells the caller whether the write happened.

| Client emits | Server does | Everyone receives |
| --- | --- | --- |
| `board:join` | registers presence, reads the board | ack with `columns`, `cards`, `activity`, `presence` |
| `card:create` | inserts the row | `card:created` |
| `card:update` | updates title and description | `card:updated` |
| `card:move` | recomputes the position between its neighbours | `card:moved` |
| `card:delete` | deletes the row | `card:deleted` |
| `card:focus` / `card:blur` | tracks who has which card open | `card:focus` / `card:blur` |
| `presence:rename` | updates the display name | `presence:update` |

Two details worth knowing:

- **Ordering uses fractional positions.** A card's `position` is a float. Dropping a card between two others stores the midpoint of its neighbours, so a move is one `UPDATE`, never a renumbering of the column.
- **Moves are optimistic.** The card jumps to its new place in the local list first, then the server's authoritative position replaces it a few milliseconds later. If the server rejects the move, the next state broadcast corrects the UI.

## Project layout

```
server/
  index.js       Express app, Socket.IO handlers, presence tracking
  db.js          SQLite schema, seed data, and the queries behind every event
src/
  App.jsx        layout: header, columns, activity feed, card editor
  useBoard.js    the only place that talks to the socket
  components/    Column, Card, PresenceBar, ActivityFeed, CardEditor
scripts/
  socket-smoke.mjs   two-client check for the real-time path
  screenshots.mjs    headless screenshots used in this README
```

The data file is created on first run at `data/syncboard.db` (SQLite) or `data/syncboard.json` (the fallback) and is not committed. Delete the `data` folder to reset the board to the seeded cards.

## Deploying it

It is a normal Node server that also serves the built client, so any host that runs a long-lived process and allows WebSockets will do.

On Render's free plan (no card needed): create a Web Service from this repo, set the build command to `npm install && npm run build`, the start command to `npm start`, and leave the environment empty. `PORT` is read from the environment. Two free-plan quirks worth knowing: the service sleeps after 15 minutes without traffic and takes about a minute to wake, and its disk is ephemeral, so the board reseeds after a restart.

## Known limits

- No authentication: anyone who can reach the server joins as a guest. The name box is a display name, not an identity.
- On a host with an ephemeral disk the board resets on restart. A real deployment would point `node:sqlite` at a mounted volume or a hosted database.
- One board. Multiple boards would need a `board_id` on the columns and a Socket.IO room per board.
- The activity feed keeps the last 30 entries in the UI; the table itself grows.

## License

MIT
