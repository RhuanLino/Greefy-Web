import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth } from '../api';
import { StudyConflict } from '../srs/study';
import type { OfflinePack, OfflineReview } from '../srs/types';
import type { Account } from '../types';
import type { OfflineDb } from './db';
import { memoryDb } from './memoryDb';
import { Offline, mediaOf } from './offline';

const session = JSON.parse(readFileSync(new URL('../srs/fixtures.json', import.meta.url), 'utf8')).sessions[0];
const base: OfflinePack = session.pack;
const NOW: number = session.steps[0].now;
const DECK: string = session.steps[0].deckId;
const user = (id: string) => ({ id, name: 'Gabi', email: id + '@teste.com', theme: null, activePlanId: null, createdAt: 0 }) as unknown as Account;

/* API com o que importa aqui: reconhece reenvios pelo id e soma o reps de cada cartão */
function fakeApi() {
  const s = {
    net: true, status: 0, applied: [] as OfflineReview[], posts: [] as string[][], downloads: 0, media: [] as string[],
    loseReply: false, ignore: new Set<string>(), onDownload: null as null | (() => Promise<unknown>), onPost: null as null | (() => Promise<unknown>),
    pack: structuredClone(base),
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (!s.net) throw new TypeError('sem rede');
    if (s.status) return json({ detail: 'Recusado no teste' }, s.status);
    const path = new URL(url).pathname.replace('/api/flashcards', '');
    if (path === '/offline') {
      const hook = s.onDownload; s.onDownload = null;
      const pack = structuredClone(s.pack);
      s.downloads++;
      await hook?.();
      return json(pack);
    }
    if (path === '/reviews/sync') {
      const { reviews } = JSON.parse(String(init.body)) as { reviews: OfflineReview[] };
      s.posts.push(reviews.map((r) => r.id));
      const results = reviews.map((r) => {
        if (s.applied.some((a) => a.id === r.id)) return { id: r.id, status: 'duplicate', reason: null };
        if (s.ignore.has(r.cardId)) return { id: r.id, status: 'ignored', reason: 'already_answered' };
        s.applied.push(r);
        return { id: r.id, status: 'applied', reason: null };
      });
      const hook = s.onPost; s.onPost = null;
      await hook?.();
      if (s.loseReply) { s.loseReply = false; throw new TypeError('a resposta se perdeu'); }
      return json({ results });
    }
    if (path.startsWith('/media/')) { const id = path.slice(7); s.media.push(id); return id === 'sumiu' ? json({}, 404) : new Response(new Blob(['x'], { type: 'image/png' })); }
    throw new Error('rota não simulada: ' + path);
  }));
  return s;
}

let api: ReturnType<typeof fakeApi>;
let db: OfflineDb;
let now = NOW;
const settle = () => vi.waitFor(() => { if (Offline.status === 'syncing') throw new Error('ainda enviando'); });
const answer = async (rating: 1 | 2 | 3 | 4 = 3) => {
  const { card } = await Offline.study(DECK, now += 1000);
  await Offline.answer(card!, rating, 4000, DECK, now);
  return card!;
};
const reopen = async () => { Offline.stop(); await Offline.start(user('u1')); };

beforeEach(async () => {
  now = NOW;
  api = fakeApi();
  db = memoryDb();
  Offline.useDb(db);
  await Offline.enable(user('u1'));
});
afterEach(() => { Offline.stop(); Auth.onUnauthorized(null); vi.unstubAllGlobals(); });

describe('guardar no aparelho', () => {
  it('fica desligado até a pessoa pedir', async () => {
    Offline.useDb(memoryDb());
    await Offline.start(user('u1'));
    expect([Offline.enabled, Offline.status]).toEqual([false, 'off']);
    await expect(Offline.study(DECK)).rejects.toThrow('não estão guardados');
  });

  it('não liga pela metade quando o download falha', async () => {
    Offline.useDb(db = memoryDb());
    api.net = false;
    await expect(Offline.enable(user('u1'))).rejects.toThrow('Sem conexão');
    expect(Offline.enabled).toBe(false);
    expect(await db.users()).toEqual([]);
  });

  it('não guarda o e-mail da conta', async () => {
    expect(JSON.stringify((await db.load('u1'))!.account)).not.toContain('@');
  });

  it('continua de onde parou depois de fechar o app sem internet', async () => {
    api.net = false;
    const card = await answer();
    await answer();
    const before = await Offline.study(DECK, now);
    await reopen();
    await settle();
    expect(Offline.pending).toBe(2);
    expect({ ...(await Offline.study(DECK, now)), canUndo: true }).toEqual(before);
    const saved = (await db.load('u1'))!;
    expect(saved.log[0].review.cardId).toBe(card.id);
    expect(saved.cards.find((c) => c.schedule.id === card.id)!.schedule.reps).toBeGreaterThan(card.reps);
    expect(saved.cards.map((c) => c.schedule.id)).toEqual(base.cards.map((c) => c.schedule.id));
  });

  it('guarda as mídias que vão ser usadas e apaga as que saíram', async () => {
    api.pack.cards[0].question = [{ text: 'veja ![mapa](media:mapa-1) e ![x](media:sumiu)', cloze: false }];
    api.pack.cards[0].schedule = { ...api.pack.cards[0].schedule, state: 'new' };
    api.pack.cards[1].extra = '![longe](media:longe)';
    api.pack.cards[1].schedule = { ...api.pack.cards[1].schedule, state: 'review', dueDate: '2030-01-01' };
    expect(mediaOf(api.pack.cards[0])).toEqual(['mapa-1', 'sumiu']);
    await Offline.refresh(); await Offline.mediaSaved();
    expect(api.media.sort()).toEqual(['mapa-1', 'sumiu']);
    expect((await Offline.media('mapa-1'))?.type).toBe('image/png');
    expect(await Offline.media('longe')).toBeNull();
    api.pack.cards[0].question = [];
    await Offline.refresh(); await Offline.mediaSaved();
    expect(await Offline.media('mapa-1')).toBeNull();
  });
});

