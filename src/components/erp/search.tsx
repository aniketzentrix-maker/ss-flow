import Link from "next/link";
import { Button } from "../form-controls";
import { control, type Option } from "./record";

export type Query = Record<string, string | undefined>;
export type Filter = Option & ({ type: "date" | "text" } | { type: "select"; options: readonly Option[] });

export function queryHref(path: string, query: Query, patch: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, page: undefined, ...patch })) {
    if (value) params.set(key, value);
  }
  return params.size ? path + "?" + params : path;
}

export function FilterBuilder({ fields, query }: { fields: readonly Filter[]; query: Query }) {
  return fields.map(field => <label key={field.id} className="grid min-w-0 gap-1 text-xs text-muted">
    {field.label}
    {field.type === "select" ?
      <select name={field.id} defaultValue={query[field.id]} className={control}>
        <option value="">All</option>
        {field.options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select> :
      <input type={field.type} name={field.id} defaultValue={query[field.id]} className={control} />}
  </label>);
}

export function SearchBar({ path, query, fields = [], search = true }: {
  path: string; query: Query; fields?: readonly Filter[]; search?: boolean;
}) {
  const inputs: readonly Filter[] = search ? [{ id: "q", label: "Search", type: "text" }, ...fields] : fields;
  const active = inputs.filter(field => query[field.id]);
  const clear = Object.fromEntries(inputs.map(field => [field.id, undefined]));
  return <div className="space-y-2">
    <form method="get" action={path} key={JSON.stringify(query)} className="flex flex-wrap items-end gap-2">
      {Object.entries(query).map(([key, value]) => value && key !== "page" && !(key in clear) ?
        <input key={key} type="hidden" name={key} value={value} /> : null)}
      <FilterBuilder fields={inputs} query={query} />
      <Button className="h-9!" type="submit">Apply</Button>
      <Link className="p-2 text-sm text-blue-700" href={queryHref(path, query, clear)}>Clear filters</Link>
    </form>
    {!!active.length && <div className="flex flex-wrap gap-2">
      {active.map(field => {
        const value = query[field.id];
        const display = field.type === "select" ? field.options.find(o => o.id === value)?.label : value;
        return <Link key={field.id} className="rounded bg-blue-50 px-2 py-1 text-xs text-blue-800"
          href={queryHref(path, query, { [field.id]: undefined })}>
          {field.label} · {display ?? value} ×
        </Link>;
      })}
    </div>}
  </div>;
}

export function GroupBy({ options, current, onChange }: {
  options: Option[]; current: string; onChange: (value: string) => void;
}) {
  return <select aria-label="Group current page by" className={control} value={current} onChange={e => onChange(e.target.value)}>
    <option value="">Group by · this page</option>
    {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
  </select>;
}
