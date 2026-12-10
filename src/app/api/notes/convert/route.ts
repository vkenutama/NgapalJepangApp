import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  conversionPlan,
  type ConversionMappings,
  type ConversionResolutions,
} from "@/lib/note-conversion";
import { buildSearchText } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (
      !Array.isArray(body.noteIds) ||
      !body.noteIds.length ||
      body.noteIds.length > 500 ||
      body.noteIds.some((id: unknown) => typeof id !== "string")
    )
      return NextResponse.json(
        { error: "Pilih 1–500 kartu." },
        { status: 400 },
      );
    const ids = [...new Set(body.noteIds as string[])];
    const mappings = (body.mappings ?? {}) as ConversionMappings;
    const resolutions = (body.resolutions ?? {}) as ConversionResolutions;
    if (
      !mappings ||
      typeof mappings !== "object" ||
      Array.isArray(mappings) ||
      Object.values(mappings).some(
        (m) =>
          !m ||
          typeof m !== "object" ||
          Array.isArray(m) ||
          Object.values(m).some((v) => typeof v !== "string"),
      ) ||
      !resolutions ||
      typeof resolutions !== "object" ||
      Object.values(resolutions).some((v) => v !== "source" && v !== "target")
    )
      return NextResponse.json(
        { error: "Pemetaan tidak valid." },
        { status: 400 },
      );
    // Prime migrations outside the interactive transaction as well.
    await prisma.noteType.count();
    const result = await prisma.$transaction(
      async (tx) => {
        const target = await tx.noteType.findUnique({
          where: { id: String(body.targetTypeId ?? "") },
        });
        if (!target || !["bunpou", "kotoba"].includes(target.kind))
          throw new Error("Tipe tujuan harus Bunpou atau Kotoba.");
        const notes = await tx.note.findMany({
          where: { id: { in: ids } },
          include: {
            noteType: true,
            deck: { select: { cardTemplateJson: true } },
          },
        });
        if (notes.length !== ids.length)
          throw new Error(
            "Sebagian kartu tidak ditemukan. Muat ulang pilihan.",
          );
        const plans = notes.map((note) =>
          conversionPlan(note, target, mappings, resolutions),
        );
        const blocked = plans.some(
          (p) => p.conflicts.length || p.errors.length,
        );
        if (!body.commit) return { plans, blocked, committed: false };
        if (blocked)
          return {
            plans,
            blocked: true,
            committed: false,
            error: "Selesaikan seluruh konflik sebelum menerapkan.",
          };
        if (plans.some((p) => body.versions?.[p.id] !== p.version))
          return {
            plans,
            blocked: true,
            committed: false,
            stale: true,
            error: "Data berubah sejak pratinjau. Tinjau ulang hasil terbaru.",
          };
        for (const plan of plans) {
          if (plan.unchanged) continue;
          const old = notes.find((n) => n.id === plan.id)!;
          const updated = await tx.note.updateMany({
            where: { id: plan.id, updatedAt: old.updatedAt },
            data: {
              noteTypeId: target.id,
              fieldsJson: JSON.stringify(plan.fields),
              cardConfigJson: JSON.stringify(plan.config),
              searchText: buildSearchText(plan.fields, old.tags),
            },
          });
          if (updated.count !== 1)
            throw new Error(
              "Kartu telah berubah. Seluruh konversi dibatalkan; buat pratinjau baru.",
            );
        }
        return {
          plans,
          blocked: false,
          committed: true,
          count: plans.filter((p) => !p.unchanged).length,
        };
      },
      { timeout: 20000 },
    );
    return NextResponse.json(result, { status: result.error ? 409 : 200 });
  } catch (error) {
    console.error("Convert notes", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Konversi gagal. Seluruh perubahan dibatalkan.",
      },
      { status: 400 },
    );
  }
}
