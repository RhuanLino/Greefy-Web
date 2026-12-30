'use client';

/* Comemorações por cima de qualquer tela: estudo concluído (com a semana e o XP)
   e passagem de nível. Quem decide o que comemorar é lib/celebrate.ts. */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { STUDY_TYPES, Store } from '@/lib/store';
import { watchProgress, type Celebration as Event } from '@/lib/celebrate';
import { MEDALS, type Earned } from '@/lib/achievements';
import { currentStreak, doneTitle, levelMessage, minutesByDate, streakMessage, weekDays } from '@/lib/progress';
import { toast } from '@/lib/toast';
import * as U from '@/lib/utils';
import { Confetti, MeScope, WeekStrip, XpBar, delay } from './progress';
import { subjectName, topicName } from './ui';

const leveled = (c: Event) => c.after.level > c.before.level;

export function Celebration() {
  const [queue, setQueue] = useState<{ id: number; c: Event }[]>([]);
  useEffect(() => {
    let id = 0;
    return watchProgress((c) => {
      // medalha fora de um registro (tópico marcado, redação...): só um aviso, sem parar a pessoa
      if (!c.sessions.length && !leveled(c)) { c.medals.forEach((m) => toast(m.icon + ' Nova medalha: ' + m.title + ' ' + MEDALS[m.medal].icon, 'mark')); return; }
      setQueue((q) => [...q, { id: ++id, c }]);
    });
  }, []);
  const next = useCallback(() => setQueue((q) => q.slice(1)), []);
  return queue.length ? <Screen key={queue[0].id} c={queue[0].c} onClose={next} /> : null;
}

function Screen({ c, onClose }: { c: Event; onClose: () => void }) {
  const [stage, setStage] = useState<'done' | 'level'>(c.sessions.length ? 'done' : 'level');
  const more = stage === 'done' && leveled(c);
  const go = useCallback(() => { if (more) setStage('level'); else onClose(); }, [more, onClose]);
  const box = useRef<HTMLDivElement>(null);

  // foco no botão principal ao abrir e de volta ao fechar; Esc avança
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    return () => { if (back?.isConnected) back.focus(); };
  }, []);
  useEffect(() => {
    const t = setTimeout(() => box.current?.querySelector<HTMLElement>('.btn.primary')?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      // capture + stop: o Esc não pode fechar também o diálogo que espera embaixo (concluir bloco)
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); go(); }
      if (e.key !== 'Tab') return;
      const list = [...(box.current?.querySelectorAll<HTMLElement>('button, a[href]') || [])];
      const i = list.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { clearTimeout(t); document.removeEventListener('keydown', onKey, true); };
  }, [go]);

  return (
    <MeScope>
      <div className="modal-backdrop top cele-back">
        <Confetti key={stage} n={stage === 'level' ? 40 : 24} />
        <div ref={box} className={'cele ' + stage} role="dialog" aria-modal="true" aria-labelledby="cele-title">
          {stage === 'done' ? <Done c={c} /> : <LevelUp c={c} />}
          <div className="cele-foot">
            {stage === 'level' && <Link className="btn lg" href="/perfil" onClick={onClose}>Ver meu perfil</Link>}
            <button className="btn primary lg" onClick={go}>{more ? 'Tem mais uma coisa… 👀' : 'Continuar'}</button>
          </div>
        </div>
      </div>
    </MeScope>
  );
}

function Medals({ list }: { list: Earned[] }) {
  if (!list.length) return null;
  return (
    <ul className="cele-medals">
      {list.map((m, i) => (
        <li key={m.id} className={m.medal} style={delay(i + 4)}>
          <span className="disc" aria-hidden="true">{m.icon}</span>
          <span><small>Nova medalha {MEDALS[m.medal].icon}</small><strong>{m.title}</strong>{m.medal !== 'especial' && <small>{m.goal}</small>}</span>
        </li>
      ))}
    </ul>
  );
}

function Done({ c }: { c: Event }) {
  const s = c.sessions[c.sessions.length - 1];
  const by = minutesByDate(Store.d.sessions);
  const streak = currentStreak(by), today = U.today();
  const { icon, title } = doneTitle(Store.d.sessions.length - 1);
  const minutes = U.sum(c.sessions, (x) => x.minutes), right = U.sum(c.sessions, (x) => x.right), q = right + U.sum(c.sessions, (x) => x.wrong);
  const facts = [minutes ? '⏱️ ' + U.fmtMin(minutes) : '', q ? '🎯 ' + right + ' de ' + U.plural(q, 'questão', 'questões') : '', '📖 ' + (STUDY_TYPES.find((t) => t.id === s.type)?.label || 'Estudo')].filter(Boolean);
  return (
    <>
      <div className="cele-icon" aria-hidden="true">{icon}</div>
      <h2 id="cele-title">{title}</h2>
      <p className="cele-what"><strong>{subjectName(s.subjectId)}</strong>{topicName(s.subjectId, s.topicId) && <><br />{topicName(s.subjectId, s.topicId)}</>}</p>
      <div className="cele-facts">{facts.map((f) => <span key={f} className="chip">{f}</span>)}{c.xp > 0 && <span className="chip xp-chip">+{U.fmtNum(c.xp)} XP</span>}</div>
      <WeekStrip days={weekDays(by, s.date)} />
      <p className="cele-streak"><span className="flame" aria-hidden="true">🔥</span> {U.weekStart(s.date) !== U.weekStart(today) && <>Semana de {U.fmtDateShort(U.weekStart(s.date))}. </>}{streakMessage(streak, by[today] > 0)}</p>
      <Medals list={c.medals} />
      {!leveled(c) && <div className="cele-xp"><span className="small"><strong>Nível {c.after.level}</strong> {c.after.rank.icon} {c.after.rank.title}</span><XpBar info={c.after} from={c.before.pct} /></div>}
    </>
  );
}

function LevelUp({ c }: { c: Event }) {
  const { after, before } = c;
  const msg = levelMessage(after.level);
  return (
    <>
      <div className="cele-badge" aria-hidden="true"><i className="rays" /><span className="shield"><small>nível</small><b className="num">{after.level}</b></span></div>
      <h2 id="cele-title">Você chegou ao nível {after.level}!</h2>
      {after.rank.from !== before.rank.from && <p className="cele-rank">Novo título: <strong>{after.rank.icon} {after.rank.title}</strong></p>}
      <p className="cele-msg"><span aria-hidden="true">{msg.icon}</span> {msg.text}</p>
      {!c.sessions.length && <Medals list={c.medals} />}
      <XpBar info={after} />
    </>
  );
}
