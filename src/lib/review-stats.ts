export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function calculateCurrentStreak(
  reviewedDates: Iterable<Date | string>,
  referenceDate: Date = new Date()
): number {
  const activeDateKeys = new Set<string>();
  for (const raw of reviewedDates) {
    activeDateKeys.add(toLocalDateKey(new Date(raw)));
  }

  const cursor = new Date(referenceDate);
  cursor.setHours(0, 0, 0, 0);
  if (!activeDateKeys.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streak = 0;
  while (activeDateKeys.has(toLocalDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
