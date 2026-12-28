"use client";

import { Button, controlClass } from "@/components/form-controls";
import { usePost } from "@/components/use-post";

export function LeadActivityForm({ id }: { id: string }) {
  const { post, pending, error } = usePost();
  return <form className="grid gap-3 text-sm" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = data.get("next");
    if (!pending) void post("/api/v1/leads/" + id + "/activity", {
      activityType: "note", description: String(data.get("description")).trim(),
      nextFollowUpAt: next ? new Date(String(next)).toISOString() : undefined,
    }, { successMessage: "Activity saved." });
  }}>
    <label>Note<textarea className={controlClass} name="description" required minLength={3} maxLength={2000} /></label>
    <label>Next follow-up (optional)<input type="datetime-local" name="next" className={controlClass} /></label>
    {error && <p role="alert">{error}</p>}
    <Button pending={pending}>Save activity</Button>
  </form>;
}
