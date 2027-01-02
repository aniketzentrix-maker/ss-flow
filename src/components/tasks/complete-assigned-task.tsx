"use client";

import { usePost } from "@/components/use-post";

export function CompleteAssignedTask({ id }: { id: string }) {
  const { post, pending, error, success } = usePost();
  return (
    <div className="space-y-2">
      <button type="button" disabled={pending || !!success} className="btn-primary"
        onClick={() => void post(`/api/v1/tasks/${id}/complete`, {}, { successMessage: "Task completed." })}>
        {pending ? "Saving…" : "Mark complete"}
      </button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {success && <p role="status" className="text-sm text-muted">{success}</p>}
    </div>
  );
}
