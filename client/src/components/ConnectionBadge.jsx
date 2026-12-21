const MAP = {
  live: ['bg-live', 'Live'], connecting: ['bg-amber-400', 'Connecting…'], reconnecting: ['bg-amber-400', 'Reconnecting…'],
};
export default function ConnectionBadge({ status }) {
  const [dot, label] = MAP[status] || MAP.connecting;
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs font-semibold" role="status">
      <span className={`h-2 w-2 rounded-full ${dot} ${status === 'live' ? 'animate-pulse' : ''}`} aria-hidden="true" />
      {label}
    </span>
  );
}
