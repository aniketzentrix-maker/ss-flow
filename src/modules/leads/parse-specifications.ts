type SpecRecord = Record<string, unknown>;

export function parseSpecifications(value: unknown): SpecRecord {
  if (value && typeof value === "object" && !Array.isArray(value))
    return value as SpecRecord;
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      return parsed as SpecRecord;
  } catch {
    // Older leads can contain a plain key:value specification string.
  }
  return Object.fromEntries(
    value
      .split(/[;\n\u00b7]/)
      .map((part) => {
        const separator = part.indexOf(":");
        return separator < 0
          ? [part.trim(), ""]
          : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
      })
      .filter(([key]) => key),
  );
}
