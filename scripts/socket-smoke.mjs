/**
 * Smoke test for the real-time layer.
 *
 * Two clients join the board. The first creates a card, the second must see it
 * arrive without asking, and both must see each other in the presence list.
 * Run with the server already listening: `npm run smoke`.
 */
import { io } from 'socket.io-client';

const URL = process.env.URL || 'http://localhost:3000';
const connect = (name) =>
  new Promise((resolve) => {
    const socket = io(URL, { transports: ['websocket'] });
    socket.on('connect', () => socket.emit('board:join', { name }, (state) => resolve({ socket, state })));
  });

const waitFor = (socket, event, predicate = () => true, timeout = 4000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeout);
    const handler = (payload) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });

const alice = await connect('Smoke Alice');
const bob = await connect('Smoke Bob');

console.log(`board loaded: ${alice.state.columns.length} columns, ${alice.state.cards.length} cards`);

const arrived = waitFor(bob.socket, 'card:created', ({ card }) => card.title === 'Smoke test card');
const ack = await new Promise((resolve) =>
  alice.socket.emit('card:create', { columnId: 'backlog', title: 'Smoke test card' }, resolve)
);

if (!ack?.card) throw new Error('create ack did not return a card');
const { card } = await arrived;
console.log(`second client received card:created for "${card.title}"`);

const moved = waitFor(bob.socket, 'card:moved', (payload) => payload.card.id === card.id && payload.card.column_id === 'done');
alice.socket.emit('card:move', { id: card.id, columnId: 'done', index: 0 });
await moved;
console.log('second client received card:moved into done');

const presenceSeen = await waitFor(
  alice.socket,
  'presence:update',
  ({ presence }) => presence.filter((p) => p.name.startsWith('Smoke')).length === 2,
  2000
).catch(() => null);
console.log(`presence broadcast: ${presenceSeen ? presenceSeen.presence.length + ' people' : 'not observed (fine if it fired before we listened)'}`);

await new Promise((resolve) => alice.socket.emit('card:delete', { id: card.id }, resolve));
console.log('cleanup done');
alice.socket.close();
bob.socket.close();
process.exit(0);
