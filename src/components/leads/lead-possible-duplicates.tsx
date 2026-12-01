import Link from "next/link";
import { AlertCallout } from "@/components/alert-callout";
import type { DuplicateMatch } from "@/modules/leads/duplicates";
import { leadStatusLabel } from "@/modules/leads/status";

export function LeadPossibleDuplicates({ matches }: { matches: DuplicateMatch[] }) {
  if (!matches.length) return null;
  return (
    <AlertCallout className="rounded-xl p-4" role="alert">
      <h2 className="text-sm font-semibold">Possible duplicates</h2>
      <ul className="mt-2 space-y-1.5 text-sm font-normal">
        {matches.map((match) => (
          <li key={`${match.kind}-${match.id}`}>
            {match.href ? (
              <Link className="font-medium text-accent hover:underline" href={match.href}>
                {match.label}
              </Link>
            ) : (
              <span className="font-medium">{match.label}</span>
            )}
            <span className="text-muted">
              {" "}
              · {match.kind}
              {match.status ? ` · ${leadStatusLabel(match.status)}` : ""} · matched {match.reason}
            </span>
          </li>
        ))}
      </ul>
    </AlertCallout>
  );
}