describe('fila de envio', () => {
  it('envia em ordem quando a conexão volta', async () => {
    api.net = false;
    for (let i = 0; i < 4; i++) await answer();
    await settle();
    expect([Offline.status, Offline.pending]).toEqual(['offline', 4]);
    api.net = true;
    await Offline.flush();
    expect([Offline.status, Offline.pending]).toEqual(['idle', 0]);
    expect(api.applied.map((r) => r.answeredAt)).toEqual([1, 2, 3, 4].map((i) => NOW + i * 1000));
  });

  it('com internet, cada resposta segue sozinha', async () => {
    await answer(); await answer();
    await vi.waitFor(() => expect(api.applied).toHaveLength(2));
    await settle();
    expect(Offline.pending).toBe(0);
  });

  it('se a confirmação se perde, reenvia sem contar duas vezes', async () => {
    api.loseReply = true;
    await answer();
    await settle();
    expect([Offline.status, Offline.pending, api.applied.length]).toEqual(['offline', 1, 1]);
    await Offline.flush();
    expect([Offline.pending, api.applied.length, api.posts.length]).toEqual([0, 1, 2]);
    expect(api.posts[0]).toEqual(api.posts[1]);
  });

  it('manda em lotes de 500', async () => {
    api.net = false;
    await answer();
    await settle();
    const { log } = (await db.load('u1'))!;
    for (let i = 0; i < 600; i++) await db.write('u1', (await db.rev('u1'))!, { add: { ...log[0], review: { ...log[0].review, id: 'x' + i } } });
    api.net = true;
    await Offline.flush();
    expect(api.posts.map((p) => p.length)).toEqual([500, 101]);
    expect(Offline.pending).toBe(0);
  });

  it('resposta ignorada sai da fila, avisa uma vez e baixa o pacote de novo', async () => {
    const { card } = await Offline.study(DECK, now);
    api.ignore.add(card!.id);
    await answer();
    await vi.waitFor(() => expect(api.downloads).toBe(2));
    await settle();
    expect([Offline.pending, Offline.takeIgnored(), Offline.takeIgnored()]).toEqual([0, 1, 0]);
    expect((await Offline.study(DECK, now)).card?.id).toBe(card!.id); // voltou ao que o servidor tem
  });

  it('se a API recusa o envio, guarda as respostas e mostra o erro', async () => {
    api.status = 400;
    await answer();
    await settle();
    expect([Offline.status, Offline.error, Offline.pending]).toEqual(['error', 'Recusado no teste', 1]);
  });
});

describe('trocar o pacote', () => {
  it('envia as pendentes antes de baixar', async () => {
    api.net = false;
    await answer();
    await settle();
    api.net = true;
    api.onDownload = async () => { expect(api.applied).toHaveLength(1); };
    await Offline.refresh();
    expect([api.downloads, Offline.pending]).toEqual([2, 0]);
  });

  it('resposta dada durante o download não se perde', async () => {
    api.onDownload = () => answer();
    await Offline.refresh();
    await settle();
    expect(api.downloads).toBe(3); // o primeiro pacote veio sem ela e foi descartado
    expect([api.applied.length, Offline.pending]).toEqual([1, 0]);
  });

  it('nem a resposta dada em outra aba durante o download', async () => {
    api.net = false;
    await answer();
    await settle();
    const entry = (await db.load('u1'))!.log[0];
    api.net = true;
    api.onDownload = async () => db.write('u1', (await db.rev('u1'))!, { add: { ...entry, review: { ...entry.review, id: 'outra-aba' } } });
    await Offline.refresh();
    expect(api.applied.map((r) => r.id)).toContain('outra-aba');
  });
});

