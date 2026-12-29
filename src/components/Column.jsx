import { useState } from 'react';
import Card from './Card.jsx';

export default function Column({ column, cards, editing, onAdd, onDrop, onOpen }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [dropIndex, setDropIndex] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setDraft('');
    setAdding(false);
    await onAdd(title);
  };

  const drop = (event, index) => {
    event.preventDefault();
    const cardId = event.dataTransfer.getData('text/plain');
    setDropIndex(null);
    if (cardId) onDrop(cardId, index);
  };

  return (
    <section
      className={`column${dropIndex !== null ? ' column-active' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        if (dropIndex === null) setDropIndex(cards.length);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDropIndex(null);
      }}
      onDrop={(event) => drop(event, cards.length)}
    >
      <header className="column-head">
        <h2>{column.title}</h2>
        <span className="count">{cards.length}</span>
      </header>

      <div className="column-body">
        {cards.map((card, index) => (
          <Card
            key={card.id}
            card={card}
            editor={editing[card.id]}
            highlight={dropIndex === index}
            onOpen={() => onOpen(card.id)}
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const box = event.currentTarget.getBoundingClientRect();
              const after = event.clientY > box.top + box.height / 2;
              setDropIndex(index + (after ? 1 : 0));
            }}
            onDrop={(event) => {
              event.stopPropagation();
              drop(event, dropIndex === null ? index : dropIndex);
            }}
          />
        ))}

        {cards.length === 0 && <p className="empty">Drop a card here</p>}
      </div>

      {adding ? (
        <form className="add-form" onSubmit={submit}>
          <input
            autoFocus
            value={draft}
            placeholder="Card title, then Enter"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              if (!draft.trim()) setAdding(false);
            }}
          />
          <button type="submit">Add</button>
        </form>
      ) : (
        <button className="add-button" onClick={() => setAdding(true)}>
          + Add a card
        </button>
      )}
    </section>
  );
}
