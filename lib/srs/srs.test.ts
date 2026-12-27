/* Confere o motor sem internet com respostas da própria API. fixtures.json é gerado por
   SrsFixtureTests, no projeto da API (veja "Flashcards sem internet" no README). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Counts, Rating, Study } from '../flashcards';
import { StudyDay } from './day';
import { daysLabel, secondsLabel } from './label';
import { CardScheduler, RATINGS } from './scheduler';
import { LocalStudy, StudyConflict } from './study';
import type { FullOptions, LogEntry, OfflineCard, OfflinePack, Schedule } from './types';

interface Day { now: number; zone: string; startHour: number; today: string; end: number }
interface Step {
  now: number; deckId: string; study: Study; undoOnServer: boolean; decks?: Record<string, Counts>;
  undo?: Study; rating?: Rating; leech?: boolean; next?: Study;
}
interface Fixtures {
  days: Day[];
  schedules: { id: string; day: Day; options: FullOptions; card: Schedule; after: Schedule[] }[];
  sessions: { options: string; pack: OfflinePack; steps: Step[]; end: OfflineCard[] }[];
}
const fx: Fixtures = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/* potências podem diferir na última casa entre o Java e o navegador */
const DECIMALS = ['ease', 'stability', 'difficulty'] as const;
function expectSchedule(got: Omit<Schedule, 'step'>, want: Omit<Schedule, 'step'>, where: string) {
  const rest = (s: object) => Object.fromEntries(Object.entries(s).filter(([k]) => !(DECIMALS as readonly string[]).includes(k)));
  expect(rest(got), where).toEqual(rest(want));
  DECIMALS.forEach((k) => {
    const g = got[k], w = want[k];
    if (g === null || w === null) expect(g, where + ' ' + k).toBe(w);
    else expect(Math.abs(g - w) / w, where + ' ' + k).toBeLessThan(1e-9);
  });
}

describe('mesmos cálculos da API', () => {
  it('vira o dia na mesma hora, inclusive no horário de verão', () => {
    expect(fx.days.length).toBeGreaterThan(500);
    fx.days.forEach((d) => {
      const got = new StudyDay(d.now, d.zone, d.startHour);
      expect({ ...d, today: got.today, end: got.end }).toEqual(d);
    });
  });

  it('dá os mesmos agendamentos para os quatro botões', () => {
    expect(fx.schedules.length).toBeGreaterThan(200);
    fx.schedules.forEach((c, i) => {
      const s = new CardScheduler(c.card, c.options, new StudyDay(c.day.now, c.day.zone, c.day.startHour), c.id);
      RATINGS.forEach((r) => expectSchedule(s.answer(r), c.after[r - 1], `caso ${i}, botão ${r}`));
    });
  });

  it.each(fx.sessions.map((s) => [s.options, s] as const))('repete a sessão com as opções %s', (_, session) => {
    let local = new LocalStudy(clone(session.pack));
    // no dia do pacote, a API também desfaz respostas que este aparelho não conhece
    const check = (got: Study, want: Study, step: Step, where: string) => {
      const { canUndo, ...rest } = want;
      expect(got, where).toMatchObject(rest);
      if (!step.undoOnServer) expect(got.canUndo, where).toBe(canUndo);
    };
    session.steps.forEach((step, i) => {
      const where = 'passo ' + i;
      // fechar e abrir o app: o estado é JSON puro
      if (i % 7 === 3) local = new LocalStudy(clone(local.pack), clone(local.log) as LogEntry[]);
      const study = local.study(step.deckId, step.now);
      check(study, step.study, step, where);
      if (step.decks) expect(Object.fromEntries(local.decks(step.now).map((d) => [d.id, d.counts])), where).toEqual(step.decks);
      if (step.undo) check(local.undo(step.deckId, step.now), step.undo, step, where + ' (desfazer)');
      if (step.rating) {
        const r = local.answer('r' + i, study.card!, step.rating, 4000, step.deckId, step.now);
        expect(r.leech, where).toBe(step.leech);
        check(r.next, step.next!, step, where + ' (resposta)');
      }
    });
    const active = local.pack.cards.filter((c) => !c.schedule.suspended);
    expect(active.map((c) => c.schedule.id)).toEqual(session.end.map((c) => c.schedule.id));
    active.forEach((c, i) => {
      expectSchedule(c.schedule, session.end[i].schedule, 'cartão ' + i);
      expect([c.step, c.tags], 'cartão ' + i).toEqual([session.end[i].step, session.end[i].tags]);
    });
  });

  it('os casos passam pelas regras menos comuns', () => {
    const steps = fx.sessions.flatMap((s) => s.steps);
    expect(steps.some((s) => s.undo)).toBe(true);
    expect(steps.some((s) => s.leech)).toBe(true);
    expect(steps.some((s) => s.study.nextLearningAt)).toBe(true);
    expect(steps.some((s) => s.study.finished)).toBe(true);
    expect(fx.sessions.some((s) => s.end.some((c) => c.schedule.buriedUntil))).toBe(true);
    const labels = steps.flatMap((s) => s.study.card?.buttons.map((b) => b.label) || []).join(' ');
    ['min', ' d', 'mes', 'ano'].forEach((unit) => expect(labels).toContain(unit));
  });
});

describe('estudo no aparelho', () => {
  const session = fx.sessions[0], { now, deckId } = session.steps[0];
  const start = () => { const s = new LocalStudy(clone(session.pack)); return { s, card: s.study(deckId, now).card! }; };

  it('guarda cada resposta no formato do envio', () => {
    const { s, card } = start();
    s.answer('id-1', card, 3, 99999.6, deckId, now);
    expect(s.log.map((e) => e.review)).toEqual([{ id: 'id-1', cardId: card.id, rating: 3, timeMs: 60000, reps: card.reps, answeredAt: now }]);
  });

  it('recusa a mesma resposta duas vezes', () => {
    const { s, card } = start();
    s.answer('id-1', card, 3, 1000, deckId, now);
    expect(() => s.answer('id-2', card, 3, 1000, deckId, now)).toThrow(StudyConflict);
    expect(s.log).toHaveLength(1);
  });

  it('desfazer devolve tudo como estava e tira a resposta da fila', () => {
    const { s, card } = start();
    s.answer('id-1', card, 1, 1000, deckId, now);
    expect(s.undo(deckId, now + 1).card?.id).toBe(card.id);
    expect(s.pack).toEqual(session.pack);
    expect(s.log).toEqual([]);
  });

  it('não desfaz uma resposta já enviada nem a de outro dia', () => {
    const { s, card } = start();
    s.answer('id-1', card, 3, 1000, deckId, now);
    expect(s.study(deckId, now + 86400000).canUndo).toBe(false);
    expect(s.study(deckId, now).canUndo).toBe(true);
    s.log[0].sent = true;
    expect(s.study(deckId, now).canUndo).toBe(false);
    expect(() => s.undo(deckId, now)).toThrow(StudyConflict);
  });
});

describe('texto dos intervalos', () => {
  it('arredonda como a API', () => {
    expect([10, 90, 3600, 5400, 86400].map(secondsLabel)).toEqual(['1 min', '2 min', '1 h', '1,5 h', '1 d']);
    expect([29, 30, 75, 364, 365, 730, 420].map(daysLabel)).toEqual(['29 d', '1 mês', '2,5 meses', '12,1 meses', '1 ano', '2 anos', '1,2 anos']);
  });
});
