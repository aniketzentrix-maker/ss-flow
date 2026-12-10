"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { CreateDialog } from "@/components/create-dialog";
import { PermissionChecklist } from "@/components/employee-rbac-fields";
import {
  EmployeeReportingHierarchy,
  type ReportCandidate,
} from "@/components/employee-reporting-hierarchy";
import { EmployeeSupervisorPicker } from "@/components/employee-supervisor-picker";
import { FormFeedback } from "@/components/form-feedback";
import { Button, Field, controlClass, emailInputProps, emailValidation } from "@/components/ui";
import { usePost } from "@/components/use-post";
import { useConfirmModal } from "@/components/confirmation-modal";
import { toast } from "@/components/toast";

export type EmployeeEditValues = {
  id: string;
  name: string;
  code: string;
  phone: string;
  email: string;
  employmentStatus?: string;
  /** Selected job-role id (Manager / Accountant / CRM / Laser Designer). */
  jobRoleId?: string;
  roleIds: string[];
  supervisorId?: string;
  reportIds?: string[];
};

export function EmployeeAccessForm({
  employeeId,
  name,
  code,
  permissions,
  selectedCodes,
}: {
  employeeId: string;
  name: string;
  code: string;
  permissions: { code: string; name: string; module: string }[];
  selectedCodes: string[];
}) {
  const { post, error, success, pending } = usePost();
  const [codes, setCodes] = useState(selectedCodes);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!codes.length) return;
        void post(
          `/api/v1/employees/${employeeId}`,
          { name, code, permissionCodes: codes },
          { redirectTo: `/employees/${employeeId}`, successMessage: "Employee access updated." },
        );
      }}
    >
      <PermissionChecklist permissions={permissions} value={codes} onChange={setCodes} />
      {!codes.length ? <p className="text-sm text-danger">Select at least one permission.</p> : null}
      <FormFeedback error={error} success={success} />
      <Button pending={pending}>Save access</Button>
    </form>
  );
}

export function EditEmployeeForm({
  employee,
  jobRoles,
  reportCandidates,
  redirectTo = "/employees",
}: {
  employee: EmployeeEditValues;
  jobRoles: { id: string; code: string; name: string }[];
  reportCandidates: ReportCandidate[];
  redirectTo?: string;
}) {
  const { post, error, success, pending } = usePost();
  const [visible, setVisible] = useState(false);
  const [reportIds, setReportIds] = useState(employee.reportIds ?? []);
  const [supervisorId, setSupervisorId] = useState(employee.supervisorId ?? "");
  const form = useForm({
    defaultValues: {
      ...employee,
      jobRoleId: employee.jobRoleId ?? jobRoles[0]?.id ?? "",
      password: "",
    },
  });
  const hasLogin = employee.roleIds.length > 0 || Boolean(employee.email);
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) => {
        const selected = jobRoles.find((role) => role.id === values.jobRoleId);
        if (!selected) {
          toast.error("Select a role for this employee.");
          return;
        }
        void post(
          `/api/v1/employees/${employee.id}`,
          {
            name: values.name.trim(),
            code: employee.code,
            phone: values.phone?.trim() ?? "",
            email: values.email?.trim() || undefined,
            designation: selected.name,
            employmentStatus: values.employmentStatus || undefined,
            roleIds: hasLogin ? [selected.id] : undefined,
            supervisorId,
            reportIds,
            password: values.password || undefined,
          },
          {
            redirectTo,
            successMessage: "Employee updated successfully.",
          },
        );
      })}
    >
      <Field label="Name" required>
        <input className={controlClass} required {...form.register("name", { required: true })} />
      </Field>
      <Field label="Employee ID">
        <input className={controlClass} value={employee.code} readOnly disabled />
      </Field>
      <Field label="Email" required>
        <input
          className={controlClass}
          required
          type="email"
          autoComplete="email"
          {...form.register("email", { required: true })}
        />
      </Field>
      <Field label="Phone number">
        <input
          className={controlClass}
          type="tel"
          autoComplete="off"
          inputMode="tel"
          placeholder="e.g. 9876543210"
          {...form.register("phone")}
        />
      </Field>
      <Field label="Role" required>
        <select className={controlClass} required {...form.register("jobRoleId", { required: true })}>
          {jobRoles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-muted">Permissions follow this role when the employee has login.</p>
      </Field>
      <Field label="Employment status">
        <select className={controlClass} {...form.register("employmentStatus")}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="on_leave">On leave</option>
        </select>
      </Field>
      {hasLogin ? (
        <>
          <Field label="Login email">
            <input
              className={controlClass}
              {...emailInputProps}
              placeholder="Blank keeps the current login"
              {...form.register("email", emailValidation)}
            />
          </Field>
          <Field label="New password">
            <div className="flex gap-2">
              <input
                className={controlClass}
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Blank keeps the current password"
                {...form.register("password")}
              />
              <button
                type="button"
                className="cursor-pointer btn-ghost shrink-0"
                onClick={() => setVisible((value) => !value)}
              >
                {visible ? "Hide" : "Show"}
              </button>
            </div>
          </Field>
        </>
      ) : (
        <p className="md:col-span-2 text-sm text-muted">
          This employee has no login account yet. Email and phone are still saved on the employee record.
        </p>
      )}
      <EmployeeSupervisorPicker
        candidates={reportCandidates}
        value={supervisorId}
        onChange={setSupervisorId}
        excludeId={employee.id}
      />
      <EmployeeReportingHierarchy
        managerName={form.watch("name") || employee.name}
        candidates={reportCandidates}
        value={reportIds}
        onChange={setReportIds}
      />
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Save changes</Button>
      </div>
    </form>
  );
}

export function EmployeeActions({
  employee,
  shifts,
  self,
}: {
  employee: EmployeeEditValues;
  shifts: { id: string; name: string }[];
  self: boolean;
}) {
  const { post, error, success, pending } = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CreateDialog label="Edit employee record" title={`Edit ${employee.code}`}>
        <p className="text-sm text-muted">Open the full edit page for designation and role changes.</p>
        <a href={`/employees/${employee.id}/edit`} className="btn-ghost mt-2 inline-block">
          Go to edit
        </a>
      </CreateDialog>
      {self ? null : (
        <button
          type="button"
          disabled={pending}
          className="cursor-pointer h-11 rounded-[10px] border border-danger-border bg-danger-soft px-3 text-sm font-semibold text-danger hover:bg-danger hover:text-white transition disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => {
            confirm({
              title: "Delete employee?",
              message: `You're about to soft delete employee ${employee.name} (${employee.code}).`,
              consequence: (
                <>
                  <strong className="font-semibold text-slate-800 dark:text-slate-100">
                    Login and permissions revoked.
                  </strong>{" "}
                  Historical activity, audit logs, and attendance remain preserved.
                </>
              ),
              confirmText: "Delete employee",
              cancelText: "Cancel",
              tone: "danger",
              onConfirm: () => post(`/api/v1/employees/${employee.id}/delete`, {}, "/employees"),
            });
          }}
        >
          Delete
        </button>
      )}
      <FormFeedback error={error} success={success} />
      {ConfirmDialog}
    </div>
  );
}
