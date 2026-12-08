import type { ReviewRating, SavedItem } from './types.js';

const QUALITY_MAP: Record<ReviewRating, number> = {
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
};

export interface SrsUpdateResult {
  srs_interval: number;
  srs_ease: number;
  srs_reps: number;
  next_review_at: string;
}

/**
 * Standard SM-2 spaced repetition scheduling.
 */
export function calculateNextReview(
  item: Pick<SavedItem, 'srs_interval' | 'srs_ease' | 'srs_reps'>,
  rating: ReviewRating,
  now = new Date()
): SrsUpdateResult {
  const q = QUALITY_MAP[rating];
  let reps = item.srs_reps || 0;
  let interval = item.srs_interval || 0;
  let ease = item.srs_ease || 2.5;

  if (q < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (reps === 0) {
      interval = rating === 'easy' ? 4 : 1;
    } else if (reps === 1) {
      interval = rating === 'hard' ? 3 : rating === 'easy' ? 8 : 6;
    } else {
      const multiplier = rating === 'hard' ? 1.2 : rating === 'easy' ? ease * 1.3 : ease;
      interval = Math.max(1, Math.round(interval * multiplier));
    }
    reps += 1;
  }

  ease = ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (ease < 1.3) ease = 1.3;
  ease = Math.round(ease * 100) / 100;

  const nextDate = new Date(now.getTime());
  if (rating === 'again') {
    // Re-show in 10 minutes
    nextDate.setMinutes(nextDate.getMinutes() + 10);
  } else {
    nextDate.setDate(nextDate.getDate() + interval);
  }

  return {
    srs_interval: interval,
    srs_ease: ease,
    srs_reps: reps,
    next_review_at: nextDate.toISOString(),
  };
}

export function isDueForReview(item: SavedItem, now = new Date()): boolean {
  if (item.stage === 'ignored') return false;
  if (!item.next_review_at) return true;
  return new Date(item.next_review_at).getTime() <= now.getTime();
}
