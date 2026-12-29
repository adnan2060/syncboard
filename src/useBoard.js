import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const NAME_KEY = 'syncboard:name';
const GUESTS = ['Aarav', 'Meera', 'Kabir', 'Ishita', 'Rohan', 'Ananya', 'Vikram', 'Diya'];

function pickName() {
  const stored = window.localStorage.getItem(NAME_KEY);
  if (stored) return stored;
  const name = GUESTS[Math.floor(Math.random() * GUESTS.length)];
  window.localStorage.setItem(NAME_KEY, name);
  return name;
}

/**
 * One socket, one source of truth.
 *
 * Every mutation goes to the server, which writes it to SQLite and broadcasts
 * the result to everyone on the board. This hook keeps a local copy so the UI
 * stays instant, and lets the server's version win when it arrives.
 */
export function useBoard() {
  const [name, setName] = useState(pickName);
  const [status, setStatus] = useState('connecting');
  const [columns, setColumns] = useState([]);
  const [cards, setCards] = useState([]);
  const [activity, setActivity] = useState([]);
  const [presence, setPresence] = useState([]);
  const [editing, setEditing] = useState({});

  const socketRef = useRef(null);
  const nameRef = useRef(name);
  nameRef.current = name;

  useEffect(() => {
    const socket = io();
    socketRef.current = socket;

    const join = () => {
      socket.emit('board:join', { name: nameRef.current }, (state) => {
        if (!state) return;
        setColumns(state.columns);
        setCards(state.cards);
        setActivity(state.activity);
        setPresence(state.presence);
        setStatus('online');
      });
    };

    socket.on('connect', () => {
      setStatus('connecting');
      join();
    });
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('presence:update', ({ presence }) => setPresence(presence));
    socket.on('card:created', ({ card }) =>
      setCards((prev) => (prev.some((c) => c.id === card.id) ? prev : [...prev, card]))
    );
    socket.on('card:updated', ({ card }) => setCards((prev) => prev.map((c) => (c.id === card.id ? card : c))));
    socket.on('card:moved', ({ card }) => setCards((prev) => prev.map((c) => (c.id === card.id ? card : c))));
    socket.on('card:deleted', ({ id }) => setCards((prev) => prev.filter((c) => c.id !== id)));
    socket.on('activity:new', (entry) => setActivity((prev) => [entry, ...prev].slice(0, 40)));
    socket.on('card:focus', ({ id, name, color }) => setEditing((prev) => ({ ...prev, [id]: { name, color } })));
    socket.on('card:blur', ({ id }) =>
      setEditing((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      })
    );

    return () => socket.disconnect();
  }, []);

  const actions = useMemo(
    () => ({
      createCard(columnId, title) {
        return new Promise((resolve) => socketRef.current?.emit('card:create', { columnId, title }, resolve));
      },
      updateCard(id, patch) {
        return new Promise((resolve) => socketRef.current?.emit('card:update', { id, ...patch }, resolve));
      },
      deleteCard(id) {
        return new Promise((resolve) => socketRef.current?.emit('card:delete', { id }, resolve));
      },
      moveCard(id, columnId, index) {
        // Optimistic: the card jumps to its new place immediately, then the
        // server's authoritative position replaces ours a few milliseconds later.
        setCards((prev) => {
          const moving = prev.find((c) => c.id === id);
          if (!moving) return prev;
          const rest = prev.filter((c) => c.id !== id);
          const siblings = rest
            .filter((c) => c.column_id === columnId)
            .sort((a, b) => a.position - b.position);
          const before = siblings[index - 1];
          const after = siblings[index];
          let position;
          if (!before && !after) position = 1;
          else if (!before) position = after.position - 1;
          else if (!after) position = before.position + 1;
          else position = (before.position + after.position) / 2;
          return [...rest, { ...moving, column_id: columnId, position }];
        });
        socketRef.current?.emit('card:move', { id, columnId, index });
      },
      focusCard(id) {
        socketRef.current?.emit('card:focus', { id });
      },
      blurCard(id) {
        socketRef.current?.emit('card:blur', { id });
      },
      rename(value) {
        const next = value.slice(0, 24);
        setName(next);
        window.localStorage.setItem(NAME_KEY, next);
        socketRef.current?.emit('presence:rename', { name: next });
      },
    }),
    []
  );

  return { name, status, columns, cards, activity, presence, editing, ...actions };
}
