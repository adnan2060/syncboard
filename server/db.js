import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || join(here, '..', 'data');
mkdirSync(dataDir, { recursive: true });

const now = () => new Date().toISOString();

/**
 * Storage.
 *
 * SQLite through Node's built-in `node:sqlite` when the runtime has it
 * (Node 22.5+). No native module, no compiler, nothing to build on Windows.
 *
 * On older runtimes (Node 18 and 20) it falls back to a JSON file with the same
 * API, so `npm install && npm start` works on a plain machine either way.
 *
 * Node prints an "SQLite is experimental" warning on import. That warning is
 * about the API's stability, not about anything this app does, so it is
 * filtered out below to keep the startup log readable.
 */

// Filter only that one warning; everything else still reaches the console.
const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...rest) {
  const text = typeof warning === 'string' ? warning : warning?.message || '';
  if (text.includes('SQLite is an experimental feature')) return;
  return emitWarning.call(process, warning, ...rest);
};

async function loadSqlite() {
  try {
    const { DatabaseSync } = await import('node:sqlite');
    return DatabaseSync;
  } catch {
    return null;
  }
}

const DatabaseSync = await loadSqlite();

const SEED_COLUMNS = [
  { id: 'backlog', title: 'Backlog', position: 0 },
  { id: 'in-progress', title: 'In progress', position: 1 },
  { id: 'done', title: 'Done', position: 2 },
];

const SEED_CARDS = [
  ['backlog', 'Design the board layout', 'Three columns, drag and drop between them.', 0],
  ['backlog', 'Write the Socket.IO contract', 'One event per action, the server is the source of truth.', 1],
  ['in-progress', 'Persist every change to SQLite', 'Reconnect should rebuild the board from disk.', 0],
  ['done', 'Wire up presence', 'See who else is on the board right now.', 0],
];

function seedCards() {
  return SEED_CARDS.map(([columnId, title, description, position]) => ({
    id: randomUUID(),
    column_id: columnId,
    title,
    description,
    position,
    created_at: now(),
    updated_at: now(),
  }));
}

/* ------------------------------------------------------------------ *
 * SQLite backend (node:sqlite)
 * ------------------------------------------------------------------ */

