"use client";

import {
  useWatch,
  type Control,
  type FieldValues,
  type Path,
  type UseFormRegister,
  type UseFormSetValue,
} from "react-hook-form";
import { DesignationPicker, type DesignationOption } from "@/components/employee-rbac-fields";
import { EmployeeSupervisorPicker } from "@/components/employee-supervisor-picker";
import { Field, controlClass } from "@/components/ui";

export type ManagerOption = {
  id: string;
  name: string;
  code: string;
  designation: string | null;
};

export type UserFormOptions = {
  departments: { id: string; name: string }[];
  /** Optional — designation is typed free-text now. */
  designations?: DesignationOption[];
  shifts: { id: string; name: string }[];
  plants: { id: string; name: string; code: string }[];
  defaultPlantIds: string[];
  /** Active employees who can be selected as "Reporting to". */
  managers?: ManagerOption[];
};

type AccountFields = {
  roleCode: string;
  staffRoleCode?: string;
  employeeCode?: string;
  designationId?: string;
  newDesignation?: string;
  departmentId?: string;
  shiftId?: string;
  supervisorId?: string;
  addressLine?: string;
};

export function UserAccountTypeFields<T extends FieldValues & AccountFields>({
  control,
  register,
  setValue,
  options,
  employeeCodeReadOnly = false,
  employeeCodeValue,
  excludeEmployeeId,
}: {
  control: Control<T>;
  register: UseFormRegister<T>;
  setValue?: UseFormSetValue<T>;
  options: UserFormOptions;
  /** When editing an existing employee, Employee ID must stay fixed. */
  employeeCodeReadOnly?: boolean;
  employeeCodeValue?: string;
  /** Hide this employee from Reporting to (self). */
  excludeEmployeeId?: string;
}) {
  const roleCode = useWatch({ control, name: "roleCode" as Path<T> });
  const supervisorId = (useWatch({ control, name: "supervisorId" as Path<T> }) as string | undefined) ?? "";

  if (roleCode === "supplier") {
    return (
      <div className="md:col-span-2 rounded-xl border border-border bg-muted/15 p-4">
        <p className="mb-3 text-sm font-semibold">Supplier profile</p>
        <p className="mb-4 text-xs text-muted">
          Creates the supplier master record and portal login together so this supplier appears on purchase orders.
        </p>
        <Field label="Address line">
          <input
            className={controlClass}
            placeholder="Street, city, state"
            {...register("addressLine" as Path<T>)}
          />
        </Field>
      </div>
    );
  }

  if (roleCode !== "employee") return null;

  return (
    <div className="md:col-span-2 rounded-xl border border-border bg-muted/15 p-4">
      <p className="mb-3 text-sm font-semibold">Employee profile</p>
      <p className="mb-4 text-xs text-muted">
        Creates the HR employee record and a shop-floor login. Grant extra screens later from Employees.
        Employees can access all factories — no factory assignment is required.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Employee ID">
          {employeeCodeReadOnly ? (
            <input className={controlClass} value={employeeCodeValue ?? ""} readOnly disabled />
          ) : (
            <input
              className={controlClass}
              placeholder="Auto-generated if blank"
              {...register("employeeCode" as Path<T>)}
            />
          )}
        </Field>
        <Field label="Department">
          <select className={controlClass} {...register("departmentId" as Path<T>)}>
            <option value="">None</option>
            {options.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Shift">
          <select className={controlClass} {...register("shiftId" as Path<T>)}>
            <option value="">None</option>
            {options.shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <DesignationPicker register={register} />
        {/* Keep RHF tracking even when value is set via checkbox picker. */}
        <input type="hidden" {...register("supervisorId" as Path<T>)} />
        {setValue ? (
          <EmployeeSupervisorPicker
            candidates={options.managers ?? []}
            value={supervisorId}
            excludeId={excludeEmployeeId}
            onChange={(id) =>
              setValue("supervisorId" as Path<T>, id as never, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
        ) : (
          <Field label="Reporting to">
            <select className={controlClass} {...register("supervisorId" as Path<T>)}>
              <option value="">None</option>
              {(options.managers ?? []).map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.name}
                  {manager.designation ? ` · ${manager.designation}` : ""} ({manager.code})
                </option>
              ))}
            </select>
          </Field>
        )}
        {(options.managers?.length ?? 0) === 0 ? (
          <p className="md:col-span-2 text-xs text-muted">
            No employees created yet. After the first employee exists, they will appear here for reporting.
          </p>
        ) : null}
      </div>
    </div>
  );
}
