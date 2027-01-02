"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { FormFeedback } from "@/components/form-feedback";
import { UserAccountTypeFields, type UserFormOptions } from "@/components/user-account-fields";
import { Button, Field, controlClass, emailInputProps, emailValidation, mobileInputProps, mobileValidation } from "@/components/ui";
import { usePost } from "@/components/use-post";
import { ROLE_LABELS } from "@/lib/permissions";
import { PermissionChecklist } from "@/components/employee-rbac-fields";

/** Customer portal logins are temporarily disabled. */
const USER_CREATE_ROLES = ["employee", "supplier"] as const;

type FormValues = {
  name: string;
  email: string;
  phone: string;
  password?: string;
  roleCode: (typeof USER_CREATE_ROLES)[number] | "customer";
  staffRoleCode: string;
  employeeCode: string;
  designationId: string;
  newDesignation: string;
  departmentId: string;
  shiftId: string;
  supervisorId: string;
  addressLine: string;
  permissionCodes: string[];
  assignedRoleId: string;
};

export function UserCreateForm({ options, userId, contact, initial }: {
  options: UserFormOptions;
  userId?: string;
  contact?: { id: string; role: "supplier" | "customer" };
  initial?: Partial<FormValues>;
}) {
  const editing = Boolean(userId || contact);
  const { post, error, success, pending } = usePost();
  const [visible, setVisible] = useState(false);
  const [permissionCodes, setPermissionCodes] = useState<string[]>(initial?.permissionCodes ?? []);
  const form = useForm<FormValues>({
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      password: undefined,
      roleCode: "employee",
      staffRoleCode: "operator",
      employeeCode: "",
      designationId: "",
      newDesignation: "",
      departmentId: "",
      shiftId: "",
      supervisorId: "",
      addressLine: "",
      permissionCodes: [],
      assignedRoleId: "",
      ...initial,
    },
  });
  const roleCode = useWatch({ control: form.control, name: "roleCode" });

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          contact ? "/api/v1/users/contact" : userId ? "/api/v1/users/" + userId : "/api/v1/users",
          contact ? { ...contact, name: values.name, email: values.email, phone: values.phone, addressLine: values.addressLine } : {
            ...values,
            password: values.password || undefined,
            designationId: undefined,
            departmentId: values.departmentId || undefined,
            shiftId: values.shiftId || undefined,
            supervisorId: values.roleCode === "employee" ? values.supervisorId || "" : undefined,
            newDesignation: values.newDesignation?.trim() || undefined,
            employeeCode: values.employeeCode || undefined,
            addressLine: values.roleCode === "supplier" ? values.addressLine : undefined,
            permissionCodes: values.roleCode === "employee" ? permissionCodes : undefined,
            assignedRoleId: values.roleCode === "employee" ? values.assignedRoleId : undefined,
          },
          {
            redirectTo: "/users",
            successMessage: editing ? "Changes saved." : "User created successfully.",
          },
        ),
      )}
    >
      <Field label="Name" required>
        <input className={controlClass} required {...form.register("name")} />
      </Field>
      <Field label="Email" required={!contact}>
        <input className={controlClass} {...emailInputProps} required={!contact} autoComplete="off" {...form.register("email", emailValidation)} />
      </Field>
      <Field label="Phone">
        <input className={controlClass} {...mobileInputProps} autoComplete="off" {...form.register("phone", mobileValidation)} />
      </Field>
      {contact ? (
        <Field label="Account type">
          <input className={controlClass} readOnly value={ROLE_LABELS[contact.role] ?? contact.role} />
        </Field>
      ) : <Field label="Account type" required>
        <select className={controlClass} required {...form.register("roleCode")}>
          {USER_CREATE_ROLES.map((code) => (
            <option key={code} value={code}>
              {ROLE_LABELS[code] ?? code}
            </option>
          ))}
        </select>
      </Field>}
      {!contact && (
        <Field label={editing ? "New password (leave blank to keep current)" : "Password"} required={!editing}>
          <div className="flex gap-2">
            <input
              className={controlClass}
              type={visible ? "text" : "password"}
              required={!editing}
              autoComplete="new-password"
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
        editing={editing}
        options={options}
      />
      {!contact && roleCode === "employee" ? <Field label="Role"><select className={controlClass} {...form.register("assignedRoleId")}><option value="">No role label</option>{(options.roles ?? []).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select><span className="mt-1 block text-xs text-muted">The role organizes this user. Permissions are selected separately below.</span></Field> : null}
      {!contact && roleCode === "employee" ? <div className="md:col-span-2"><PermissionChecklist permissions={options.permissions ?? []} value={permissionCodes} onChange={setPermissionCodes} /></div> : null}
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button type="submit" pending={pending}>
          {editing ? "Save changes" : "Create user"}
        </Button>
      </div>
    </form>
  );
}
