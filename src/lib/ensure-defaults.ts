import { prisma } from "@/lib/prisma";
import {
  BUILTIN_BASIC_FIELDS,
  BUILTIN_BUNPOU_FIELDS,
  BUILTIN_KOTOBA_FIELDS,
} from "@/lib/types";

export async function ensureDefaults() {
  // Ensure default AppSettings
  await prisma.appSettings.upsert({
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
  });

  // Ensure built-in NoteTypes
  const bunpouType = await prisma.noteType.upsert({
    where: { name: "Bunpou" },
    update: {},
    create: {
      name: "Bunpou",
      kind: "bunpou",
      fieldsJson: JSON.stringify(BUILTIN_BUNPOU_FIELDS),
      frontField: "pattern",
      backField: "meaning",
      isBuiltin: true,
    },
  });

  const kotobaType = await prisma.noteType.upsert({
    where: { name: "Kotoba" },
    update: {},
    create: {
      name: "Kotoba",
      kind: "kotoba",
      fieldsJson: JSON.stringify(BUILTIN_KOTOBA_FIELDS),
      frontField: "word",
      backField: "meaning",
      isBuiltin: true,
    },
  });

  const basicType = await prisma.noteType.upsert({
    where: { name: "Basic" },
    update: {},
    create: {
      name: "Basic",
      kind: "custom",
      fieldsJson: JSON.stringify(BUILTIN_BASIC_FIELDS),
      frontField: "front",
      backField: "back",
      isBuiltin: true,
    },
  });

  return { bunpouType, kotobaType, basicType };
}
