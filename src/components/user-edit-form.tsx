"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { FormFeedback } from "@/components/form-feedback";
import { UserAccountTypeFields, type UserFormOptions } from "@/components/user-account-fields";
import { Button, Field, controlClass, mobileInputProps, mobileValidation } from "@/components/ui";
import { usePost } from "@/components/use-post";
import { ROLE_LABELS } from "@/lib/permissions";

/** Customer portal logins are temporarily disabled. */
const USER_ROLES = ["employee", "supplier"] as const;

type FormValues = {
  email: string;
  name: string;
  phone: string;
  roleCode: (typeof USER_ROLES)[number];
  staffRoleCode: string;
  employeeCode: string;
  designationId: string;
  newDesignation: string;
  departmentId: string;
  shiftId: string;
  supervisorId: string;
  password: string;
  addressLine: string;
};

export function UserEditForm({
  userId,
  defaultValues,
  options,
  employeeCodeLocked = false,
  excludeEmployeeId,
}: {
  userId: string;
  defaultValues: FormValues;
  options: UserFormOptions;
  /** Existing employee ID must never change on edit. */
  employeeCodeLocked?: boolean;
  /** Hide self from Reporting to picker. */
  excludeEmployeeId?: string;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm<FormValues>({ defaultValues });
  const [visible, setVisible] = useState(false);
  const roleCode = useWatch({ control: form.control, name: "roleCode" });

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          `/api/v1/users/${userId}`,
          {
            ...values,
            email: values.email.trim(),
            password: values.password || undefined,
            designationId: undefined,
            departmentId: values.departmentId || undefined,
            shiftId: values.shiftId || undefined,
            supervisorId:
              values.roleCode === "employee" ? values.supervisorId || "" : undefined,
            newDesignation: values.newDesignation?.trim() || undefined,
            // Never send a changed employee code when locked; server also preserves it.
            employeeCode: employeeCodeLocked ? undefined : values.employeeCode || undefined,
            addressLine: values.roleCode === "supplier" ? values.addressLine || undefined : undefined,
          },
          {
            redirectTo: `/users/${userId}`,
            successMessage: "User updated successfully.",
          },
        ),
      )}
    >
      <Field label="Email" required>
        <input className={controlClass} type="email" required autoComplete="email" {...form.register("email")} />
      </Field>
      <Field label="Name" required>
        <input className={controlClass} required {...form.register("name")} />
      </Field>
      <Field label="Phone">
        <input className={controlClass} {...mobileInputProps} autoComplete="off" {...form.register("phone", mobileValidation)} />
      </Field>
      <Field label="Account type" required>
        <select className={controlClass} required {...form.register("roleCode")}>
          {USER_ROLES.map((code) => (
            <option key={code} value={code}>
              {ROLE_LABELS[code] ?? code}
            </option>
          ))}
        </select>
      </Field>
      {roleCode === "employee" && (
        <Field label="New password">
          <div className="flex gap-2">
            <input
              className={controlClass}
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Leave blank to keep current"
              {...form.register("password")}
            />
            <button type="button" className="cursor-pointer btn-ghost shrink-0" onClick={() => setVisible((v) => !v)}>
              {visible ? "Hide" : "Show"}
            </button>
          </div>
        </Field>
      )}
      <UserAccountTypeFields
        control={form.control}
        register={form.register}
        setValue={form.setValue}
        options={options}
        employeeCodeReadOnly={employeeCodeLocked}
        employeeCodeValue={defaultValues.employeeCode}
        excludeEmployeeId={excludeEmployeeId}
      />
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button type="submit" pending={pending}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
