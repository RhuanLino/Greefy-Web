'use client';

import { useSyncExternalStore } from 'react';
import { Offline } from './offline/offline';
import { Store } from './store';

/* Re-renderiza o componente sempre que o Store salva algo.
   Devolve o próprio Store (os dados vivem nele, como na versão original). */
export function useStore() {
  useSyncExternalStore(Store.subscribe.bind(Store), () => Store.getVersion(), () => -1);
  return Store;
}

/* idem para os flashcards guardados no aparelho: envio, conexão e pendências */
export function useOffline() {
  useSyncExternalStore(Offline.subscribe, Offline.getVersion, () => -1);
  return Offline;
}
