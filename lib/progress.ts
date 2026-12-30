/* Regras do progresso no perfil: XP e níveis, sequência de dias e semana.
   Tudo sai dos dados de estudo (nada é guardado à parte), então o nível é o mesmo
   em qualquer aparelho e cai junto se um registro for apagado. */

import * as U from './utils';
import type { ProfileData } from './types';

/* ---------- XP ---------- */
export const XP = {
  minute: 1, right: 2, wrong: 1, day: 10, review: 15, topic: 20, simulado: 50, essay: 60,
} as const;

export interface XpPart { id: string; icon: string; label: string; rule: string; xp: number }

type XpData = Pick<ProfileData, 'sessions' | 'reviews' | 'subjects' | 'simulados' | 'essays'>;

export function xpParts(d: XpData): XpPart[] {
  const right = U.sum(d.sessions, (s) => s.right), wrong = U.sum(d.sessions, (s) => s.wrong);
  const days = Object.values(minutesByDate(d.sessions)).filter((m) => m > 0).length;
  const topics = U.sum(d.subjects, (s) => s.topics.filter((t) => t.teoria).length);
  return [
    { id: 'tempo', icon: '⏳', label: 'Tempo de estudo', rule: XP.minute + ' XP por minuto', xp: U.sum(d.sessions, (s) => s.minutes) * XP.minute },
    { id: 'questoes', icon: '🎯', label: 'Questões', rule: XP.right + ' XP por acerto, ' + XP.wrong + ' por erro', xp: right * XP.right + wrong * XP.wrong },
    { id: 'dias', icon: '📅', label: 'Dias estudados', rule: XP.day + ' XP por dia', xp: days * XP.day },
    { id: 'revisoes', icon: '🔁', label: 'Revisões', rule: XP.review + ' XP por revisão feita', xp: d.reviews.filter((r) => r.done).length * XP.review },
    { id: 'edital', icon: '🗺️', label: 'Edital', rule: XP.topic + ' XP por tópico estudado', xp: topics * XP.topic },
    { id: 'simulados', icon: '🧪', label: 'Simulados', rule: XP.simulado + ' XP por simulado', xp: d.simulados.length * XP.simulado },
    { id: 'redacoes', icon: '✍️', label: 'Redações', rule: XP.essay + ' XP por redação concluída', xp: d.essays.filter((e) => e.status !== 'rascunho').length * XP.essay },
  ];
}
export const totalXp = (d: XpData) => U.sum(xpParts(d), (p) => p.xp);

/* ---------- níveis ----------
   Do nível 1 para o 2 são 120 XP (umas duas horas); cada nível pede 52 XP a mais que o
   anterior. Com 2 h por dia, o nível 10 vem em cerca de 3 semanas e o 50, em um ano. */
const FIRST = 120, GROW = 52;
/* XP acumulado para chegar ao nível */
export const xpForLevel = (level: number) => { const k = Math.max(0, level - 1); return FIRST * k + (GROW * k * (k - 1)) / 2; };

export interface Rank { from: number; icon: string; title: string }
export const RANKS: Rank[] = [
  { from: 1, icon: '🌱', title: 'Semente do edital' },
  { from: 5, icon: '✏️', title: 'Lápis afiado' },
  { from: 10, icon: '📜', title: 'Mão na lei seca' },
  { from: 15, icon: '🕵️', title: 'Faro para pegadinha' },
  { from: 20, icon: '⚔️', title: 'Força do ciclo' },
  { from: 30, icon: '🧠', title: 'Mente de estrategista' },
  { from: 40, icon: '🐉', title: 'Terror da banca' },
  { from: 50, icon: '🏛️', title: 'Quase no Diário Oficial' },
  { from: 75, icon: '👑', title: 'Lenda da nomeação' },
  { from: 100, icon: '🌌', title: 'Patrimônio da União' },
];
export const rankFor = (level: number) => RANKS.filter((r) => level >= r.from).pop() || RANKS[0];

export interface LevelInfo {
  level: number;
  xp: number;
  into: number; // XP já feito dentro do nível
  need: number; // XP que o nível inteiro pede
  left: number; // XP que falta para o próximo
  pct: number;
  rank: Rank;
  nextRank: Rank | null;
}
export function levelInfo(xp: number): LevelInfo {
  xp = Math.max(0, Math.floor(xp || 0));
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  const base = xpForLevel(level), need = xpForLevel(level + 1) - base, into = xp - base;
  return { level, xp, into, need, left: need - into, pct: Math.floor((into / need) * 100), rank: rankFor(level), nextRank: RANKS.find((r) => r.from > level) || null };
}

