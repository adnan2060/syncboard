import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || join(here, '..', 'data');
mkdirSync(dataDir, { recursive: true });

const db = new Database(join(dataDir, 'syncboard.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS board_columns (
    id       TEXT PRIMARY KEY,
    title    TEXT NOT NULL,
    position INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cards (
    id          TEXT PRIMARY KEY,
    column_id   TEXT NOT NULL REFERENCES board_columns(id) ON DELETE CASCADE,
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

const now = () => new Date().toISOString();

const seed = db.transaction(() => {
  const count = db.prepare('SELECT COUNT(*) AS c FROM board_columns').get().c;
  if (count > 0) return;

  const columns = [
    { id: 'backlog', title: 'Backlog', position: 0 },
    { id: 'in-progress', title: 'In progress', position: 1 },
    { id: 'done', title: 'Done', position: 2 },
  ];
  const insertColumn = db.prepare('INSERT INTO board_columns (id, title, position) VALUES (?, ?, ?)');
  for (const column of columns) insertColumn.run(column.id, column.title, column.position);

  const starter = [
    ['backlog', 'Design the board layout', 'Three columns, drag and drop between them.', 0],
    ['backlog', 'Write the Socket.IO contract', 'One event per action, the server is the source of truth.', 1],
    ['in-progress', 'Persist every change to SQLite', 'Reconnect should rebuild the board from disk.', 0],
    ['done', 'Wire up presence', 'See who else is on the board right now.', 0],
  ];
  const insertCard = db.prepare(
    'INSERT INTO cards (id, column_id, title, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const [columnId, title, description, position] of starter) {
    insertCard.run(randomUUID(), columnId, title, description, position, now(), now());
  }
});

seed();

export function getBoard() {
  const columns = db.prepare('SELECT id, title FROM board_columns ORDER BY position').all();
  const cards = db
    .prepare('SELECT id, column_id, title, description, position, created_at, updated_at FROM cards ORDER BY position, created_at')
    .all();
  return { columns, cards };
}

export function getActivity(limit = 30) {
  return db.prepare('SELECT id, ts, actor, kind, detail FROM activity ORDER BY id DESC LIMIT ?').all(limit);
}

export function logActivity(actor, kind, detail) {
  const entry = { ts: now(), actor, kind, detail };
  const info = db.prepare('INSERT INTO activity (ts, actor, kind, detail) VALUES (?, ?, ?, ?)').run(entry.ts, actor, kind, detail);
  return { id: Number(info.lastInsertRowid), ...entry };
}

export function columnTitle(id) {
  const row = db.prepare('SELECT title FROM board_columns WHERE id = ?').get(id);
  return row ? row.title : id;
}

export function columnExists(id) {
  return Boolean(db.prepare('SELECT 1 FROM board_columns WHERE id = ?').get(id));
}

export function createCard(columnId, title, description = '') {
  if (!columnExists(columnId)) return null;
  const max = db.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM cards WHERE column_id = ?').get(columnId).p;
  const card = {
    id: randomUUID(),
    column_id: columnId,
    title,
    description,
    position: max + 1,
    created_at: now(),
    updated_at: now(),
  };
  db.prepare(
    'INSERT INTO cards (id, column_id, title, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(card.id, card.column_id, card.title, card.description, card.position, card.created_at, card.updated_at);
  return card;
}

export function updateCard(id, patch) {
  const card = db.prepare('SELECT * FROM cards WHERE id = ?').get(id);
  if (!card) return null;
  const title = typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : card.title;
  const description = typeof patch.description === 'string' ? patch.description : card.description;
  const updated_at = now();
  db.prepare('UPDATE cards SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(title, description, updated_at, id);
  return { ...card, title, description, updated_at };
}

export function deleteCard(id) {
  const card = db.prepare('SELECT * FROM cards WHERE id = ?').get(id);
  if (!card) return null;
  db.prepare('DELETE FROM cards WHERE id = ?').run(id);
  return card;
}

export function moveCard(id, columnId, index) {
  const card = db.prepare('SELECT * FROM cards WHERE id = ?').get(id);
  if (!card || !columnExists(columnId)) return null;

  const others = db
    .prepare('SELECT id, position FROM cards WHERE column_id = ? AND id <> ? ORDER BY position, created_at')
    .all(columnId, id);
  const at = Math.max(0, Math.min(Number.isInteger(index) ? index : others.length, others.length));
  const prev = at > 0 ? others[at - 1].position : null;
  const next = at < others.length ? others[at].position : null;

  let position;
  if (prev === null && next === null) position = 1;
  else if (prev === null) position = next - 1;
  else if (next === null) position = prev + 1;
  else position = (prev + next) / 2;

  const updated_at = now();
  db.prepare('UPDATE cards SET column_id = ?, position = ?, updated_at = ? WHERE id = ?').run(columnId, position, updated_at, id);
  return { ...card, column_id: columnId, position, updated_at };
}
