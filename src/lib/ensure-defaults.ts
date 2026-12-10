import { prisma } from "@/lib/prisma";
import {
  BUILTIN_BASIC_FIELDS,
  BUILTIN_BUNPOU_FIELDS,
  BUILTIN_KOTOBA_FIELDS,
} from "@/lib/types";
import { buildDefaultStudyFieldRoles } from "@/lib/deck-field-layout";

const globalForDefaults = globalThis as unknown as {
  ngapalDefaultsPromise: Promise<{
    bunpouType: Awaited<ReturnType<typeof prisma.noteType.upsert>>;
    kotobaType: Awaited<ReturnType<typeof prisma.noteType.upsert>>;
    basicType: Awaited<ReturnType<typeof prisma.noteType.upsert>>;
  }> | undefined;
};

async function runEnsureDefaults() {
  const [, bunpouType, kotobaType, basicType] = await Promise.all([
    prisma.appSettings.upsert({
      where: { id: "default" },
      update: {},
      create: {
        id: "default",
        requestRetention: 0.92,
        maximumInterval: 365,
        enableFuzz: true,
        dailyNewLimit: 20,
        dailyReviewLimit: 200,
      },
    }),
    prisma.noteType.upsert({
      where: { name: "Bunpou" },
      update: {},
      create: {
        name: "Bunpou",
        kind: "bunpou",
        fieldsJson: JSON.stringify(BUILTIN_BUNPOU_FIELDS),
        frontField: "pattern",
        backField: "meaning",
        studyRolesJson: JSON.stringify(
          buildDefaultStudyFieldRoles(BUILTIN_BUNPOU_FIELDS, "pattern", "meaning")
        ),
        isBuiltin: true,
      },
    }),
    prisma.noteType.upsert({
      where: { name: "Kotoba" },
      update: {},
      create: {
        name: "Kotoba",
        kind: "kotoba",
        fieldsJson: JSON.stringify(BUILTIN_KOTOBA_FIELDS),
        frontField: "word",
        backField: "meaning",
        studyRolesJson: JSON.stringify(
          buildDefaultStudyFieldRoles(BUILTIN_KOTOBA_FIELDS, "word", "meaning")
        ),
        isBuiltin: true,
      },
    }),
    prisma.noteType.upsert({
      where: { name: "Basic" },
      update: {},
      create: {
        name: "Basic",
        kind: "custom",
        fieldsJson: JSON.stringify(BUILTIN_BASIC_FIELDS),
        frontField: "front",
        backField: "back",
        studyRolesJson: JSON.stringify(
          buildDefaultStudyFieldRoles(BUILTIN_BASIC_FIELDS, "front", "back")
        ),
        isBuiltin: true,
      },
    }),
  ]);

  return { bunpouType, kotobaType, basicType };
}

export async function ensureDefaults() {
  if (!globalForDefaults.ngapalDefaultsPromise) {
    globalForDefaults.ngapalDefaultsPromise = runEnsureDefaults().catch((err) => {
      globalForDefaults.ngapalDefaultsPromise = undefined;
      throw err;
    });
  }
  return globalForDefaults.ngapalDefaultsPromise;
}
