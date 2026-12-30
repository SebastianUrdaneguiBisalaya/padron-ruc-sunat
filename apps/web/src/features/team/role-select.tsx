"use client";

import { roles } from "@peru-ruc-lookup/auth/roles";
import type { Role } from "@peru-ruc-lookup/auth/roles";
import { roleTexts } from "@peru-ruc-lookup/i18n/web/roles";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@peru-ruc-lookup/ui/components/select";

import { useLang } from "@/providers/lang-provider";

interface RoleSelectProps {
  label: string;
  value: Role;
  disabled: boolean;
  onChange: (role: Role) => void;
}

export function RoleSelect({ label, value, disabled, onChange }: RoleSelectProps) {
  const { names } = roleTexts[useLang()];
  if (disabled) return <span className="text-muted-foreground">{names[value]}</span>;
  return (
    <Select
      items={names}
      value={value}
      onValueChange={(role) => role && role !== value && onChange(role)}
    >
      <SelectTrigger size="sm" aria-label={label} className="w-32 sm:w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {roles.map((role) => (
          <SelectItem key={role} value={role}>
            {names[role]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
