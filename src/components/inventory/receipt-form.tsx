"use client";
import { useState } from "react";
import { Button, Field, controlClass } from "@/components/form-controls";
import { usePost } from "@/components/use-post";
import { FormFeedback } from "@/components/form-feedback";
import { Input, Select, grid, panel, fields, type Choice } from "./lot-controls";
import { isMassUom } from "@/lib/domain/uom";

type Line = {
  id: string;
  rate: string;
  product: string;
  specs: string;
  ordered: string;
  received: string;
  open: string;
  tax: string;
  uom: string;
  closed: boolean;
};
function Document({ name, label }: { name: string; label: string }) {
  const [busy, setBusy] = useState(false),
    [id, setId] = useState(""),
    [error, setError] = useState("");
  return (
    <Field label={label} detail={`Select the ${label.toLowerCase()} file · PDF, PNG or JPEG · 10 MB`}>
      <input type="hidden" name={name} value={id} />
      <input
        type="file"
        className={controlClass}
        disabled={busy}
        accept=".png,.jpg,.jpeg,.pdf"
        required={busy || !!error}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          const input = e.target;
          setError("");
          setId("");
          input.setCustomValidity("");
          if (!file) return;
          setBusy(true);
          try {
            const body = new FormData();
            body.set("file", file);
            body.set("module", "purchasing");
            body.set("purpose", "grn");
            const res = await fetch("/api/v1/storage/upload", { method: "POST", body });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error?.message || "Upload failed");
            setId(json.data.files[0].id);
          } catch (err) {
            const message = err instanceof Error ? err.message : "Upload failed";
            setError(message);
            input.setCustomValidity(message);
          } finally {
            setBusy(false);
          }
        }}
      />
      {busy && <span data-uploading>Uploading…</span>}
      {id && <span>Private file ready</span>}
      {error && <span role="alert">{error}</span>}
    </Field>
  );
}