describe('acompanhar o servidor', () => {
  it('mudança feita durante o download pede outro', async () => {
    let again: Promise<unknown> = Promise.resolve();
    api.onDownload = async () => { again = Offline.refresh(); };
    const before = api.downloads;
    await Offline.refresh(); await again;
    expect(api.downloads - before).toBe(2);
  });

  it('sabe quando a API não responde e, na volta, baixa os cartões de novo', async () => {
    api.net = false;
    await answer(); await settle();
    expect([Offline.status, Offline.reachable]).toEqual(['offline', false]);
    const before = api.downloads;
    api.net = true;
    await Offline.flush();
    expect([Offline.reachable, Offline.pending, api.downloads - before]).toEqual([true, 0, 1]);
  });

  it('confere os cartões antigos ao voltar para a tela, mas não durante o estudo', async () => {
    const before = api.downloads;
    const clock = vi.spyOn(Date, 'now');
    Offline.touch(); // recém-baixado
    clock.mockReturnValue(Date.now() + 11 * 60_000);
    Offline.hold(true);
    Offline.touch();
    expect([Offline.status, api.downloads - before]).toEqual(['idle', 0]);
    Offline.hold(false);
    Offline.touch(); await settle();
    clock.mockRestore();
    expect(api.downloads - before).toBe(1);
  });
});

describe('desfazer', () => {
  it('durante o estudo, segura as últimas respostas e envia ao sair', async () => {
    Offline.hold(true);
    const cards = [];
    for (let i = 0; i < 7; i++) cards.push(await answer());
    await vi.waitFor(() => expect(api.applied).toHaveLength(2));
    await settle();
    expect((await Offline.undo(DECK, now)).card?.id).toBe(cards[6].id);
    Offline.hold(false);
    await vi.waitFor(() => expect(api.applied).toHaveLength(6));
  });

  it('com poucas respostas, não envia nenhuma antes da hora', async () => {
    Offline.hold(true);
    for (let i = 0; i < 4; i++) await answer();
    await settle();
    expect(api.posts).toEqual([]);
  });

  it('não desfaz uma resposta que está sendo enviada', async () => {
    let result: unknown;
    api.onPost = async () => { result = await Offline.undo(DECK, now).catch((e) => e); };
    await answer();
    await vi.waitFor(() => expect(result).toBeInstanceOf(StudyConflict));
    await settle();
    expect([api.applied.length, Offline.pending]).toEqual([1, 0]);
  });

  it('o desfazer fica gravado', async () => {
    api.net = false;
    await answer();
    await settle();
    await Offline.undo(DECK, now);
    await reopen();
    await settle();
    expect(Offline.pending).toBe(0);
    expect((await db.load('u1'))!.cards).toEqual(base.cards);
  });
});

describe('duas abas e falhas de gravação', () => {
  it('relê o que outra aba gravou', async () => {
    api.net = false;
    const { card } = await Offline.study(DECK, now);
    const c = (await db.load('u1'))!.cards.find((x) => x.schedule.id === card!.id)!;
    await db.write('u1', (await db.rev('u1'))!, { cards: [{ ...c, schedule: { ...c.schedule, reps: 99 } }] });
    await expect(Offline.answer(card!, 3, 1000, DECK, now)).rejects.toBeInstanceOf(StudyConflict);
    expect(Offline.pending).toBe(0);
  });

  it('se não conseguir gravar, a resposta não aparece como feita', async () => {
    const { card } = await Offline.study(DECK, now);
    const write = db.write;
    db.write = async () => { throw new Error('sem espaço'); };
    await expect(Offline.answer(card!, 3, 1000, DECK, now)).rejects.toThrow('sem espaço');
    db.write = write;
    expect(Offline.pending).toBe(0);
    expect((await Offline.study(DECK, now)).card).toEqual(card);
  });

  it('desligar em outra aba para o envio daqui', async () => {
    await db.remove('u1');
    await Offline.refresh();
    expect([Offline.enabled, Offline.status]).toEqual([false, 'off']);
  });
});

describe('conta', () => {
  it('sessão expirada mantém a fila para o próximo login', async () => {
    Auth.onUnauthorized(() => Offline.stop());
    api.status = 401;
    await answer();
    await vi.waitFor(() => expect(Offline.enabled).toBe(false));
    api.status = 0;
    await Offline.start(user('u1'));
    await vi.waitFor(() => expect(api.applied).toHaveLength(1));
  });

  it('sair da conta apaga tudo, e antes diz o que se perderia', async () => {
    api.net = false;
    await answer();
    expect(await Offline.beforeLeave()).toBe(1);
    api.net = true;
    expect(await Offline.beforeLeave()).toBe(0);
    await Offline.erase();
    expect([Offline.enabled, (await db.users()).length]).toEqual([false, 0]);
  });

  it('outra conta não vê nem apaga respostas pendentes', async () => {
    api.net = false;
    await answer();
    await settle();
    Offline.stop();
    await Offline.start(user('u2'));
    expect(Offline.enabled).toBe(false);
    expect(await db.users()).toEqual([{ id: 'u1', pending: 1 }]);
    api.net = true;
    await Offline.start(user('u1'));
    await vi.waitFor(() => expect(Offline.pending).toBe(0));
    await settle();
    Offline.stop();
    await Offline.start(user('u2')); // agora nada se perde
    expect(await db.users()).toEqual([]);
  });
});
