"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { RequiredAsterisk } from "@/components/required-asterisk";
import { useConfirmModal } from "@/components/confirmation-modal";
import { usePost } from "@/components/use-post";
import type { UnitMasterItem } from "@/modules/masters/units";

const UNIT_TYPES = [
  { value: "weight", label: "Weight" },
  { value: "count", label: "Count" },
  { value: "length", label: "Length" },
  { value: "volume", label: "Volume" },
  { value: "other", label: "Other" },
] as const;

export function UnitMasterTable({ units: initialUnits }: { units: UnitMasterItem[] }) {
  const router = useRouter();
  const { post, pending } = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();

  const [units, setUnits] = useState(initialUnits);
  const [search, setSearch] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [newSymbol, setNewSymbol] = useState("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<(typeof UNIT_TYPES)[number]["value"]>("weight");
  const [createError, setCreateError] = useState("");

  const [editing, setEditing] = useState<UnitMasterItem | null>(null);
  const [editSymbol, setEditSymbol] = useState("");
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState<(typeof UNIT_TYPES)[number]["value"]>("other");
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState("");
  const [editPending, setEditPending] = useState(false);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return units;
    return units.filter((row) =>
      [row.symbol, row.name, row.unitType].some((value) => value.toLowerCase().includes(q)),
    );
  }, [units, search]);

  async function handleCreate() {
    setCreateError("");
    if (!newSymbol.trim() || !newName.trim()) {
      setCreateError("Symbol and name are required.");
      return;
    }
    const row = await post<UnitMasterItem>(
      "/api/v1/masters/units",
      {
        symbol: newSymbol.trim().toUpperCase(),
        name: newName.trim(),
        unitType: newType,
      },
      { silent: true, successMessage: "Unit saved." },
    );
    if (!row) {
      setCreateError("Could not save unit. Check symbol uniqueness and try again.");
      return;
    }
    setUnits((current) => {
      const without = current.filter(
        (item) => item.symbol.toUpperCase() !== row.symbol.toUpperCase(),
      );
      return [...without, row].sort((a, b) => a.symbol.localeCompare(b.symbol));
    });
    setCreateOpen(false);
    setNewSymbol("");
    setNewName("");
    setNewType("weight");
    router.refresh();
  }

  async function handleUpdate() {
    if (!editing) return;
    setEditError("");
    if (!editSymbol.trim() || !editName.trim()) {
      setEditError("Symbol and name are required.");
      return;
    }
    setEditPending(true);
    try {
      const response = await fetch(`/api/v1/masters/units/${encodeURIComponent(editing.symbol)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: editSymbol.trim().toUpperCase(),
          name: editName.trim(),
          unitType: editType,
          isActive: editActive,
        }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(json?.error?.message || "Failed to update unit.");
      }
      const row = json?.data as UnitMasterItem;
      setUnits((current) =>
        current
          .map((item) =>
            item.symbol.toUpperCase() === editing.symbol.toUpperCase() ? { ...item, ...row } : item,
          )
          .sort((a, b) => a.symbol.localeCompare(b.symbol)),
      );
      setEditing(null);
      router.refresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update unit.");
    } finally {
      setEditPending(false);
    }
  }

  const setUnitActive = async (unit: UnitMasterItem, isActive: boolean) => {
    await fetch(`/api/v1/masters/units/${encodeURIComponent(unit.symbol)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive }),
    });
    setUnits((current) =>
      current.map((row) => (row.symbol === unit.symbol ? { ...row, isActive } : row)),
    );
    router.refresh();
  };

  const handleSoftDeleteToggle = (unit: UnitMasterItem) => {
    if (unit.isActive) {
      confirm({
        title: "Delete unit?",
        message:
          "You're about to soft delete this unit. It will be hidden from pickers, but existing data is preserved.",
        consequence: (
          <>
            <b className="font-semibold text-[#16181D]">Hidden from active unit lists.</b>{" "}
            You can restore it later from this table.
          </>
        ),
        confirmText: "Delete unit",
        cancelText: "Cancel",
        tone: "danger",
        onConfirm: () => setUnitActive(unit, false),
      });
      return;
    }
    void setUnitActive(unit, true);
  };

  const inputClass = "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm";

  return (
    <div className="space-y-4">
      {ConfirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm sm:max-w-sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search units by symbol or name…"
          aria-label="Search units"
        />
        <button
          type="button"
          className="btn-primary inline-flex h-10 items-center gap-2 px-4 text-sm"
          onClick={() => {
            setCreateError("");
            setNewSymbol("");
            setNewName("");
            setNewType("weight");
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Add Unit
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/20 text-xs font-semibold uppercase text-muted">
            <tr>
              <th className="px-4 py-3">Symbol</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visible.map((unit) => (
              <tr key={unit.symbol} className="transition hover:bg-muted/10">
                <td className="px-4 py-3 font-mono text-xs font-semibold">{unit.symbol}</td>
                <td className="px-4 py-3 font-medium">{unit.name}</td>
                <td className="px-4 py-3 capitalize text-muted">{unit.unitType}</td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${
                      unit.isActive
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-neutral-200 bg-neutral-100 text-neutral-600"
                    }`}
                  >
                    {unit.isActive ? "Active" : "Deleted"}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <button
                    type="button"
                    className="btn-ghost mr-2 h-8 px-2 text-xs text-[var(--accent)] hover:underline"
                    onClick={() => {
                      setEditing(unit);
                      setEditSymbol(unit.symbol);
                      setEditName(unit.name);
                      setEditType(
                        (UNIT_TYPES.find((row) => row.value === unit.unitType)?.value ??
                          "other") as (typeof UNIT_TYPES)[number]["value"],
                      );
                      setEditActive(unit.isActive);
                      setEditError("");
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className={`h-8 px-2 text-xs hover:underline ${
                      unit.isActive ? "text-danger" : "text-emerald-700"
                    }`}
                    onClick={() => handleSoftDeleteToggle(unit)}
                  >
                    {unit.isActive ? "Delete" : "Restore"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length ? (
          <p className="p-6 text-center text-sm text-muted">No units match your search.</p>
        ) : null}
      </div>

      {createOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl">
            <h3 className="text-lg font-semibold">Add Unit</h3>
            <p className="text-xs text-muted">
              Units are shared across plants. Symbol is stored uppercase (e.g. MT, KG, PCS).
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium">
                  Symbol
                  <RequiredAsterisk />
                </label>
                <input
                  className={`${inputClass} mt-1 font-mono uppercase`}
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value.toUpperCase())}
                  placeholder="MT"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-medium">
                  Name
                  <RequiredAsterisk />
                </label>
                <input
                  className={`${inputClass} mt-1`}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Metric tonne"
                />
              </div>
              <div>
                <label className="text-xs font-medium">
                  Type
                  <RequiredAsterisk />
                </label>
                <select
                  className={`${inputClass} mt-1`}
                  value={newType}
                  onChange={(e) =>
                    setNewType(e.target.value as (typeof UNIT_TYPES)[number]["value"])
                  }
                >
                  {UNIT_TYPES.map((row) => (
                    <option key={row.value} value={row.value}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {createError ? <p className="text-xs text-danger">{createError}</p> : null}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="btn-secondary h-9 px-4 text-sm"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pending}
                className="btn-primary h-9 px-4 text-sm"
                onClick={() => void handleCreate()}
              >
                Save Unit
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl">
            <h3 className="text-lg font-semibold">Edit Unit</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium">
                  Symbol
                  <RequiredAsterisk />
                </label>
                <input
                  className={`${inputClass} mt-1 font-mono uppercase`}
                  value={editSymbol}
                  onChange={(e) => setEditSymbol(e.target.value.toUpperCase())}
                />
              </div>
              <div>
                <label className="text-xs font-medium">
                  Name
                  <RequiredAsterisk />
                </label>
                <input
                  className={`${inputClass} mt-1`}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium">
                  Type
                  <RequiredAsterisk />
                </label>
                <select
                  className={`${inputClass} mt-1`}
                  value={editType}
                  onChange={(e) =>
                    setEditType(e.target.value as (typeof UNIT_TYPES)[number]["value"])
                  }
                >
                  {UNIT_TYPES.map((row) => (
                    <option key={row.value} value={row.value}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                />
                Not deleted (visible in catalog)
              </label>
            </div>
            {editError ? <p className="text-xs text-danger">{editError}</p> : null}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="btn-secondary h-9 px-4 text-sm"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editPending}
                className="btn-primary h-9 px-4 text-sm"
                onClick={() => void handleUpdate()}
              >
                Save changes
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
