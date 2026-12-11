import { prisma } from "@/lib/prisma";

export async function loadDayStreak(todayStart: Date): Promise<number> {
  const year = todayStart.getFullYear();
  const month = todayStart.getMonth();
  let day = todayStart.getDate();
  let dayEnd = new Date(year, month, day + 1).toISOString();
  let streak = 0;
  let checkingToday = true;

  while (true) {
    // Keep local midnight boundaries even when the database runs remotely.
    const days = Array.from({ length: 32 }, () => {
      const start = new Date(year, month, day--).toISOString();
      const range = [start, dayEnd];
      dayEnd = start;
      return range;
    });

    const activity = await prisma.$queryRaw<{ active: bigint }[]>`
      SELECT EXISTS (
        SELECT 1 FROM "ReviewLog"
        WHERE "reviewedAt" >= json_extract(day.value, '$[0]')
          AND "reviewedAt" < json_extract(day.value, '$[1]')
      ) AS "active"
      FROM json_each(${JSON.stringify(days)}) AS day
      ORDER BY day.key
    `;

    for (const { active } of activity) {
      if (active) streak++;
      else if (!checkingToday) return streak;
      checkingToday = false;
    }
  }
}
