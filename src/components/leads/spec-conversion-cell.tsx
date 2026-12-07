export function SpecConversionCell({
  parts,
}: {
  parts: { entered?: string; converted?: string; note?: string } | null;
}) {
  const value = parts?.converted || parts?.entered;
  if (!value) return "—";
  return <span className="break-words">{value}</span>;
}