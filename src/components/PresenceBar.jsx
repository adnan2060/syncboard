export default function PresenceBar({ presence }) {
  if (!presence.length) return null;
  return (
    <div className="presence" title={`${presence.length} on the board`}>
      {presence.slice(0, 5).map((person) => (
        <span
          key={person.id}
          className="avatar"
          style={{ background: person.color }}
          title={person.name}
        >
          {person.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
      <span className="presence-count">
        {presence.length} online
      </span>
    </div>
  );
}
