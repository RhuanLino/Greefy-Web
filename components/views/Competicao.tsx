'use client';

/* Competição entre contas: desafios com ranking (calculado pela API a partir das sessões
   de cada participante), leaderboard entre rivais, conquistas e os seus números.
   Os rivais são outras contas, convidadas pelo e-mail ao criar o desafio.
   As cores seguem a cor do perfil logado. */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Store } from '@/lib/store';
import { useStore } from '@/lib/useStore';
import { Challenges, useChallenges, type ChallengeView } from '@/lib/challenges';
import { closest } from '@/lib/achievements';
import { POINTS, POINTS_JOIN, byWeek, daily, leaderboard, phaseOf, positions, type ChallengePhase, type LeaderRow } from '@/lib/arena';
import { streakMessage, weekDays } from '@/lib/progress';
import { toast } from '@/lib/toast';
import * as U from '@/lib/utils';
import type { ChallengeMetric } from '@/lib/types';
import { useDialogs } from '../Dialogs';
import { Icon } from '../Icon';
import { Bars, Donut } from '../charts';
import { FrequencyGrid, LevelRing, MeScope, MedalCard, MedalGallery, MedalTally, WeekStrip, XpBar, delay } from '../progress';
import { Avatar, Modal } from '../ui';
import { Desafio, METRICS, Ranking, metricOf, posLabel, statusOf } from './Desafio';

const METRIC_KEYS = Object.keys(METRICS) as ChallengeMetric[];

type Tab = 'desafios' | 'ranking' | 'conquistas' | 'numeros';
const TABS: [Tab, string][] = [['desafios', '⚔️ Desafios'], ['ranking', '🏆 Leaderboard'], ['conquistas', '🏅 Conquistas'], ['numeros', '📊 Meus números']];
type Period = 'semana' | 'mes' | 'total';
const PERIODS: [Period, string][] = [['semana', 'Semana'], ['mes', 'Mês'], ['total', 'Total']];

/* aba e filtro lembrados ao trocar de tela */
const memo: { tab: Tab; period: Period } = { tab: 'desafios', period: 'semana' };

export function Competicao() {
  useStore();
  const ch = useChallenges(true);
  const dialogs = useDialogs();
  const router = useRouter();
  const openId = useSearchParams().get('desafio');
  const [tab, setTab] = useState<Tab>(memo.tab);
  const [newChallenge, setNewChallenge] = useState(false);
  useEffect(() => { memo.tab = tab; }, [tab]);

  if (!Store.loaded || !Store.me) return null;

  const remove = async (c: ChallengeView) => {
    const mine = c.ownerId === Store.me.id;
    const ok = await dialogs.confirm(mine ? 'Excluir este desafio para todos os participantes?' : 'Sair deste desafio?', { danger: true, ok: mine ? 'Excluir' : 'Sair' });
    if (!ok) return;
    try {
      await (mine ? Challenges.remove(c.id) : Challenges.leave(c.id));
      toast(mine ? 'Desafio excluído.' : 'Você saiu do desafio.');
      router.replace('/competicao');
    } catch (err) { toast((err as Error).message, 'bad'); }
  };

  if (openId) {
    const c = ch.list?.find((x) => x.id === openId);
    return (
      <MeScope>
        {c ? <Desafio key={c.id} c={c} onRemove={() => remove(c)} /> : (
          <section className="panel empty">
            <h3>{ch.list ? 'Desafio não encontrado' : ch.error ? 'Não foi possível carregar o desafio' : 'Carregando desafio...'}</h3>
            {ch.list ? <p>Ele pode ter sido excluído por quem criou.</p> : ch.error && <p>{ch.error}</p>}
            {(ch.list || ch.error) && <Link className="btn" href="/competicao">Ver todos os desafios</Link>}
          </section>
        )}
      </MeScope>
    );
  }

  return (
    <MeScope className="stack">
      <Hero />
      <div className="toolbar" style={{ margin: 0 }}>
        <div className="seg">{TABS.map(([v, l]) => <button key={v} className={tab === v ? 'on' : ''} aria-pressed={tab === v} onClick={() => setTab(v)}>{l}</button>)}</div>
        <span className="spacer" />
        {(tab === 'desafios' || tab === 'ranking') && <button className="btn" disabled={ch.loading} onClick={() => Challenges.load(true)}>{ch.loading ? 'Atualizando...' : 'Atualizar'}</button>}
        <button className="btn primary" onClick={() => setNewChallenge(true)}><Icon name="plus" />Novo desafio</button>
      </div>

      {(tab === 'desafios' || tab === 'ranking') && !ch.list && (
        <section className="panel"><p className={ch.error ? '' : 'muted'} style={{ margin: 0, color: ch.error ? 'var(--bad)' : undefined }}>{ch.error ? 'Não foi possível carregar os desafios: ' + ch.error : 'Carregando desafios...'}</p></section>
      )}
      {tab === 'desafios' && ch.list && <List list={ch.list} onNew={() => setNewChallenge(true)} />}
      {tab === 'ranking' && ch.list && <Leaderboard list={ch.list} />}
      {tab === 'conquistas' && <Medals />}
      {tab === 'numeros' && <Numbers />}

      {newChallenge && <ChallengeModal onClose={() => setNewChallenge(false)} />}
    </MeScope>
  );
}

