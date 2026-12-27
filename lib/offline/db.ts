/* O que fica guardado no aparelho para estudar sem internet, em IndexedDB e separado por conta.

   Cada conta tem um número (rev) que sobe a cada gravação. Quem grava informa o rev que
   conhece: se outra aba gravou antes, nada muda e a resposta é null, para reler e tentar de novo. */

import type { LogEntry, OfflineCard, OfflinePack } from '../srs/types';
import type { Account } from '../types';

export type SavedAccount = Omit<Account, 'email'>;
export type PackInfo = Omit<OfflinePack, 'cards'>;
export interface Saved { account: SavedAccount; info: PackInfo; cards: OfflineCard[]; log: LogEntry[]; rev: number }
export interface Change { cards?: OfflineCard[]; add?: LogEntry; drop?: string }

export interface OfflineDb {
  load(user: string): Promise<Saved | null>;
  /* null: a conta não tem nada guardado */
  rev(user: string): Promise<number | null>;
  /* troca o pacote e esvazia o registro de respostas; rev null cria a conta do zero */
  replace(account: SavedAccount, pack: OfflinePack, rev: number | null): Promise<number | null>;
  /* uma resposta (add) ou um desfazer (drop), junto com os cartões que mudaram */
  write(user: string, rev: number, change: Change): Promise<number | null>;
  /* marca o andamento do envio; não depende do rev, porque só mexe nas respostas citadas */
  mark(user: string, ids: string[], patch: Pick<LogEntry, 'sent' | 'sending'>): Promise<{ before: number; after: number } | null>;
  users(): Promise<{ id: string; pending: number }[]>;
  remove(user: string): Promise<void>;
  media(user: string, id: string): Promise<Blob | null>;
  mediaIds(user: string): Promise<string[]>;
  putMedia(user: string, id: string, blob: Blob): Promise<void>;
  dropMedia(user: string, ids: string[]): Promise<void>;
}

const NAME = 'greefy-offline';
interface AccountRow { id: string; account: SavedAccount; info: PackInfo; rev: number }
interface CardRow { user: string; id: string; pos: number; card: OfflineCard }
interface LogRow { user: string; id: string; n: number; entry: LogEntry }

let opening: Promise<IDBDatabase> | null = null;
function open() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('accounts', { keyPath: 'id' });
      ['cards', 'log', 'media'].forEach((s) => d.createObjectStore(s, { keyPath: ['user', 'id'] }));
    };
    req.onsuccess = () => {
      const d = req.result;
      // outra aba quer atualizar ou apagar o banco: solta a conexão e reabre quando precisar
      d.onversionchange = () => { d.close(); opening = null; };
      d.onclose = () => { opening = null; };
      resolve(d);
    };
    req.onerror = () => { opening = null; reject(req.error); };
  }));
}

const wait = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
/* todas as linhas da conta: as chaves são [conta, id] */
const mine = (user: string) => IDBKeyRange.bound([user], [user, []]);

type Get = (name: string) => IDBObjectStore;
/* só termina quando a transação foi mesmo gravada; um erro no meio desfaz tudo */
async function tx<T>(mode: IDBTransactionMode, names: string[], fn: (store: Get) => Promise<T>): Promise<T> {
  const t = (await open()).transaction(names, mode);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error || new Error('Não foi possível gravar neste aparelho.'));
  });
  done.catch(() => {}); // o erro de fn chega antes
  let out: T;
  try { out = await fn((n) => t.objectStore(n)); } catch (e) { try { t.abort(); } catch { /* já terminou */ } throw e; }
  await done;
  return out;
}

export const idb: OfflineDb = {
  load: (user) => tx('readonly', ['accounts', 'cards', 'log'], async (store) => {
    const [row, cards, log] = await Promise.all([
      wait<AccountRow | undefined>(store('accounts').get(user)),
      wait<CardRow[]>(store('cards').getAll(mine(user))),
      wait<LogRow[]>(store('log').getAll(mine(user))),
    ]);
    if (!row) return null;
    return {
      account: row.account, info: row.info, rev: row.rev,
      cards: cards.sort((a, b) => a.pos - b.pos).map((c) => c.card), log: log.sort((a, b) => a.n - b.n).map((l) => l.entry),
    };
  }),

  rev: (user) => tx('readonly', ['accounts'], async (store) => (await wait<AccountRow | undefined>(store('accounts').get(user)))?.rev ?? null),

  replace: (account, { cards, ...info }, rev) => tx('readwrite', ['accounts', 'cards', 'log'], async (store) => {
    const row = await wait<AccountRow | undefined>(store('accounts').get(account.id));
    if ((row?.rev ?? null) !== rev) return null;
    const next = (rev ?? 0) + 1;
    store('accounts').put({ id: account.id, account, info, rev: next } satisfies AccountRow);
    store('cards').delete(mine(account.id));
    store('log').delete(mine(account.id));
    cards.forEach((card, pos) => store('cards').put({ user: account.id, id: card.schedule.id, pos, card } satisfies CardRow));
    return next;
  }),

  write: (user, rev, change) => tx('readwrite', ['accounts', 'cards', 'log'], async (store) => {
    const row = await wait<AccountRow | undefined>(store('accounts').get(user));
    if (row?.rev !== rev) return null;
    const next = rev + 1;
    store('accounts').put({ ...row, rev: next });
    for (const card of change.cards || []) {
      const old = await wait<CardRow>(store('cards').get([user, card.schedule.id]));
      store('cards').put({ ...old, card });
    }
    if (change.add) store('log').put({ user, id: change.add.review.id, n: next, entry: change.add } satisfies LogRow);
    if (change.drop) store('log').delete([user, change.drop]);
    return next;
  }),

  mark: (user, ids, patch) => tx('readwrite', ['accounts', 'log'], async (store) => {
    const row = await wait<AccountRow | undefined>(store('accounts').get(user));
    if (!row) return null;
    store('accounts').put({ ...row, rev: row.rev + 1 });
    for (const id of ids) {
      const l = await wait<LogRow | undefined>(store('log').get([user, id]));
      if (l) store('log').put({ ...l, entry: { ...l.entry, ...patch } });
    }
    return { before: row.rev, after: row.rev + 1 };
  }),

  users: () => tx('readonly', ['accounts', 'log'], async (store) => {
    const [ids, log] = await Promise.all([wait(store('accounts').getAllKeys()), wait<LogRow[]>(store('log').getAll())]);
    return ids.map((id) => ({ id: String(id), pending: log.filter((l) => l.user === id && !l.entry.sent).length }));
  }),

  remove: (user) => tx('readwrite', ['accounts', 'cards', 'log', 'media'], async (store) => {
    store('accounts').delete(user);
    ['cards', 'log', 'media'].forEach((s) => store(s).delete(mine(user)));
  }),

  media: (user, id) => tx('readonly', ['media'], async (store) => (await wait<{ blob: Blob } | undefined>(store('media').get([user, id])))?.blob ?? null),
  mediaIds: (user) => tx('readonly', ['media'], async (store) => (await wait(store('media').getAllKeys(mine(user)))).map((k) => (k as string[])[1])),
  // a conta pode ter saído enquanto o arquivo baixava
  putMedia: (user, id, blob) => tx('readwrite', ['accounts', 'media'], async (store) => {
    if (await wait(store('accounts').getKey(user))) store('media').put({ user, id, blob });
  }),
  dropMedia: (user, ids) => tx('readwrite', ['media'], async (store) => { ids.forEach((id) => store('media').delete([user, id])); }),
};
