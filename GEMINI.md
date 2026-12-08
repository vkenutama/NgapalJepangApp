---
description: UI, Active Recall, and Next.js 16 + Prisma conventions for Ngapal Jepang
---

# Ngapal Jepang — Project Conventions

1. **Dark Mode, Surface & Text Contrast**:
   - Every light-mode hover class (e.g., `hover:bg-amber-100`, `hover:bg-teal-100`, `hover:text-stone-800`) MUST include an explicit dark-mode counterpart (`dark:hover:bg-...`, `dark:hover:text-...`) so text never blends into the background.
   - Modals and wheel/mode pickers in dark mode MUST use `#18181B` (`dark:bg-[#18181B]`) to match card surfaces.
   - Japanese example/context sentences MUST use high-contrast primary text (`text-stone-900 dark:text-stone-100` or `var(--foreground)`) at a comfortable reading size (`text-base` / `sm:text-lg`), never muted/secondary text colors or overly small text.
   - Default furigana display mode is `"hover"` (not `"show"`).
2. **Modern Custom UI Only & Saved Preferences**:
   - Never use raw browser `confirm()`/`alert()` popups or unstyled native `<select>` elements — always use `useConfirm()` (`ConfirmDialogProvider`) and `ModernSelect` / `DeckSelect` (`dark:bg-[#18181B]`) with modern segmented controls. Any `DeckSelect` placed inside a bottom-anchored bar (`fixed bottom-*`) must pass `direction="up"` so options open upward without clipping.
   - Persist user UI preferences (such as sort order, theme, and view toggles) in `localStorage` (hydration-safe via `useEffect`) so selections survive navigation and reloads.
3. **Minimal Icon Discipline**: Use crisp `lucide-react` or custom SVG icons (`title` + `aria-label`) instead of raw emoji/text labels for compact card/toolbar actions and badges. Keep study controls in a single compact row so the flashcard remains the primary focus.
4. **Semantic Status Colors**: Missed, incorrect, or lapsed kotoba indicators MUST use red/rose (`red-*` / `rose-*`) for clear visibility — never purple.
5. **Active Recall & Grading Contracts**:
   - In Quiz, Write, `Uji Sistem`, and `Belajar` Phase 2 (*Uji Aktif*), never render `fields.reading` or force-show furigana before the user submits an answer (`Belajar` Phase 1 *Kenalkan* intentionally shows full reading/furigana).
   - `gradeTypedAnswer()` in `src/lib/answer-grader.ts` returns `AnswerGradeResult` with `verdict: "correct" | "almost" | "wrong"` (not `isCorrect`).
6. **Scalable Subdeck Lists**: Keep subdeck lists bounded with a scrollable container and a search filter to avoid vertical page bloat.
7. **Prisma & Next.js 16 Verification**:
   - Wrap `usePathname()`, `useParams()`, and `useSearchParams()` in `<Suspense>`.
   - After modifying `prisma/schema.prisma`, run `npx prisma db push` (and remind the user to restart `npm run dev` if it was already running so `globalThis.prisma` refreshes).
   - Run `npm run build` to verify TypeScript and Next.js production build after edits.
