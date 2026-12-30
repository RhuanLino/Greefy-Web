import { describe, expect, it } from 'vitest';
import { byPeriod, byWeek, daily, dayValue, leaderboard, pace, phaseOf, positions } from './arena';
import type { Challenge, RankingEntry, Session } from './types';

const today = '2026-12-29';
const r = (id: string, value: number) => ({ participant: { id, name: id, emoji: '', color: '#000' }, value }) as RankingEntry;
const c = (start: string, end: string, ranking: RankingEntry[] | null) => ({ start, end, goal: 0, ranking }) as Challenge & { ranking: RankingEntry[] | null };
const s = (date: string, x: Partial<Session> = {}) => ({ date, minutes: 30, right: 0, wrong: 0, startTime: '', ...x }) as Session;

describe('desafios', () => {
  it('fase inclui o primeiro e o último dia', () => {
    expect(phaseOf({ start: today, end: today }, today)).toBe('andamento');
    expect(phaseOf({ start: '2026-12-30', end: '2026-12-31' }, today)).toBe('futuro');
    expect(phaseOf({ start: '2026-12-01', end: '2026-12-28' }, today)).toBe('encerrado');
  });
  it('empate divide a posição e zerado não pontua', () => {
    expect(positions([r('a', 5), r('b', 9), r('c', 9), r('d', 0)]).map((x) => [x.participant.id, x.pos])).toEqual([['b', 1], ['c', 1], ['a', 3], ['d', 0]]);
  });
});

describe('leaderboard', () => {
  const list = [
    c('2026-12-01', '2026-12-10', [r('a', 9), r('b', 5), r('c', 0)]),
    c('2026-12-20', '2026-12-31', [r('b', 9), r('a', 5)]),
    c('2026-12-01', '2026-12-02', [r('a', 50)]), // sozinho
    c('2026-12-01', '2026-12-02', null), // ranking não carregou
  ];
  it('conta só encerrados com rivais', () => {
    expect(leaderboard(list, { today }).map((x) => [x.participant.id, x.points, x.pos])).toEqual([['a', 10, 1], ['b', 6, 2], ['c', 0, 3]]);
  });
  it('a parcial inclui os que estão em andamento', () => {
    const rows = leaderboard(list, { today, live: true });
    expect(rows.map((x) => [x.participant.id, x.points, x.gold, x.pos])).toEqual([['a', 16, 1, 1], ['b', 16, 1, 1], ['c', 0, 0, 3]]);
  });
});

describe('ritmo', () => {
  it('projeta o total e o que falta por dia', () => {
    expect(pace({ start: '2026-12-26', end: '2027-01-04', goal: 1000 }, 400, today)).toEqual({ days: 10, gone: 4, left: 7, perDay: 100, projected: 1000, needPerDay: 600 / 7 });
  });
  it('antes de começar e depois de acabar', () => {
    expect(pace({ start: '2027-01-01', end: '2027-01-02', goal: 10 }, 0, today)).toMatchObject({ gone: 0, left: 2, perDay: 0, projected: 0 });
    expect(pace({ start: '2026-12-01', end: '2026-12-10', goal: 10 }, 5, today)).toMatchObject({ gone: 10, left: 0, projected: 5, needPerDay: 0 });
  });
});

describe('dia a dia', () => {
  const list = [s('2026-12-28', { right: 3, wrong: 1 }), s('2026-12-28', { minutes: 0, right: 1, startTime: '06:00' }), s('2026-12-29', { minutes: 0, startTime: '23:30' })];
  const days = daily(list, '2026-12-27', '2026-12-30', today);
  it('junta as sessões e marca o futuro', () => {
    expect(days.map((d) => d.sessions)).toEqual([0, 2, 1, 0]);
    expect(days[1]).toMatchObject({ minutes: 30, questions: 5, accuracy: 80 });
    expect(days.map((d) => d.future)).toEqual([false, false, false, true]);
  });
  it('dia conta com qualquer registro, como no servidor', () => {
    expect(days.map((d) => dayValue(d, 'days'))).toEqual([0, 1, 1, 0]);
  });
  it('agrupa por semana', () => {
    const w = byWeek(days);
    expect(w.map((x) => [x.date, x.sessions])).toEqual([['2026-12-27', 0], ['2026-12-28', 3]]);
  });
  it('separa por parte do dia', () => { expect(byPeriod(list).map((p) => p.count)).toEqual([1, 0, 1, 0]); });
});
