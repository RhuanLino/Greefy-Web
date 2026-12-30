/* Flashcards sem internet: guarda o pacote no aparelho, estuda sobre ele (lib/srs) e envia
   as respostas quando há conexão. Fica desligado até a pessoa pedir, em cada aparelho.

   - Cada resposta é gravada antes de aparecer como feita, então fechar o app não perde nada.
   - A fila sai em ordem. A API reconhece o que já chegou, então reenviar é seguro.
   - O pacote só é trocado com a fila vazia, senão viria sem as respostas pendentes.
   - Sessão expirada (stop) mantém tudo guardado; sair da conta (erase) apaga. */

import { ApiError, Auth, http } from '../api';
import type { Deck, Rating, Study } from '../flashcards';
import { LocalStudy, StudyConflict } from '../srs/study';
import { addDays } from '../srs/day';
import type { LogEntry, OfflineCard, OfflinePack } from '../srs/types';
import type { Account } from '../types';
import { idb, type Change, type OfflineDb, type SavedAccount } from './db';

const BASE = '/api/flashcards';
const BATCH = 500; // limite da API por envio
const HOLD = 5; // durante o estudo, as últimas respostas esperam para poderem ser desfeitas aqui
const MEDIA_DAYS = 7; // mídias dos cartões novos e dos que vencem neste prazo
const MEDIA_AT_ONCE = 3;
const SEND_LIMIT = 30_000; // servidor que não responde: desiste e tenta de novo, em vez de travar a fila
const PACK_LIMIT = 120_000;
const OLD = 10 * 60_000; // ao abrir os baralhos, busca de novo o que pode ter mudado em outro aparelho
const RETRY = [3, 10, 30, 60].map((s) => s * 1000);

/* off: não usado neste aparelho; offline: esperando conexão; error: a API recusou (veja error) */
export type OfflineStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error';
interface SyncResult { id: string; status: 'applied' | 'duplicate' | 'ignored'; reason: string | null }

let db: OfflineDb = idb;
let me: SavedAccount | null = null;
let local: LocalStudy | null = null;
let rev = 0;
let status: OfflineStatus = 'off';
let error = '';
let ignored = 0; // respostas que não valeram, desde a última vez que a tela avisou
let holding = false;
let wantSend = false; // pedidos ao envio: a fila, a fila inteira (com as que esperam) e um pacote novo
let wantAll = false;
let wantPack = false;
let reachable = true; // o último pedido chegou à API
let packAt = 0; // quando este app baixou o pacote pela última vez
let opening: Promise<void> = Promise.resolve();
let retries = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

const listeners = new Set<() => void>();
let version = 0;
const emit = () => { version++; listeners.forEach((fn) => fn()); };
const setStatus = (s: OfflineStatus, e = '') => { status = s; error = e; emit(); };

/* o e-mail não precisa ficar no aparelho */
const savedOf = ({ id, name, emoji, color, theme, activePlanId, createdAt }: Account): SavedAccount => ({ id, name, emoji, color, theme, activePlanId, createdAt });

/* ---------- cópia em memória ---------- */
/* uma operação de cada vez sobre a cópia em memória */
let tail: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn);
  tail = run.catch(() => {});
  return run;
}

async function load(user: string) {
  const s = await db.load(user);
  if (me?.id !== user) return; // saiu da conta enquanto lia
  if (!s) { reset(); return; } // desligado em outra aba
  local = new LocalStudy({ ...s.info, cards: s.cards }, s.log);
  rev = s.rev;
  emit();
}
function reset() {
  me = null; local = null; rev = 0; holding = false; ignored = 0; retries = 0;
  wantSend = wantAll = wantPack = false;
  reachable = true; packAt = 0;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  setStatus('off');
}

/* a cópia em memória, relida se outra aba gravou */
async function fresh(): Promise<LocalStudy> {
  if (me && await db.rev(me.id) !== rev) await load(me.id);
  if (!me || !local) throw new Error('Os flashcards não estão guardados neste aparelho.');
  return local;
}

/* grava o que a operação já mudou na memória; se não der, a memória volta ao que está gravado */
async function save(user: string, change: Change) {
  let next: number | null;
  try { next = await db.write(user, rev, change); } catch (e) { await load(user); throw e; }
  if (next === null) { await load(user); throw new StudyConflict('Os cartões mudaram em outra aba.'); }
  rev = next;
  emit();
}

