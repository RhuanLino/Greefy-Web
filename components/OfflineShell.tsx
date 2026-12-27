'use client';

/* App aberto sem a API, com flashcards guardados neste aparelho: só os baralhos e o estudo.
   Qualquer endereço cai nos baralhos, menos o de estudo. As trocas de tela aqui não usam a
   rede: mudam só o endereço (pushState), porque o Next buscaria a página no servidor. */

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { STUDY_PATH, cardsToday, deckRows, studyHref, type Deck } from '@/lib/flashcards';
import { Offline } from '@/lib/offline/offline';
import { Store } from '@/lib/store';
import { fmtDateTime, plural } from '@/lib/utils';
import { Avatar } from './ui';
import { FlashStudy } from './views/FlashStudy';

const RELOAD_WAIT = 20_000; // sem resposta nesse prazo, continua aqui

export function OfflineShell() {
  const version = useSyncExternalStore(Offline.subscribe, Offline.getVersion, () => -1);
  const studying = usePathname() === STUDY_PATH;
  const router = useRouter();
  const moved = useRef(false);

  const leave = useCallback(async () => {
    await Store.reload(RELOAD_WAIT);
    // a página carregada pelo Next ainda é a da abertura: busca a do endereço atual
    if (Store.loaded && moved.current) router.replace(location.pathname + location.search);
  }, [router]);

  // o envio da fila voltou a funcionar: abre o app inteiro, mas não no meio de um baralho
  const back = Offline.status === 'idle';
  useEffect(() => { if (back && !studying) void leave(); }, [back, studying, leave]);

  const navigate = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a || a.target || a.origin !== location.origin || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    moved.current = true;
    history.pushState(null, '', a.href);
  };

  return (
    <div className="main" onClickCapture={navigate}>
      <header className="topbar">
        <h1 className="page-title">Flashcards</h1>
        <div className="topbar-actions">
          <span className="chip warn">Sem conexão</span>
          <Avatar p={Store.me} />
        </div>
      </header>
      <main id="view" className="view" tabIndex={-1}>
        {studying ? <Suspense fallback={null}><FlashStudy /></Suspense> : <SavedDecks version={version} onRetry={leave} />}
      </main>
    </div>
  );
}

function SavedDecks({ version, onRetry }: { version: number; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [decks, setDecks] = useState<Deck[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    Offline.decks().then((d) => { if (on) { setDecks(d); setError(''); } }, (e: Error) => { if (on) setError(e.message); });
    return () => { on = false; };
  }, [version]);

  const today = cardsToday(decks || []);
  return (
    <div className="stack">
      <div className="panel">
        <p style={{ marginTop: 0 }}>
          O servidor não respondeu. Enquanto isso, dá para usar os flashcards guardados neste aparelho; o resto do app volta com a conexão.
        </p>
        <p className="muted small">
          {Offline.savedAt ? 'Cartões atualizados em ' + fmtDateTime(Offline.savedAt) + '. ' : ''}
          {Offline.pending > 0 && plural(Offline.pending, 'resposta espera', 'respostas esperam') + ' a conexão para serem enviadas.'}
        </p>
        <button className="btn" type="button" disabled={busy} onClick={async () => { setBusy(true); await onRetry(); setBusy(false); }}>{busy ? 'Tentando...' : 'Tentar de novo'}</button>
      </div>
      {error ? <p role="alert">{error}</p> : !decks ? <p className="muted">Abrindo seus baralhos...</p> : !decks.length ? <p className="muted">Nenhum baralho guardado.</p> : <>
        <p className="muted small" style={{ margin: 0 }}>{today ? plural(today, 'cartão', 'cartões') + ' para hoje' : 'Tudo em dia por hoje'}</p>
        <ul className="fc-decks">
          {deckRows(decks).map(({ deck, depth }) => {
            const c = deck.counts;
            return (
              <li key={deck.id} className="fc-deck" style={{ '--depth': Math.min(depth, 4) } as React.CSSProperties}>
                <span className="fc-caret" />
                <Link className="fc-deck-main" href={studyHref(deck.id)} prefetch={false}>
                  <span className="fc-deck-name"><span>{deck.name}</span></span>
                  <span className="fc-deck-counts num">
                    {c.newCards + c.learning + c.review ? <>
                      <span className="new"><b>{c.newCards}</b> {c.newCards === 1 ? 'novo' : 'novos'}</span>
                      <span className="learn"><b>{c.learning}</b> aprendendo</span>
                      <span className="rev"><b>{c.review}</b> para revisar</span>
                    </> : <span className="muted">{deck.totalCards ? 'Em dia, ' + plural(deck.totalCards, 'cartão', 'cartões') : 'Sem cartões'}</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </>}
    </div>
  );
}
