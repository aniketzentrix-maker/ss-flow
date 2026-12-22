# SS Metals stock and process work orders

## Rollout

Use the intended database and schema for both DATABASE_URL and DIRECT_URL. Run `npx prisma migrate deploy`, `npm run db:generate`, then restart the app. Migration `20261222200000_lot_production` adds lot, receipt, issue, valuation and work-order fields plus plant_processes and stage_receipts. It leaves prior transactions and the catalogue intact. Old ledger rows have unknown valuation unless a value was recorded at posting.

Use Production → Manage processes and locations with plant.manage. Choose existing warehouses, add RM as a location if needed and set up department racks. Review the CTL, SL and LASER template selections against the active catalogue. Save downstream processes before configuring their predecessors. ACC has no assumed meaning, inputs or outputs. Keep it inactive until the client supplies them. A saved process authorizes its configured material transformations, including intermediate processing of otherwise purchased products. The existing job-card routing editor remains available. The catalogue seed in prisma/seeds/ss-metals-product-catalog.ts contains eight products. No ninth SKU is assumed.

### Policy settings

| Setting | Default | Effect |
| --- | --- | --- |
| GRN_RATE_VARIANCE_PCT | 0 | Absolute rate variance above this percentage requires purchase.approve and a recorded reason. A change from a zero PO price always requires approval. |
| GRN_OVER_RECEIPT_PCT | 0 | Zero disables excess receipts. A positive limit permits up to this percentage of the ordered quantity above the open amount with purchase.approve and a reason. Closed lines remain closed. |
| GRN_GST_TREATMENT | recoverable | Use capitalize to include PO-line GST in new lot cost. Confirm the accounting policy before rollout. |
| R2_GRN_PRIVATE_BUCKET | Shared private R2 bucket | Use a separate private bucket if R2_PUBLIC_BASE_URL is configured. Keep its name stable. Disable anonymous access to the invoice bucket at the provider. |

The existing R2 account needs read and write access. Receipt uploads accept PDF, PNG and JPEG up to 10 MB. The server checks content and the upload owner's plant before binding each private asset to the receipt. Unsubmitted uploads can remain unbound. Include these in storage housekeeping.

## Receive and trade

1. Open Inventory → Stock In → Add Stock. Search by PO, date, supplier or remaining quantity. Select the destination and add batches, invoice details and charges. A batch may override the header destination. The existing #STK sequence is the GRN number. The session supplies the receiver.
2. Enter delivered quantity, rejected quantity and pending QC. Accepted is the remainder. For KG and MT quantities the system derives kg and checks any entered scale weight. For other units enter net kg and the corresponding split weights for mixed outcomes. Use separate batches for different quality decisions. The pending portion stays unavailable in the QC bucket at its recorded rack. The rejected portion stays in quarantine.
3. Save a draft for approval or post immediately. The posting user must have any required approvals. Authorized staff may approve their own entry. A draft reserves delivery capacity and posts no inventory. Cancel and recreate a mistaken draft. Use the PO detail for authorized short closure. QC decisions update accepted and rejected PO totals while retaining the original GRN split. Inspect held lots under Inventory → QC. Rejection opens replacement capacity. A QC decision maker can approve a supplier return or disposal on the batch.
4. For direct sales open Dispatch, reserve available purchased stock or finished stock against an open matching sales line, then pick that batch and enter the dispatch quantity and ship-to address. Use one allocation at a time. Each dispatch reduces that line's reservation. Job cards are unnecessary.

Invoice subtotal uses delivered quantity at the actual rate. GST uses the PO tax percentage. Shared charges are allocated by delivered kg using cumulative rounding to currency cents. Freight included in the unit price cannot also be charged separately. Value follows each bucket including rejected stock until disposition. A supplier credit or GST journal remains an accounting operation outside this stock ledger.

## Manufacture and reconcile

