import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import {
  createCard,
  deleteCard,
  getActivity,
  columnTitle,
  getBoard,
  logActivity,
  moveCard,
  storage,
  updateCard,
} from './db.js';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const PORT = Number(process.env.PORT || 3000);

const app = express();
app.use(express.json());

const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: true } });

// Everyone connected right now, keyed by socket id.
const presence = new Map();

const COLORS = ['#6ee7b7', '#93c5fd', '#fca5a5', '#fcd34d', '#c4b5fd', '#f9a8d4', '#7dd3fc'];

function presenceList() {
  return [...presence.values()].sort((a, b) => a.joinedAt - b.joinedAt);
}

function broadcastPresence() {
  io.to('board').emit('presence:update', { presence: presenceList() });
}

app.get('/api/board', (_req, res) => {
  res.json({ ...getBoard(), activity: getActivity(), presence: presenceList() });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, storage, uptime: process.uptime(), clients: presence.size });
});

if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

io.on('connection', (socket) => {
  socket.on('board:join', ({ name } = {}, ack) => {
    const safeName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 24) : 'Guest';
    socket.data.name = safeName;
    socket.data.color = COLORS[presence.size % COLORS.length];
    socket.join('board');

    presence.set(socket.id, { id: socket.id, name: safeName, color: socket.data.color, joinedAt: Date.now() });

    const state = { ...getBoard(), activity: getActivity(), presence: presenceList(), you: { id: socket.id, name: safeName, color: socket.data.color } };
    if (typeof ack === 'function') ack(state);
    else socket.emit('board:state', state);

    broadcastPresence();
  });

  socket.on('presence:rename', ({ name } = {}) => {
    if (typeof name !== 'string' || !name.trim()) return;
    socket.data.name = name.trim().slice(0, 24);
    const entry = presence.get(socket.id);
    if (entry) {
      entry.name = socket.data.name;
      presence.set(socket.id, entry);
      broadcastPresence();
    }
  });

  socket.on('card:create', (payload = {}, ack) => {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    if (!title) return ack?.({ error: 'A card needs a title.' });

    const card = createCard(payload.columnId, title.slice(0, 140), typeof payload.description === 'string' ? payload.description : '');
    if (!card) return ack?.({ error: 'Unknown column.' });

    const activity = logActivity(socket.data.name || 'Guest', 'created', card.title);
    io.to('board').emit('card:created', { card, actor: socket.data.name });
    io.to('board').emit('activity:new', activity);
    ack?.({ card });
  });

  socket.on('card:update', (payload = {}, ack) => {
    const card = updateCard(payload.id, payload);
    if (!card) return ack?.({ error: 'Card not found.' });

    const activity = logActivity(socket.data.name || 'Guest', 'edited', card.title);
    io.to('board').emit('card:updated', { card });
    io.to('board').emit('activity:new', activity);
    ack?.({ card });
  });

  socket.on('card:move', (payload = {}, ack) => {
    const card = moveCard(payload.id, payload.columnId, payload.index);
    if (!card) return ack?.({ error: 'Could not move that card.' });

    const activity = logActivity(socket.data.name || 'Guest', 'moved', `${card.title} → ${columnTitle(payload.columnId)}`);
    io.to('board').emit('card:moved', { card });
    io.to('board').emit('activity:new', activity);
    ack?.({ card });
  });

  socket.on('card:delete', (payload = {}, ack) => {
    const card = deleteCard(payload.id);
    if (!card) return ack?.({ error: 'Card not found.' });

    const activity = logActivity(socket.data.name || 'Guest', 'deleted', card.title);
    io.to('board').emit('card:deleted', { id: card.id });
    io.to('board').emit('activity:new', activity);
    ack?.({ ok: true });
  });

  // "Ana is editing this card" - a small but very visible real-time touch.
  socket.on('card:focus', ({ id } = {}) => {
    if (!id) return;
    socket.to('board').emit('card:focus', { id, name: socket.data.name || 'Guest', color: socket.data.color });
  });

  socket.on('card:blur', ({ id } = {}) => {
    if (!id) return;
    socket.to('board').emit('card:blur', { id, id_socket: socket.id });
  });

  socket.on('disconnect', () => {
    presence.delete(socket.id);
    broadcastPresence();
  });
});

httpServer.listen(PORT, () => {
  console.log(`SyncBoard listening on http://localhost:${PORT}`);
});
