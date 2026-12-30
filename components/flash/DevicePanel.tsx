'use client';

/* Flashcards sem internet: liga, desliga e mostra a situação da cópia neste aparelho. */

import { useState } from 'react';
import { ApiError } from '@/lib/api';
import { Store } from '@/lib/store';
import { toast } from '@/lib/toast';
import { useOffline } from '@/lib/useStore';
import { fmtDateTime, plural } from '@/lib/utils';
import { useDialogs } from '../Dialogs';

export function DevicePanel() {
  const off = useOffline();
  const dialogs = useDialogs();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) {
      toast(e instanceof ApiError && e.status === 404 ? 'O servidor ainda não tem os flashcards sem internet. Atualize a API e tente de novo.' : (e as Error).message, 'bad');
    }
    setBusy(false);
  };

  const enable = () => run(async () => { await off.enable(Store.me); toast('Pronto: dá para estudar sem internet neste aparelho.', 'ok'); });
  const disable = () => run(async () => {
    const unsent = await off.beforeLeave();
    if (unsent && !(await dialogs.confirm(plural(unsent, 'resposta ainda não foi enviada', 'respostas ainda não foram enviadas') + ' ao servidor. Desligar apaga o que está guardado neste aparelho. Continuar?', { danger: true, ok: 'Desligar e perder' }))) return;
    await off.erase();
    toast('Desligado. Os cartões continuam no servidor.', 'ok');
  });

  if (!off.enabled) {
    return (
      <section className="panel fc-device">
        <div>
          <h3>Estudar sem internet</h3>
          <p className="muted small">{off.supported
            ? 'Guarda os cartões neste navegador e envia as respostas quando houver conexão. Evite em aparelho compartilhado.'
            : 'Para guardar os cartões neste aparelho, o app precisa ser aberto por um endereço https.'}</p>
        </div>
        {off.supported && <button className="btn" type="button" disabled={busy} onClick={enable}>{busy ? 'Guardando os cartões...' : 'Usar sem internet neste aparelho'}</button>}
      </section>
    );
  }
  const syncing = off.status === 'syncing';
  return (
    <section className="panel fc-device">
      <div>
        <h3>Estudar sem internet {off.reachable ? <span className="chip ok">Ligado</span> : <span className="chip warn">Sem conexão</span>}</h3>
        <p className="muted small">
          {off.savedAt ? 'Cartões atualizados em ' + fmtDateTime(off.savedAt) + '. ' : ''}
          {off.pending > 0 ? plural(off.pending, 'resposta espera', 'respostas esperam') + ' o envio.' : 'Tudo enviado.'}
        </p>
        {off.status === 'error' && <p className="small" role="alert" style={{ color: 'var(--bad)' }}>O servidor recusou a atualização: {off.error}</p>}
      </div>
      <div className="row">
        <button className="btn" type="button" disabled={busy || syncing} onClick={() => run(() => off.refresh())}>{syncing ? 'Atualizando...' : 'Atualizar agora'}</button>
        <button className="btn ghost" type="button" disabled={busy} onClick={disable}>Desligar</button>
      </div>
    </section>
  );
}
