/* Próximo agendamento de um cartão, com o fluxo do Anki: novo → etapas de aprendizado
   (minutos) → revisão (dias) → reaprendizado quando erra. Porta de CardScheduler.java:
   mudou lá, mude aqui e gere os casos de teste de novo (veja o README). */

import type { Rating } from '../flashcards';
import { addDays, daysBetween, type StudyDay } from './day';
import { Fsrs, type Memory } from './fsrs';
import type { FullOptions, Schedule } from './types';

const MINUTES_PER_DAY = 24 * 60;
const MIN_EASE = 1.3;
export const RATINGS: Rating[] = [1, 2, 3, 4];

const span = (days: number, start: number, end: number) => Math.max(Math.min(days, end) - start, 0);

/* O primeiro nextDouble() do SplittableRandom do Java, semeado com o cartão e o reps: assim a
   variação dos intervalos é a mesma nos dois lados. */
export function fuzzOf(cardId: string, reps: number) {
  let hash = 0;
  for (let i = 0; i < cardId.length; i++) hash = (Math.imul(31, hash) + cardId.charCodeAt(i)) | 0;
  const u64 = (x: bigint) => BigInt.asUintN(64, x);
  const shift = (n: number) => BigInt(n);
  let z = u64(BigInt(31) * BigInt(hash) + BigInt(reps) + BigInt('0x9e3779b97f4a7c15'));
  z = u64((z ^ (z >> shift(30))) * BigInt('0xbf58476d1ce4e5b9'));
  z = u64((z ^ (z >> shift(27))) * BigInt('0x94d049bb133111eb'));
  z ^= z >> shift(31);
  return Number(z >> shift(11)) / 2 ** 53;
}

export class CardScheduler {
  private readonly fsrs: Fsrs;
  private readonly memory: Memory[] = [];
  private readonly fuzz: number;

  constructor(private readonly card: Schedule, private readonly options: FullOptions, private readonly day: StudyDay, cardId: string) {
    this.fsrs = new Fsrs(options.fsrsWeights);
    this.fuzz = fuzzOf(cardId, card.reps);
    const previous = card.stability === null || card.difficulty === null ? null : { stability: card.stability, difficulty: card.difficulty };
    const elapsed = card.lastReviewDate === null ? 0 : Math.max(0, daysBetween(card.lastReviewDate, day.today));
    RATINGS.forEach((r) => { this.memory[r] = this.fsrs.next(previous, r, elapsed); });
  }

  answer(rating: Rating): Schedule {
    switch (this.card.state) {
      case 'review': return this.review(rating);
      case 'relearning': return this.steps(rating, 'relearning', this.options.relearningSteps);
      default: return this.steps(rating, 'learning', this.options.learningSteps);
    }
  }

  private steps(rating: Rating, state: 'learning' | 'relearning', steps: number[]): Schedule {
    const { ease, lapses, intervalDays } = this.card;
    if (!steps.length || rating === 4) return this.toReview(rating, this.graduationDays(rating), ease, lapses);
    const step = this.card.state === 'new' ? 0 : Math.min(this.card.step, steps.length - 1);
    const to = (n: number, minutes: number) => this.toStep(state, rating, n, minutes, intervalDays, ease, lapses);
    if (rating === 1) return to(0, steps[0]);
    if (rating === 2) return to(step, this.hardDelay(steps, step));
    return step + 1 < steps.length ? to(step + 1, steps[step + 1]) : this.toReview(rating, this.graduationDays(rating), ease, lapses);
  }

  /* "Difícil" repete a etapa; na primeira, fica entre "Errei" e "Bom" */
  private hardDelay(steps: number[], step: number) {
    const current = steps[step];
    if (step > 0) return current;
    return steps.length > 1 ? (current + steps[1]) / 2 : Math.min(current * 1.5, current + MINUTES_PER_DAY);
  }

  /* primeiro intervalo ao sair do aprendizado, ou a volta à revisão depois de um erro */
  private graduationDays(rating: Rating) {
    const o = this.options;
    if (o.algorithm === 'fsrs') {
      const days = this.fuzzed(this.fsrsDays(rating));
      return rating === 4 ? this.clamp(Math.max(days, this.fuzzed(this.fsrsDays(3)) + 1)) : days;
    }
    if (this.card.state === 'relearning') return this.clamp(Math.max(1, this.card.intervalDays) + (rating === 4 ? 1 : 0));
    return this.fuzzed(rating === 4 ? o.easyInterval : o.graduatingInterval);
  }

