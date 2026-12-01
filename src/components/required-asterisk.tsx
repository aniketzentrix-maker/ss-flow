/** Red * for mandatory field labels — use instead of “(Required)” text. */
export function RequiredAsterisk({ className = "" }: { className?: string }) {
  return (
    <>
      <span
        className={`ml-0.5 font-semibold text-danger ${className}`.trim()}
        aria-hidden="true"
      >
        *
      </span>
      <span className="sr-only"> (required)</span>
    </>
  );
}
