import { useCallback, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import Scoreboard from '../components/Scoreboard.jsx';
import BallFeed from '../components/BallFeed.jsx';
import Predictions from '../components/Predictions.jsx';
import Leaderboard from '../components/Leaderboard.jsx';
import Chat from '../components/Chat.jsx';
import AskMatch from '../components/AskMatch.jsx';

const TABS = [['live', 'Live'], ['predict', 'Predict'], ['chat', 'Chat'], ['ask', 'Ask AI']];

export default function MatchPage({ matchId = 'demo' }) {
  const { token } = useAuth();
  const [tab, setTab] = useState('live');
  const [incoming, setIncoming] = useState(null);
  const onChat = useCallback((m) => setIncoming(m), []);
  const { balls, scoreboard, status, error, overScored } = useLiveMatch(matchId, { token, onChat });
  const lastSeq = balls.at(-1)?.seq ?? 0;

  if (error) return <main className="mx-auto max-w-5xl p-4"><p role="alert" className="card text-red-400">Could not load the match: {error}</p></main>;

  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-4">
      <Scoreboard sb={scoreboard} status={status} />
      <div role="tablist" aria-label="Match sections" className="flex gap-1 rounded-xl bg-white/5 p-1 lg:hidden">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)}
            className={`flex-1 rounded-lg px-2 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ai ${tab === id ? 'bg-ai text-white' : 'text-slate-300'}`}>{label}</button>))}
      </div>
      {/* Mobile: one panel at a time. Desktop (lg): two columns with everything visible. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div role="tabpanel" id="panel-live" aria-labelledby="tab-live" className={tab === 'live' ? '' : 'hidden lg:block'}><BallFeed balls={balls} /></div>
        <div className="space-y-4">
          <div role="tabpanel" id="panel-predict" aria-labelledby="tab-predict" className={`space-y-4 ${tab === 'predict' ? '' : 'hidden lg:block'}`}>
            <Predictions matchId={matchId} refreshKey={overScored} ballSeq={lastSeq} />
            <Leaderboard matchId={matchId} refreshKey={overScored} />
          </div>
          <div role="tabpanel" id="panel-chat" aria-labelledby="tab-chat" className={tab === 'chat' ? '' : 'hidden lg:block'}><Chat matchId={matchId} incoming={incoming} /></div>
          <div role="tabpanel" id="panel-ask" aria-labelledby="tab-ask" className={tab === 'ask' ? '' : 'hidden lg:block'}><AskMatch matchId={matchId} /></div>
        </div>
      </div>
    </main>
  );
}
