import { memo } from 'react';

const result = (b) => (b.wicket ? `W (${b.wicket_type})` : b.extra_type ? `${b.runs + b.extras} ${b.extra_type.replace('_', '-')}` : String(b.runs));

const Row = memo(function Row({ b }) {
  const hot = b.wicket ? 'border-red-500/60' : b.runs >= 4 ? 'border-live/60' : 'border-white/10';
  return (
    <li className={`rounded-xl border-l-4 bg-white/5 p-3 ${hot}`}>
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>#{b.seq} · Over {b.over}.{b.ball}{!b.legal && ' · extra delivery'}</span>
        <span className="rounded bg-white/10 px-2 py-0.5 font-bold text-white">{result(b)}</span>
      </div>
      <p className="mt-1 text-sm"><span className="mr-1 rounded bg-ai/20 px-1.5 text-[10px] font-bold text-ai">AI</span>{b.commentary || <span className="text-slate-500">Commentary loading…</span>}</p>
      <p className="mt-0.5 text-xs text-slate-500">{b.bowler} to {b.batsman}</p>
    </li>
  );
});

function BallFeed({ balls }) {
  if (!balls.length) return <div className="card text-sm text-slate-400">No deliveries yet. Waiting for the first ball…</div>;
  return (
    <section aria-labelledby="feed-h">
      <h2 id="feed-h" className="mb-2 text-sm font-semibold text-slate-300">Ball-by-ball commentary</h2>
      <ol className="space-y-2">{[...balls].reverse().slice(0, 60).map((b) => <Row key={b.seq} b={b} />)}</ol>
    </section>
  );
}
export default memo(BallFeed);
