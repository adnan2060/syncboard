export default function Card({ card, editor, highlight, onOpen, onDragOver, onDrop }) {
  return (
    <article
      className={`card${highlight ? ' card-highlight' : ''}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', card.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={onOpen}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpen();
      }}
    >
      <h3>{card.title}</h3>
      {card.description && <p>{card.description}</p>}
      {editor && (
        <span className="editing" style={{ color: editor.color }}>
          {editor.name} is editing…
        </span>
      )}
    </article>
  );
}
