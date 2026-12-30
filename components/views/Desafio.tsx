'use client';

/* Um desafio aberto. O miolo muda conforme a medida: calendário e frequência para dias,
   barras e ritmo para horas, certas e erradas para questões, mira para acertos e
   tijolinhos para sessões. O dia a dia é sempre o de quem está logado: dos rivais o
   servidor só entrega os totais do período. */

import Link from 'next/link';
import { STUDY_TYPES, Store } from '@/lib/store';
import type { ChallengeView } from '@/lib/challenges';
import { byPeriod, byWeek, daily, pace, phaseOf, positions, type DayStat, type Pace, type Placed } from '@/lib/arena';
import { longestStreak, minutesByDate } from '@/lib/progress';
import * as U from '@/lib/utils';
import type { ChallengeMetric, Session } from '@/lib/types';
import { Bars, Donut, HBars, Line, StackBars } from '../charts';
import { Confetti, FrequencyGrid, MonthCalendar, delay } from '../progress';
import { Avatar } from '../ui';

export const METRICS: Record<ChallengeMetric, { label: string; icon: string; hint: string; fmt: (v: number | null) => string }> = {
  minutes: { label: 'Horas', icon: '⏳', hint: 'Quem estuda mais tempo', fmt: (v) => U.fmtMin(v || 0) },
  questions: { label: 'Questões', icon: '🎯', hint: 'Quem resolve mais questões', fmt: (v) => U.fmtNum(v || 0) },
  accuracy: { label: 'Acertos', icon: '🏹', hint: 'Quem tem a melhor pontaria', fmt: (v) => (v === null ? '–' : Math.round(v) + '%') },
  days: { label: 'Dias estudados', icon: '📅', hint: 'Quem aparece em mais dias', fmt: (v) => U.plural(v || 0, 'dia', 'dias') },
  sessions: { label: 'Sessões', icon: '🧱', hint: 'Quem registra mais sessões', fmt: (v) => U.fmtNum(v || 0) },
};
export const metricOf = (m: ChallengeMetric) => METRICS[m] || METRICS.minutes;

export function statusOf(c: ChallengeView) {
  const phase = phaseOf(c);
  if (phase === 'futuro') return '🚦 Começa ' + U.relDay(c.start);
  if (phase === 'andamento') return '⏰ Termina ' + U.relDay(c.end);
  if (!c.ranking) return '🏁 Encerrado';
  const win = positions(c.ranking).filter((r) => r.pos === 1);
  if (!win.length) return '🏁 Encerrado sem pontos';
  return win.length > 1 ? '🤝 Empate: ' + win.map((w) => w.participant.name).join(' e ') : '🏆 Vitória de ' + win[0].participant.name;
}
export const posLabel = (pos: number) => (pos === 1 ? '🥇' : pos === 2 ? '🥈' : pos === 3 ? '🥉' : pos ? pos + 'º' : '–');

interface ViewProps { c: ChallengeView; days: DayStat[]; sessions: Session[]; value: number; p: Pace }

