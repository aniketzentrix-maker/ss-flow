"use client";
import { useState } from "react";
import { Button } from "@/components/form-controls";
import { Input, Select, LotForm, fields, grid, panel, type Choice } from "./lot-controls";
import type { Step } from "@/modules/production/lot-schema";

type Process = Step & { active: boolean; successors: string[] };
type Location = Choice & { warehouseId: string; code: string; name: string; active: boolean };
type Linked = Choice & { productId: string };
type Options = { products: Choice[]; locations: Location[]; processes: Process[] };
const choices = (items: string[]) => items.map((id) => ({ id, label: id }));
const processChoice = (p: Step) => ({ id: p.id, label: p.code + " · " + p.name });
const list = (d: FormData, k: string) => d.getAll(k).map(String);
const defaults = [
  ["CTL", "Cut to Length", "Coil", "Sheet"],
  ["SL", "Slitting Line", "Coil", "Coil"],
  ["LASER", "Laser Cutting", "Sheet", "Circle|Laser Cut Farma"],
  ["ACC", "ACC", "", ""],
];

export function ProcessEditor({
  products,
  processes,
  locations,
  warehouses,
}: Options & { warehouses: Choice[] }) {
  const [current, setCurrent] = useState(""),
    [rack, setRack] = useState("");
  const p = processes.find((row) => row.id === current),
    l = locations.find((row) => row.id === rack);
  const preset = defaults.find((row) => row[0] === current);
  const ids = (i: number) =>
    products.filter((o) => preset?.[i].split("|").includes(o.label.split(" · ")[0])).map((o) => o.id);
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Locations and departments</h2>
      <Select
        optional
        label="Edit a location or leave blank to create"
        name="rack"
        items={locations}
        change={setRack}
      />
      <LotForm
        key={rack}
        command={{ action: "location", id: l?.id }}
        button="Save location"
        transform={(d) => ({ active: d.has("active") })}
      >
        <div className={grid}>
          <Select name="warehouseId" label="Warehouse" items={warehouses} initial={l?.warehouseId} />
          <Input name="code" label="Location code" initial={l?.code ?? "RM"} required />
          <Input name="name" label="Name" initial={l?.name ?? "Raw material"} required />
        </div>
        <label>
          <input name="active" type="checkbox" defaultChecked={l?.active ?? true} /> Active
        </label>
      </LotForm>
      <h2 className="font-semibold">Process master</h2>
      <p className="text-sm">
        Start with a template or edit a saved process. Save the downstream steps first. ACC remains inactive
        until its input and output rules are confirmed.
      </p>
      <Select
        optional
        name="selected"
        label="Process or template"
        change={setCurrent}
        items={[
          ...processes.map(processChoice),
          ...defaults
            .filter((d) => !processes.some((x) => x.code === d[0]))
            .map((d) => ({ id: d[0], label: "New · " + d[1] })),
        ]}
      />
      <LotForm
        key={current}
        command={{ action: "process", id: p?.id }}
        button="Save process"
        transform={(d) => ({
          active: d.has("active"),
          inputs: list(d, "inputs"),
          outputs: list(d, "outputs"),
          successors: list(d, "successors"),
        })}
      >
        <div className={grid}>
          <Input required name="code" label="Code" initial={p?.code ?? preset?.[0]} />
          <Input required name="name" label="Process name" initial={p?.name ?? preset?.[1]} />
          <Select
            name="locationId"
            label="Department WIP location"
            items={locations.filter((l) => l.active)}
            initial={p?.locationId}
          />
          <Select
            multiple
            optional
            name="inputs"
            label="Eligible inputs"
            items={products}
            defaults={p?.inputs ?? ids(2)}
          />
          <Select
            multiple
            optional
            name="outputs"
            label="Eligible outputs"
            items={products}
            defaults={p?.outputs ?? ids(3)}
          />
          <Select
            multiple
            optional
            name="successors"
            label="Allowed next steps"
            items={processes.map(processChoice)}
            defaults={p?.successors}
          />
          <Input
            name="rate"
            required
            type="money"
            label="Processing cost / input kg"
            initial={p?.rate ?? "0"}
          />
          <Input
            name="toleranceKg"
            required
            type="qty"
            label="Preapproved loss per receipt · kg"
            initial={p?.toleranceKg ?? "0"}
          />
        </div>
        <label>
          <input name="active" type="checkbox" defaultChecked={p?.active ?? current !== "ACC"} /> Active
        </label>
      </LotForm>
    </div>
  );
}

