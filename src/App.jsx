import { useMemo, useState } from 'react';
import Column from './components/Column.jsx';
import PresenceBar from './components/PresenceBar.jsx';
import ActivityFeed from './components/ActivityFeed.jsx';
import CardEditor from './components/CardEditor.jsx';
import { useBoard } from './useBoard.js';

export default function App() {
  const board = useBoard();
  const { columns, cards, editing } = board;
  const [openCardId, setOpenCardId] = useState(null);

  const byColumn = useMemo(() => {
    const map = new Map(columns.map((column) => [column.id, []]));
    for (const card of [...cards].sort((a, b) => a.position - b.position)) {
      if (!map.has(card.column_id)) map.set(card.column_id, []);
      map.get(card.column_id).push(card);
    }
    return map;
  }, [columns, cards]);

  const openCard = openCardId ? cards.find((card) => card.id === openCardId) : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">◆</span>
          <div>
            <h1>SyncBoard</h1>
            <p className="brand-sub">Real-time kanban over WebSockets</p>
          </div>
        </div>

        <div className="topbar-right">
          <PresenceBar presence={board.presence} />
          <label className="identity">
            <span>You</span>
            <input
              value={board.name}
              onChange={(event) => board.rename(event.target.value)}
              aria-label="Your display name"
              spellCheck={false}
            />
          </label>
          <span className={`status status-${board.status}`} title={`Socket ${board.status}`}>
            {board.status === 'online' ? 'Live' : board.status === 'connecting' ? 'Connecting' : 'Offline'}
          </span>
        </div>
      </header>

      <main className="layout">
        <section className="board" aria-label="Board">
          {columns.map((column) => (
            <Column
              key={column.id}
              column={column}
              cards={byColumn.get(column.id) || []}
              editing={editing}
              onAdd={(title) => board.createCard(column.id, title)}
              onDrop={(cardId, index) => board.moveCard(cardId, column.id, index)}
              onOpen={setOpenCardId}
            />
          ))}
        </section>

        <ActivityFeed entries={board.activity} />
      </main>

      {openCard && (
        <CardEditor
          card={openCard}
          editor={editing[openCard.id]}
          onClose={() => {
            board.blurCard(openCard.id);
            setOpenCardId(null);
          }}
          onSave={async (patch) => {
            await board.updateCard(openCard.id, patch);
            board.blurCard(openCard.id);
            setOpenCardId(null);
          }}
          onDelete={async () => {
            await board.deleteCard(openCard.id);
            setOpenCardId(null);
          }}
          onFocus={() => board.focusCard(openCard.id)}
        />
      )}
    </div>
  );
}