/* seu nível, sua semana e suas medalhas, no topo */
function Hero() {
  const me = Store.me, info = Store.level();
  const by = Store.minutesByDate(Store.d.sessions);
  return (
    <section className="me-hero compact">
      <Link href="/perfil" aria-label="Abrir meu perfil"><LevelRing p={me} info={info} size={104} /></Link>
      <div className="me-hero-main">
        <span className="me-rank">{info.rank.icon} {info.rank.title}</span>
        <h2>{me.name}</h2>
        <XpBar info={info} />
        <div className="row" style={{ marginTop: 10 }}><MedalTally list={Store.achievements()} /></div>
      </div>
      <div className="me-hero-week">
        <WeekStrip days={weekDays(by)} />
        <p>🔥 {streakMessage(Store.streak(), by[U.today()] > 0)}</p>
      </div>
    </section>
  );
}

/* ---------- desafios ---------- */
const GROUPS: [ChallengePhase, string][] = [['andamento', '🔥 Em andamento'], ['futuro', '🚦 Em breve'], ['encerrado', '🏁 Encerrados']];

function List({ list, onNew }: { list: ChallengeView[]; onNew: () => void }) {
  if (!list.length) {
    return (
      <section className="panel empty">
        <h3>⚔️ Chame alguém para competir</h3>
        <p>Crie um desafio com prazo, por exemplo: quem estuda mais horas até sexta, ou quem chega primeiro a 500 questões no mês. Convide pelo e-mail quem já tem conta no Greefy.</p>
        <button className="btn primary" onClick={onNew}>Criar desafio</button>
      </section>
    );
  }
  return GROUPS.map(([phase, title]) => {
    const items = list.filter((c) => phaseOf(c) === phase).sort((a, b) => (phase === 'encerrado' ? b.end.localeCompare(a.end) : a.end.localeCompare(b.end)));
    return items.length ? (
      <section key={phase}>
        <h2 className="section-title">{title}</h2>
        <div className="ch-grid">{items.map((c, i) => <Card key={c.id} c={c} i={i} />)}</div>
      </section>
    ) : null;
  });
}

function Card({ c, i }: { c: ChallengeView; i: number }) {
  const M = metricOf(c.metric);
  const rows = positions(c.ranking || []);
  const mine = rows.find((r) => r.participant.id === Store.me.id);
  return (
    <Link className={'ch-card ' + phaseOf(c)} href={'/competicao?desafio=' + encodeURIComponent(c.id)} style={delay(i)}>
      <div className="ch-card-head">
        <span className="ic" aria-hidden="true">{M.icon}</span>
        <div><h3>{c.title}</h3><p>{M.label}{c.goal ? ', meta ' + M.fmt(c.goal) : ''}</p></div>
        {mine?.pos ? <span className="pos" aria-label={'Sua posição: ' + mine.pos}>{posLabel(mine.pos)}</span> : null}
      </div>
      {c.ranking ? <Ranking c={c} rows={rows} max={3} /> : <p className="muted small">Não foi possível carregar o ranking deste desafio.</p>}
      <div className="row between small"><span>{statusOf(c)}</span><strong className="go">Abrir →</strong></div>
    </Link>
  );
}

