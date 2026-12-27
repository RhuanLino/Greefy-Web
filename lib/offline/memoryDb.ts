/* As regras de db.ts em memória, para os testes no Node (que não tem IndexedDB). */
import type { LogEntry, OfflineCard } from '../srs/types';
import type { OfflineDb, PackInfo, SavedAccount } from './db';

interface Row { account: SavedAccount; info: PackInfo; rev: number; cards: Map<string, OfflineCard>; log: Map<string, LogEntry>; media: Map<string, Blob> }

export function memoryDb(): OfflineDb {
  const rows = new Map<string, Row>();
  return {
    async load(user) {
      const r = rows.get(user);
      return r ? structuredClone({ account: r.account, info: r.info, rev: r.rev, cards: [...r.cards.values()], log: [...r.log.values()] }) : null;
    },
    async rev(user) { return rows.get(user)?.rev ?? null; },
    async replace(account, pack, rev) {
      const old = rows.get(account.id);
      if ((old?.rev ?? null) !== rev) return null;
      const { cards, ...info } = structuredClone(pack);
      rows.set(account.id, { account, info, rev: (rev ?? 0) + 1, cards: new Map(cards.map((c) => [c.schedule.id, c])), log: new Map(), media: old?.media ?? new Map() });
      return (rev ?? 0) + 1;
    },
    async write(user, rev, change) {
      const r = rows.get(user);
      if (r?.rev !== rev) return null;
      structuredClone(change.cards || []).forEach((c) => r.cards.set(c.schedule.id, c));
      if (change.add) r.log.set(change.add.review.id, structuredClone(change.add));
      if (change.drop) r.log.delete(change.drop);
      return ++r.rev;
    },
    async mark(user, ids, patch) {
      const r = rows.get(user);
      if (!r) return null;
      ids.forEach((id) => { const e = r.log.get(id); if (e) Object.assign(e, patch); });
      return { before: r.rev, after: ++r.rev };
    },
    async users() { return [...rows].map(([id, r]) => ({ id, pending: [...r.log.values()].filter((e) => !e.sent).length })); },
    async remove(user) { rows.delete(user); },
    async media(user, id) { return rows.get(user)?.media.get(id) ?? null; },
    async mediaIds(user) { return [...(rows.get(user)?.media.keys() ?? [])]; },
    async putMedia(user, id, blob) { rows.get(user)?.media.set(id, blob); },
    async dropMedia(user, ids) { ids.forEach((id) => rows.get(user)?.media.delete(id)); },
  };
}
