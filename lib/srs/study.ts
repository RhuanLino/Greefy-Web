/* Sessão de estudo sem internet: escolhe o cartão da vez, grava a resposta e desfaz.
   Porta de FlashStudyService.java e DayQueue.java, sobre o pacote de GET /offline.
   Não fala com a rede nem com o armazenamento: quem usa guarda pack e log, que são JSON puro.
   O que vale no fim é o cálculo que a API refaz ao receber as respostas. */

import type { Counts, Deck, Rating, Study, StudyCard } from '../flashcards';
import { StudyDay, addDays } from './day';
import { daysLabel, secondsLabel } from './label';
import { CardScheduler, RATINGS } from './scheduler';
import type { FullOptions, LogEntry, OfflineCard, OfflineDeck, OfflinePack, Schedule } from './types';

const LEARN_AHEAD = 20 * 60000; // sem mais nada, adianta as etapas que vencem em até 20 minutos
const MAX_ANSWER_MS = 60000;
const LEECH = 'leech';
const NAMES = ['', 'Errei', 'Difícil', 'Bom', 'Fácil'];

/* o cartão mudou ou saiu da fila: a tela busca o próximo (o mesmo que o 409 da API) */
export class StudyConflict extends Error {}

const inLearning = (s: { state: string }) => s.state === 'learning' || s.state === 'relearning';
const isLeechTag = (t: string) => t.toLowerCase() === LEECH;
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const scheduleOf = (c: OfflineCard): Schedule => {
  const { state, dueAt, dueDate, intervalDays, ease, stability, difficulty, lastReviewDate, reps, lapses } = c.schedule;
  return { state, step: c.step, dueAt, dueDate, intervalDays, ease, stability, difficulty, lastReviewDate, reps, lapses };
};
function reschedule(c: OfflineCard, { step, ...rest }: Schedule) {
  c.step = step;
  c.schedule = { ...c.schedule, ...rest };
}

/* vira "leech" no limite de erros e, depois, a cada metade do limite */
const isLeech = (lapses: number, threshold: number) =>
  lapses >= threshold && (lapses - threshold) % Math.max(1, Math.floor((threshold + 1) / 2)) === 0;

/* os números do dia de um instante; vale só para uma operação */
class Queue {
  private readonly open = new Map<string, OfflineCard[]>(); // cartões fora de suspensão e de espera, por baralho
  private readonly done = new Map<string, { newCards: number; review: number }>();

  constructor(private readonly s: LocalStudy, readonly day: StudyDay) {
    s.pack.cards.forEach((c) => {
      if (c.schedule.suspended || isBuried(c, day)) return;
      const list = this.open.get(c.deckId);
      if (list) list.push(c); else this.open.set(c.deckId, [c]);
    });
    s.pack.decks.forEach((d) => this.done.set(d.deck.id, s.pack.today === day.today ? { newCards: d.doneNew, review: d.doneReviews } : { newCards: 0, review: 0 }));
    s.log.forEach((e) => {
      const d = e.date === day.today && this.done.get(e.deckId);
      if (!d) return;
      if (e.before.state === 'new') d.newCards++;
      else if (e.before.state === 'review') d.review++;
    });
  }

  /* cartões dos baralhos em que ok é verdadeiro, na ordem do pacote */
  cards(deckIds: string[], ok: (s: OfflineCard['schedule']) => boolean) {
    return deckIds.flatMap((id) => this.open.get(id) || []).filter((c) => ok(c.schedule));
  }
  isNew = (s: OfflineCard['schedule']) => s.state === 'new';
  isDue = (s: OfflineCard['schedule']) => s.state === 'review' && s.dueDate! <= this.day.today;

  counts(deckId: string): Counts {
    return {
      newCards: this.remaining(deckId, true),
      learning: this.cards(this.s.subtree(deckId), (s) => inLearning(s) && s.dueAt! < this.day.end).length,
      review: this.remaining(deckId, false),
    };
  }

  doneToday(deckId: string, newCards: boolean) {
    return this.s.subtree(deckId).reduce((n, id) => n + this.done.get(id)![newCards ? 'newCards' : 'review'], 0);
  }

  /* baralhos de onde ainda pode sair um cartão novo (ou uma revisão) ao estudar deckId */
  openDecks(deckId: string, newCards: boolean): string[] {
    if (this.limitLeft(deckId, newCards) <= 0) return [];
    return [deckId, ...this.s.childrenOf(deckId).flatMap((id) => this.openDecks(id, newCards))];
  }

  /* como no Anki, o que se estuda num sub-baralho também gasta o limite dos baralhos acima */
  private remaining(deckId: string, newCards: boolean): number {
    const own = this.cards([deckId], newCards ? this.isNew : this.isDue).length;
    const total = this.s.childrenOf(deckId).reduce((n, id) => n + this.remaining(id, newCards), own);
    return Math.min(total, this.limitLeft(deckId, newCards));
  }