async function mark(user: string, ids: string[], patch: Pick<LogEntry, 'sent' | 'sending'>) {
  const r = await db.mark(user, ids, patch);
  if (me?.id !== user || !local) return;
  if (!r || r.before !== rev) { await load(user); return; }
  const set = new Set(ids);
  local.log.forEach((e) => { if (set.has(e.review.id)) Object.assign(e, patch); });
  rev = r.after;
  emit();
}

const notesOf = (s: LocalStudy, cardId: string): OfflineCard[] => {
  const note = s.pack.cards.find((c) => c.schedule.id === cardId)?.noteId;
  return s.pack.cards.filter((c) => c.noteId === note);
};
const pending = () => (local ? local.log.filter((e) => !e.sent).length : 0);

/* ---------- envio e download ---------- */
/* só uma aba envia ou baixa por vez */
const locked = <T>(user: string, fn: () => Promise<T>): Promise<T> =>
  (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('greefy-offline-' + user, fn) as Promise<T> : fn());

/* envia a fila em ordem; devolve quantas respostas a API ignorou */
async function send(user: string, all: boolean) {
  let lost = 0;
  for (;;) {
    const batch = await exclusive(async () => {
      if (me?.id !== user) return [];
      const queue = (await fresh()).log.filter((e) => !e.sent).map((e) => e.review);
      const list = queue.slice(0, Math.min(BATCH, all || !holding ? queue.length : Math.max(0, queue.length - HOLD)));
      // em trânsito não dá para desfazer: a API pode já ter contado
      if (list.length) await mark(user, list.map((r) => r.id), { sending: true });
      return list;
    });
    if (!batch.length) return lost;
    const ids = batch.map((r) => r.id);
    try {
      const { results } = await http.post<{ results: SyncResult[] }>(BASE + '/reviews/sync', { reviews: batch }, SEND_LIMIT);
      const got = new Set(results.map((r) => r.id));
      if (!ids.every((id) => got.has(id))) throw new ApiError(0, 'A API não confirmou todas as respostas.');
      lost += results.filter((r) => r.status === 'ignored').length;
    } catch (e) {
      await exclusive(() => mark(user, ids, { sending: false }));
      throw e;
    }
    await exclusive(() => mark(user, ids, { sending: false, sent: true }));
  }
}

/* troca o pacote; false: chegou resposta nova durante o download, é preciso enviar de novo */
async function download(account: SavedAccount) {
  // rev da cópia que está sem pendências: se alguma aba gravar durante o download, a troca é recusada
  const known = await exclusive(async () => { await fresh(); return pending() ? null : rev; });
  if (known === null) return false;
  const pack = await http.get<OfflinePack>(BASE + '/offline', PACK_LIMIT);
  return exclusive(async () => {
    if (me?.id !== account.id) return true;
    const next = await db.replace(account, pack, known);
    await load(account.id);
    return next !== null;
  });
}

let working: Promise<void> | null = null;
/* envia o que falta e, se pedido, baixa o pacote de novo. Nunca falha: o resultado fica em status. */
function kick({ all = false, pack = false } = {}): Promise<void> {
  wantSend = true; wantAll ||= all; wantPack ||= pack;
  return (working ??= work().finally(() => {
    working = null;
    if (me && status === 'idle' && (wantSend || wantAll || wantPack)) void kick(); // pedido feito no último instante
  }));
}
async function work() {
  const account = me;
  if (!account) return;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  const gone = () => me?.id !== account.id;
  setStatus('syncing');
  let all = false;
  try {
    await locked(account.id, async () => {
      do {
        all = wantAll || wantPack;
        wantSend = wantAll = false;
        const lost = await send(account.id, all);
        if (gone()) return;
        if (lost) { ignored += lost; wantPack = true; emit(); continue; } // o cartão mudou no servidor
        if (wantPack) {
          wantPack = false; // antes de baixar: uma mudança feita durante o download pede outro
          let done = false;
          try { done = await download(account); } finally { if (!done && !gone()) wantPack = true; }
          if (done) { packAt = Date.now(); void saveMedia(account.id); }
        }
      } while (!gone() && (wantSend || wantAll || wantPack));
    });
    retries = 0;
    if (!gone()) { reachable = true; setStatus('idle'); }
  } catch (e) {
    if (gone()) return; // o 401 já passou por stop(): a fila espera o próximo login
    const offline = e instanceof ApiError && e.offline;
    wantAll ||= all;
    if (offline) { reachable = false; wantPack = true; } // na volta, confere também o que mudou lá
    setStatus(offline ? 'offline' : 'error', (e as Error).message);
    if (offline) retryTimer = setTimeout(() => { retryTimer = null; kick(); }, RETRY[Math.min(retries++, RETRY.length - 1)]);
  }
}