1. Create a process work order under Production. Specify input kg, product unit target and target kg, route, cost, operator, date and optional BOM or matching sales line. The order snapshots the process rules and rates at release. BOM quantities are planning information.
2. Under Inventory → Stock Out choose Issue material to a work order. Pick a passed, valued batch. A plant manager can initialize an old unvalued available balance on the batch with measured kg, carrying amount and a reason. Historical movements retain their original values. The free-form Production destination is blocked to prevent untracked write-offs.
3. Record partial or full issues. On the order, return unused material to its source or have a plant manager reverse an untouched issue with a reason. Both create compensating movements. Record consumed quantities by issue and measured outputs by batch. Separate scrap, remnants, rework and rejected outputs. Enter loss explicitly. A shortfall above the process allowance, extra cost or scrap recovery requires plant.manage and a reason. No positive weight discrepancy is allowed.
4. QC pass transfers intermediate stock to the next planned department automatically. A passed final lot enters finished goods and passed remnants become available. Rejected and rework lots remain identified separately in quarantine. Close the work order after WIP and QC clear. Closing synchronizes an optional sales line.
5. Inventory → Batch and production reports covers stock, ageing, yield, finished costs and purchase variance. Follow a batch's parents, receipts, issues and movements for provenance. The ledger shows both sides of transfers. Summing movement amounts across both sides would double count.

Consumed kg must equal all output kg plus approved loss. Each issue retains the remaining kg and cost after consumption and returns. Material cost plus process rate per consumed kg and approved additional cost forms the stage cost. Scrap receives the approved recovery, default zero. The remaining cost, including loss, follows non-scrap output kg. An all-scrap stage carries the entire cost in scrap. Allocations reconcile to six decimal places. The last withdrawal takes the residual. Pieces are independent stock units for PCS products. A piece count on a mass-based lot is descriptive.

## API and source map

| Area | Entry point |
| --- | --- |
| Receipts | POST /api/v1/purchasing/receipts and /api/v1/purchasing/receipts/[id]/post, src/modules/procurement/goods-receipts.ts and src/lib/schemas.ts |
| Attachments | POST /api/v1/storage/upload with module purchasing and purpose grn, GET /api/v1/storage/download/[id] |
| Process commands | POST /api/v1/inventory/lots, src/modules/production/lot-schema.ts and lot-flow.ts |
| Movement balances | src/lib/domain/buckets.ts and src/lib/inventory/{post,measures}.ts |
| Inspection and dispatch | Existing commands in src/lib/commands.ts |
| Desk | src/app/(desk)/inventory, receipts, purchase-orders, production and dispatch with src/components/inventory |

Send a stable Idempotency-Key for each business command and reuse it only for retries. Plant and permission checks run on the server. The lots endpoint accepts one action per request.

| Actions | Permission |
| --- | --- |
| location, process, openingValue | plant.manage |
| plan, complete, close | production.manage |
| issue, return | inventory.move, plus plant.manage for full reversal |
| reserve | dispatch.manage |
| dispose | qc.decide |
| closeLine | purchase.approve |
| cancelDraft | purchase.manage |

## Verification

Run `npx prisma validate`, `npx tsc --noEmit`, `npm test` and `npm run lint`. For database tests use a disposable local PostgreSQL cluster only. The lot suite checks the URL below and retains fixtures for inspection. Never use the deployment database or run the demo seed on it.

```powershell
$env:DATABASE_URL='postgresql://flowtest@127.0.0.1:55842/postgres?schema=public'
$env:DIRECT_URL=$env:DATABASE_URL
$env:ADMIN_EMAIL='local@flow.test'
$env:ADMIN_PASSWORD=[guid]::NewGuid().ToString()
$env:DEMO_USER_PASSWORD=[guid]::NewGuid().ToString()
npx prisma migrate deploy
npm run db:generate
npm run db:seed
$env:PROCUREMENT_INTEGRATION='1'
$env:LOT_INTEGRATION='1'
$tests=Get-ChildItem -Recurse src -Filter *.test.ts | ForEach-Object FullName
node --import tsx --test --test-concurrency=3 $tests
```

The scenario receives 5,000 kg at ₹50/kg plus ₹5,000 freight. A 1,000 kg issue leaves 4,000 kg available. Processing at ₹2/kg adds ₹2,000 to ₹51,000 material cost. With zero scrap recovery, 950 kg finished output carries ₹53,000 or ₹55.789474/kg. Scrap holds 50 kg, yield is 95% and WIP is zero. PO email runs in log-only mode. Verify private R2 access and live mail delivery separately in the deployment environment.
