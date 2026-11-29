import { AlertCallout } from "@/components/alert-callout";

export function FormFeedback({
  error,
  success,
}: {
  error: string | null;
  success?: string | null;
}) {
  return (
    <div className="space-y-2">
      {error ? (
        <AlertCallout tone="danger" role="alert">
          {error}
        </AlertCallout>
      ) : null}
      {success ? (
        <AlertCallout tone="success" role="status">
          {success}
        </AlertCallout>
      ) : null}
    </div>
  );
}