/* ---------- imagens e áudios ---------- */
export function mediaOf(c: OfflineCard) {
  const text = [...c.question, ...c.answer].map((s) => s.text).join('\n') + '\n' + (c.extra || '');
  const ids = [...text.matchAll(/!\[[^\]\n]*\]\(media:([\w-]+)\)/g)].map((m) => m[1]);
  return c.image ? [c.image.mediaId, ...ids] : ids;
}

let savingMedia: Promise<void> | null = null;
let mediaAgain = false;
function saveMedia(user: string): Promise<void> {
  if (savingMedia) { mediaAgain = true; return savingMedia; }
  return (savingMedia = fetchMedia(user).catch(() => { /* fica para o próximo download */ }).finally(() => {
    savingMedia = null;
    if (mediaAgain && me) { mediaAgain = false; void saveMedia(me.id); }
  }));
}
async function fetchMedia(user: string) {
  if (!local || me?.id !== user) return;
  const { cards, today } = local.pack;
  const limit = addDays(today, MEDIA_DAYS);
  const used = new Set(cards.flatMap(mediaOf));
  const soon = new Set(cards.filter((c) => c.schedule.state !== 'review' || c.schedule.dueDate! <= limit).flatMap(mediaOf));
  const have = await db.mediaIds(user);
  await db.dropMedia(user, have.filter((id) => !used.has(id)));
  const queue = [...soon].filter((id) => !have.includes(id));
  await Promise.all(Array.from({ length: MEDIA_AT_ONCE }, async () => {
    for (let id = queue.shift(); id && me?.id === user; id = queue.shift()) {
      try { await db.putMedia(user, id, await http.blob(BASE + '/media/' + encodeURIComponent(id))); } catch (e) {
        // arquivo apagado no servidor não impede os outros; sem rede ou sem espaço, para
        if (!(e instanceof ApiError) || e.offline || e.status === 401) { queue.length = 0; throw e; }
      }
    }
  }));
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (me) { retries = 0; kick(); } });
  // saindo do app: manda também as respostas que esperavam por um desfazer
  document.addEventListener('visibilitychange', () => {
    if (me && document.visibilityState === 'hidden' && pending()) kick({ all: true });
    else if (document.visibilityState === 'visible') Offline.touch();
  });
}