export function PlanForm({
  products,
  locations,
  processes,
  boms,
  sales,
}: Options & { boms: Linked[]; sales: Linked[] }) {
  const [target, setTarget] = useState(""),
    [route, setRoute] = useState<string[]>([""]);
  if (!processes.some((p) => p.active))
    return <p>Configure an active process under Production routing before planning work.</p>;
  return (
    <LotForm command={{ action: "plan", route }} redirect="/production" button="Release work order">
      <div className={grid}>
        <Select name="productId" label="Target product" items={products} change={setTarget} />
        <Input name="targetSpec" label="Target specification" />
        <Input required name="targetQty" label="Target in product unit" type="qty" />
        <Input required name="targetKg" label="Target kg" type="qty" />
        <Input required name="inputQty" label="Planned input kg" type="qty" />
        <Select
          optional
          name="bomHeaderId"
          label="Bill of materials"
          items={boms.filter((b) => b.productId === target)}
        />
        <Select
          optional
          name="salesOrderItemId"
          label="Sales line · blank for stock"
          items={sales.filter((s) => s.productId === target)}
        />
        <Select name="locationId" label="Final warehouse" items={locations.filter((l) => l.active)} />
        <Input required name="operator" label="Assigned operator" />
        <Input required name="plannedCost" label="Planned cost" type="money" initial="0" />
        <Input required name="requiredDate" label="Required date" type="date" />
        <Select
          name="priority"
          label="Priority"
          initial="normal"
          items={choices(["normal", "high", "urgent"])}
        />
        <Input name="remarks" label="Remarks" />
      </div>
      {route.map((id, i) => {
        const previous = processes.find((p) => p.id === route[i - 1]);
        const eligible = processes.filter(
          (p) => p.active && (!previous || previous.successors.includes(p.id)),
        );
        return (
          <Select
            key={i}
            name={"step" + i}
            label={"Step " + (i + 1)}
            items={eligible.map(processChoice)}
            initial={id}
            change={(v) => setRoute([...route.slice(0, i), v])}
          />
        );
      })}
      <Button type="button" tone="ghost" disabled={!route.at(-1)} onClick={() => setRoute([...route, ""])}>
        + Next step
      </Button>
      {route.length > 1 && (
        <Button type="button" tone="ghost" onClick={() => setRoute(route.slice(0, -1))}>
          Remove last step
        </Button>
      )}
    </LotForm>
  );
}

type Balance = Choice & { materialId: string; qty: string; kg?: string; uom: string; location: string };
type Job = Choice & { step: Step; operator: string };
export function PickStock({
  orders,
  balances,
  sales,
  mode,
}: {
  orders: Job[];
  balances: Balance[];
  sales: Linked[];
  mode: "issue" | "reserve";
}) {
  const [order, setOrder] = useState(""),
    [rack, setRack] = useState(""),
    [batch, setBatch] = useState(""),
    [qty, setQty] = useState(""),
    [kg, setKg] = useState("");
  const job = orders.find((o) => o.id === order),
    so = sales.find((s) => s.id === order);
  const eligible = balances.filter((b) =>
    mode === "issue" ? job?.step.inputs.includes(b.materialId) : so?.productId === b.materialId,
  );
  const options = eligible.filter((b) => !rack || b.location === rack),
    selected = options.find((o) => o.id === batch);
  const issue = mode === "issue";
  return (
    <LotForm
      command={{ action: mode, processId: job?.step.id }}
      button={issue ? "Issue to WIP" : "Reserve for dispatch"}
    >
      <Select
        name={issue ? "orderId" : "salesOrderItemId"}
        label={issue ? "Work order / destination" : "Sales line"}
        items={issue ? orders : sales}
        change={(v) => {
          setOrder(v);
          setBatch("");
          setRack("");
        }}
      />
      <div key={order} className="space-y-3">
        <Select
          optional
          name="source"
          label="Source warehouse"
          items={choices([...new Set(eligible.map((o) => o.location))])}
          change={(v) => {
            setRack(v);
            setBatch("");
          }}
        />
        <Select
          key={rack}
          name="balanceId"
          label="Batch / heat / specifications"
          items={options}
          change={(v) => {
            setBatch(v);
            setQty("");
            setKg("");
          }}
        />
        {order && !options.length && <p>No eligible stock at this location.</p>}
        {selected && (
          <div key={batch} className={grid}>
            <Input
              name="qty"
              required
              label={"Quantity · " + selected.uom}
              type="qty"
              max={selected.qty}
              change={setQty}
            />
            {issue && (
              <>
                <Input name="kg" required label="Measured kg" type="qty" max={selected.kg} change={setKg} />
                <Input name="operator" required label="Operator" initial={job?.operator} />
                <Input name="remarks" label="Remarks" />
              </>
            )}
            <p aria-live="polite">
              Remaining {(Number(selected.qty) - Number(qty)).toFixed(3)} {selected.uom}{" "}
              {issue && selected.kg && " · " + (Number(selected.kg) - Number(kg)).toFixed(3) + " kg"}
            </p>
          </div>
        )}
      </div>
    </LotForm>
  );
}

