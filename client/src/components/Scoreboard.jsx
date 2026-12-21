import { memo } from 'react';
import ConnectionBadge from './ConnectionBadge.jsx';

const Dot = ({ b }) => {
  const label = b.wicket ? 'W' : b.extra_type === 'wide' ? 'Wd' : b.extra_type === 'no_ball' ? 'Nb' : b.runs + b.extras;
  const cls = b.wicket ? 'bg-red-500' : b.runs >= 4 ? 'bg-live text-navy-900' : b.extra_type ? 'bg-amber-500 text-navy-900' : 'bg-white/10';
  return <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${cls}`}>{label}</span>;
};

function Scoreboard({ sb, status }) {
  if (!sb) return <div className="card animate-pulse h-48" aria-busy="true" aria-label="Loading scoreboard" />;
  const chase = sb.target != null;
  return (
    <section className="card" aria-labelledby="sb-title">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 id="sb-title" className="text-sm font-semibold text-slate-300">{sb.title}</h1>
          <p className="text-xs text-slate-400">Match {sb.matchNumber} · Innings {sb.inningsInMatch} · {sb.status}</p>
        </div>
        <ConnectionBadge status={status} />
      </div>
      <div className="mt-4 flex items-end justify-between">
        <div>
          <p className="text-sm text-slate-300"><span className="mr-2 rounded bg-white/10 px-2 py-0.5 text-xs font-bold">{sb.battingTeam.abbr}</span>{sb.battingTeam.name} batting</p>
          <p className="mt-1 text-5xl font-extrabold tabular-nums">{sb.runs}<span className="text-slate-400">/{sb.wickets}</span></p>
        </div>
        <div className="text-right text-sm text-slate-300">
          <p><span className="text-2xl font-bold text-white tabular-nums">{sb.overs}</span> / {sb.maxOvers} ov</p>
          <p>RR <b className="text-white">{sb.runRate ?? '–'}</b></p>
          {chase && <p>Target <b className="text-white">{sb.target}</b>{sb.requiredRunRate != null && <> · RRR <b className="text-white">{sb.requiredRunRate}</b></>}</p>}
        </div>
      </div>
      {sb.inningsComplete && <p className="mt-2 text-sm text-amber-300">Innings complete: next innings starting…</p>}
      <dl className="mt-4 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-lg bg-white/5 p-2"><dt className="text-xs text-slate-400">Striker *</dt><dd>{sb.striker.name} <b>{sb.striker.runs}</b> ({sb.striker.balls})</dd></div>
        <div className="rounded-lg bg-white/5 p-2"><dt className="text-xs text-slate-400">Non-striker</dt><dd>{sb.nonStriker.name} <b>{sb.nonStriker.runs}</b> ({sb.nonStriker.balls})</dd></div>
        <div className="rounded-lg bg-white/5 p-2"><dt className="text-xs text-slate-400">Bowling · {sb.bowlingTeam.abbr}</dt><dd>{sb.bowler ?? '–'}</dd></div>
      </dl>
      <div className="mt-4 flex items-center gap-2" aria-label="Recent deliveries">
        <span className="text-xs text-slate-400">Recent</span>
        {sb.recent.length ? sb.recent.map((b) => <Dot key={b.seq} b={b} />) : <span className="text-xs text-slate-500">No deliveries yet</span>}
      </div>
      {/* Screen-reader friendly status updates (polite so it doesn't interrupt) */}
      <p className="sr-only-live" role="status" aria-live="polite">{`${sb.battingTeam.name} ${sb.runs} for ${sb.wickets} after ${sb.overs} overs`}</p>
    </section>
  );
}
export default memo(Scoreboard);
