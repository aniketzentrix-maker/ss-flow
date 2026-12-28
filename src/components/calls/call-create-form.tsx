"use client";

import { useForm } from "react-hook-form";
import { Button, Field, controlClass } from "@/components/form-controls";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";

type Values = { ownerId: string; subject: string; callType: string; status: string; startsAt: string; durationMins: number; durationSecs: number; callFor: string; relatedTo: string; purpose: string; agenda: string; result: string; description: string; voiceRecording: string };

export function CallCreateForm({ owners, currentUserId }: { owners: { id: string; name: string; email: string }[]; currentUserId: string }) {
  const { post, error, success, pending } = usePost();
  const form = useForm<Values>({ defaultValues: { ownerId: currentUserId, subject: "", callType: "outbound", status: "scheduled", startsAt: "", durationMins: 0, durationSecs: 0, callFor: "", relatedTo: "", purpose: "", agenda: "", result: "", description: "", voiceRecording: "" } });
  return <form className="space-y-6" onSubmit={form.handleSubmit((values) => post("/api/v1/calls", values, { redirectTo: "/calls", successMessage: "Call saved." }))}>
    <div className="border-b border-[var(--border)] pb-3"><p className="text-base font-semibold">Call information</p><p className="mt-1 text-sm text-[var(--ink-muted)]">Log a call or schedule the next follow-up with its outcome.</p></div>
    <div className="grid gap-5 md:grid-cols-2">
      <Field label="Call owner" required><select className={controlClass} {...form.register("ownerId", { required: true })}>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name} · {owner.email}</option>)}</select></Field>
      <Field label="Subject" required><input className={controlClass} placeholder="e.g. Follow up with customer" {...form.register("subject", { required: true })} /></Field>
      <Field label="Call type"><select className={controlClass} {...form.register("callType")}><option value="outbound">Outbound</option><option value="inbound">Inbound</option></select></Field>
      <Field label="Call status"><select className={controlClass} {...form.register("status")}><option value="scheduled">Scheduled</option><option value="completed">Completed</option></select></Field>
      <Field label="Call start time" required><input className={controlClass} type="datetime-local" {...form.register("startsAt", { required: true })} /></Field>
      <Field label="Call for"><input className={controlClass} placeholder="Contact or phone number" {...form.register("callFor")} /></Field>
      <Field label="Related to"><input className={controlClass} placeholder="Customer, lead or quotation" {...form.register("relatedTo")} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Duration (minutes)"><input className={controlClass} type="number" min="0" {...form.register("durationMins", { valueAsNumber: true })} /></Field><Field label="Seconds"><input className={controlClass} type="number" min="0" max="59" {...form.register("durationSecs", { valueAsNumber: true })} /></Field></div>
      <Field label="Call purpose"><input className={controlClass} placeholder="Select or type a purpose" {...form.register("purpose")} /></Field>
      <Field label="Call result"><input className={controlClass} placeholder="Outcome of the call" {...form.register("result")} /></Field>
      <Field label="Call agenda"><textarea className={`${controlClass} h-24 py-2`} {...form.register("agenda")} /></Field>
      <Field label="Description"><textarea className={`${controlClass} h-24 py-2`} {...form.register("description")} /></Field>
      <Field label="Voice recording URL" className="md:col-span-2"><input className={controlClass} type="url" placeholder="https://..." {...form.register("voiceRecording")} /></Field>
    </div>
    <FormFeedback error={error} success={success} /><div className="flex justify-end"><Button pending={pending}>Save call</Button></div>
  </form>;
}