  private limitLeft(deckId: string, newCards: boolean) {
    const d = this.s.deck(deckId);
    const extra = d.extraDate !== this.day.today ? 0 : newCards ? d.extraNew : d.extraReviews;
    return Math.max(0, (newCards ? d.options.newPerDay : d.options.reviewsPerDay) + extra - this.doneToday(deckId, newCards));
  }
}

const isBuried = (c: OfflineCard, day: StudyDay) => c.schedule.buriedUntil !== null && c.schedule.buriedUntil > day.today;

export class LocalStudy {
  private readonly byId = new Map<string, OfflineCard>();
  private readonly byDeck = new Map<string, OfflineDeck>();
  private readonly kids = new Map<string, string[]>();

  /* altera pack e log no lugar */
  constructor(readonly pack: OfflinePack, readonly log: LogEntry[] = []) {
    pack.cards.forEach((c) => this.byId.set(c.schedule.id, c));
    pack.decks.forEach((d) => {
      this.byDeck.set(d.deck.id, d);
      if (d.deck.parentId) this.kids.set(d.deck.parentId, [...(this.kids.get(d.deck.parentId) || []), d.deck.id]);
    });
  }

  deck(id: string): OfflineDeck {
    const d = this.byDeck.get(id);
    if (!d) throw new Error('Este baralho não está guardado neste aparelho.');
    return d;
  }
  childrenOf(id: string) { return this.kids.get(id) || []; }
  subtree(id: string): string[] { return [this.deck(id).deck.id, ...this.childrenOf(id).flatMap((k) => this.subtree(k))]; }

  /* baralhos com a contagem de agora */
  decks(now: number): Deck[] {
    const q = this.queue(now);
    return this.pack.decks.map((d) => ({ ...d.deck, counts: q.counts(d.deck.id) }));
  }

  study(deckId: string, now: number): Study { return this.next(deckId, this.queue(now)); }

  /* id: UUID novo, que identifica a resposta no envio */
  answer(id: string, card: { id: string; reps: number }, rating: Rating, timeMs: number, deckId: string, now: number): { leech: boolean; next: Study } {
    const day = this.day(now);
    const c = this.byId.get(card.id);
    if (!c || c.schedule.reps !== card.reps) throw new StudyConflict('Este cartão já foi respondido.');
    if (c.schedule.suspended || isBuried(c, day) || !this.isDue(c, day)) throw new StudyConflict('Este cartão não está na fila de hoje.');

    const options = this.deck(c.deckId).options;
    const before = scheduleOf(c);
    const after = new CardScheduler(before, options, day, card.id).answer(rating);
    reschedule(c, after);

    const leech = after.lapses > before.lapses && isLeech(after.lapses, options.leechThreshold);
    const suspended = leech && options.leechAction === 'suspend';
    const tagged = leech && !c.tags.some(isLeechTag);
    if (suspended) c.schedule.suspended = true;
    if (tagged) this.siblings(c).forEach((s) => { s.tags = [...s.tags, LEECH].sort((a, b) => byText(a.toLowerCase(), b.toLowerCase())); });

    this.log.push({
      review: { id, cardId: card.id, rating, timeMs: Math.min(Math.max(0, Math.round(timeMs)), MAX_ANSWER_MS), reps: before.reps, answeredAt: now },
      deckId: c.deckId, date: day.today, before, buried: this.burySiblings(c, options, day), tagged, suspended,
    });
    return { leech, next: this.study(deckId, now) };
  }

  /* desfaz a última resposta de hoje, se ela ainda não foi enviada, e devolve o cartão dela como o da vez */
  undo(deckId: string, now: number): Study {
    const day = this.day(now);
    const last = this.undoable(day);
    if (!last) throw new StudyConflict('Não há resposta de hoje para desfazer.');
    const c = this.byId.get(last.review.cardId);
    if (!c || c.schedule.reps !== last.before.reps + 1) throw new StudyConflict('O cartão mudou depois da última resposta.');
    this.log.pop();
    reschedule(c, last.before);
    if (last.suspended) c.schedule.suspended = false;
    if (last.tagged) this.siblings(c).forEach((s) => { s.tags = s.tags.filter((t) => !isLeechTag(t)); });
    last.buried.forEach((id) => { const s = this.byId.get(id); if (s) s.schedule.buriedUntil = null; });
    const state = this.study(deckId, now);
    return { ...state, card: this.toStudyCard(c, day), finished: false, nextLearningAt: null };
  }

  private day(now: number) { return new StudyDay(now, this.pack.timezone, this.pack.dayStartHour); }
  private queue(now: number) { return new Queue(this, this.day(now)); }
  /* os cartões da mesma nota, com ele junto */
  private siblings(c: OfflineCard) { return this.pack.cards.filter((x) => x.noteId === c.noteId); }

