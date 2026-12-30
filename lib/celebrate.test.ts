import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { watchProgress, type Celebration } from './celebrate';
import { Store, emptyData } from './store';
import type { Account } from './types';

const me = { id: 'u', name: 'T', email: '', emoji: '', color: '#000', theme: null, activePlanId: null, createdAt: 0 } as Account;
const tick = () => new Promise<void>((ok) => queueMicrotask(ok));
let got: Celebration[] = [];
let off = () => {};
let sub = '', plan = '';

beforeEach(async () => {
  Store.adopt(me, emptyData(), false);
  plan = Store.addPlan({ name: 'P' }).id;
  sub = Store.addSubject(plan, { name: 'S' }).id;
  got = [];
  off = watchProgress((c) => got.push(c));
});
afterEach(() => off());

describe('comemorações', () => {
  it('registro de estudo avisa uma vez, com o XP ganho', async () => {
    Store.addSession({ subjectId: sub, minutes: 30, createReviews: false });
    await tick();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ xp: 40 });
    expect(got[0].sessions).toHaveLength(1);
    expect(got[0].medals.map((m) => m.id)).toEqual(['primeira']);
  });
  it('passagem de nível vem junto do registro', async () => {
    Store.addSession({ subjectId: sub, minutes: 200, createReviews: false });
    await tick();
    expect([got[0].before.level, got[0].after.level]).toEqual([1, 2]);
  });
  it('simulado com sessão vira um aviso só', async () => {
    Store.upsert('simulados', { name: 'x', planId: plan });
    Store.addSession({ subjectId: sub, type: 'simulado', minutes: 60, createReviews: false });
    await tick();
    expect(got).toHaveLength(1);
    expect(got[0].xp).toBe(50 + 60 + 10);
  });
  it('revisão do ciclo com questões também conta como registro', async () => {
    Store.addReview({ subjectId: sub, topicId: '', dueDate: '2026-12-01' });
    await tick(); got = [];
    Store.completeCycleReview(plan, Store.d.reviews[0].id, { right: 5, wrong: 1 });
    await tick();
    expect(got[0].sessions[0]).toMatchObject({ type: 'revisao', right: 5 });
  });
  it('editar ou apagar não comemora, nem refazer o que foi apagado passa de nível de novo', async () => {
    const s = Store.addSession({ subjectId: sub, minutes: 200, createReviews: false });
    await tick(); got = [];
    Store.updateSession(s.id, { notes: 'a' });
    Store.deleteSession(s.id);
    await tick();
    expect(got).toEqual([]);
    Store.addSession({ subjectId: sub, minutes: 200, createReviews: false });
    await tick();
    expect(got[0].before.level).toBe(got[0].after.level);
    expect(got[0].medals).toEqual([]);
  });
  it('dados carregados do servidor não comemoram', async () => {
    const d = emptyData();
    d.sessions = [{ ...Store.addSession({ subjectId: sub, minutes: 5000, createReviews: false }) }];
    await tick(); got = [];
    Store.adopt(me, d, false);
    await tick();
    expect(got).toEqual([]);
  });
});
