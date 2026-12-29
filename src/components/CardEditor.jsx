import { useEffect, useState } from 'react';

export default function CardEditor({ card, editor, onClose, onSave, onDelete, onFocus }) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);

  useEffect(() => {
    onFocus();
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFocus, onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ title, description });
        }}
      >
        <h2>Edit card</h2>
        <label>
          Title
          <input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
        </label>
        <label>
          Description
          <textarea
            rows={4}
            value={description}
            placeholder="What is this card about?"
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        {editor && <p className="editing-note">{editor.name} is looking at this card right now.</p>}
        <div className="modal-actions">
          <button type="button" className="danger" onClick={onDelete}>
            Delete
          </button>
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit">Save</button>
        </div>
      </form>
    </div>
  );
}