export function Desafio({ c, onRemove }: { c: ChallengeView; onRemove: () => void }) {
  const M = metricOf(c.metric), me = Store.me, today = U.today();
  const rows = positions(c.ranking || []);
  const mine = rows.find((r) => r.participant.id === me.id);
  const phase = phaseOf(c);
  const sessions = Store.sessions({ from: c.start, to: c.end });
  const days = daily(sessions, c.start, c.end);
  const value = mine?.value ?? 0;
  const p = pace(c, value);
  const leader = rows[0];
  const behind = mine && leader ? leader.value - mine.value : 0;
  const won = phase === 'encerrado' && mine?.pos === 1;
  const tied = rows.filter((r) => r.pos === 1).length > 1;
  const View = VIEWS[c.metric] || Horas;

  let line = '';
  if (!c.ranking) line = 'Não foi possível carregar o ranking agora.';
  else if (phase === 'futuro') line = 'Ainda dá tempo de separar o material. A largada é ' + U.relDay(c.start) + '.';
  else if (won) line = tied ? 'Empate no topo! O troféu vai ter que ser dividido.' : 'Você venceu! Pode contar para todo mundo.';
  else if (phase === 'encerrado') line = mine?.pos ? 'Você terminou em ' + mine.pos + 'º. A revanche está a um clique.' : 'Você não pontuou neste. O próximo é seu.';
  else if (!mine?.pos) line = 'Seu primeiro registro coloca você no jogo.';
  else if (mine.pos === 1) line = tied ? 'Empate na liderança. Qualquer registro desempata.' : rows.length > 1 ? 'Você está na frente. Não olhe para trás, olhe para o edital.' : 'Você corre sozinho por enquanto.';
  else line = 'Faltam ' + (c.metric === 'accuracy' ? Math.ceil(behind) + ' pontos' : M.fmt(behind)) + ' para alcançar ' + leader.participant.name + '.';

  return (
    <div className="stack">
      {won && <Confetti />}
      <Link className="btn ghost sm" href="/competicao" style={{ alignSelf: 'flex-start' }}>← Todos os desafios</Link>
      <section className="ch-hero">
        <div className="ch-hero-icon" aria-hidden="true">{M.icon}</div>
        <div className="ch-hero-main">
          <h2>{c.title}</h2>
          <p>{M.label} · de {U.fmtDate(c.start)} a {U.fmtDate(c.end)}{c.goal ? ' · meta: ' + M.fmt(c.goal) : ''}</p>
          <p className="ch-line">{line}</p>
          {phase !== 'futuro' && <div className="ch-time" data-tip={'Dia ' + p.gone + ' de ' + p.days}><i style={{ width: U.pct(p.gone, p.days) + '%' }} /></div>}
          <div className="row"><span className="chip">{statusOf(c)}</span>{phase === 'andamento' && <span className="chip">{p.left === 1 ? 'Último dia' : 'Restam ' + p.left + ' dias, contando hoje'}</span>}</div>
        </div>
        <div className="ch-hero-score">
          <span className="pos">{mine?.pos ? posLabel(mine.pos) : '🎬'}</span>
          <strong className="num">{M.fmt(c.metric === 'accuracy' && !mine?.questions ? null : value)}</strong>
          <small>{mine?.pos ? mine.pos + 'º de ' + rows.length : 'sem posição ainda'}</small>
        </div>
      </section>

      {c.goal > 0 && c.ranking && <GoalBar goal={c.goal} value={value} fmt={M.fmt} />}

      <div className="grid dash">
        <div className="span-8 stack">
          {c.start > today
            ? <section className="panel empty"><h3>🚦 Aguardando a largada</h3><p>Seus números deste desafio aparecem aqui a partir de {U.fmtDate(c.start)}.</p></section>
            : <View c={c} days={days} sessions={sessions} value={value} p={p} />}
        </div>
        <div className="span-4 stack">
          <section className="panel">
            <div className="panel-head"><h2>🏆 Ranking</h2></div>
            {rows.length ? <Ranking c={c} rows={rows} /> : <p className="muted" style={{ margin: 0 }}>Não foi possível carregar o ranking.</p>}
          </section>
          <button className="btn danger sm" style={{ alignSelf: 'flex-start' }} onClick={onRemove}>{c.ownerId === me.id ? 'Excluir desafio' : 'Sair do desafio'}</button>
        </div>
        {rows.length > 0 && <Compare rows={rows} />}
      </div>
    </div>
  );
}

function GoalBar({ goal, value, fmt }: { goal: number; value: number; fmt: (v: number | null) => string }) {
  const pct = Math.floor((value / goal) * 100);
  return (
    <section className="panel ch-goal">
      <div className="row between"><strong>{pct >= 100 ? '🎊 Meta batida!' : '🎯 Sua meta'}</strong><span className="num">{fmt(value)} de {fmt(goal)} ({pct}%)</span></div>
      <div className="bar"><i className="grow-in" style={{ width: Math.min(100, pct) + '%' }} /></div>
    </section>
  );
}