/* ---------- leaderboard ---------- */
function Leaderboard({ list }: { list: ChallengeView[] }) {
  const [live, setLive] = useState(() => !leaderboard(list).length);
  const rows = leaderboard(list, { live });
  const podium = rows.filter((r) => r.points > 0).slice(0, 3);
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>🏆 Você e seus rivais</h2><span className="spacer" />
          <div className="seg">
            <button className={live ? '' : 'on'} aria-pressed={!live} onClick={() => setLive(false)}>Encerrados</button>
            <button className={live ? 'on' : ''} aria-pressed={live} onClick={() => setLive(true)}>Com os em andamento</button>
          </div>
        </div>
        {!rows.length ? <p className="muted" style={{ margin: 0 }}>{live ? 'Nenhum desafio com rivais ainda. Convide alguém para abrir o placar.' : 'Nenhum desafio com rivais foi encerrado ainda. Veja a parcial em "Com os em andamento".'}</p> : <>
          {podium.length > 1 && <Podium rows={podium} />}
          <div className="table-wrap">
            <table className="table rank-table">
              <thead><tr><th>#</th><th>Participante</th><th className="c">🥇</th><th className="c">🥈</th><th className="c">🥉</th><th className="r">Desafios</th><th className="r">Pontos</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.participant.id} className={r.participant.id === Store.me.id ? 'me' : ''}>
                  <td>{r.pos}º</td>
                  <td><span className="who"><Avatar p={r.participant} size="sm" />{r.participant.name}{r.participant.id === Store.me.id && <span className="muted small"> (você)</span>}</span></td>
                  <td className="c num">{r.gold}</td><td className="c num">{r.silver}</td><td className="c num">{r.bronze}</td><td className="r num">{r.played}</td><td className="r num"><strong>{r.points}</strong></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>📏 Como funciona</h2></div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li>Cada desafio com pelo menos dois participantes dá pontos: 🥇 {POINTS[0]}, 🥈 {POINTS[1]}, 🥉 {POINTS[2]} e {POINTS_JOIN} para quem pontuou fora do pódio.</li>
          <li>Entram as pessoas que dividem algum desafio com você. Empate dá os mesmos pontos.</li>
          <li>O ranking conta as sessões de estudo de cada participante dentro do período do desafio.</li>
          <li>Quem criou o desafio pode excluí-lo; os convidados podem sair dele.</li>
        </ul>
      </section>
    </>
  );
}