function sqliteBackend() {
  const db = new DatabaseSync(join(dataDir, 'syncboard.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_columns (
      id       TEXT PRIMARY KEY,
      title    TEXT NOT NULL,
      position INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cards (
      id          TEXT PRIMARY KEY,
      column_id   TEXT NOT NULL,
      title       TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      position    REAL NOT NULL,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity (
      id     INTEGER PRIMARY KEY AUTOINCREMENT,
      ts     TEXT NOT NULL,
      actor  TEXT NOT NULL,
      kind   TEXT NOT NULL,
      detail TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cards_column ON cards(column_id, position);
  `);

  const countColumns = db.prepare('SELECT COUNT(*) AS c FROM board_columns');
  if (countColumns.get().c === 0) {
    const insertColumn = db.prepare('INSERT INTO board_columns (id, title, position) VALUES (?, ?, ?)');
    for (const column of SEED_COLUMNS) insertColumn.run(column.id, column.title, column.position);
    const insertCard = db.prepare(
      'INSERT INTO cards (id, column_id, title, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const card of seedCards()) {
      insertCard.run(card.id, card.column_id, card.title, card.description, card.position, card.created_at, card.updated_at);
    }
  }

  return {
    name: 'sqlite',
    listColumns: () => db.prepare('SELECT id, title FROM board_columns ORDER BY position').all().map((row) => ({ ...row })),
    listCards: () =>
      db
        .prepare('SELECT id, column_id, title, description, position, created_at, updated_at FROM cards ORDER BY position, created_at')
        .all()
        .map((row) => ({ ...row })),
    insertCard: (card) =>
      db
        .prepare(
          'INSERT INTO cards (id, column_id, title, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(card.id, card.column_id, card.title, card.description, card.position, card.created_at, card.updated_at),
    updateCard: (id, fields) => {
      const current = db.prepare('SELECT * FROM cards WHERE id = ?').get(id);
      if (!current) return null;
      const next = { ...current, ...fields };
      db.prepare('UPDATE cards SET title = ?, description = ?, column_id = ?, position = ?, updated_at = ? WHERE id = ?').run(
        next.title,
        next.description,
        next.column_id,
        next.position,
        next.updated_at,
        id
      );
      return { ...next };
    },
    deleteCard: (id) => {
      const current = db.prepare('SELECT * FROM cards WHERE id = ?').get(id);
      if (!current) return null;
      db.prepare('DELETE FROM cards WHERE id = ?').run(id);
      return { ...current };
    },
    insertActivity: (entry) => {
      const info = db.prepare('INSERT INTO activity (ts, actor, kind, detail) VALUES (?, ?, ?, ?)').run(
        entry.ts,
        entry.actor,
        entry.kind,
        entry.detail
      );
      return { id: Number(info.lastInsertRowid), ...entry };
    },
    listActivity: (limit) => db.prepare('SELECT id, ts, actor, kind, detail FROM activity ORDER BY id DESC LIMIT ?').all(limit).map((row) => ({ ...row })),
  };
}

/* ------------------------------------------------------------------ *
 * JSON backend (fallback for runtimes without node:sqlite)
 * ------------------------------------------------------------------ */

function jsonBackend() {
  const file = join(dataDir, 'syncboard.json');
  let state;
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    state = null;
  }
  if (!state || !Array.isArray(state.columns) || state.columns.length === 0) {
    state = { columns: SEED_COLUMNS, cards: seedCards(), activity: [], nextActivityId: 1 };
    persist();
  }
  if (!Array.isArray(state.activity)) state.activity = [];
  if (!state.nextActivityId) state.nextActivityId = state.activity.length + 1;

  function persist() {
    const body = JSON.stringify(state, null, 2);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, body);
    try {
      renameSync(tmp, file);
    } catch {
      // Windows can refuse to rename over a file another handle has open.
      writeFileSync(file, body);
    }
  }

  return {
    name: 'json',
    listColumns: () => state.columns.map(({ id, title }) => ({ id, title })),
    listCards: () =>
      [...state.cards]
        .sort((a, b) => a.position - b.position || String(a.created_at).localeCompare(String(b.created_at)))
        .map((card) => ({ ...card })),
    insertCard: (card) => {
      state.cards.push({ ...card });
      persist();
    },
    updateCard: (id, fields) => {
      const index = state.cards.findIndex((card) => card.id === id);
      if (index === -1) return null;
      state.cards[index] = { ...state.cards[index], ...fields };
      persist();
      return { ...state.cards[index] };
    },
    deleteCard: (id) => {
      const index = state.cards.findIndex((card) => card.id === id);
      if (index === -1) return null;
      const [removed] = state.cards.splice(index, 1);
      persist();
      return { ...removed };
    },
    insertActivity: (entry) => {
      const record = { id: state.nextActivityId++, ...entry };
      state.activity.push(record);
      if (state.activity.length > 200) state.activity = state.activity.slice(-200);
      persist();
      return record;
    },
    listActivity: (limit) => state.activity.slice(-limit).reverse().map((entry) => ({ ...entry })),
  };
}

/* ------------------------------------------------------------------ *
 * Shared queries
 * ------------------------------------------------------------------ */

const store = DatabaseSync ? sqliteBackend() : jsonBackend();

export const storage = store.name;

export function getBoard() {
  return { columns: store.listColumns(), cards: store.listCards() };
}

export function getActivity(limit = 30) {
  return store.listActivity(limit);
}

export function logActivity(actor, kind, detail) {
  return store.insertActivity({ ts: now(), actor, kind, detail });
}

export function columnTitle(id) {
  const column = store.listColumns().find((entry) => entry.id === id);
  return column ? column.title : id;
}

export function columnExists(id) {
  return store.listColumns().some((entry) => entry.id === id);
}

export function createCard(columnId, title, description = '') {
  if (!columnExists(columnId)) return null;
  const positions = store
    .listCards()
    .filter((card) => card.column_id === columnId)
    .map((card) => card.position);
  const card = {
    id: randomUUID(),
    column_id: columnId,
    title,
    description,
    position: positions.length ? Math.max(...positions) + 1 : 0,
    created_at: now(),
    updated_at: now(),
  };
  store.insertCard(card);
  return card;
}

export function updateCard(id, patch) {
  const card = store.listCards().find((entry) => entry.id === id);
  if (!card) return null;
  const title = typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : card.title;
  const description = typeof patch.description === 'string' ? patch.description : card.description;
  return store.updateCard(id, { title, description, updated_at: now() });
}

export function deleteCard(id) {
  return store.deleteCard(id);
}

export function moveCard(id, columnId, index) {
  const card = store.listCards().find((entry) => entry.id === id);
  if (!card || !columnExists(columnId)) return null;

  const others = store
    .listCards()
    .filter((entry) => entry.column_id === columnId && entry.id !== id)
    .sort((a, b) => a.position - b.position);

  const at = Math.max(0, Math.min(Number.isInteger(index) ? index : others.length, others.length));
  const prev = at > 0 ? others[at - 1].position : null;
  const next = at < others.length ? others[at].position : null;

  let position;
  if (prev === null && next === null) position = 1;
  else if (prev === null) position = next - 1;
  else if (next === null) position = prev + 1;
  else position = (prev + next) / 2;

  return store.updateCard(id, { column_id: columnId, position, updated_at: now() });
}