function Batch({ line, prefix, locations }: { line: Line; prefix: string; locations: Choice[] }) {
  const [qty, setQty] = useState(""),
    [rate, setRate] = useState(line.rate),
    [reject, setReject] = useState(""),
    [pending, setPending] = useState("");
  const subtotal = Number(qty) * Number(rate),
    accepted = Number(qty) - Number(reject) - Number(pending);
  return (
    <div className={panel}>
      <div>
        <strong>
          {line.product} · {line.specs}
        </strong>
        <p className="text-sm">
          Ordered {line.ordered} · {line.received} · Open {line.open}
        </p>
        <p className="text-sm">
          PO rate {line.rate} / {line.uom} · GST {line.tax}%
        </p>
      </div>
      {!line.closed && (
        <>
          <div className={grid}>
            <Input
              name={prefix + "deliveredQty"}
              label={"Received · " + line.uom}
              type="qty"
              placeholder={`e.g. 500 ${line.uom}`}
              change={setQty}
            />
            <Input name={prefix + "rejectedQty"} label="Rejected" type="qty" placeholder={`e.g. 0 ${line.uom}`} change={setReject} />
            <Input name={prefix + "pendingQty"} label="Pending QC" type="qty" placeholder={`e.g. 0 ${line.uom}`} change={setPending} />
            <Input
              name={prefix + "invoiceRate"}
              label="Invoice rate"
              type="money"
              initial={line.rate}
              placeholder="e.g. 100.00"
              change={setRate}
            />
            <Input
              name={prefix + "actualWeight"}
              label={isMassUom(line.uom) ? "Net kg (defaults to delivery)" : "Measured kg"}
              required={!!Number(qty) && !isMassUom(line.uom)}
              type="qty"
              placeholder={`e.g. 500 ${line.uom}`}
            />
            <Input name={prefix + "pieces"} label="Pieces / coils" type="pieces" placeholder="e.g. 1" />
            {!isMassUom(line.uom) &&
              ["accepted", "rejected", "pending"].map((k) => (
                <Input key={k} name={prefix + k + "Kg"} type="qty" label={k + " kg"} placeholder="e.g. 25" />
              ))}
            <Input name={prefix + "internalBatchNo"} label="Batch ID (auto if blank)" placeholder="e.g. BATCH-2026-001" />
            <Input name={prefix + "batchNo"} label="Supplier batch / coil" placeholder="e.g. COIL-4582" />
            <Input name={prefix + "heatNo"} label="Heat" placeholder="e.g. HN-240518" />
            <Select optional name={prefix + "locationId"} label="Override destination" items={locations} placeholder="Default warehouse" />
            <Input name={prefix + "manufacturer"} label="Manufacturer" placeholder="e.g. JSW Steel" />
            <Input name={prefix + "certificate"} label="MTC reference" placeholder="e.g. MTC-2026-0145" />
            <Document name={prefix + "certificateAssetId"} label="Test certificate" />
            {Number(reject) > 0 && (
              <Input name={prefix + "rejectionReason"} label="Rejection reason" placeholder="e.g. Surface damage" required />
            )}
          </div>
          <p className="text-sm font-medium" aria-live="polite">
            Accepted {accepted.toFixed(3)} {line.uom} · Rate variance{" "}
            {(Number(rate) - Number(line.rate)).toFixed(2)} · Subtotal {subtotal.toFixed(2)} · GST{" "}
            {((subtotal * Number(line.tax)) / 100).toFixed(2)}
          </p>
        </>
      )}
    </div>
  );
}
export function ReceiptForm({
  supplier,
  orderId,
  locations,
  lines,
}: {
  supplier: string;
  orderId: string;
  locations: Choice[];
  lines: Line[];
}) {
  const [rows, setRows] = useState(lines.map((line, i) => ({ line, key: String(i), extra: false })));
  const { post, error, success, pending } = usePost();
  const [warning, setWarning] = useState("");
  if (!orderId || !locations.length) return null;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setWarning("");
        const form = event.currentTarget,
          data = new FormData(form);
        if (form.querySelector("[data-uploading]")) return setWarning("Wait for uploads to finish.");
        const entries = rows
          .map(
            ({ line, key }) =>
              ({ ...fields(data, key + "."), orderItemId: line.id, uom: line.uom }) as Record<string, string>,
          )
          .filter((l) => Number(l.deliveredQty) > 0 || l.rejectedQty || l.pendingQty);
        if (!entries.length) return setWarning("Enter at least one delivery.");
        const submit = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
        void post(
          "/api/v1/purchasing/receipts",
          {
            ...fields(data),
            orderId,
            freightIncluded: data.has("freightIncluded"),
            post: submit?.value !== "draft",
            lines: entries,
          },
          { redirectTo: "/inventory/inward", delayMs: 0 },
        );
      }}
    >
      <div className={panel}>
        <h2 className="font-semibold">{supplier}</h2>
        <div className={grid}>
          <Select name="locationId" label="Receiving warehouse" items={locations} initial={locations[0].id} placeholder="Select warehouse" />
          <Input name="receiptDate" label="Goods receipt date" type="date" />
          <Input name="invoiceNo" label="Supplier invoice" placeholder="e.g. INV-2026-00123" />
          <Input name="invoiceDate" label="Invoice date" type="date" />
          <Input name="challanNo" label="Challan" placeholder="e.g. CH-12345" />
          <Input name="vehicleRef" label="Vehicle / LR / e-way bill" placeholder="e.g. UP16AB1234 or LR-98765" />
          <Input name="qcOwner" label="QC responsible" placeholder="e.g. Rahul Sharma" />
          <Document name="invoiceAssetId" label="Invoice" />
          <Document name="attachmentId" label="Supporting document" />
        </div>
      </div>
      {rows.map(({ line, key, extra }) => (
        <section className="space-y-2" key={key}>
          <Batch line={line} prefix={key + "."} locations={locations} />
          {!line.closed && (
            <Button
              type="button"
              tone="ghost"
              onClick={() =>
                setRows(
                  extra
                    ? rows.filter((r) => r.key !== key)
                    : [...rows, { line, key: crypto.randomUUID(), extra: true }],
                )
              }
            >
              {extra ? "Remove batch" : "+ Add batch · " + line.product}
            </Button>
          )}
        </section>
      ))}
      <div className={panel}>
        <h2 className="font-semibold">Landed charges · allocated by delivered kg</h2>
        <label className="text-sm">
          <input type="checkbox" name="freightIncluded" /> Freight included in invoice rates
        </label>
        <div className={grid}>
          {[
            ["freight", "Separate freight"],
            ["loading", "Loading / unloading"],
            ["handling", "Handling"],
            ["insurance", "Insurance"],
            ["otherCharges", "Other charges"],
          ].map(([name, label]) => (
            <Input key={name} type="money" name={name} label={label} placeholder="e.g. 2500.00" />
          ))}
          <Input name="approvalReason" label="Rate or excess approval reason" placeholder="e.g. Supplier rate revised per approval" />
          <Input name="notes" label="Notes" placeholder="e.g. One coil had minor edge damage" />
        </div>
        <p className="text-sm">
          Save a draft for an authorized approver if the rate differs or the delivery exceeds policy.
        </p>
        <FormFeedback error={error || warning} success={success} />
        <div className="flex gap-3">
          <Button pending={pending}>Post receipt</Button>
          <button disabled={pending} className="btn-ghost" value="draft">
            Save draft
          </button>
        </div>
      </div>
    </form>
  );
}