export function StageForm({
  orderId,
  issues,
  products,
  target,
}: {
  orderId: string;
  issues: Choice[];
  products: Choice[];
  target: string;
}) {
  const [rows, setRows] = useState(["first"]);
  const [net, setNet] = useState(0);
  return (
    <LotForm
      button="Post stage receipt"
      command={{ action: "complete", orderId }}
      transform={(d) => ({
        inputs: issues
          .map((i) => ({ ...fields(d, i.id + "."), issueId: i.id }) as Record<string, string>)
          .filter((i) => i.qty || i.kg),
        outputs: rows.map((k) => fields(d, k + ".")),
        startedAt: new Date(String(d.get("startedAt"))).toISOString(),
        endedAt: new Date(String(d.get("endedAt"))).toISOString(),
      })}
    >
      <div
        className="space-y-4"
        onInput={(e) => {
          const d = new FormData(e.currentTarget.closest("form")!);
          const kg = (k: string) => Number(d.get(k + ".kg") || 0);
          setNet(
            issues.reduce((s, i) => s + kg(i.id), 0) -
              rows.reduce((s, k) => s + kg(k), 0) -
              Number(d.get("lossKg") || 0),
          );
        }}
      >
        <p className="text-sm">Leave unused inputs blank. Return surplus from the issue list.</p>
        {issues.map((i) => (
          <div className={grid} key={i.id}>
            <strong>{i.label}</strong>
            <Input type="qty" name={i.id + ".qty"} label="Consume in stock unit" />
            <Input type="qty" name={i.id + ".kg"} label="Consumed kg" />
          </div>
        ))}
        {rows.map((key, i) => (
          <div className={panel} key={key}>
            <div className={grid}>
              <Select
                name={key + ".kind"}
                label={"Output " + (i + 1)}
                initial={i ? "scrap" : "good"}
                items={choices(["good", "scrap", "remnant", "reject", "rework"])}
              />
              <Select name={key + ".materialId"} label="Product" items={products} initial={target} />
              <Input name={key + ".batchNo"} label="Batch ID (auto if blank)" />
              <Input required name={key + ".qty"} label="Qty in stock unit · scrap in kg" type="qty" />
              <Input required name={key + ".kg"} label="Measured kg" type="qty" />
              <Input name={key + ".pieces"} label="Pieces" type="pieces" />
              {["grade", "finish", "thickness", "width", "length", "diameter"].map((f, j) => (
                <Input
                  key={f}
                  name={key + "." + f}
                  type={j > 1 ? "qty" : "text"}
                  label={f + (j > 1 ? " · mm" : "")}
                />
              ))}
            </div>
            {i > 0 && (
              <Button type="button" tone="ghost" onClick={() => setRows(rows.filter((k) => k !== key))}>
                Remove
              </Button>
            )}
          </div>
        ))}
        <Button type="button" tone="ghost" onClick={() => setRows([...rows, crypto.randomUUID()])}>
          + Output or scrap
        </Button>
        <div className={grid}>
          <Input required name="lossKg" type="qty" label="Declared loss kg" initial="0" />
          <Input required name="extraCost" type="money" label="Additional operating cost" initial="0" />
          <Input required name="scrapValue" type="money" label="Scrap recovery" initial="0" />
          <Input name="reason" label="Approval reason" />
          <Input required name="operator" label="Operator" />
          <Input required name="machine" label="Machine" />
          <Input required name="startedAt" type="datetime-local" label="Start" />
          <Input required name="endedAt" type="datetime-local" label="End" />
        </div>
        <p aria-live="polite">Unreconciled {net.toFixed(3)} kg · Outputs await QC before release.</p>
      </div>
    </LotForm>
  );
}