/* ---------- mensagens de passagem de nível ---------- */
const MESSAGES: [string, string][] = [
  ['🚪', 'A porta do cargo rangeu. Você acabou de dar o primeiro empurrão.'],
  ['☕', 'O café já sabe seu nome. A lei seca, também.'],
  ['🧱', 'Mais um tijolo. Daqui a pouco isso vira uma repartição inteira.'],
  ['🐢', 'Devagar? Constante. A tartaruga também tomou posse.'],
  ['🔦', 'Uma pegadinha tentou se esconder. Você já anda com a lanterna acesa.'],
  ['🎧', 'O mundo fez barulho e você escolheu o artigo 5º. Respeito.'],
  ['🧭', 'O edital parecia um labirinto. Agora é você quem desenha o mapa.'],
  ['🔨', 'A curva do esquecimento veio cobrar e você pagou em revisões.'],
  ['🪜', 'Olhe para baixo só para ver quantos degraus já ficaram para trás.'],
  ['🧲', 'O conteúdo começou a grudar. Não é sorte, é repetição.'],
  ['🛰️', 'A banca detectou movimentação suspeita: alguém está estudando demais.'],
  ['🥷', 'Nenhum "exceto" passou despercebido por você desta vez.'],
  ['🌋', 'O sofá sentiu sua falta. A sua vaga, não: ela viu você chegando.'],
  ['🎻', 'Teoria, questão, revisão: você já toca isso de ouvido.'],
  ['🦾', 'Seu cérebro pediu aumento. Com este nível, foi deferido.'],
  ['📬', 'Protocolo recebido: esforço em dia, aprovação em trâmite.'],
  ['🧗', 'Quem olha de fora vê cansaço. Quem olha de perto vê altitude.'],
  ['🎬', 'Se fosse filme, agora tocaria a música da montagem de treino.'],
  ['🗝️', 'Cada nível é uma chave. A gaveta da nomeação tem poucas fechaduras.'],
  ['🦉', 'A coruja veio pedir dicas de foco. Cobre consultoria.'],
  ['🚀', 'Gravidade é só mais uma lei que você já revisou.'],
  ['🖋️', 'Vá treinando a assinatura: termo de posse não aceita rabisco.'],
  ['🌊', 'A maré de conteúdo subiu, e você aprendeu a surfar.'],
  ['🏹', 'Você parou de chutar questão. Agora é tiro com mira.'],
];
/* títulos novos ganham uma mensagem própria */
const RANK_MESSAGES: Record<number, string> = {
  5: 'O lápis ganhou ponta e a caneta preta já está com medo de você.',
  10: 'Dois dígitos! O Vade Mecum mandou avisar que agora vocês são íntimos.',
  15: '"Sempre", "nunca", "somente": você já sente o cheiro da pegadinha de longe.',
  20: 'O ciclo gira, você avança. Tem gente que chama de rotina; nós chamamos de força.',
  30: 'Você não estuda mais: você move peças. A prova é que está em xeque.',
  40: 'Consta em ata: a banca pediu uma reunião de emergência por sua causa.',
  50: 'Aquele barulho? É a gráfica do Diário Oficial separando uma linha para você.',
  75: 'Daqui a alguns anos, alguém vai contar a sua história num grupo de estudos.',
  100: 'Tombamento aprovado: sua dedicação agora é patrimônio da União.',
};
export function levelMessage(level: number): { icon: string; text: string } {
  if (RANK_MESSAGES[level]) return { icon: rankFor(level).icon, text: RANK_MESSAGES[level] };
  const [icon, text] = MESSAGES[(Math.max(2, level) - 2) % MESSAGES.length];
  return { icon, text };
}

/* ---------- sequência de dias ---------- */
export function minutesByDate(sessions: { date: string; minutes: number }[]) {
  const m: Record<string, number> = {};
  sessions.forEach((s) => { m[s.date] = (m[s.date] || 0) + s.minutes; });
  return m;
}
/* dias seguidos até hoje; quem ainda não estudou hoje mantém a sequência de ontem */
export function currentStreak(byDate: Record<string, number>, today = U.today()) {
  let day = byDate[today] > 0 ? today : U.addDays(today, -1);
  let n = 0;
  while (byDate[day] > 0) { n++; day = U.addDays(day, -1); }
  return n;
}
export function longestStreak(byDate: Record<string, number>) {
  let best = 0, cur = 0, prev = '';
  Object.keys(byDate).filter((d) => byDate[d] > 0).sort().forEach((d) => {
    cur = prev && U.diffDays(prev, d) === 1 ? cur + 1 : 1;
    best = Math.max(best, cur);
    prev = d;
  });
  return best;
}

export interface WeekDay { date: string; label: string; name: string; minutes: number; state: 'done' | 'missed' | 'today' | 'future' }
/* a semana (de segunda a domingo) em que cai a data; "today" é hoje ainda sem estudo */
export function weekDays(byDate: Record<string, number>, date = U.today(), today = U.today()): WeekDay[] {
  const start = U.weekStart(date);
  return U.range(start, U.addDays(start, 6)).map((d) => {
    const minutes = byDate[d] || 0;
    return {
      date: d, label: U.WEEKDAYS_SHORT[U.weekday(d)], name: U.WEEKDAYS[U.weekday(d)], minutes,
      state: minutes > 0 ? 'done' : d === today ? 'today' : d > today ? 'future' : 'missed',
    };
  });
}

/* ---------- tela de conclusão ---------- */
const DONE: { icon: string; title: string }[] = [
  { icon: '🎉', title: 'Concluído, você conseguiu!' },
  { icon: '💪', title: 'Missão cumprida!' },
  { icon: '✅', title: 'Tá pago!' },
  { icon: '🚀', title: 'Mais um passo rumo à posse!' },
  { icon: '🧠', title: 'Conteúdo novo a bordo!' },
  { icon: '⭐', title: 'Boa! Essa ninguém tira de você.' },
];
export const doneTitle = (n: number) => DONE[Math.abs(n) % DONE.length];

export function streakMessage(streak: number, studiedToday = true) {
  if (streak <= 0) return 'Registre tempo de estudo hoje para começar uma sequência.';
  if (!studiedToday) return U.plural(streak, 'dia seguido', 'dias seguidos') + ' até ontem. Estude hoje para não perder a sequência.';
  if (streak === 1) return 'Primeiro dia da sequência. Amanhã ela vira dois.';
  if (streak < 7) return streak + ' dias seguidos. ' + (7 - streak === 1 ? 'Falta 1' : 'Faltam ' + (7 - streak)) + ' para uma semana inteira!';
  if (streak === 7) return 'Uma semana inteira sem falhar! 🔥';
  if (streak < 30) return streak + ' dias seguidos. O hábito já é seu.';
  return streak + ' dias seguidos. Você virou lenda por aqui.';
}
