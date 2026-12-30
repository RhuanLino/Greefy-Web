/* Conquistas: famílias com quatro medalhas (bronze, prata, ouro e diamante) e
   feitos especiais, de uma medalha só. Calculadas a partir dos dados de estudo. */

import * as U from './utils';
import { currentStreak, longestStreak, minutesByDate } from './progress';
import type { ProfileData, Session } from './types';

export type Medal = 'bronze' | 'prata' | 'ouro' | 'diamante' | 'especial';
export const MEDALS: Record<Medal, { icon: string; label: string }> = {
  bronze: { icon: '🥉', label: 'Bronze' },
  prata: { icon: '🥈', label: 'Prata' },
  ouro: { icon: '🥇', label: 'Ouro' },
  diamante: { icon: '💎', label: 'Diamante' },
  especial: { icon: '🌟', label: 'Especial' },
};
const ORDER: Medal[] = ['bronze', 'prata', 'ouro', 'diamante'];

export type Category = 'constancia' | 'volume' | 'desempenho' | 'jornada' | 'especiais';
export const CATEGORIES: Record<Category, { icon: string; label: string }> = {
  constancia: { icon: '🔥', label: 'Constância' },
  volume: { icon: '⏳', label: 'Volume' },
  desempenho: { icon: '🎯', label: 'Desempenho' },
  jornada: { icon: '🗺️', label: 'Jornada' },
  especiais: { icon: '🌟', label: 'Especiais' },
};

type Data = Pick<ProfileData, 'sessions' | 'reviews' | 'subjects' | 'plans' | 'simulados' | 'essays'>;

/* números que as conquistas usam */
export function achievementStats(d: Data) {
  const byDate = minutesByDate(d.sessions);
  const studied = Object.keys(byDate).filter((x) => byDate[x] > 0).sort();
  const day = U.groupBy(d.sessions, (s) => s.date);
  const weeks = U.groupBy(studied, (x) => U.weekStart(x));
  const started = (test: (hour: number) => boolean) => new Set(d.sessions.filter((s) => s.startTime && s.minutes > 0 && test(Number(s.startTime.slice(0, 2)))).map((s) => s.date)).size;
  const questions = (list: Session[]) => U.sum(list, (s) => s.right + s.wrong);
  const edital = d.plans.map((p) => {
    const topics = d.subjects.filter((s) => s.planId === p.id).flatMap((s) => s.topics);
    return topics.length ? (topics.filter((t) => t.teoria).length / topics.length) * 100 : 0;
  });
  return {
    sessions: d.sessions.length,
    hours: U.sum(d.sessions, (s) => s.minutes) / 60,
    bestDayHours: Math.max(0, ...Object.values(byDate)) / 60,
    days: studied.length,
    maxStreak: longestStreak(byDate),
    streak: currentStreak(byDate),
    strongWeeks: Object.values(weeks).filter((w) => w.length >= 5).length,
    questions: questions(d.sessions),
    sharpDays: Object.values(day).filter((l) => questions(l) >= 20 && U.sum(l, (s) => s.right) / questions(l) >= 0.8).length,
    perfect: d.sessions.some((s) => s.right >= 20 && !s.wrong),
    reviews: d.reviews.filter((r) => r.done).length,
    edital: Math.floor(Math.max(0, ...edital)),
    loops: U.sum(d.plans, (p) => p.cycle?.loops || 0),
    essays: d.essays.filter((e) => e.status !== 'rascunho').length,
    simulados: d.simulados.length,
    early: started((h) => h >= 4 && h < 7),
    late: started((h) => h >= 22 || h < 4),
    subjectsInDay: Math.max(0, ...Object.values(day).map((l) => new Set(l.map((s) => s.subjectId).filter(Boolean)).size)),
    types: new Set(d.sessions.map((s) => s.type)).size,
    comeback: studied.some((x, i) => i > 0 && U.diffDays(studied[i - 1], x) > 7),
    weekend: studied.some((x) => U.weekday(x) === 6 && byDate[U.addDays(x, 1)] > 0),
    newYear: studied.some((x) => x.endsWith('-01-01')),
  };
}
export type AchievementStats = ReturnType<typeof achievementStats>;

interface Family {
  id: string; cat: Exclude<Category, 'especiais'>; icon: string; name: string; desc: string;
  value: (s: AchievementStats) => number;
  /* texto de uma quantidade, ex.: "10 horas" */
  unit: (n: number) => string;
  tiers: [goal: number, title: string][]; // uma por medalha, em ordem
}
const n = (one: string, many: string) => (v: number) => U.fmtNum(v) + ' ' + (v === 1 ? one : many);

