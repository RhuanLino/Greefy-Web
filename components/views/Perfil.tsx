'use client';

/* Perfil da conta logada: nível, semana, constância, de onde vem o XP e medalhas */

import Link from 'next/link';
import { Store } from '@/lib/store';
import { useStore } from '@/lib/useStore';
import { RANKS, currentStreak, longestStreak, minutesByDate, streakMessage, weekDays, xpForLevel, xpParts } from '@/lib/progress';
import { byWeek, daily } from '@/lib/arena';
import * as U from '@/lib/utils';
import { useDialogs } from '../Dialogs';
import { Icon } from '../Icon';
import { Bars, HBars } from '../charts';
import { FrequencyGrid, LevelRing, MeScope, MedalGallery, MedalTally, WeekStrip, XpBar } from '../progress';

export function Perfil() {
  useStore();
  const dialogs = useDialogs();
  if (!Store.loaded || !Store.me) return null;
  const me = Store.me, d = Store.d, today = U.today();
  const info = Store.level(), ach = Store.achievements();
  const t = Store.totals(d.sessions);
  const by = minutesByDate(d.sessions);
  const streak = currentStreak(by);
  const parts = xpParts(d).sort((a, b) => b.xp - a.xp);
  const weeks = byWeek(daily(d.sessions, U.addDays(U.weekStart(today), -7 * 11), today));

  return (
    <MeScope className="stack">
      <section className="me-hero">
        <LevelRing p={me} info={info} size={132} />
        <div className="me-hero-main">
          <span className="me-rank">{info.rank.icon} {info.rank.title}</span>
          <h2>{me.name}</h2>
          <p>Nível {info.level} · {U.fmtNum(info.xp)} XP no total{me.createdAt ? ' · no Greefy desde ' + U.fmtDate(U.toISO(new Date(me.createdAt))) : ''}</p>
          <XpBar info={info} />
          <div className="row" style={{ marginTop: 12 }}><MedalTally list={ach} /></div>
        </div>
        <div className="me-hero-side">
          <button className="btn" onClick={() => dialogs.openProfile()}><Icon name="edit" />Editar perfil</button>
          <Link className="btn" href="/competicao"><Icon name="trofeu" />Desafios</Link>
        </div>
      </section>

      <section className="stat-strip">
        <div className="stat"><span className="label">⏳ Tempo total</span><span className="value">{U.fmtMin(t.minutes)}</span><span className="sub">{U.plural(t.sessions, 'sessão', 'sessões')}</span></div>
        <div className="stat"><span className="label">🎯 Questões</span><span className="value">{U.fmtNum(t.questions)}</span><span className="sub">{t.accuracy === null ? 'nenhuma ainda' : t.accuracy + '% de acertos'}</span></div>
        <div className="stat"><span className="label">🔥 Dias seguidos</span><span className="value">{streak}</span><span className="sub">Recorde: {U.plural(longestStreak(by), 'dia', 'dias')}</span></div>
        <div className="stat"><span className="label">📅 Dias estudados</span><span className="value">{U.fmtNum(t.days)}</span><span className="sub">desde o começo</span></div>
      </section>

      <div className="grid dash">
        <section className="panel span-5">
          <div className="panel-head"><h2>📆 Sua semana</h2></div>
          <WeekStrip days={weekDays(by)} />
          <p className="small" style={{ margin: '14px 0 0' }}>{streakMessage(streak, by[today] > 0)}</p>
        </section>
        <section className="panel span-7">
          <div className="panel-head"><h2>📈 Últimas 12 semanas</h2></div>
          <Bars minutes height={180} label="Tempo estudado por semana" fmt={(v) => U.fmtMin(v, { zero: '0' })} goal={Store.settings.weeklyGoalMin}
            data={weeks.map((w) => ({ label: U.fmtDateShort(w.date), tipTitle: 'Semana de ' + U.fmtDate(w.date), value: w.minutes, color: 'var(--me-mark)' }))} />
        </section>

        <section className="panel span-12">
          <div className="panel-head"><h2>🗓️ Um ano de constância</h2></div>
          <FrequencyGrid minutes={by} goal={Store.settings.dailyGoalMin} />
        </section>

        <section className="panel span-7">
          <div className="panel-head"><h2>✨ De onde vem o seu XP</h2></div>
          {info.xp
            ? <HBars rows={parts.map((p) => ({ label: p.icon + ' ' + p.label, value: p.xp, display: U.fmtNum(p.xp), color: 'var(--me-mark)', tip: p.rule }))} />
            : <p className="muted" style={{ margin: 0 }}>Registre o primeiro estudo para começar a ganhar XP.</p>}
          <details className="xp-rules"><summary>Quanto vale cada coisa</summary><ul>{parts.map((p) => <li key={p.id}>{p.icon} {p.label}: {p.rule}</li>)}</ul></details>
        </section>
        <section className="panel span-5">
          <div className="panel-head"><h2>🛤️ Caminho dos títulos</h2></div>
          <ol className="ranks">
            {RANKS.map((r) => (
              <li key={r.from} className={r === info.rank ? 'on' : info.level >= r.from ? 'ok' : ''} aria-current={r === info.rank ? 'step' : undefined}>
                <span className="ic" aria-hidden="true">{r.icon}</span>
                <span className="grow">{r.title}{r === info.rank && <small> (você está aqui)</small>}</span>
                <span className="muted small num" data-tip={U.fmtNum(xpForLevel(r.from)) + ' XP'}>nível {r.from}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel span-12">
          <div className="panel-head"><h2>🏅 Conquistas</h2></div>
          <MedalGallery list={ach} />
        </section>
      </div>
    </MeScope>
  );
}
