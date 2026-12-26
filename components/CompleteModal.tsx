'use client';

/* "Concluir bloco": pergunta se o tópico (ou quais partes do roteiro) terminou e avança a fila.
   Usado no Estudar agora e depois de registrar o tempo do cronômetro. */

import { useState } from 'react';
import { Store } from '@/lib/store';
import { toast } from '@/lib/toast';
import * as U from '@/lib/utils';
import * as C from '@/lib/cycle';
import type { Plan } from '@/lib/types';
import { pendingSteps } from '@/lib/roteiro';
import { blockTitle } from './CycleDialogs';
import { Modal, subjectName, topicName } from './ui';

export type BlockResult = ReturnType<typeof Store.completeCycleBlock>;

export function CompleteModal({ plan, topicId, topicOnly, cancelLabel = 'Cancelar', createReviews, onClose, onDone }: {
  plan: Plan;
  /* tópico estudado; sem informar, o do ponteiro da disciplina. '' = nenhum */
  topicId?: string;
  /* disciplina do tópico estudado fora do bloco da vez: pergunta só do tópico e não mexe na fila */
  topicOnly?: string;
  cancelLabel?: string;
  createReviews?: boolean;
  onClose: () => void;
  onDone: (r: BlockResult) => void;
}) {
  const st = Store.cycleState(plan.id)!;
  const block = st.items[st.currentIndex];
  const subjectId = topicOnly || (block?.kind === 'subject' ? block.subjectId : '');
  const found = topicId === undefined ? C.topicPointer(Store.subject(subjectId)) : topicId ? Store.topic(subjectId, topicId) : null;
  const topic = found && !found.teoria ? found : null;
  const pending = pendingSteps(topic);
  const [picked, setPicked] = useState(() => new Set(pending.slice(0, 1).map((x) => x.id)));

  const finish = (topicFinished: boolean) => {
    const stepIds = [...picked];
    const opts = { topicId: topic?.id, topicFinished, stepIds, createReviews };
    const days = Store.fixedIntervals().join(', ');
    const res = topicOnly ? null : Store.completeCycleBlock(plan.id, opts);
    const done = topicOnly ? Store.finishTopic(plan.id, topicOnly, opts).topicFinished : res?.topicFinished;
    const reviews = createReviews === false ? '' : days ? ' Revisões em ' + days + ' dias.' : ' Primeira revisão amanhã; as seguintes acompanham seus acertos.';
    if (done) toast('Tópico estudado.' + reviews, 'ok');
    else if (pending.length && stepIds.length) toast(U.plural(stepIds.length, 'parte concluída', 'partes concluídas') + '.' + reviews, 'ok');
    else if (res && !res.loopFinished) { const now = Store.cycleState(plan.id)!; toast('Bloco concluído. Próximo: ' + blockTitle(now.items[now.currentIndex]) + '.', 'ok'); }
    onDone(res);
    return false;
  };

  const title = topicOnly ? 'Concluir tópico' : 'Concluir bloco';
  if (!topic) {
    return (
      <Modal title={title} onClose={onClose} actions={[{ label: cancelLabel }, { label: 'Concluir e avançar', cls: 'primary', onClick: () => finish(false) }]}>
        <p style={{ margin: 0 }}>Marcar o bloco <strong>{block && blockTitle(block)}</strong> como feito e seguir para o próximo da fila?</p>
      </Modal>
    );
  }
  if (pending.length) {
    const pick = (id: string, v: boolean) => { const n = new Set(picked); if (v) n.add(id); else n.delete(id); setPicked(n); };
    return (
      <Modal title={title} onClose={onClose} actions={[{ label: cancelLabel }, { label: topicOnly ? 'Salvar partes' : 'Concluir bloco', cls: 'primary', onClick: () => finish(false) }]}>
        <p style={{ marginTop: 0 }}>Quais partes de <strong>{topicName(subjectId, topic.id)}</strong> você estudou{topicOnly ? '' : ' neste bloco'}?</p>
        <div style={{ maxHeight: 320, overflowY: 'auto' }}>
          {pending.map((x) => (
            <div key={x.id}>
              <label className="check" style={{ padding: '4px 0' }}><input type="checkbox" checked={picked.has(x.id)} onChange={(e) => pick(x.id, e.target.checked)} /> {x.name}</label>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Se não terminou nenhuma, deixe desmarcado: a parte continua para o próximo bloco. Com todas feitas, o tópico fica estudado.</p>
      </Modal>
    );
  }
  return (
    <Modal title={title} onClose={onClose} actions={topicOnly ? [
      { label: 'Ainda não terminei' },
      { label: 'Terminei o tópico', cls: 'primary', onClick: () => finish(true) },
    ] : [
      { label: cancelLabel, left: true },
      { label: 'Ainda não terminei', onClick: () => finish(false) },
      { label: 'Terminei o tópico', cls: 'primary', onClick: () => finish(true) },
    ]}>
      <p style={{ marginTop: 0 }}>Você terminou o tópico <strong>{topicName(subjectId, topic.id)}</strong>?</p>
      <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
        <li><strong>Terminei</strong>: o tópico fica estudado{topicOnly ? '' : ', o bloco é concluído'} e as revisões são agendadas.</li>
        <li><strong>Ainda não</strong>: {topicOnly ? 'o tópico continua em aberto.' : <>o bloco é concluído, e o próximo de {subjectName(subjectId)} continua neste tópico.</>}</li>
        {!topicOnly && cancelLabel !== 'Cancelar' && <li><strong>{cancelLabel}</strong>: o bloco e o tópico continuam em aberto. O tempo já foi registrado.</li>}
      </ul>
    </Modal>
  );
}
