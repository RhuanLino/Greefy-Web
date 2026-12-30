import { describe, expect, it } from 'vitest';
import { FAMILIES, achievementStats, achievements, closest, earned, medalCount } from './achievements';
import { emptyData } from './store';
import type { ProfileData, Session } from './types';

const s = (date: string, x: Partial<Session> = {}) => ({ date, minutes: 60, right: 0, wrong: 0, startTime: '', type: 'teoria', subjectId: 'a', ...x }) as Session;
const stats = (sessions: Session[], x: Partial<ProfileData> = {}) => achievementStats({ ...emptyData(), sessions, ...x });
const find = (st: ReturnType<typeof stats>, id: string) => achievements(st).find((a) => a.id === id)!;

describe('conquistas', () => {
  it('conta nova não tem nenhuma', () => {
    const list = achievements(stats([]));
    expect(earned(list)).toEqual([]);
    expect(list.every((a) => a.medal === null && a.next)).toBe(true);
  });
  it('ids únicos e metas crescentes', () => {
    const ids = achievements(stats([])).flatMap((a) => a.tiers.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
    FAMILIES.forEach((f) => { expect(f.tiers).toHaveLength(4); f.tiers.forEach(([g], i) => { if (i) expect(g).toBeGreaterThan(f.tiers[i - 1][0]); }); });
  });
  it('sobe de medalha e mostra o caminho até a próxima', () => {
    const a = find(stats([s('2026-12-01', { minutes: 600 }), s('2026-12-03', { minutes: 900 })]), 'horas'); // 25 h
    expect(a).toMatchObject({ medal: 'bronze', pct: 50, progress: '25 de 50 horas' });
    expect(a.next?.medal).toBe('prata');
  });
  it('fica completa no diamante', () => {
    expect(find(stats([s('2026-12-01', { minutes: 500 * 60 })]), 'horas')).toMatchObject({ medal: 'diamante', next: null, pct: 100, progress: '' });
  });
  it('nunca mostra 100% antes de ganhar', () => {
    expect(find(stats([s('2026-12-01', { minutes: 599 })]), 'horas').pct).toBe(99);
  });
  it('madrugador e coruja saem da hora de início, um por dia', () => {
    const st = stats([s('2026-12-01', { startTime: '05:30' }), s('2026-12-01', { startTime: '06:30' }), s('2026-12-02', { startTime: '23:10' }), s('2026-12-03', { startTime: '01:00' }), s('2026-12-04', { startTime: '07:00' }), s('2026-12-05')]);
    expect([st.early, st.late]).toEqual([1, 2]);
  });
  it('mira pede 20 questões no dia e 80% de acertos', () => {
    expect(stats([s('2026-12-01', { right: 8, wrong: 2 }), s('2026-12-01', { right: 8, wrong: 2 }), s('2026-12-02', { right: 19 }), s('2026-12-03', { right: 15, wrong: 5 })]).sharpDays).toBe(1);
  });
  it('edital usa o plano mais adiantado', () => {
    const sub = (planId: string, done: number) => ({ planId, topics: [0, 1, 2, 3].map((i) => ({ teoria: i < done })) });
    const st = stats([], { plans: [{ id: 'p', cycle: { loops: 2 } }, { id: 'q', cycle: { loops: 1 } }], subjects: [sub('p', 1), sub('q', 3)] } as unknown as Partial<ProfileData>);
    expect([st.edital, st.loops]).toEqual([75, 3]);
  });
  it('feitos especiais', () => {
    const ok = (l: Session[], id: string) => find(stats(l), id).medal === 'especial';
    expect(ok([s('2026-12-01'), s('2026-12-08')], 'fenix')).toBe(false); // 6 dias sem estudo
    expect(ok([s('2026-12-01'), s('2026-12-09')], 'fenix')).toBe(true);
    expect(ok([s('2026-12-26'), s('2026-12-27')], 'fimdesemana')).toBe(true); // sábado e domingo
    expect(ok([s('2026-12-27'), s('2026-12-28')], 'fimdesemana')).toBe(false);
    expect(ok([s('2026-12-01', { right: 20 })], 'perfeita')).toBe(true);
    expect(ok([s('2026-12-01', { right: 20, wrong: 1 })], 'perfeita')).toBe(false);
    expect(ok([s('2027-01-01')], 'anonovo')).toBe(true);
  });
  it('conta medalhas e aponta as mais próximas', () => {
    const list = achievements(stats([s('2026-12-01'), s('2026-12-02'), s('2026-12-03')]));
    expect(medalCount(list)).toMatchObject({ bronze: 1, especial: 1, ouro: 0 }); // sequência de 3 e primeira sessão
    const c = closest(list, 2);
    expect(c).toHaveLength(2);
    expect(c[0].pct).toBeGreaterThanOrEqual(c[1].pct);
  });
});
