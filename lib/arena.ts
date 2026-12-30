/* Regras dos desafios: posições, leaderboard entre rivais, ritmo e os números por dia
   de quem está logado. O servidor só entrega o total de cada participante no período;
   o dia a dia existe apenas para a própria conta. */

import * as U from './utils';
import type { Challenge, ChallengeMetric, ChallengeParticipant, RankingEntry, Session } from './types';

export type ChallengePhase = 'futuro' | 'andamento' | 'encerrado';
export const phaseOf = (c: Pick<Challenge, 'start' | 'end'>, today = U.today()): ChallengePhase =>
  (c.end < today ? 'encerrado' : c.start > today ? 'futuro' : 'andamento');

/* posições com empate (1, 1, 3); quem está zerado fica sem posição (0) */
export function positions(rows: RankingEntry[]) {
  const list = [...rows].sort((a, b) => b.value - a.value);
  return list.map((r) => ({ ...r, pos: r.value > 0 ? list.findIndex((x) => x.value === r.value) + 1 : 0 }));
}
export type Placed = ReturnType<typeof positions>[number];

/* ---------- leaderboard ----------
   Desafios têm medidas diferentes, então o que soma são pontos por posição. */
export const POINTS = [10, 6, 3]; // 1º, 2º e 3º
export const POINTS_JOIN = 1; // pontuou, mas fora do pódio

export interface LeaderRow { participant: ChallengeParticipant; points: number; gold: number; silver: number; bronze: number; played: number; pos: number }

export function leaderboard(list: (Challenge & { ranking: RankingEntry[] | null })[], opts: { live?: boolean; today?: string } = {}): LeaderRow[] {
  const by = new Map<string, LeaderRow>();
  list.forEach((c) => {
    const phase = phaseOf(c, opts.today);
    // sozinho não há disputa; em andamento só entra na parcial
    if (!c.ranking || c.ranking.length < 2 || phase === 'futuro' || (phase === 'andamento' && !opts.live)) return;
    positions(c.ranking).forEach((r) => {
      const row = by.get(r.participant.id) || { participant: r.participant, points: 0, gold: 0, silver: 0, bronze: 0, played: 0, pos: 0 };
      row.played++;
      if (r.pos) row.points += POINTS[r.pos - 1] ?? POINTS_JOIN;
      if (r.pos === 1) row.gold++;
      if (r.pos === 2) row.silver++;
      if (r.pos === 3) row.bronze++;
      by.set(r.participant.id, row);
    });
  });
  const rows = [...by.values()].sort((a, b) => b.points - a.points || b.gold - a.gold || b.silver - a.silver || a.participant.name.localeCompare(b.participant.name));
  const same = (a: LeaderRow, b: LeaderRow) => a.points === b.points && a.gold === b.gold && a.silver === b.silver;
  rows.forEach((r) => { r.pos = rows.findIndex((x) => same(x, r)) + 1; });
  return rows;
}

/* ---------- ritmo ---------- */
export interface Pace {
  days: number; // duração do desafio
  gone: number; // dias que já passaram, contando hoje
  left: number; // dias que restam, contando hoje
  perDay: number; // média por dia até aqui
  projected: number; // onde termina nesse ritmo
  needPerDay: number; // por dia, para bater a meta
}
/* só para medidas que somam (acertos são uma média) */
export function pace(c: Pick<Challenge, 'start' | 'end' | 'goal'>, value: number, today = U.today()): Pace {
  const days = U.diffDays(c.start, c.end) + 1;
  const gone = U.clamp(U.diffDays(c.start, today) + 1, 0, days);
  const left = U.clamp(U.diffDays(today, c.end) + 1, 0, days);
  const perDay = gone ? value / gone : 0;
  const missing = Math.max(0, (c.goal || 0) - value);
  return { days, gone, left, perDay, projected: Math.round(value + perDay * Math.max(0, days - gone)), needPerDay: left ? missing / left : 0 };
}

/* ---------- dia a dia da própria conta ---------- */
export interface DayStat { date: string; minutes: number; right: number; wrong: number; questions: number; accuracy: number | null; sessions: number; future: boolean }
export function daily(sessions: Session[], from: string, to: string, today = U.today()): DayStat[] {
  const by = U.groupBy(sessions, (s) => s.date);
  return U.range(from, to).map((date) => {
    const l = by[date] || [];
    const right = U.sum(l, (s) => s.right), wrong = U.sum(l, (s) => s.wrong), questions = right + wrong;
    return { date, minutes: U.sum(l, (s) => s.minutes), right, wrong, questions, accuracy: questions ? (right / questions) * 100 : null, sessions: l.length, future: date > today };
  });
}
/* períodos longos viram semanas, para as barras não sumirem */
export function byWeek(days: DayStat[]): DayStat[] {
  return Object.entries(U.groupBy(days, (d) => U.weekStart(d.date))).map(([, l]) => {
    const right = U.sum(l, (d) => d.right), wrong = U.sum(l, (d) => d.wrong), questions = right + wrong;
    return {
      date: l[0].date, minutes: U.sum(l, (d) => d.minutes), right, wrong, questions, accuracy: questions ? (right / questions) * 100 : null,
      sessions: U.sum(l, (d) => d.sessions), future: l.every((d) => d.future),
    };
  });
}

/* número da medida num dia, como o servidor conta (um dia vale com qualquer registro, mesmo sem tempo) */
export function dayValue(d: DayStat, m: ChallengeMetric) {
  if (m === 'minutes') return d.minutes;
  if (m === 'questions') return d.questions;
  if (m === 'accuracy') return d.accuracy ?? 0;
  if (m === 'days') return d.sessions ? 1 : 0;
  return d.sessions;
}

export const PERIODS_OF_DAY = [
  { id: 'manha', icon: '🌅', label: 'Manhã', from: 5, to: 12 },
  { id: 'tarde', icon: '☀️', label: 'Tarde', from: 12, to: 18 },
  { id: 'noite', icon: '🌙', label: 'Noite', from: 18, to: 24 },
  { id: 'madrugada', icon: '🦉', label: 'Madrugada', from: 0, to: 5 },
];
/* quantas sessões em cada parte do dia; sem hora de início ficam fora */
export const byPeriod = (sessions: Session[]) => PERIODS_OF_DAY.map((p) => ({
  ...p,
  count: sessions.filter((s) => { const h = s.startTime ? Number(s.startTime.slice(0, 2)) : -1; return h >= p.from && h < p.to; }).length,
}));