  private undoable(day: StudyDay) {
    const last = this.log[this.log.length - 1];
    return last && !last.sent && !last.sending && last.date === day.today ? last : null;
  }

  private isDue(c: OfflineCard, day: StudyDay) {
    const s = c.schedule;
    return inLearning(s) ? s.dueAt! < day.end : s.state === 'new' || s.dueDate! <= day.today;
  }

  private next(deckId: string, q: Queue): Study {
    const counts = q.counts(deckId);
    const card = this.choose(deckId, q, counts);
    const nextLearningAt = card ? null : this.learning(deckId, q, q.day.end)?.schedule.dueAt ?? null;
    return { card: card && this.toStudyCard(card, q.day), counts, finished: !card && nextLearningAt === null, nextLearningAt, canUndo: !!this.undoable(q.day) };
  }

  /* Ordem do Anki: etapas vencidas, depois revisões e novos e, se não sobrou nada, etapas próximas. */
  private choose(deckId: string, q: Queue, counts: Counts): OfflineCard | null {
    const due = this.learning(deckId, q, q.day.now + 1);
    if (due) return due;
    if (counts.newCards > 0 || counts.review > 0) {
      const options = this.deck(deckId).options;
      if (!this.newComesNext(deckId, options, q, counts)) {
        // mais atrasados primeiro
        return first(q.cards(q.openDecks(deckId, false), q.isDue), (a, b) => byText(a.schedule.dueDate!, b.schedule.dueDate!) || byId(a, b));
      }
      const fresh = q.cards(q.openDecks(deckId, true), q.isNew);
      return first(fresh, options.newOrder === 'random' ? byId : (a, b) => this.position(a) - this.position(b));
    }
    return this.learning(deckId, q, Math.min(q.day.now + LEARN_AHEAD, q.day.end));
  }

  private learning(deckId: string, q: Queue, until: number) {
    return first(q.cards(this.subtree(deckId), (s) => inLearning(s) && s.dueAt! < until), (a, b) => a.schedule.dueAt! - b.schedule.dueAt! || byId(a, b));
  }

  private newComesNext(deckId: string, options: FullOptions, q: Queue, counts: Counts) {
    if (!counts.newCards || !counts.review) return !counts.review;
    if (options.newReviewMix === 'new_first') return true;
    if (options.newReviewMix === 'reviews_first') return false;
    // espalha os novos entre as revisões: vai o grupo que está mais atrasado no dia
    const newDone = q.doneToday(deckId, true), reviewDone = q.doneToday(deckId, false);
    return newDone / (newDone + counts.newCards) < reviewDone / (reviewDone + counts.review);
  }

  private positions: Map<OfflineCard, number> | null = null;
  private position(c: OfflineCard) {
    this.positions ??= new Map(this.pack.cards.map((x, i) => [x, i]));
    return this.positions.get(c)!;
  }

  /* esconde até amanhã os outros cartões da mesma nota, se o baralho pedir */
  private burySiblings(c: OfflineCard, options: FullOptions, day: StudyDay) {
    const buried = this.siblings(c).filter((x) => {
      const s = x.schedule;
      const bury = (s.state === 'new' && options.buryNewSiblings) || (s.state === 'review' && options.buryReviewSiblings && s.dueDate! <= day.today);
      return bury && x !== c && !s.suspended && !isBuried(x, day);
    });
    buried.forEach((x) => { x.schedule.buriedUntil = addDays(day.today, 1); });
    return buried.map((x) => x.schedule.id);
  }

  private toStudyCard(c: OfflineCard, day: StudyDay): StudyCard {
    const s = c.schedule;
    const scheduler = new CardScheduler(scheduleOf(c), this.deck(c.deckId).options, day, s.id);
    return {
      id: s.id, noteId: c.noteId, deckId: c.deckId, topicId: c.topicId, type: c.type, ord: s.ord,
      queue: s.state === 'relearning' ? 'learning' : s.state, flag: s.flag, tags: c.tags,
      question: c.question, answer: c.answer, extra: c.extra, typeAnswer: c.typeAnswer, image: c.image, reps: s.reps, lapses: s.lapses,
      buttons: RATINGS.map((rating) => {
        const n = scheduler.answer(rating);
        return { rating, name: NAMES[rating], label: inLearning(n) ? secondsLabel(Math.floor((n.dueAt! - day.now) / 1000)) : daysLabel(n.intervalDays) };
      }),
    };
  }
}

const byId = (a: OfflineCard, b: OfflineCard) => byText(a.schedule.id, b.schedule.id);
const first = (list: OfflineCard[], order: (a: OfflineCard, b: OfflineCard) => number) =>
  list.reduce<OfflineCard | null>((best, c) => (best && order(best, c) <= 0 ? best : c), null);
