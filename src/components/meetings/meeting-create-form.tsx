"use client";

import { useForm } from "react-hook-form";
import { Button, Field, controlClass } from "@/components/form-controls";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";

type Values = { hostId: string; title: string; venue: string; location: string; allDay: boolean; startsAt: string; endsAt: string; relatedTo: string; description: string };

export function MeetingCreateForm({ hosts, currentUserId }: { hosts: { id: string; name: string; email: string }[]; currentUserId: string }) {
  const { post, error, success, pending } = usePost();
  const form = useForm<Values>({ defaultValues: { hostId: currentUserId, title: "", venue: "client_location", location: "", allDay: false, startsAt: "", endsAt: "", relatedTo: "", description: "" } });
  return (
    <form className="space-y-6" onSubmit={form.handleSubmit((values) => post("/api/v1/meetings", values, { redirectTo: "/meetings", successMessage: "Meeting created." }))}>
      <div className="border-b border-[var(--border)] pb-3"><p className="text-base font-semibold">Meeting information</p><p className="mt-1 text-sm text-[var(--ink-muted)]">Schedule the meeting, assign a host and keep the context with it.</p></div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Title" required><input className={controlClass} placeholder="e.g. Client review meeting" {...form.register("title", { required: true })} /></Field>
        <Field label="Host" required><select className={controlClass} {...form.register("hostId", { required: true })}>{hosts.map((host) => <option key={host.id} value={host.id}>{host.name} · {host.email}</option>)}</select></Field>
        <Field label="Meeting venue"><select className={controlClass} {...form.register("venue")}><option value="client_location">Client location</option><option value="online">Online</option><option value="office">Office</option><option value="other">Other</option></select></Field>
        <Field label="Location"><input className={controlClass} placeholder="Address or meeting link" {...form.register("location")} /></Field>
        <Field label="From" required><input className={controlClass} type="datetime-local" {...form.register("startsAt", { required: true })} /></Field>
        <Field label="To" required><input className={controlClass} type="datetime-local" {...form.register("endsAt", { required: true })} /></Field>
        <Field label="Related to"><input className={controlClass} placeholder="Customer, quotation or project" {...form.register("relatedTo")} /></Field>
        <label className="flex h-11 items-center gap-3 self-end text-sm font-medium"><input className="size-4 accent-[var(--accent)]" type="checkbox" {...form.register("allDay")} /> All day meeting</label>
        <Field label="Notes" className="md:col-span-2"><textarea className={`${controlClass} h-28 py-2`} placeholder="Add agenda or meeting notes" {...form.register("description")} /></Field>
      </div>
      <FormFeedback error={error} success={success} />
      <div className="flex justify-end"><Button pending={pending}>Save meeting</Button></div>
    </form>
  );
}
