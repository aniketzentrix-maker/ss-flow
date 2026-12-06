"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { RequiredAsterisk } from "@/components/required-asterisk";
import { useConfirmModal } from "@/components/confirmation-modal";
import { usePost } from "@/components/use-post";
import { toast } from "@/components/toast";
import type { GradeMasterItem } from "@/modules/masters/grades-finishes";

type ProductOption = { id: string; name: string; sku: string };

export function GradeMasterTable({
  grades: initialGrades,
  products,
}: {
  grades: GradeMasterItem[];
  products: ProductOption[];
}) {
  const router = useRouter();
  const { post, pending } = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();

  const [grades, setGrades] = useState<GradeMasterItem[]>(initialGrades);
  const [search, setSearch] = useState("");

  useEffect(() => {
    setGrades(initialGrades);
  }, [initialGrades]);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [createError, setCreateError] = useState("");

  // Edit Modal
  const [editingGrade, setEditingGrade] = useState<GradeMasterItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editProductIds, setEditProductIds] = useState<string[]>([]);
  const [editError, setEditError] = useState("");

  // Manage Compatibility Modal
  const [compatGrade, setCompatGrade] = useState<GradeMasterItem | null>(null);
  const [addCompatProductIds, setAddCompatProductIds] = useState<string[]>([]);

  const toggleCreateProduct = (productId: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const toggleEditProduct = (productId: string) => {
    setEditProductIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const toggleCompatProduct = (productId: string) => {
    setAddCompatProductIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const visibleGrades = grades.filter(
    (g) =>
      g.isActive &&
      `${g.name} ${g.normalizedName} ${g.description ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const handleCreate = async () => {
    setCreateError("");
    if (!newName.trim()) {
      setCreateError("Grade name is required.");
      return;
    }

    try {
      const res = await post<{ grade: { id: string; name: string; normalizedName: string; description: string | null; isActive: boolean } }>(
        "/api/v1/masters/grades",
        {
          name: newName.trim(),
          description: newDesc.trim() || undefined,
          productIds: selectedProductIds.length ? selectedProductIds : undefined,
        },
        { silent: true, successMessage: "Grade saved." }
      );

      if (res?.grade) {
        setCreateOpen(false);
        setNewName("");
        setNewDesc("");
        setSelectedProductIds([]);
        // usePost already calls router.refresh() — avoid a second full RSC refetch.
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create grade.");
    }
  };

  const deleteGrade = async (gradeId: string) => {
    setGrades((prev) => prev.filter((row) => row.id !== gradeId));
    const response = await fetch(`/api/v1/masters/grades/${gradeId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    if (!response.ok) {
      setGrades(initialGrades);
      toast.error("Failed to delete grade.");
      return;
    }
    router.refresh();
  };

  const handleDelete = (grade: GradeMasterItem) => {
    confirm({
      title: "Delete grade?",
      message:
        "This grade will be removed from this list and product pickers. Existing historical data is preserved.",
      consequence: (
        <>
          <b className="font-semibold text-[#16181D]">It will no longer appear here.</b>{" "}
          You will not be able to restore it from this screen.
        </>
      ),
      confirmText: "Delete grade",
      cancelText: "Cancel",
      tone: "danger",
      onConfirm: () => void deleteGrade(grade.id),
    });
  };

  const handleUpdate = async () => {
    if (!editingGrade) return;
    setEditError("");
    if (!editName.trim()) {
      setEditError("Grade name is required.");
      return;
    }

    try {
      const response = await fetch(`/api/v1/masters/grades/${editingGrade.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDesc.trim() || null,
          isActive: true,
          productIds: editProductIds,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error?.message || "Failed to update grade.");
      }

      setEditingGrade(null);
      setEditProductIds([]);
      router.refresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update grade.");
    }
  };

  const handleToggleProduct = async (gradeId: string, productId: string, isActive: boolean) => {
    try {
      await post(
        `/api/v1/masters/catalog-products/${productId}/compatibility`,
        {
          productId,
          masterId: gradeId,
          type: "grade",
          isActive,
        },
        { silent: true, successMessage: isActive ? "Product associated." : "Product removed from compatibility." }
      );
      // usePost already calls router.refresh() — avoid a second full RSC refetch.
    } catch {
      // Handled by usePost
    }
  };

  const handleBatchAssociate = async () => {
    if (!compatGrade || !addCompatProductIds.length) return;
    const productIds = [
      ...new Set([
        ...compatGrade.compatibleProducts.map((p) => p.id),
        ...addCompatProductIds,
      ]),
    ];
    try {
      const response = await fetch(`/api/v1/masters/grades/${compatGrade.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error?.message || "Failed to associate products.");
      }
      toast.success(
        addCompatProductIds.length > 1 ? "Products associated." : "Product associated.",
      );
      setCompatGrade(null);
      setAddCompatProductIds([]);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to associate products.");
    }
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
          placeholder="Search grades by name or description…"
          aria-label="Search grades"
        />
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2 h-10 px-4 text-sm"
          onClick={() => {
            setCreateError("");
            setNewName("");
            setNewDesc("");
            setSelectedProductIds([]);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Add Grade
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/20 text-xs font-semibold uppercase text-muted">
            <tr>
              <th className="px-4 py-3">Grade Name</th>
              <th className="px-4 py-3">Normalized Name</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Compatible Products</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visibleGrades.map((grade) => (
              <tr key={grade.id} className="hover:bg-muted/10 transition">
                <td className="px-4 py-3 font-semibold text-[var(--ink)]">{grade.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-muted">{grade.normalizedName}</td>
                <td className="px-4 py-3 text-muted">{grade.description || "—"}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {grade.compatibleProducts.length ? (
                      grade.compatibleProducts.map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1 rounded bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--ink-muted)] border border-border"
                        >
                          {p.name}
                          <button
                            type="button"
                            title={`Remove ${p.name}`}
                            className="text-muted hover:text-danger ml-0.5"
                            onClick={() => void handleToggleProduct(grade.id, p.id, false)}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-muted">No products associated</span>
                    )}
                    <button
                      type="button"
                      className="text-xs text-[var(--accent)] hover:underline ml-1"
                      onClick={() => {
                        setCompatGrade(grade);
                        setAddCompatProductIds([]);
                      }}
                    >
                      + Associate
                    </button>
                  </div>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    className="btn-ghost h-8 px-2 text-xs text-[var(--accent)] hover:underline mr-2"
                    onClick={() => {
                      setEditingGrade(grade);
                      setEditName(grade.name);
                      setEditDesc(grade.description ?? "");
                      setEditProductIds(grade.compatibleProducts.map((p) => p.id));
                      setEditError("");
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="h-8 px-2 text-xs text-danger hover:underline"
                    onClick={() => handleDelete(grade)}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visibleGrades.length ? (
          <p className="p-6 text-center text-sm text-muted">No grades match your search.</p>
        ) : null}
      </div>

      {/* Create Modal */}
      {createOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-[var(--ink)]">Add New Grade</h3>
            <p className="text-xs text-muted">
              Add a permanent grade record. It will be validated for uniqueness to prevent duplicates.
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-[var(--ink)]">Grade name<RequiredAsterisk /></label>
                <input
                  className={`${inputClass} mt-1`}
                  placeholder="e.g. SS 304, SS 316L, SS 202"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--ink)]">Description</label>
                <textarea
                  className="mt-1 min-h-20 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                  placeholder="Material properties, standard specification details…"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--ink)]">
                  Associate with products
                  {selectedProductIds.length ? (
                    <span className="ml-1 font-normal text-muted">({selectedProductIds.length} selected)</span>
                  ) : null}
                </label>
                <p className="mt-0.5 text-[11px] text-muted">
                  Select one or more products, or leave empty to manage compatibility later.
                </p>
                <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border bg-card p-2">
                  {products.length ? (
                    products.map((p) => {
                      const checked = selectedProductIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/30"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCreateProduct(p.id)}
                            className="h-4 w-4 shrink-0 rounded border-border"
                          />
                          <span className="min-w-0 truncate text-[var(--ink)]">
                            {p.name}{" "}
                            <span className="text-muted">({p.sku})</span>
                          </span>
                        </label>
                      );
                    })
                  ) : (
                    <p className="px-2 py-1.5 text-xs text-muted">No products available.</p>
                  )}
                </div>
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
                Save Grade
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Edit Modal */}
      {editingGrade ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-[var(--ink)]">Edit Grade</h3>
            <p className="text-xs text-muted">
              Update grade details and product associations. Unchecking a product removes compatibility.
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-[var(--ink)]">Grade name<RequiredAsterisk /></label>
                <input
                  className={`${inputClass} mt-1`}
                  placeholder="e.g. SS 304, SS 316L, SS 202"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--ink)]">Description</label>
                <textarea
                  className="mt-1 min-h-20 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                  placeholder="Material properties, standard specification details…"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--ink)]">
                  Associate with products
                  {editProductIds.length ? (
                    <span className="ml-1 font-normal text-muted">({editProductIds.length} selected)</span>
                  ) : null}
                </label>
                <p className="mt-0.5 text-[11px] text-muted">
                  Select one or more products, or leave empty to clear associations.
                </p>
                <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border bg-card p-2">
                  {products.length ? (
                    products.map((p) => {
                      const checked = editProductIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/30"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEditProduct(p.id)}
                            className="h-4 w-4 shrink-0 rounded border-border"
                          />
                          <span className="min-w-0 truncate text-[var(--ink)]">
                            {p.name}{" "}
                            <span className="text-muted">({p.sku})</span>
                          </span>
                        </label>
                      );
                    })
                  ) : (
                    <p className="px-2 py-1.5 text-xs text-muted">No products available.</p>
                  )}
                </div>
              </div>
            </div>
            {editError ? <p className="text-xs text-danger">{editError}</p> : null}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="btn-secondary h-9 px-4 text-sm"
                onClick={() => {
                  setEditingGrade(null);
                  setEditProductIds([]);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pending}
                className="btn-primary h-9 px-4 text-sm"
                onClick={() => void handleUpdate()}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Associate Product Compatibility Modal */}
      {compatGrade ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-[var(--ink)]">
              Associate Grade &ldquo;{compatGrade.name}&rdquo;
            </h3>
            <p className="text-xs text-muted">
              Choose one or more parent products to permit this grade for.
            </p>
            <div>
              <label className="text-xs font-medium text-[var(--ink)]">
                Select products
                {addCompatProductIds.length ? (
                  <span className="ml-1 font-normal text-muted">({addCompatProductIds.length} selected)</span>
                ) : null}
              </label>
              <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border bg-card p-2">
                {products
                  .filter((p) => !compatGrade.compatibleProducts.some((cp) => cp.id === p.id))
                  .map((p) => {
                    const checked = addCompatProductIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/30"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompatProduct(p.id)}
                          className="h-4 w-4 shrink-0 rounded border-border"
                        />
                        <span className="min-w-0 truncate text-[var(--ink)]">
                          {p.name}{" "}
                          <span className="text-muted">({p.sku})</span>
                        </span>
                      </label>
                    );
                  })}
                {!products.some((p) => !compatGrade.compatibleProducts.some((cp) => cp.id === p.id)) ? (
                  <p className="px-2 py-1.5 text-xs text-muted">All products are already associated.</p>
                ) : null}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="btn-secondary h-9 px-4 text-sm"
                onClick={() => setCompatGrade(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!addCompatProductIds.length || pending}
                className="btn-primary h-9 px-4 text-sm"
                onClick={() => void handleBatchAssociate()}
              >
                Add Association{addCompatProductIds.length > 1 ? "s" : ""}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
