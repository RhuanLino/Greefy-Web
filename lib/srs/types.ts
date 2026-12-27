/* Formatos do estudo sem internet. Seguem os DTOs FlashOffline* da Greefy API. */

import type { Card, Deck, DeckOptions, NoteType, Rating, StudyCard } from '../flashcards';
import type { Segment } from '../flashText';

/* opções completas: a API já preenche os padrões e a herança dos baralhos acima */
export interface FullOptions extends DeckOptions {
  fsrsWeights: number[]; graduatingInterval: number; easyInterval: number; minInterval: number;
  startingEase: number; easyBonus: number; hardMultiplier: number; lapseMultiplier: number; intervalMultiplier: number;
  leechThreshold: number; fuzz: boolean;
}

/* o que o algoritmo lê e devolve; datas de estudo em yyyy-mm-dd, dueAt em ms */
export interface Schedule {
  state: Card['state']; step: number; dueAt: number | null; dueDate: string | null; intervalDays: number;
  ease: number | null; stability: number | null; difficulty: number | null; lastReviewDate: string | null; reps: number; lapses: number;
}

export interface OfflineCard {
  noteId: string; deckId: string; topicId: string | null; type: NoteType; tags: string[];
  question: Segment[]; answer: Segment[]; extra: string | null; typeAnswer: string | null; image: StudyCard['image'];
  step: number; // etapa atual do aprendizado
  schedule: Card & Omit<Schedule, 'step'>;
}

export interface OfflineDeck {
  deck: Deck; options: FullOptions;
  extraDate: string | null; extraNew: number; extraReviews: number; // "estudar mais": só vale em extraDate
  doneNew: number; doneReviews: number; // feitos em today, sem somar os sub-baralhos
}

export interface OfflinePack {
  generatedAt: number; today: string; timezone: string; dayStartHour: number;
  decks: OfflineDeck[];
  cards: OfflineCard[]; // na ordem em que os novos são apresentados
}

/* resposta no formato de POST /reviews/sync */
export interface OfflineReview { id: string; cardId: string; rating: Rating; timeMs: number; reps: number; answeredAt: number }

/* resposta dada neste aparelho: conta nos limites do dia, pode ser desfeita e espera o envio */
export interface LogEntry {
  review: OfflineReview; deckId: string; date: string;
  before: Schedule; buried: string[]; tagged: boolean; suspended: boolean;
  sending?: boolean; // em trânsito: a API pode já ter contado
  sent?: boolean; // já está no servidor: não dá mais para desfazer aqui
}
