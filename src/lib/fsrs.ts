import {
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as FSRSCard,
  type Grade,
} from "ts-fsrs";
import type { AppSettings, Card } from "@/generated/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export function toFsrsCard(card: Card): FSRSCard {
  return {
    due: card.due,
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduledDays,
    learning_steps: 0,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as State,
    last_review: card.lastReview ?? undefined,
  };
}

export function createFsrsScheduler(settings: AppSettings) {
  const params = generatorParameters({
    request_retention: settings.requestRetention,
    maximum_interval: settings.maximumInterval,
    enable_fuzz: settings.enableFuzz,
    enable_short_term: false,
  });
  return fsrs(params);
}

/**
 * Simple, predictable FSRS scheduling without endless minute-step loops
 * or extreme initial jumps (e.g. Easy on a brand new card never jumps +8 days):
 * - Again (1): stays in Relearning (state 3), due in 1 minute (re-tested in current session).
 * - Hard (2): graduates to Review (state 2); New/Learning -> 1 day.
 * - Good (3): graduates to Review (state 2); New/Learning -> 1-2 days (capped at 2 days).
 * - Easy (4): graduates to Review (state 2); New/Learning -> capped at 3 days;
 *             Review cards capped at ceil(prev * 2.8 + 2) days so growth stays gradual.
 */
function scheduleSimpleFsrs(
  card: Card,
  rating: Grade,
  settings: AppSettings,
  now: Date
) {
  const scheduler = createFsrsScheduler(settings);
  const fCard = toFsrsCard(card);
  const result = scheduler.next(fCard, now, rating);
  const nextCard = result.card;

  const isInitial = card.state === 0 || card.state === 1 || card.reps === 0;

  if (rating === Rating.Again) {
    // Repeat within the same session (1 min) and mark as Relearning (state 3)
    return {
      ...nextCard,
      state: State.Relearning,
      scheduled_days: 0,
      due: new Date(now.getTime() + MINUTE_MS),
    };
  }

  let days = Math.max(1, Math.round(nextCard.scheduled_days || 1));

  if (isInitial) {
    if (rating === Rating.Hard) {
      days = 1;
    } else if (rating === Rating.Good) {
      days = Math.min(days, 2);
    } else if (rating === Rating.Easy) {
      days = Math.min(days, 3);
    }
  } else {
    const prevDays = Math.max(1, card.scheduledDays || 1);
    if (rating === Rating.Hard) {
      days = Math.max(1, Math.min(days, Math.ceil(prevDays * 1.3)));
    } else if (rating === Rating.Good) {
      days = Math.max(1, Math.min(days, Math.ceil(prevDays * 2.2 + 1)));
    } else if (rating === Rating.Easy) {
      days = Math.max(2, Math.min(days, Math.ceil(prevDays * 2.8 + 2)));
    }
  }

  days = Math.min(days, Math.max(1, settings.maximumInterval || 365));

  return {
    ...nextCard,
    state: State.Review,
    scheduled_days: days,
    due: new Date(now.getTime() + days * DAY_MS),
  };
}

export function formatIntervalLabel(due: Date, now: Date): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const diffMins = Math.round(diffMs / 60000);
  if (diffMins < 60) {
    return `${Math.max(1, diffMins)} mnt`;
  }
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) {
    return `${diffHours} jam`;
  }
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays} hari`;
  }
  const diffMonths = Math.round(diffDays / 30);
  if (diffMonths < 12) {
    return `${diffMonths} bln`;
  }
  const diffYears = (diffDays / 365).toFixed(1);
  return `${diffYears} thn`;
}

export function previewFsrsGrades(
  card: Card,
  settings: AppSettings,
  now = new Date()
) {
  const grades: { rating: Grade; key: string; label: string }[] = [
    { rating: Rating.Again, key: "1", label: "Again" },
    { rating: Rating.Hard, key: "2", label: "Hard" },
    { rating: Rating.Good, key: "3", label: "Good" },
    { rating: Rating.Easy, key: "4", label: "Easy" },
  ];

  return grades.map((g) => {
    const scheduled = scheduleSimpleFsrs(card, g.rating, settings, now);
    return {
      rating: g.rating,
      key: g.key,
      label: g.label,
      interval: formatIntervalLabel(scheduled.due, now),
      due: scheduled.due.toISOString(),
    };
  });
}

export function computeFsrsNext(
  card: Card,
  rating: Grade,
  settings: AppSettings,
  now = new Date()
) {
  const scheduled = scheduleSimpleFsrs(card, rating, settings, now);

  return {
    due: scheduled.due,
    stability: scheduled.stability,
    difficulty: scheduled.difficulty,
    elapsedDays: card.lastReview
      ? Math.max(
          0,
          Math.floor(
            (now.getTime() - card.lastReview.getTime()) / DAY_MS
          )
        )
      : 0,
    scheduledDays: scheduled.scheduled_days,
    reps: scheduled.reps,
    lapses: scheduled.lapses,
    state: scheduled.state as number,
    lastReview: scheduled.last_review ?? now,
  };
}
