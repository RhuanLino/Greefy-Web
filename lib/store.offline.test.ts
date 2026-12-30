import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth } from './api';
import { flash } from './flashcards';
import { memoryDb } from './offline/memoryDb';
import { Offline } from './offline/offline';
import type { OfflinePack } from './srs/types';
import { Store, emptyData } from './store';
import type { Account } from './types';

const pack: OfflinePack = JSON.parse(readFileSync(new URL('./srs/fixtures.json', import.meta.url), 'utf8')).sessions[0].pack;
const user = { id: 'u1', name: 'José', email: 'jose@teste.com', theme: 'dark', activePlanId: null, createdAt: 0 } as unknown as Account;
const jwt = (sub: string) => ['{}', JSON.stringify({ sub, name: 'José ÿ?>' })].map((s) => Buffer.from(s).toString('base64url')).join('.') + '.x';

let mode: 'ok' | 'down' | 'hang' | 'expired';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(async () => {
  mode = 'ok';
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (mode === 'down') return Promise.reject(new TypeError('sem rede'));
    if (mode === 'hang') return new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new Error('prazo'))));
    if (mode === 'expired') return Promise.resolve(json({}, 401));
    const path = new URL(url).pathname;
    return Promise.resolve(json(path === '/api/me' ? user : path === '/api/me/data' ? emptyData() : path.endsWith('/offline') ? pack : { results: [] }));
  }));
  Offline.useDb(memoryDb());
  Store.signedOut();
  Auth.set(jwt('u1'));
});
afterEach(() => { vi.useRealTimers(); Store.signedOut(); Auth.onUnauthorized(null); vi.unstubAllGlobals(); });

const save = async () => { await Offline.enable(user); Offline.stop(); };

describe('abrir o app sem a API', () => {
  it('mostra os flashcards guardados, sem os outros dados', async () => {
    await save();
    mode = 'down';
    await Store.init();
    expect([Store.status, Store.loaded, Store.flashReady]).toEqual(['reduced', false, true]);
    expect([Store.me.name, Store.me.theme, Store.me.email]).toEqual(['José', 'dark', '']);
    expect((await Offline.decks()).length).toBeGreaterThan(0);
  });

  it('sem nada guardado, ou só de outra conta, avisa que não há conexão', async () => {
    mode = 'down';
    await Store.init();
    expect([Store.status, Store.flashReady]).toEqual(['offline', false]);
    mode = 'ok'; await save(); mode = 'down';
    Auth.set(jwt('u2'));
    await Store.init();
    expect([Store.status, Offline.enabled]).toEqual(['offline', false]);
  });

  it('token ilegível não derruba a abertura', async () => {
    await save();
    mode = 'down';
    Auth.set('t0');
    await Store.init();
    expect(Store.status).toBe('offline');
  });

  it('API que não responde: espera um pouco e usa o que está guardado', async () => {
    await save();
    mode = 'hang';
    vi.useFakeTimers();
    void Store.init();
    await vi.advanceTimersByTimeAsync(5000);
    expect(Store.status).not.toBe('reduced');
    await vi.advanceTimersByTimeAsync(2000);
    expect(Store.status).toBe('reduced');
    // o download também desiste e volta a tentar sozinho
    expect(Offline.status).toBe('syncing');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(Offline.status).toBe('offline');
    mode = 'ok';
    await vi.advanceTimersByTimeAsync(3000);
    expect(Offline.status).toBe('idle');
  });

  it('API lenta e nada guardado: continua esperando a resposta', async () => {
    vi.useFakeTimers();
    let release = () => {};
    const real = globalThis.fetch;
    const gate = new Promise<void>((ok) => { release = ok; });
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => { await gate; return real(...a); });
    const opening = Store.init();
    await vi.advanceTimersByTimeAsync(7000);
    expect(Store.loaded).toBe(false);
    release();
    await opening;
    expect([Store.status, Store.loaded]).toEqual(['ready', true]);
  });

  it('com a API de volta, abre o app inteiro', async () => {
    await save();
    mode = 'down';
    await Store.init();
    await Store.reload();
    expect(Store.status).toBe('reduced'); // ainda fora
    await vi.waitFor(() => expect(Offline.status).toBe('offline'));
    mode = 'ok';
    await Offline.flush();
    expect(Offline.status).toBe('idle');
    await Store.reload();
    expect([Store.status, Store.loaded, Store.me.email]).toEqual(['ready', true, 'jose@teste.com']);
  });

  it('sessão expirada pede login e mantém os flashcards guardados', async () => {
    await save();
    mode = 'down';
    await Store.init();
    mode = 'expired';
    await Offline.flush();
    expect([Store.status, Offline.enabled]).toEqual(['anon', false]);
    mode = 'ok';
    await Offline.start(user);
    expect(Offline.enabled).toBe(true);
  });
});

describe('estudo no aparelho', () => {
  const calls = () => vi.mocked(fetch).mock.calls.map(([url, init]) => (init?.method || 'GET') + ' ' + new URL(String(url)).pathname.replace('/api/flashcards', ''));
  const deck = pack.decks[0].deck.id;

  it('desligado, tudo vem da API', async () => {
    await Store.init();
    vi.mocked(fetch).mockClear();
    await flash.decks(); await flash.study(deck);
    expect(calls()).toEqual(['GET /decks', 'GET /decks/' + deck + '/study']);
  });

  it('ligado, estuda e desfaz sem falar com a API, mesmo recém-aberto', async () => {
    await save();
    mode = 'down';
    await Store.init();
    Offline.hold(true);
    vi.mocked(fetch).mockClear();
    const { card } = await flash.study(deck);
    await flash.answer(card!, 3, 1000, deck);
    expect((await flash.undo(deck)).card!.id).toBe(card!.id);
    expect((await flash.decks()).length).toBe(pack.decks.length);
    expect(calls().filter((c) => c !== 'GET /offline')).toEqual([]);
  });

  it('uma mudança na API atualiza a cópia antes de a tela seguir', async () => {
    await Store.init();
    await Offline.enable(user);
    vi.mocked(fetch).mockClear();
    await flash.unbury(deck);
    expect(calls()).toEqual(['POST /decks/' + deck + '/unbury', 'GET /offline']);
    expect(Offline.status).toBe('idle');
  });

  it('sair da conta durante o download não deixa cartões no aparelho', async () => {
    await Store.init();
    const enabling = Offline.enable(user);
    Auth.clear();
    await expect(enabling).rejects.toThrow('saiu da conta');
    expect(Offline.enabled).toBe(false);
  });
});
