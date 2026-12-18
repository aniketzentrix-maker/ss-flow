# Inventory and production

The desk Inventory menu sits immediately above Product Catalog. Existing role and plant access still apply. No plant, product, stage or route is seeded by these changes.

## Receive material

Open Inventory > Stock Inward / GRN (/inventory/inward) with purchase.manage. Search by GRN, supplier, purchase order, invoice, challan or posted batch. Select New receipt, choose an open purchase order and enter the receiving warehouse location. Add batch repeats the selected order line. Enter delivered and rejected quantities in the order unit. Leaving accepted blank calculates the difference. Internal batch numbers are generated when blank. Supplier batch and heat numbers are separate.

POST /api/v1/purchasing/receipts accepts the document fields and lines. A draft does not post stock. Posting puts accepted material in QC hold and rejected quantities in the rejected bucket. Inspect incoming batches before issue. Gross less tare gives net weight. Enter either KG or MT per line. Weights are persisted in KG. For partial rejection use weights of the accepted portion for valuation and stock reporting. Receipt detail shows the accepted quantity times the PO rate plus freight, handling and other charges before tax.

Migration 20261218120000_grn_traceability extends GoodsReceipt and GoodsReceiptItem and indexes plant and invoice number. Existing documents retain null values for missing details.

## Cut material

On an inspected batch open Cut / split with inventory.view and inventory.move. Select the exact source balance. Only available KG stock for KG materials is supported. Enter input, scrap, processing loss and up to twelve child weights and dimensions. Their combined weight including scrap and loss must equal the input. The remainder stays available.

POST /api/v1/inventory/split uses the existing idempotency key and transaction wrapper. StockBalance is locked for each posting. StockLedger records split_out, split_in and any scrap. The audit payload includes loss, reason and output numbers. BatchLink preserves ancestry. Each child inherits the source material, supplier and heat. A new incoming inspection holds the output until release. The split does not convert products or issue to an order.

## Production

Production Routing (/production/routing) requires plant.manage. POST /api/v1/production/routing saves ordered RoutingOperation records in a new RoutingHeader. Activating a version retires the previous active routes for that product and sets the material default. Existing jobs retain their steps. A machine type describes the operation and does not assign a particular machine.

Production orders (/production) require production.manage. Choose an active manufactured product and a passed source batch at the correct location. The manual order flow uses a common unit for input and target. Release reserves stock and copies the current route into dependent jobs. The existing single Process fallback applies when no operations are configured. Use the order and stage filters to review job quantities by unit. Stage totals can include intermediate output and should not be added together as finished stock.

## Verification

Run npm test, the local TypeScript compiler with --noEmit, and ESLint on the changed files. Database integration fixtures require an isolated seeded database and PROCUREMENT_INTEGRATION=1. They create and delete fixture records. Before rollout, test draft and posted receipts, concurrent splits, QC release, issue and output on an isolated copy, including retries with the same Idempotency-Key.
