import { describe, expect, it } from 'vitest';
import { RANKS, currentStreak, levelInfo, levelMessage, longestStreak, minutesByDate, streakMessage, totalXp, weekDays, xpForLevel, xpParts } from './progress';
import type { ProfileData } from './types';

const s = (date: string, minutes = 60, right = 0, wrong = 0) => ({ date, minutes, right, wrong });
const data = (x: object) => ({ sessions: [], reviews: [], subjects: [], simulados: [], essays: [], ...x }) as unknown as ProfileData;

describe('XP', () => {
  it('soma cada fonte pela sua regra', () => {
    const d = data({
      sessions: [s('2026-12-01', 60, 10, 5), s('2026-12-01', 30), s('2026-12-02', 0, 1)],
      reviews: [{ done: true }, { done: false }],
      subjects: [{ topics: [{ teoria: true }, { teoria: false }] }],
      simulados: [{}], essays: [{ status: 'rascunho' }, { status: 'concluida' }],
    });
    expect(Object.fromEntries(xpParts(d).map((p) => [p.id, p.xp]))).toEqual({
      tempo: 90, questoes: 27, dias: 10, revisoes: 15, edital: 20, simulados: 50, redacoes: 60,
    });
    expect(totalXp(d)).toBe(272);
  });
  it('começa em zero', () => { expect(totalXp(data({}))).toBe(0); });
});

describe('níveis', () => {
  it('vira exatamente no XP pedido', () => {
    expect(levelInfo(0)).toMatchObject({ level: 1, into: 0, need: 120, left: 120, pct: 0 });
    expect(levelInfo(119).level).toBe(1);
    expect(levelInfo(120)).toMatchObject({ level: 2, into: 0, need: 172 });
    for (const n of [5, 10, 33, 100]) {
      expect(levelInfo(xpForLevel(n)).level).toBe(n);
      expect(levelInfo(xpForLevel(n) - 1).level).toBe(n - 1);
    }
  });
  it('cada nível pede mais que o anterior', () => {
    for (let n = 1; n < 60; n++) expect(levelInfo(xpForLevel(n + 1)).need).toBeGreaterThan(levelInfo(xpForLevel(n)).need);
  });
  it('aguenta valores inválidos', () => {
    expect(levelInfo(-5).level).toBe(1);
    expect(levelInfo(NaN).level).toBe(1);
  });
  it('troca de título nas faixas e não tem próximo na última', () => {
    expect(levelInfo(xpForLevel(4)).rank).toBe(RANKS[0]);
    expect(levelInfo(xpForLevel(5)).rank).toBe(RANKS[1]);
    expect(levelInfo(xpForLevel(120)).nextRank).toBeNull();
  });
  it('tem mensagem para todo nível, sem repetir entre os 25 primeiros', () => {
    const texts = Array.from({ length: 24 }, (_, i) => levelMessage(i + 2).text);
    expect(new Set(texts).size).toBe(24);
    expect(levelMessage(500).text).toBeTruthy();
  });
});

describe('sequência', () => {
  const by = minutesByDate([s('2026-12-25'), s('2026-12-26'), s('2026-12-27'), s('2026-12-20'), s('2026-12-21'), s('2026-12-22'), s('2026-12-23'), s('2026-12-24', 0, 5)]);
  it('conta até hoje, ou até ontem se hoje ainda não tem estudo', () => {
    expect(currentStreak(by, '2026-12-27')).toBe(3);
    expect(currentStreak(by, '2026-12-28')).toBe(3);
    expect(currentStreak(by, '2026-12-29')).toBe(0);
  });
  it('dia só com questões, sem tempo, não emenda a sequência', () => { expect(longestStreak(by)).toBe(4); });
  it('atravessa a virada do ano', () => { expect(longestStreak(minutesByDate([s('2026-12-31'), s('2027-01-01')]))).toBe(2); });
  it('sem dados', () => { expect(currentStreak({})).toBe(0); expect(longestStreak({})).toBe(0); });
  it('mensagem no singular e no plural', () => {
    expect(streakMessage(0)).toContain('começar');
    expect(streakMessage(5)).toContain('Faltam 2');
    expect(streakMessage(6)).toContain('Falta 1');
    expect(streakMessage(4, false)).toContain('até ontem');
  });
});

describe('semana', () => {
  it('vai de segunda a domingo e separa feito, perdido, hoje e futuro', () => {
    // 29/12/2026 é uma terça
    const w = weekDays({ '2026-12-28': 40 }, '2026-12-29', '2026-12-30');
    expect(w.map((d) => d.label)).toEqual(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
    expect(w.map((d) => d.state)).toEqual(['done', 'missed', 'today', 'future', 'future', 'future', 'future']);
  });
  it('domingo pertence à semana que começou na segunda anterior', () => {
    expect(weekDays({}, '2027-01-03', '2027-01-03')[0].date).toBe('2026-12-28');
  });
});
