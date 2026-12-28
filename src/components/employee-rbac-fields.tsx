"use client";

import { RolePermissionMatrix } from "./rbac/role-permission-matrix";
import type { FieldValues, Path, UseFormRegister } from "react-hook-form";

export type DesignationOption = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  department?: { name: string } | null;
};

/** Free-text designation — creates/links a Designation master record on save. */
export function DesignationPicker<T extends FieldValues>({
  register,
  fieldName = "newDesignation" as Path<T>,
  placeholder = "e.g. Sales Executive, Manager",
}: {
  register: UseFormRegister<T>;
  /** @deprecated kept for call-site compatibility; dropdown removed */
  control?: unknown;
  designations?: DesignationOption[];
  fieldName?: Path<T>;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">Designation</span>
      <input
        className="h-11 w-full rounded-[10px] border border-border bg-card px-3"
        placeholder={placeholder}
        autoComplete="organization-title"
        {...register(fieldName)}
      />
      <span className="mt-1 block text-xs text-muted">
        Type the job title. New titles are saved automatically for reuse.
      </span>
    </label>
  );
}

export function PlantAccessPicker({
  plants,
  value,
  onChange,
}: {
  plants: { id: string; name: string; code: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="md:col-span-2 space-y-2">
      <p className="text-sm font-medium">Factory access</p>
      <ul className="flex flex-wrap gap-3">
        {plants.map((plant) => {
          const checked = value.includes(plant.id);
          return (
            <li key={plant.id}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => {
                    if (event.target.checked) onChange([...value, plant.id]);
                    else onChange(value.filter((id) => id !== plant.id));
                  }}
                />
                {plant.name} ({plant.code})
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PermissionChecklist({
  permissions,
  value,
  onChange,
}: {
  permissions: { code: string; name: string; module: string }[];
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  return <RolePermissionMatrix permissions={permissions} value={value} onChange={onChange} bulk={false} />;
}

export function RoleCheckboxList({
  roles,
  value,
  onChange,
  canAssignAdmin,
}: {
  roles: { id: string; code: string; name: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  canAssignAdmin?: boolean;
}) {
  const visible = roles.filter((r) => r.code !== "admin" || canAssignAdmin);
  return (
    <div className="md:col-span-2 space-y-2">
      <p className="text-sm font-medium">System roles (permissions)</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {visible.map((role) => (
          <li key={role.id}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={value.includes(role.id)}
                onChange={(event) => {
                  if (event.target.checked) onChange([...value, role.id]);
                  else onChange(value.filter((id) => id !== role.id));
                }}
              />
              {role.name}
              <span className="text-xs text-muted">({role.code})</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