  private review(rating: Rating): Schedule {
    const { card, options: o } = this;
    const ease = card.ease ?? o.startingEase;
    if (rating === 1) return this.lapse(Math.max(MIN_EASE, ease - 0.20));
    let hard: number, good: number, easy: number;
    if (o.algorithm === 'fsrs') {
      hard = this.fsrsDays(2); good = this.fsrsDays(3); easy = this.fsrsDays(4);
    } else {
      // SM-2: acertar com atraso conta a favor, porque a memória durou mais que o previsto
      const current = Math.max(1, card.intervalDays);
      const late = card.dueDate === null ? 0 : Math.max(0, daysBetween(card.dueDate, this.day.today));
      hard = current * o.hardMultiplier * o.intervalMultiplier;
      if (o.hardMultiplier > 1) hard = Math.max(hard, current + 1);
      good = (current + late / 2) * ease * o.intervalMultiplier;
      easy = (current + late) * ease * o.easyBonus * o.intervalMultiplier;
    }
    const hardDays = this.fuzzed(hard);
    const goodDays = Math.max(this.fuzzed(good), hardDays + 1);
    const easyDays = Math.max(this.fuzzed(easy), goodDays + 1);
    if (rating === 2) return this.toReview(rating, this.clamp(hardDays), Math.max(MIN_EASE, ease - 0.15), card.lapses);
    if (rating === 3) return this.toReview(rating, this.clamp(goodDays), ease, card.lapses);
    return this.toReview(rating, this.clamp(easyDays), ease + 0.15, card.lapses);
  }

  private lapse(ease: number): Schedule {
    const { card, options: o } = this;
    const raw = o.algorithm === 'fsrs' ? this.fsrsDays(1) : card.intervalDays * o.lapseMultiplier;
    const days = this.clamp(Math.max(o.minInterval, Math.round(raw)));
    return o.relearningSteps.length
      ? this.toStep('relearning', 1, 0, o.relearningSteps[0], days, ease, card.lapses + 1)
      : this.toReview(1, days, ease, card.lapses + 1);
  }

  private toStep(state: 'learning' | 'relearning', rating: Rating, step: number, minutes: number, intervalDays: number, ease: number | null, lapses: number): Schedule {
    let dueAt = this.day.now + Math.round(minutes * 60) * 1000;
    // etapa que passa do dia fica disponível desde o começo do dia em que cai
    if (dueAt >= this.day.end) dueAt = this.day.startOf(this.day.dateOf(dueAt));
    return { state, step, dueAt, dueDate: null, intervalDays, ease, ...this.memory[rating], lastReviewDate: this.day.today, reps: this.card.reps + 1, lapses };
  }

  private toReview(rating: Rating, days: number, ease: number | null, lapses: number): Schedule {
    return {
      state: 'review', step: 0, dueAt: null, dueDate: addDays(this.day.today, days), intervalDays: days, ease: ease ?? this.options.startingEase,
      ...this.memory[rating], lastReviewDate: this.day.today, reps: this.card.reps + 1, lapses,
    };
  }

  private fsrsDays(rating: Rating) { return this.fsrs.interval(this.memory[rating].stability, this.options.desiredRetention); }
  private clamp(days: number) { return Math.min(Math.max(days, 1), this.options.maxInterval); }

  /* varia um pouco os intervalos maiores que 2 dias, para cartões estudados juntos não voltarem sempre no mesmo dia */
  private fuzzed(raw: number) {
    const most = this.options.maxInterval;
    const days = Math.min(Math.max(Math.round(raw), 1), most);
    if (!this.options.fuzz || days < 2.5) return days;
    const delta = 1 + 0.15 * span(days, 2.5, 7) + 0.10 * span(days, 7, 20) + 0.05 * span(days, 20, Infinity);
    const max = Math.min(Math.round(days + delta), most);
    const min = Math.min(Math.max(2, Math.round(days - delta)), max);
    return min + Math.floor(this.fuzz * (max - min + 1));
  }
}
