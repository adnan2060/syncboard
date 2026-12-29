const LABELS = {
  created: 'added',
  edited: 'edited',
  moved: 'moved',
  deleted: 'deleted',
};

function timeAgo(iso) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return 'now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

export default function ActivityFeed({ entries }) {
  return (
    <aside className="activity" aria-label="Activity">
      <h2>Activity</h2>
      <ul>
        {entries.length === 0 && <li className="muted">Nothing yet. Move a card.</li>}
        {entries.map((entry) => (
          <li key={entry.id}>
            <span className="activity-kind">{LABELS[entry.kind] || entry.kind}</span>
            <span className="activity-actor">{entry.actor}</span>
            <span className="activity-detail">{entry.detail}</span>
            <time dateTime={entry.ts}>{timeAgo(entry.ts)}</time>
          </li>
        ))}
      </ul>
    </aside>
  );
}
