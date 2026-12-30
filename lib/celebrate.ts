/* O que comemorar: observa o Store e avisa quando um estudo é registrado, quando o nível
   sobe e quando sai uma medalha, venha de onde vier (registro, cronômetro, simulado,
   revisão do ciclo, edital...). Dados recém-carregados do servidor não contam. */

import { Store } from './store';
import { earned, type Earned } from './achievements';
import type { LevelInfo } from './progress';
import type { ProfileData, Session } from './types';

export interface Celebration {
  sessions: Session[]; // vazio quando o nível ou a medalha veio de outra ação
  xp: number; // XP ganho agora
  before: LevelInfo;
  after: LevelInfo;
  medals: Earned[]; // medalhas novas
}

interface Base { data: ProfileData; info: LevelInfo; peak: number; medals: Set<string> }

export function watchProgress(onEvent: (c: Celebration) => void) {
  let base: Base | null = null;
  let logged: Session[] = [];
  let queued = false;

  const read = () => ({ info: Store.level(), list: earned(Store.achievements()) });
  const rebase = () => {
    logged = [];
    if (!Store.loaded || !Store.d) { base = null; return; }
    const { info, list } = read();
    base = { data: Store.d, info, peak: info.level, medals: new Set(list.map((m) => m.id)) };
  };

  const flush = () => {
    queued = false;
    if (!base || !Store.loaded || base.data !== Store.d) { rebase(); return; }
    const { info, list } = read();
    const before = base.info, fresh = list.filter((m) => !base!.medals.has(m.id)), sessions = logged;
    const up = info.level > base.peak;
    logged = [];
    base.info = info;
    // apagar e refazer um registro não comemora de novo
    base.peak = Math.max(base.peak, info.level);
    fresh.forEach((m) => base!.medals.add(m.id));
    if (sessions.length || up || fresh.length) {
      onEvent({ sessions, xp: Math.max(0, info.xp - before.xp), before: up || info.level === before.level ? before : info, after: info, medals: fresh });
    }
  };
  // várias gravações seguidas (simulado e sua sessão, por exemplo) viram um aviso só
  const queue = () => { if (!queued) { queued = true; queueMicrotask(flush); } };

  rebase();
  const offs = [Store.subscribe(queue), Store.onLogged((s) => { logged.push(s); queue(); })];
  return () => { offs.forEach((off) => off()); };
}