export const Offline = {
  /* o navegador só libera o app sem internet em HTTPS (ou localhost) */
  get supported() { return db !== idb || (typeof indexedDB !== 'undefined' && typeof window !== 'undefined' && window.isSecureContext); },
  get enabled() { return !!local; },
  get status() { return status; },
  /* falso depois de um pedido que não chegou à API; as telas desativam o que precisa dela */
  get reachable() { return reachable; },
  /* muda quando os cartões guardados mudam */
  get rev() { return rev; },
  /* espera a leitura do que está guardado, ao abrir a conta */
  ready() { return opening; },
  get error() { return error; },
  /* respostas que ainda não chegaram ao servidor */
  get pending() { return pending(); },
  /* quando o pacote guardado foi gerado, em ms */
  get savedAt() { return local?.pack.generatedAt ?? null; },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  getVersion() { return version; },
  /* quantas respostas foram ignoradas (cartão já respondido em outro aparelho, por exemplo); zera ao ler */
  takeIgnored() { const n = ignored; ignored = 0; return n; },

  /* conta aberta: usa o que já está guardado, envia o que faltou e atualiza o pacote */
  start(account: Account): Promise<void> { return (opening = Offline.begin(account)); },
  async begin(account: Account) {
    if (!Offline.supported) return;
    if (me?.id === account.id) { kick(); return; }
    const saved = savedOf(account);
    me = saved;
    try {
      // outra conta usou este aparelho e não deixou nada por enviar
      for (const u of await db.users()) if (u.id !== account.id && !u.pending) await db.remove(u.id);
      await exclusive(() => load(account.id));
    } catch (e) {
      if (me === saved) { reset(); console.error('[offline]', e); }
      return;
    }
    if (me === saved && local) kick({ all: true, pack: true });
  },
  /* app aberto sem a API: devolve a conta guardada, ou null se não há flashcards dela aqui.
     O envio fica tentando, e status 'idle' indica que a API voltou. */
  async open(user: string): Promise<SavedAccount | null> {
    if (!Offline.supported) return null;
    const saved = await db.load(user);
    if (!saved || me) return saved?.account ?? null;
    me = saved.account;
    await exclusive(() => load(user));
    if (!me || !local) return null;
    kick({ all: true, pack: true });
    return saved.account;
  },
  /* sessão encerrada ou expirada: para tudo e mantém os dados para o próximo login */
  stop() { if (me) reset(); },
  /* apaga os dados desta conta do aparelho */
  async erase(user = me?.id) {
    if (me && me.id === user) reset();
    if (user && Offline.supported) await exclusive(() => db.remove(user));
  },
  /* liga neste aparelho; falha se não conseguir baixar ou gravar */
  async enable(account: Account) {
    if (!Offline.supported) throw new Error('O uso sem internet precisa do app em https.');
    if (local) return;
    const saved = savedOf(account);
    const token = Auth.token;
    const pack = await http.get<OfflinePack>(BASE + '/offline');
    if (Auth.token !== token) throw new Error('Você saiu da conta antes de terminar.');
    await exclusive(async () => {
      await db.replace(saved, pack, null); // null: outra aba ligou antes, e o dela serve
      me = saved;
      await load(saved.id);
    });
    navigator.storage?.persist?.().catch(() => {}); // pede para o navegador não limpar por falta de espaço
    packAt = Date.now();
    setStatus('idle');
    void saveMedia(saved.id);
  },
  /* tenta enviar tudo; devolve quantas respostas se perderiam ao sair da conta agora */
  async beforeLeave() {
    if (me && pending()) {
      await kick({ all: true });
      if (me && pending() && status === 'idle') await kick({ all: true }); // já havia um envio em andamento
    }
    return pending();
  },
  flush() { return kick({ all: true }); },
  /* baixa os cartões de novo, depois de uma mudança feita com internet */
  async refresh() {
    if (!me || !local) return;
    await kick({ pack: true });
    if (wantPack && status === 'idle') await kick(); // o pedido chegou no fim do anterior
  },
  /* busca os cartões se faz tempo; não durante o estudo, porque enviaria as respostas que esperam por um desfazer */
  touch() { if (me && local && !holding && reachable && status !== 'syncing' && Date.now() - packAt > OLD) kick({ pack: true }); },
  /* espera o envio e o download em andamento, até um prazo */
  settle(ms: number): Promise<unknown> { return working ? Promise.race([working, new Promise((ok) => setTimeout(ok, ms))]) : Promise.resolve(); },
  /* true durante o estudo: segura as últimas respostas, para desfazer sem depender da rede */
  hold(on: boolean) { holding = on; if (!on && pending()) kick({ all: true }); },

  /* ---------- estudo ---------- */
  decks(now = Date.now()): Promise<Deck[]> { return exclusive(async () => (await fresh()).decks(now)); },
  study(deckId: string, now = Date.now()): Promise<Study> { return exclusive(async () => (await fresh()).study(deckId, now)); },
  async answer(card: { id: string; reps: number }, rating: Rating, timeMs: number, deckId: string, now = Date.now()) {
    const out = await exclusive(async () => {
      const s = await fresh();
      const r = s.answer(crypto.randomUUID(), card, rating, timeMs, deckId, now);
      await save(me!.id, { cards: notesOf(s, card.id), add: s.log[s.log.length - 1] });
      return r;
    });
    // sem conexão, quem tenta de novo é o temporizador
    if (status !== 'offline') kick();
    return out;
  },
  undo(deckId: string, now = Date.now()): Promise<Study> {
    return exclusive(async () => {
      const s = await fresh();
      const last = s.log[s.log.length - 1]?.review;
      const out = s.undo(deckId, now);
      await save(me!.id, { cards: notesOf(s, last.cardId), drop: last.id });
      return out;
    });
  },
  /* imagem ou áudio guardado, ou null */
  async media(id: string) { return me ? db.media(me.id, id) : null; },

  /* só nos testes */
  useDb(d: OfflineDb) { reset(); db = d; },
  mediaSaved: () => savingMedia ?? Promise.resolve(),
};
