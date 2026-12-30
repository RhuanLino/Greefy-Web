'use client';

/* Peças de progresso usadas no perfil, nos desafios e nas comemorações:
   anel de nível, semana com ✓, quadradinhos de frequência, calendário e medalhas.
   As cores saem da cor do perfil (--me), definida por <MeScope>. */

import { useEffect, useRef, useState } from 'react';
import { PROFILE_COLORS, Store } from '@/lib/store';
import * as U from '@/lib/utils';
import type { LevelInfo, WeekDay } from '@/lib/progress';
import { CATEGORIES, MEDALS, medalCount, type AchievementView, type Category, type Medal } from '@/lib/achievements';
import type { Persona } from '@/lib/types';

/* tudo dentro usa a cor escolhida no perfil logado */
export function MeScope({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={'me-scope ' + className} style={{ '--me': Store.me.color || PROFILE_COLORS[0] } as React.CSSProperties}>{children}</div>;
}

/* posição na animação em cascata */
export const delay = (i: number) => ({ '--i': i }) as React.CSSProperties;

export function LevelRing({ p, info, size = 96 }: { p: Persona; info: LevelInfo; size?: number }) {
  const R = 46, C = 2 * Math.PI * R;
  return (
    <div className="lv-ring" style={{ width: size, height: size, fontSize: size * 0.42 }} role="img" aria-label={'Nível ' + info.level + ', ' + info.pct + '% até o próximo'}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={R} className="track" />
        <circle cx="50" cy="50" r={R} className="fill" strokeDasharray={`${(C * info.pct) / 100} ${C}`} transform="rotate(-90 50 50)" />
      </svg>
      <span className="face" aria-hidden="true">{p.emoji || U.initials(p.name)}</span>
      <span className="lv" aria-hidden="true">{info.level}</span>
    </div>
  );
}

export function XpBar({ info, from }: { info: LevelInfo; from?: number }) {
  return (
    <div className="xp">
      <div className="bar"><i key={info.level} className="grow-in" style={{ width: info.pct + '%', '--from': (from ?? 0) + '%' } as React.CSSProperties} /></div>
      <div className="xp-meta num"><span>{U.fmtNum(info.into)} / {U.fmtNum(info.need)} XP</span><span>faltam {U.fmtNum(info.left)} para o nível {info.level + 1}</span></div>
    </div>
  );
}

const STATE = { done: 'estudado', missed: 'sem estudo', today: 'hoje, ainda sem estudo', future: 'ainda não chegou' };
export function WeekStrip({ days }: { days: WeekDay[] }) {
  return (
    <ol className="week-strip">
      {days.map((d, i) => (
        <li key={d.date} className={d.state} style={delay(i)} aria-label={d.name + ': ' + STATE[d.state]}
          data-tip-title={U.fmtDateLong(d.date)} data-tip={d.minutes ? U.fmtMin(d.minutes) + ' estudados' : STATE[d.state]}>
          <span className="day" aria-hidden="true">{d.label}</span>
          <span className="mark" aria-hidden="true">{d.state === 'done' ? '✓' : d.state === 'today' ? '⏰' : d.state === 'missed' ? '–' : ''}</span>
        </li>
      ))}
    </ol>
  );
}

/* Quadradinhos de frequência: colunas = semanas, linhas = dias. range destaca um período. */
export function FrequencyGrid({ minutes, active, to = U.today(), weeks = 53, goal, range }: {
  minutes: Record<string, number>; active?: Set<string>; to?: string; weeks?: number; goal: number; range?: [string, string];
}) {
  const ref = useRef<HTMLDivElement>(null);
  // no celular começa mostrando as semanas mais recentes
  useEffect(() => { const el = ref.current; if (el) el.scrollLeft = el.scrollWidth; }, [to, weeks]);
  const today = U.today();
  const start = U.addDays(U.weekStart(to), -7 * (weeks - 1));
  const cols = Array.from({ length: weeks }, (_, w) => U.addDays(start, w * 7));
  const cells = cols.flatMap((c) => U.range(c, U.addDays(c, 6)));
  const level = (d: string) => {
    const m = minutes[d] || 0;
    if (m <= 0) return active?.has(d) ? 1 : 0;
    return m < goal * 0.25 ? 1 : m < goal * 0.6 ? 2 : m < goal ? 3 : 4;
  };
  // o nome do primeiro mês só cabe se ele tiver três semanas à mostra
  const newMonth = (i: number) => (i === 0 ? cols[2]?.slice(5, 7) === cols[0].slice(5, 7) : cols[i].slice(5, 7) !== cols[i - 1].slice(5, 7));
  const studied = cells.filter((d) => level(d) > 0).length;
  return (
    <>
      <div className="freq" ref={ref} role="img" aria-label={U.plural(studied, 'dia estudado', 'dias estudados') + ' em ' + weeks + ' semanas'}>
        <div className="freq-months" aria-hidden="true">
          {cols.map((c, i) => <span key={c}>{newMonth(i) ? U.MONTHS_SHORT[Number(c.slice(5, 7)) - 1] : ''}</span>)}
        </div>
        <div className="freq-cells">
          {cells.map((d) => {
            const out = !!range && (d < range[0] || d > range[1]);
            const m = minutes[d] || 0;
            return (
              <i key={d} data-l={level(d)} className={(d > today ? 'future' : '') + (out ? ' out' : '') + (d === today ? ' today' : '')}
                data-tip-title={U.fmtDateLong(d)} data-tip={m ? U.fmtMin(m) + ' estudados' : active?.has(d) ? 'Estudo sem tempo registrado' : d > today ? 'Ainda não chegou' : 'Sem estudo'} />
            );
          })}
        </div>
      </div>
      <div className="freq-legend">
        <span>Menos</span>{[0, 1, 2, 3, 4].map((l) => <i key={l} data-l={l} />)}<span>Mais (meta do dia: {U.fmtMin(goal)})</span>
      </div>
    </>
  );
}

/* Calendário de um mês, com os dias feitos dentro do período */
export function MonthCalendar({ month, from, to, done }: { month: string; from: string; to: string; done: Set<string> }) {
  const today = U.today();
  const pad = (U.weekday(month) + 6) % 7;
  return (
    <div className="mcal">
      <strong>{U.fmtMonth(month)}</strong>
      <div className="mcal-grid">
        {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((x, i) => <span key={i} className="wd" aria-hidden="true">{x}</span>)}
        {Array.from({ length: pad }, (_, i) => <span key={'p' + i} />)}
        {U.range(month, U.monthEnd(month)).map((d) => {
          const out = d < from || d > to, ok = !out && done.has(d);
          const state = out ? 'out' : ok ? 'done' : d > today ? 'future' : d === today ? 'today' : 'missed';
          return (
            <span key={d} className={'md ' + state} aria-label={U.fmtDateLong(d) + (out ? ', fora do desafio' : ok ? ', estudado' : d > today ? '' : ', sem estudo')}>
              {Number(d.slice(8))}{ok && <b aria-hidden="true">✓</b>}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- medalhas ---------- */
export function MedalTally({ list }: { list: AchievementView[] }) {
  const c = medalCount(list);
  return (
    <div className="tally">
      {(['diamante', 'ouro', 'prata', 'bronze', 'especial'] as Medal[]).map((m) => (
        <span key={m} data-tip={MEDALS[m].label} aria-label={c[m] + ' de ' + MEDALS[m].label.toLowerCase()}><span aria-hidden="true">{MEDALS[m].icon}</span><b className="num">{c[m]}</b></span>
      ))}
    </div>
  );
}

export function MedalCard({ a, i = 0 }: { a: AchievementView; i?: number }) {
  const best = a.tiers.filter((t) => t.ok).pop();
  const single = a.tiers.length === 1;
  return (
    <article className={'medal ' + (a.medal || 'locked')} style={delay(i % 12)}>
      <div className="medal-top">
        <span className="disc" aria-hidden="true">{a.icon}</span>
        <div>
          <h3>{a.name}</h3>
          <p>{a.desc}</p>
        </div>
      </div>
      {single
        ? <div className="medal-state">{a.medal ? <>{MEDALS.especial.icon} Conquistada</> : <>🔒 Ainda não</>}</div>
        : <>
          <div className="medal-state">{best ? <>{MEDALS[best.medal].icon} {best.title}</> : <>🔒 Sem medalha ainda</>}</div>
          {a.next ? <>
            <div className="bar thin"><i className="grow-in" style={{ width: a.pct + '%' }} /></div>
            <div className="medal-next num">{a.progress} para {MEDALS[a.next.medal].icon}</div>
          </> : <div className="medal-next">✨ Família completa</div>}
          <details>
            <summary>Ver as {a.tiers.length} medalhas</summary>
            <ul>{a.tiers.map((t) => (
              <li key={t.id} className={t.ok ? 'ok' : ''}><span aria-hidden="true">{MEDALS[t.medal].icon}</span><span><strong>{t.title}</strong><br />{MEDALS[t.medal].label}: {t.goal}</span><span className="tick">{t.ok ? '✓' : ''}<span className="sr-only">{t.ok ? 'conquistada' : 'pendente'}</span></span></li>
            ))}</ul>
          </details>
        </>}
    </article>
  );
}

export function MedalGallery({ list }: { list: AchievementView[] }) {
  const [cat, setCat] = useState<Category | 'todas'>('todas');
  const total = U.sum(list, (a) => a.tiers.length), got = U.sum(list, (a) => a.tiers.filter((t) => t.ok).length);
  const shown = list.filter((a) => cat === 'todas' || a.cat === cat);
  return (
    <>
      <div className="row between" style={{ marginBottom: 14 }}>
        <div><strong className="num">{got} de {total}</strong> <span className="muted">medalhas</span></div>
        <MedalTally list={list} />
      </div>
      <div className="seg" style={{ marginBottom: 14 }}>
        <button className={cat === 'todas' ? 'on' : ''} aria-pressed={cat === 'todas'} onClick={() => setCat('todas')}>🏅 Todas</button>
        {(Object.keys(CATEGORIES) as Category[]).map((k) => <button key={k} className={cat === k ? 'on' : ''} aria-pressed={cat === k} onClick={() => setCat(k)}>{CATEGORIES[k].icon} {CATEGORIES[k].label}</button>)}
      </div>
      <div className="medals" key={cat}>{shown.map((a, i) => <MedalCard key={a.id} a={a} i={i} />)}</div>
    </>
  );
}

/* confete: posições fixas por índice, para não mudar a cada desenho */
const BITS = ['🎉', '⭐', '✨', '📚', '✏️', '🎊'];
export function Confetti({ n = 26 }: { n?: number }) {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} style={{ left: ((i * 37) % 100) + '%', '--d': ((i * 13) % 10) / 10 + 's', '--t': 2.2 + ((i * 7) % 12) / 10 + 's', '--r': ((i * 71) % 720) - 360 + 'deg' } as React.CSSProperties}>
          {i % 3 ? <i data-c={i % 4} /> : BITS[(i / 3) % BITS.length]}
        </span>
      ))}
    </div>
  );
}
