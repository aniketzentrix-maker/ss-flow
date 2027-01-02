"use client";

import { useForm } from "react-hook-form";
import { Button, Field, controlClass } from "@/components/form-controls";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";

type Values = { ownerId: string; subject: string; dueDate: string; status: string; priority: string; description: string };

export function TaskCreateForm({ owners, currentUserId }: { owners: { id: string; name: string; email: string }[]; currentUserId: string }) {
  const { post, error, success, pending } = usePost();
  const form = useForm<Values>({ defaultValues: { ownerId: currentUserId, subject: "", dueDate: "", status: "not_started", priority: "normal", description: "" } });
  return (
    <form className="space-y-6" onSubmit={form.handleSubmit((values) => post("/api/v1/tasks", values, { redirectTo: "/tasks", successMessage: "Task created." }))}>
      <div className="border-b border-[var(--border)] pb-3"><p className="text-base font-semibold">Task information</p><p className="mt-1 text-sm text-[var(--ink-muted)]">Assign the work, set its deadline and keep the context with the task.</p></div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Task owner" required><select className={controlClass} {...form.register("ownerId", { required: true })}>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name} · {owner.email}</option>)}</select></Field>
        <Field label="Subject" required><input className={controlClass} placeholder="e.g. Follow up on quotation" {...form.register("subject", { required: true })} /></Field>
        <Field label="Due date"><input className={controlClass} type="date" {...form.register("dueDate")} /></Field>
        <Field label="Status"><select className={controlClass} {...form.register("status")}><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="deferred">Deferred</option><option value="waiting">Waiting</option></select></Field>
        <Field label="Priority"><select className={controlClass} {...form.register("priority")}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="highest">Highest</option></select></Field>
        <Field label="Description" className="md:col-span-2"><textarea className={`${controlClass} h-28 py-2`} placeholder="Add notes for the owner" {...form.register("description")} /></Field>
      </div>
      <FormFeedback error={error} success={success} />
      <div className="flex justify-end"><Button pending={pending}>Save task</Button></div>
    </form>
  );
}