export const FAMILIES: Family[] = [
  { id: 'fogo', cat: 'constancia', icon: '🔥', name: 'Chama acesa', desc: 'Dias seguidos estudando', value: (s) => s.maxStreak, unit: n('dia seguido', 'dias seguidos'), tiers: [[3, 'Faísca'], [7, 'Fogueira'], [30, 'Incêndio controlado'], [100, 'Sol particular']] },
  { id: 'dias', cat: 'constancia', icon: '📅', name: 'Presença confirmada', desc: 'Dias com estudo, seguidos ou não', value: (s) => s.days, unit: n('dia', 'dias'), tiers: [[10, 'Crachá provisório'], [50, 'Ponto batido'], [150, 'Cadeira com seu formato'], [365, 'Um ano de calendário']] },
  { id: 'semanas', cat: 'constancia', icon: '🗓️', name: 'Semana de gente séria', desc: 'Semanas com 5 dias de estudo ou mais', value: (s) => s.strongWeeks, unit: n('semana', 'semanas'), tiers: [[1, 'Primeira cheia'], [4, 'Mês redondo'], [12, 'Trimestre fiscal'], [40, 'Expediente integral']] },
  { id: 'madrugada', cat: 'constancia', icon: '🌅', name: 'Clube do galo', desc: 'Dias com estudo começado entre 4h e 7h', value: (s) => s.early, unit: n('manhã', 'manhãs'), tiers: [[1, 'Soneca vencida'], [5, 'Antes do pão'], [20, 'O galo pede silêncio'], [60, 'Dono da alvorada']] },
  { id: 'coruja', cat: 'constancia', icon: '🦉', name: 'Turno da coruja', desc: 'Dias com estudo começado depois das 22h', value: (s) => s.late, unit: n('noite', 'noites'), tiers: [[1, 'Só mais um tópico'], [5, 'Luz de cabeceira'], [20, 'Vigia do edital'], [60, 'Guarda-noturno']] },

  { id: 'horas', cat: 'volume', icon: '⏳', name: 'Banco de horas', desc: 'Tempo total de estudo', value: (s) => s.hours, unit: n('hora', 'horas'), tiers: [[10, 'Aquecendo a cadeira'], [50, 'Saldo positivo'], [100, 'Cem horas de foco'], [500, 'Senhorio do tempo']] },
  { id: 'maratona', cat: 'volume', icon: '🏃', name: 'Maratona', desc: 'Horas de estudo em um único dia', value: (s) => s.bestDayHours, unit: n('hora no dia', 'horas no dia'), tiers: [[2, 'Trote leve'], [4, 'Meia maratona'], [6, 'Fôlego de atleta'], [8, 'Linha de chegada']] },
  { id: 'questoes', cat: 'volume', icon: '❓', name: 'Devora-questões', desc: 'Questões resolvidas', value: (s) => s.questions, unit: n('questão', 'questões'), tiers: [[100, 'Aperitivo'], [500, 'Prato principal'], [1000, 'Rodízio'], [5000, 'Caderno em chamas']] },
  { id: 'malabares', cat: 'volume', icon: '🤹', name: 'Malabarista', desc: 'Disciplinas diferentes no mesmo dia', value: (s) => s.subjectsInDay, unit: n('disciplina', 'disciplinas'), tiers: [[2, 'Duas bolinhas'], [3, 'Três no ar'], [4, 'Circo armado'], [6, 'Picadeiro inteiro']] },

  { id: 'mira', cat: 'desempenho', icon: '🏹', name: 'Mira calibrada', desc: 'Dias com 20 questões ou mais e 80% de acertos', value: (s) => s.sharpDays, unit: n('dia', 'dias'), tiers: [[1, 'Na mosca'], [5, 'Mão firme'], [15, 'Olho de águia'], [40, 'Flecha teleguiada']] },
  { id: 'revisoes', cat: 'desempenho', icon: '🔁', name: 'Memória de elefante', desc: 'Revisões concluídas', value: (s) => s.reviews, unit: n('revisão', 'revisões'), tiers: [[10, 'Lembrete vivo'], [50, 'Fixador'], [150, 'Arquivo confidencial'], [500, 'Elefante honorário']] },
  { id: 'simulados', cat: 'desempenho', icon: '🧪', name: 'Cobaia de prova', desc: 'Simulados registrados', value: (s) => s.simulados, unit: n('simulado', 'simulados'), tiers: [[1, 'Primeiro teste'], [5, 'Simulador'], [15, 'Sangue-frio'], [40, 'Prova é rotina']] },
  { id: 'redacoes', cat: 'desempenho', icon: '✍️', name: 'Pena de ouro', desc: 'Redações concluídas', value: (s) => s.essays, unit: n('redação', 'redações'), tiers: [[1, 'Primeira linha'], [5, 'Coesão em dia'], [15, 'Letra de concurso'], [40, 'Imortal da Academia']] },

  { id: 'edital', cat: 'jornada', icon: '🗺️', name: 'Desbravador do edital', desc: 'Parte do edital de um plano já estudada', value: (s) => s.edital, unit: (v) => U.fmtNum(v) + '% do edital', tiers: [[10, 'Primeira trilha'], [50, 'Meio edital'], [75, 'Terra à vista'], [100, 'Edital fechado']] },
  { id: 'voltas', cat: 'jornada', icon: '♻️', name: 'Volta olímpica', desc: 'Voltas completas do ciclo', value: (s) => s.loops, unit: n('volta', 'voltas'), tiers: [[1, 'Bandeirada'], [5, 'Ritmo de prova'], [15, 'Pole position'], [40, 'Motor perpétuo']] },
  { id: 'variedade', cat: 'jornada', icon: '🎨', name: 'Paleta completa', desc: 'Tipos de estudo diferentes já usados', value: (s) => s.types, unit: n('tipo', 'tipos'), tiers: [[2, 'Duas cores'], [4, 'Aquarela'], [6, 'Mural'], [8, 'Obra-prima']] },
];