function Podium({ rows }: { rows: LeaderRow[] }) {
  // 2º, 1º, 3º, como num pódio de verdade
  return (
    <ol className="podio">
      {[1, 0, 2].filter((i) => rows[i]).map((i) => {
        const r = rows[i];
        return (
          <li key={r.participant.id} className={'p' + (i + 1)} style={{ '--c': r.participant.color, order: i, ...delay(3 - i) } as React.CSSProperties}>
            <Avatar p={r.participant} size="lg" />
            <strong>{r.participant.name}</strong>
            <span className="num small">{U.plural(r.points, 'ponto', 'pontos')}</span>
            <span className="step" aria-hidden="true">{posLabel(r.pos)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- conquistas ---------- */
function Medals() {
  const list = Store.achievements();
  const near = closest(list);
  return (
    <>
      {near.length > 0 && (
        <section>
          <h2 className="section-title">🧲 Quase lá</h2>
          <div className="medals">{near.map((a, i) => <MedalCard key={a.id} a={a} i={i} />)}</div>
        </section>
      )}
      <section className="panel"><div className="panel-head"><h2>🏅 Todas as conquistas</h2></div><MedalGallery list={list} /></section>
    </>
  );
}

/* ---------- meus números ---------- */
function Numbers() {
  const [period, setPeriod] = useState<Period>(memo.period);
  useEffect(() => { memo.period = period; }, [period]);
  const today = U.today();
  const from = period === 'semana' ? U.weekStart(today) : period === 'mes' ? U.monthStart(today) : '0000-01-01';
  const sessions = Store.sessions({ from, to: today });
  const t = Store.totals(sessions);
  const bars = period === 'total' ? byWeek(daily(sessions, U.addDays(U.weekStart(today), -7 * 25), today)) : daily(sessions, from, period === 'semana' ? U.addDays(from, 6) : U.monthEnd(today));
  const bySub = Object.entries(U.groupBy(sessions, (s) => s.subjectId)).map(([id, l]) => ({ label: Store.subject(id)?.name || 'Sem disciplina', color: Store.subject(id)?.color || 'var(--muted)', value: U.sum(l, (s) => s.minutes) }));
  return (
    <>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>{PERIODS.map(([v, l]) => <button key={v} className={period === v ? 'on' : ''} aria-pressed={period === v} onClick={() => setPeriod(v)}>{l}</button>)}</div>
      <section className="stat-strip">
        <div className="stat"><span className="label">⏳ Tempo estudado</span><span className="value">{U.fmtMin(t.minutes)}</span><span className="sub">{U.plural(t.sessions, 'sessão', 'sessões')}</span></div>
        <div className="stat"><span className="label">🎯 Questões</span><span className="value">{U.fmtNum(t.questions)}</span><span className="sub">{t.right} certas, {t.wrong} erradas</span></div>
        <div className="stat"><span className="label">🏹 Acertos</span><span className="value">{t.accuracy === null ? '–' : t.accuracy + '%'}</span><span className="sub">no período</span></div>
        <div className="stat"><span className="label">📅 Dias estudados</span><span className="value">{t.days}</span><span className="sub">no período</span></div>
      </section>
      <div className="grid dash">
        <section className="panel span-7">
          <div className="panel-head"><h2>{period === 'total' ? '📈 Últimas 26 semanas' : '📈 Tempo por dia'}</h2></div>
          <Bars minutes label="Tempo estudado" fmt={(v) => U.fmtMin(v, { zero: '0' })} goal={period === 'total' ? Store.settings.weeklyGoalMin : Store.settings.dailyGoalMin}
            data={bars.map((d) => ({ label: U.fmtDateShort(d.date), tipTitle: period === 'total' ? 'Semana de ' + U.fmtDate(d.date) : U.fmtDateLong(d.date), value: d.minutes, color: 'var(--me-mark)' }))} />
        </section>
        <section className="panel span-5">
          <div className="panel-head"><h2>📚 Por disciplina</h2></div>
          <Donut segments={bySub} fmt={(v) => U.fmtMin(v)} centerSub="no período" label="Tempo por disciplina" />
        </section>
        <section className="panel span-12">
          <div className="panel-head"><h2>🗓️ Constância</h2></div>
          <FrequencyGrid minutes={Store.minutesByDate(Store.d.sessions)} goal={Store.settings.dailyGoalMin} />
        </section>
      </div>
    </>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ChallengeModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState(() => ({ title: '', metric: 'minutes' as ChallengeMetric, goal: '', start: U.today(), end: U.addDays(U.today(), 6), emails: '' }));
  const set = (patch: Partial<typeof f>) => setF((o) => ({ ...o, ...patch }));

  const save = async () => {
    const mine = Store.me.email.toLowerCase();
    const emails = [...new Set(f.emails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))].filter((e) => e !== mine);
    if (!f.title.trim()) { toast('Dê um nome ao desafio.', 'bad'); return false; }
    if (f.end < f.start) { toast('O fim precisa ser depois do início.', 'bad'); return false; }
    const bad = emails.filter((e) => !EMAIL.test(e));
    if (bad.length) { toast('E-mail inválido: ' + bad.join(', '), 'bad'); return false; }
    let goal = f.goal === '' ? 0 : Number(f.goal);
    if (f.metric === 'minutes') goal = Math.round(goal * 60); // informado em horas, guardado em minutos
    try {
      await Challenges.create({ title: f.title.trim(), metric: f.metric, goal: Math.max(0, Math.round(goal)), start: f.start, end: f.end, participantEmails: emails });
      toast('Desafio criado.', 'ok');
    } catch (err) {
      toast((err as Error).message, 'bad');
      return false;
    }
  };

  return (
    <Modal title="Novo desafio" size="wide" onClose={onClose}
      actions={[{ label: 'Cancelar' }, { label: 'Criar desafio', cls: 'primary', onClick: save }]}>
      <form className="form-grid" onSubmit={(e) => e.preventDefault()}>
        <label className="field full"><span>Nome do desafio</span>
          <input className="input" value={f.title} placeholder="Ex.: Quem estuda mais nesta semana" onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="field"><span>Medida</span>
          <select className="input" value={f.metric} onChange={(e) => set({ metric: e.target.value as ChallengeMetric })}>
            {METRIC_KEYS.map((k) => <option key={k} value={k}>{METRICS[k].icon} {METRICS[k].label}</option>)}
          </select>
          <small>{METRICS[f.metric].hint}.</small>
        </label>
        <label className="field"><span>Meta (opcional)</span>
          <input className="input num" type="number" min="0" value={f.goal} placeholder="Horas, questões, % ou dias" onChange={(e) => set({ goal: e.target.value })} />
          <small>Para horas, informe em horas.</small>
        </label>
        <label className="field"><span>Início</span><input className="input" type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} /></label>
        <label className="field"><span>Fim</span><input className="input" type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} /></label>
        <label className="field full"><span>Convidar pelo e-mail</span>
          <textarea className="input" rows={3} value={f.emails} placeholder="ana@exemplo.com, bruno@exemplo.com" onChange={(e) => set({ emails: e.target.value })} />
          <small>Separe por vírgula ou um por linha. Cada pessoa precisa ter conta no Greefy. Você entra automaticamente.</small>
        </label>
      </form>
    </Modal>
  );
}
