"use client";

import { ModernSelect } from "@/components/ModernSelect";
import type { FieldDef } from "@/lib/types";
import type { StudyFieldRoleKey, StudyFieldRoles } from "@/lib/deck-field-layout";

const OPTIONAL_ROLES: { key: StudyFieldRoleKey; label: string }[] = [
  { key: "readingField", label: "Cara Baca" },
  { key: "contextField", label: "Kalimat Konteks" },
  { key: "setsuzokuField", label: "Setsuzoku" },
];

export function StudyOptionalRoleFieldsEditor({
  fields,
  roles,
  onChange,
}: {
  fields: FieldDef[];
  roles: StudyFieldRoles;
  onChange: (key: StudyFieldRoleKey, value: string) => void;
}) {
  const options = [
    { value: "", label: "Otomatis" },
    ...fields.map((field) => ({ value: field.key, label: field.label || field.key })),
  ];

  return (
    <div className="grid sm:grid-cols-3 gap-2.5">
      {OPTIONAL_ROLES.map((role) => (
        <div key={role.key}>
          <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
            {role.label} (opsional)
          </label>
          <ModernSelect
            compact
            hideEmptyOption
            options={options}
            value={roles[role.key]}
            onChange={(value) => onChange(role.key, value)}
          />
        </div>
      ))}
    </div>
  );
}