const SPECIALS: { id: string; icon: string; title: string; desc: string; ok: (s: AchievementStats) => boolean }[] = [
  { id: 'primeira', icon: '🌱', title: 'Plantou a semente', desc: 'Registrar o primeiro estudo', ok: (s) => s.sessions >= 1 },
  { id: 'fenix', icon: '🐦‍🔥', title: 'Fênix', desc: 'Voltar a estudar depois de uma semana ou mais sem registros', ok: (s) => s.comeback },
  { id: 'perfeita', icon: '💯', title: 'Gabarito', desc: 'Acertar todas as questões de um registro com 20 ou mais', ok: (s) => s.perfect },
  { id: 'fimdesemana', icon: '🛋️', title: 'Sofá em luto', desc: 'Estudar no sábado e no domingo da mesma semana', ok: (s) => s.weekend },
  { id: 'anonovo', icon: '🎆', title: 'Promessa cumprida', desc: 'Estudar no dia 1º de janeiro', ok: (s) => s.newYear },
];

export interface TierView { id: string; medal: Medal; title: string; goal: string; ok: boolean }
export interface AchievementView {
  id: string; cat: Category; icon: string; name: string; desc: string;
  tiers: TierView[];
  medal: Medal | null; // a melhor medalha já ganha
  next: TierView | null;
  pct: number; // caminho até a próxima medalha
  progress: string; // ex.: "12 de 50 horas"; vazio quando completa
}

export function achievements(s: AchievementStats): AchievementView[] {
  const families = FAMILIES.map((f): AchievementView => {
    const value = f.value(s);
    const tiers = f.tiers.map(([goal, title], i): TierView => ({ id: f.id + '-' + ORDER[i], medal: ORDER[i], title, goal: f.unit(goal), ok: value >= goal }));
    const at = tiers.findIndex((t) => !t.ok);
    const next = at < 0 ? null : tiers[at];
    const got = at < 0 ? tiers.length : at;
    return {
      id: f.id, cat: f.cat, icon: f.icon, name: f.name, desc: f.desc, tiers, next,
      medal: got ? tiers[got - 1].medal : null,
      pct: next ? Math.min(99, Math.floor((value / f.tiers[at][0]) * 100)) : 100,
      progress: next ? U.fmtNum(Math.floor(value * 10) / 10) + ' de ' + next.goal : '',
    };
  });
  const specials = SPECIALS.map((x): AchievementView => {
    const ok = x.ok(s);
    const tier: TierView = { id: x.id, medal: 'especial', title: x.title, goal: x.desc, ok };
    return { id: x.id, cat: 'especiais', icon: x.icon, name: x.title, desc: x.desc, tiers: [tier], medal: ok ? 'especial' : null, next: ok ? null : tier, pct: ok ? 100 : 0, progress: '' };
  });
  return [...families, ...specials];
}

export interface Earned extends TierView { icon: string; name: string }
/* medalhas já ganhas, uma por degrau */
export const earned = (list: AchievementView[]): Earned[] =>
  list.flatMap((a) => a.tiers.filter((t) => t.ok).map((t) => ({ ...t, icon: a.icon, name: a.name })));

export const medalCount = (list: AchievementView[]) => {
  const out: Record<Medal, number> = { bronze: 0, prata: 0, ouro: 0, diamante: 0, especial: 0 };
  earned(list).forEach((t) => { out[t.medal]++; });
  return out;
};
/* as mais perto de sair, para mostrar como próximo alvo */
export const closest = (list: AchievementView[], max = 3) =>
  list.filter((a) => a.next && a.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, max);
