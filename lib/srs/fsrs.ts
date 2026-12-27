/* FSRS-6: a memória de cada cartão com estabilidade (dias até a chance de lembrar cair
   para 90%) e dificuldade (1 a 10). Mesmas fórmulas de Fsrs.java, conferidas com o py-fsrs. */

import type { Rating } from '../flashcards';

const DEFAULT_WEIGHTS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

export interface Memory { stability: number; difficulty: number }

const { exp, max, min, pow } = Math;
const clampStability = (s: number) => min(max(s, 0.001), 36500);
const clampDifficulty = (d: number) => min(max(d, 1), 10);

export class Fsrs {
  private readonly w: number[];
  private readonly decay: number;
  private readonly factor: number;

  /* 21 parâmetros, ou vazio para os padrões */
  constructor(weights: number[]) {
    this.w = weights.length ? weights : DEFAULT_WEIGHTS;
    this.decay = -this.w[20];
    this.factor = pow(0.9, 1 / this.decay) - 1;
  }

  /* memória depois de uma resposta; elapsed: dias de estudo desde a última (0 = mesmo dia) */
  next(prev: Memory | null, rating: Rating, elapsed: number): Memory {
    if (!prev) return { stability: clampStability(this.w[rating - 1]), difficulty: clampDifficulty(this.initialDifficulty(rating)) };
    const stability = elapsed < 1 ? this.shortTerm(prev.stability, rating) : this.longTerm(prev, rating, this.retrievability(prev.stability, elapsed));
    return { stability: clampStability(stability), difficulty: this.nextDifficulty(prev.difficulty, rating) };
  }

  retrievability(stability: number, elapsed: number) { return pow(1 + this.factor * elapsed / stability, this.decay); }

  /* dias até a chance de lembrar cair para a retenção desejada */
  interval(stability: number, retention: number) { return stability / this.factor * (pow(retention, 1 / this.decay) - 1); }

  private initialDifficulty(rating: number) { return this.w[4] - exp(this.w[5] * (rating - 1)) + 1; }

  private nextDifficulty(difficulty: number, rating: number) {
    const w = this.w;
    const damped = difficulty + (10 - difficulty) * (-w[6] * (rating - 3)) / 9;
    return clampDifficulty(w[7] * this.initialDifficulty(4) + (1 - w[7]) * damped);
  }

  private shortTerm(s: number, rating: number) {
    const w = this.w;
    const increase = exp(w[17] * (rating - 3 + w[18])) * pow(s, -w[19]);
    return s * (rating >= 2 ? max(increase, 1) : increase);
  }

  private longTerm({ stability: s, difficulty: d }: Memory, rating: number, r: number) {
    const w = this.w;
    if (rating === 1) {
      const forget = w[11] * pow(d, -w[12]) * (pow(s + 1, w[13]) - 1) * exp((1 - r) * w[14]);
      return min(forget, s / exp(w[17] * w[18]));
    }
    const hard = rating === 2 ? w[15] : 1, easy = rating === 4 ? w[16] : 1;
    return s * (1 + exp(w[8]) * (11 - d) * pow(s, -w[9]) * (exp((1 - r) * w[10]) - 1) * hard * easy);
  }
}
