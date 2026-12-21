import { loadLiveState } from './liveState.js';
import { TEAM_PLAYERS, battingSide, bowlingSide, oversString, runRate, summarizeInnings } from '../utils/cricket.js';

export const abbr = (name) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase();

export function buildScoreboard(ls) {
  const { match, innings, state, target, balls } = ls;
  const sum = summarizeInnings(balls);
  const bat = battingSide(innings);
  const players = TEAM_PLAYERS[bat];
  const batter = (i) => {
    const name = players[i % players.length];
    const s = sum.batsmen[name];
    return { name, runs: s?.runs ?? 0, balls: s?.balls ?? 0 };
  };
  const team = (k) => { const n = k === 'a' ? match.team_a : match.team_b; return { name: n, abbr: abbr(n) }; };
  const remainingBalls = ls.rules.maxOvers * 6 - state.legalBalls;
  return {
    matchId: match.id, title: match.title, status: match.status,
    teamA: team('a'), teamB: team('b'),
    innings, inningsInMatch: ((innings - 1) % 2) + 1, matchNumber: Math.ceil(innings / 2),
    battingTeam: team(bat), bowlingTeam: team(bowlingSide(innings)),
    runs: state.runs, wickets: state.wickets, legalBalls: state.legalBalls,
    overs: oversString(state.legalBalls), maxOvers: ls.rules.maxOvers,
    runRate: runRate(state.runs, state.legalBalls),
    target,
    requiredRunRate: target && remainingBalls > 0 ? Math.round(((target - state.runs) / (remainingBalls / 6)) * 100) / 100 : null,
    inningsComplete: state.complete,
    striker: batter(state.striker), nonStriker: batter(state.nonStriker),
    bowler: ls.lastBall ? ls.lastBall.bowler : null,
    recent: balls.slice(-6).map((b) => ({ seq: b.seq, over: b.over, ball: b.ball, runs: b.runs, extras: b.extras, extra_type: b.extra_type, wicket: b.wicket, legal: b.legal })),
    lastSeq: ls.lastSeq,
  };
}

export async function getScoreboard(matchId) {
  const ls = await loadLiveState(matchId);
  return ls ? buildScoreboard(ls) : null;
}