/* ranking com barra na cor de cada pessoa */
export function Ranking({ c, rows, max }: { c: ChallengeView; rows: Placed[]; max?: number }) {
  const M = metricOf(c.metric);
  const scale = Math.max(rows[0]?.value || 0, 1);
  return (
    <ol className="rk">
      {rows.slice(0, max).map((r, i) => (
        <li key={r.participant.id} className={r.participant.id === Store.me.id ? 'me' : ''} style={delay(i)}>
          <span className="pos num">{posLabel(r.pos)}</span>
          <Avatar p={r.participant} size="sm" />
          <span className="nm">{r.participant.name}{r.participant.id === Store.me.id && <small> (você)</small>}</span>
          <strong className="num">{M.fmt(c.metric === 'accuracy' ? (r.accuracy === null ? null : r.value) : r.value)}</strong>
          <span className="track"><i className="grow-in" style={{ width: (r.value / scale) * 100 + '%', background: r.participant.color }} /></span>
        </li>
      ))}
    </ol>
  );
}

/* todos os números de cada participante, não só a medida do desafio */
function Compare({ rows }: { rows: Placed[] }) {
  return (
    <section className="panel span-12">
      <div className="panel-head"><h2>📊 Lado a lado no período</h2></div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Participante</th><th className="r">Tempo</th><th className="r">Dias</th><th className="r">Sessões</th><th className="r">Questões</th><th className="r">Acertos</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.participant.id}>
              <td><span className="who"><Avatar p={r.participant} size="sm" />{r.participant.name}</span></td>
              <td className="r num">{U.fmtMin(r.minutes)}</td><td className="r num">{r.days}</td><td className="r num">{r.sessions}</td><td className="r num">{U.fmtNum(r.questions)}</td>
              <td className="r num">{r.accuracy === null ? '–' : Math.round(r.accuracy * 100) + '%'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

/* ---------- peças das telas por medida ---------- */
function Tiles({ items }: { items: [icon: string, value: string, label: string][] }) {
  return <div className="tiles">{items.map(([icon, v, l], i) => <div key={l} className="tile" style={delay(i)}><span aria-hidden="true">{icon}</span><strong className="num">{v}</strong><small>{l}</small></div>)}</div>;
}
const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="panel"><div className="panel-head"><h2>{title}</h2></div>{children}</section>
);
/* até 31 dias, uma barra por dia; acima disso, por semana */
function buckets(days: DayStat[]) {
  const weekly = days.length > 31;
  const list = weekly ? byWeek(days) : days;
  return { weekly, list, word: weekly ? 'semana' : 'dia', title: (d: DayStat) => (weekly ? 'Semana de ' + U.fmtDate(d.date) : U.fmtDateLong(d.date)) };
}
const bySubject = (sessions: Session[]) => Object.entries(U.groupBy(sessions, (s) => s.subjectId)).map(([id, l]) => {
  const s = Store.subject(id);
  return { id, name: s?.name || 'Sem disciplina', color: s?.color || 'var(--muted)', list: l, ...Store.totals(l) };
});

function Dias({ c, days, sessions, p }: ViewProps) {
  const active = new Set(days.filter((d) => d.sessions).map((d) => d.date));
  const months: string[] = [];
  for (let m = U.monthStart(c.start); m <= c.end; m = U.addMonths(m, 1)) months.push(m);
  const to = c.end < U.today() ? c.end : U.today();
  const all = Store.sessions({ to });
  return (
    <>
      <Tiles items={[
        ['📅', active.size + ' de ' + p.days, 'dias marcados'],
        ['🔥', String(longestStreak(Object.fromEntries([...active].map((d) => [d, 1])))), 'maior sequência no desafio'],
        ['🎫', String(Math.max(0, p.left - (active.has(U.today()) ? 1 : 0))), 'dias ainda em jogo'],
      ]} />
      <Panel title="📅 Calendário do desafio">
        <div className="mcals">{months.map((m) => <MonthCalendar key={m} month={m} from={c.start} to={c.end} done={active} />)}</div>
      </Panel>
      <Panel title="🗓️ Sua frequência">
        <p className="muted small" style={{ marginTop: 0 }}>Seus últimos meses de estudo. Os dias do desafio estão em destaque.</p>
        <FrequencyGrid minutes={minutesByDate(all)} active={new Set([...all, ...sessions].map((s) => s.date))} to={to} weeks={Math.max(30, Math.ceil(p.days / 7) + 1)} goal={Store.settings.dailyGoalMin} range={[c.start, c.end]} />
      </Panel>
    </>
  );
}

function Horas({ c, days, sessions, p }: ViewProps) {
  const b = buckets(days);
  const best = Math.max(...days.map((d) => d.minutes));
  const live = p.left > 0;
  return (
    <>
      <Tiles items={[
        ['⏱️', U.fmtMin(p.perDay), 'por dia, em média'],
        ['🏔️', U.fmtMin(best), 'no seu melhor dia'],
        live ? ['🔮', U.fmtMin(p.projected), 'no fim, nesse ritmo'] : ['🏁', String(days.filter((d) => d.minutes).length), 'dias com estudo'],
        ...(p.needPerDay > 0 ? [['🎯', U.fmtMin(p.needPerDay), 'por dia para bater a meta'] as [string, string, string]] : []),
      ]} />
      <Panel title={'⏳ Tempo por ' + b.word}>
        <Bars minutes label={'Tempo estudado por ' + b.word} fmt={(v) => U.fmtMin(v, { zero: '0' })} goal={c.goal ? Math.round((c.goal / p.days) * (b.weekly ? 7 : 1)) : undefined}
          data={b.list.map((d) => ({ label: U.fmtDateShort(d.date), tipTitle: b.title(d), value: d.minutes, color: 'var(--me-mark)' }))} />
      </Panel>
      <Panel title="📚 Onde o tempo foi parar">
        <Donut centerSub="no desafio" fmt={(v) => U.fmtMin(v)} label="Tempo por disciplina" segments={bySubject(sessions).sort((x, y) => y.minutes - x.minutes).map((s) => ({ label: s.name, value: s.minutes, color: s.color }))} />
      </Panel>
    </>
  );
}

function Questoes({ days, sessions, p }: ViewProps) {
  const b = buckets(days), t = Store.totals(sessions), live = p.left > 0;
  return (
    <>
      <Tiles items={[
        ['✅', U.fmtNum(t.right), 'certas'],
        ['❌', U.fmtNum(t.wrong), 'erradas'],
        ['⚡', U.fmtNum(Math.round(p.perDay)), 'por dia, em média'],
        p.needPerDay > 0 ? ['🎯', U.fmtNum(Math.ceil(p.needPerDay)), 'por dia para bater a meta'] : live ? ['🔮', U.fmtNum(p.projected), 'no fim, nesse ritmo'] : ['🏔️', U.fmtNum(Math.max(...days.map((d) => d.questions))), 'no seu melhor dia'],
      ]} />
      <Panel title={'🎯 Questões por ' + b.word}>
        <StackBars label={'Questões certas e erradas por ' + b.word} unit="questões" series={[{ label: 'Certas', color: 'var(--me-mark)' }, { label: 'Erradas', color: 'var(--line-strong)' }]}
          data={b.list.map((d) => ({ label: U.fmtDateShort(d.date), tipTitle: b.title(d), tip: d.right + ' certas, ' + d.wrong + ' erradas', values: [d.right, d.wrong] }))} />
      </Panel>
      <Panel title="📚 Por disciplina">
        <HBars rows={bySubject(sessions).filter((s) => s.questions).sort((x, y) => y.questions - x.questions).map((s) => ({ label: s.name, value: s.questions, display: U.fmtNum(s.questions), color: s.color, tip: s.accuracy + '% de acertos' }))} />
      </Panel>
    </>
  );
}

function Acertos({ days, sessions }: ViewProps) {
  const b = buckets(days), t = Store.totals(sessions);
  const pct = t.accuracy ?? 0, len = Math.PI * 80;
  const pts = b.list.filter((d) => d.accuracy !== null);
  return (
    <>
      <section className="panel aim">
        <div className="gauge">
          <svg viewBox="0 0 200 116" role="img" aria-label={t.accuracy === null ? 'Sem questões ainda' : pct + '% de acertos'}>
            <path d="M20 104A80 80 0 0 1 180 104" className="track" />
            <path d="M20 104A80 80 0 0 1 180 104" className="fill" strokeDasharray={`${(len * pct) / 100} ${len * 2}`} />
          </svg>
          <div className="num"><strong>{t.accuracy === null ? '–' : pct + '%'}</strong><small>🏹 sua pontaria</small></div>
        </div>
        <Tiles items={[['✅', U.fmtNum(t.right), 'certas'], ['❌', U.fmtNum(t.wrong), 'erradas'], ['💯', String(days.filter((d) => d.questions >= 5 && !d.wrong).length), 'dias sem errar (5+ questões)']]} />
      </section>
      <Panel title={'📈 Pontaria por ' + b.word}>
        {pts.length ? <Line max={100} color="var(--me-mark)" fmt={(v) => Math.round(v) + '%'} label={'Acertos por ' + b.word}
          points={pts.map((d) => ({ label: U.fmtDateShort(d.date), tipTitle: b.title(d), tip: Math.round(d.accuracy!) + '% em ' + U.plural(d.questions, 'questão', 'questões'), value: d.accuracy! }))} />
          : <p className="muted" style={{ margin: 0 }}>Registre questões para ver sua pontaria.</p>}
      </Panel>
      <Panel title="🧭 Onde caprichar">
        <HBars rows={bySubject(sessions).filter((s) => s.questions).sort((x, y) => x.accuracy! - y.accuracy!).map((s) => ({ label: s.name, value: s.accuracy!, display: s.accuracy + '%', color: s.color, tip: s.right + ' de ' + s.questions }))} />
      </Panel>
    </>
  );
}

function Sessoes({ days, sessions, p }: ViewProps) {
  const periods = byPeriod(sessions), t = Store.totals(sessions);
  const timed = U.sum(periods, (x) => x.count), top = Math.max(...periods.map((x) => x.count));
  const b = buckets(days);
  const bySession = U.groupBy(sessions, (s) => (b.weekly ? U.weekStart(s.date) : s.date));
  const every = Math.ceil(b.list.length / 10);
  return (
    <>
      <Tiles items={[['🧱', U.fmtNum(t.sessions), 'sessões no muro'], ['⏱️', U.fmtMin(t.sessions ? t.minutes / t.sessions : 0), 'por sessão, em média'], ['⚡', p.perDay.toLocaleString('pt-BR', { maximumFractionDigits: 1 }), 'sessões por dia']]} />
      <Panel title={'🧱 Seu muro de sessões por ' + b.word}>
        <p className="muted small" style={{ marginTop: 0 }}>Cada tijolo é uma sessão, na cor da disciplina.</p>
        <div className="wall">
          {b.list.map((d, i) => (
            <div key={d.date} className="col">
              {(bySession[b.weekly ? U.weekStart(d.date) : d.date] || []).map((s, k) => (
                <i key={s.id} style={{ background: Store.subject(s.subjectId)?.color || 'var(--muted)', ...delay(i + k) }} data-tip-title={Store.subject(s.subjectId)?.name || 'Sem disciplina'}
                  data-tip={U.fmtDateShort(s.date) + ', ' + (s.minutes ? U.fmtMin(s.minutes) : 'só questões') + ', ' + (STUDY_TYPES.find((x) => x.id === s.type)?.label || 'Estudo')} />
              ))}
              <small>{i % every === 0 ? U.fmtDateShort(d.date) : ''}</small>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="🕰️ Em que horas você rende">
        {timed ? <>
          <div className="tiles">{periods.map((x) => <div key={x.id} className={'tile' + (x.count === top ? ' best' : '')}><span aria-hidden="true">{x.icon}</span><strong className="num">{x.count}</strong><small>{x.label}</small></div>)}</div>
          {timed < sessions.length && <p className="muted small" style={{ marginBottom: 0 }}>{U.plural(sessions.length - timed, 'sessão sem hora de início ficou', 'sessões sem hora de início ficaram')} de fora.</p>}
        </> : <p className="muted" style={{ margin: 0 }}>Informe a hora de início ao registrar para ver este quadro. Pelo cronômetro, ela já vai preenchida.</p>}
      </Panel>
    </>
  );
}

const VIEWS: Record<ChallengeMetric, (p: ViewProps) => React.ReactNode> = { days: Dias, minutes: Horas, questions: Questoes, accuracy: Acertos, sessions: Sessoes };
