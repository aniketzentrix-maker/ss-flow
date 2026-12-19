import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "@/db";
import { hasPermission } from "@/lib/rbac/authz";
import { primaryPlant } from "@/lib/access";
import type { SessionUser } from "@/lib/auth/session";
import { pgSchemaFromEnv } from "@/lib/db/pg-schema";
import { fromMilli } from "@/lib/domain/qty";
import { normalizeUom } from "@/lib/domain/uom";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import type { receiptSchema } from "@/lib/schemas";
import { receiptLineTotals, RECEIVABLE_PO_STATUSES } from "./domain";
import { receiveAndPostGoods } from "./goods-receipts";

type Input = z.infer<typeof receiptSchema>;
type Result = { id: string; number: string; status: string };

// The stock screen uses PO specifications. Keep draft, weighing and custom
// specification workflows on the general receipt service.
const fields = new Set(["orderItemId", "deliveredQty", "acceptedQty", "rejectedQty", "uom", "internalBatchNo", "rejectionReason"]);

export async function saveStockIn(session: SessionUser, body: Input, key: string | null) {
  const fallback = () => receiveAndPostGoods(session, body, key);
  if (!key || !body.post || body.invoiceDate || body.challanNo || body.freight || body.handling || body.otherCharges ||
      body.lines.some(line => !line.uom || !line.deliveredQty || !line.acceptedQty ||
        Object.keys(line).some(field => !fields.has(field)))) return fallback();

  if (!hasPermission(session, "purchase.manage")) throw new AppError(403, "FORBIDDEN", "Purchase access required.");
  const plantId = primaryPlant(session);
  const userId = session.userId;
  const schema = pgSchemaFromEnv();
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) return fallback();
  const db = Prisma.raw('"' + schema + '"');
  const now = new Date();
  const year = now.getFullYear();
  const day = new Date(Date.UTC(year, now.getMonth(), now.getDate()));
  let automatic = 0;
  const lines = body.lines.map(line => {
    const quantities = receiptLineTotals({
      delivered: line.deliveredQty!, accepted: line.acceptedQty!, rejected: line.rejectedQty ?? "0",
    });
    if (quantities.error) throw new AppError(400, "VALIDATION", "Check received and rejected quantities.");
    return {
      id: uuidv7(), batch: uuidv7(), balance: uuidv7(), movement: uuidv7(), rejection: uuidv7(),
      item: line.orderItemId, unit: normalizeUom(line.uom!), raw_unit: line.uom,
      accepted: fromMilli(quantities.accepted), rejected: fromMilli(quantities.rejected),
      reason: line.rejectionReason || null, custom: line.internalBatchNo || null,
      seq: line.internalBatchNo ? null : ++automatic,
    };
  });

  // One statement = one atomic commit. All writes depend on eligible, including
  // sequence allocation. Compare row versions after locking so a concurrent PO
  // change cannot be posted against an older statement snapshot.
  try {
    const rows = await prisma.$queryRaw<{ response: Result }[]>`
      WITH previous AS MATERIALIZED (
        SELECT response FROM ${db}.idempotency_keys
        WHERE user_id = ${userId}::uuid AND route = 'purchase.receipt' AND key = ${key}
      ), locked AS MATERIALIZED (
        SELECT p.id, p.supplier_id, p.xmin AS version
        FROM ${db}.purchase_orders p
        WHERE p.id = ${body.orderId}::uuid AND p.plant_id = ${plantId}::uuid
          AND p.status IN (${Prisma.join(RECEIVABLE_PO_STATUSES)})
          AND NOT EXISTS (SELECT 1 FROM previous)
        FOR UPDATE
      ), requested AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(lines)}::jsonb) AS x(
          id uuid, batch uuid, balance uuid, movement uuid, rejection uuid, item uuid,
          unit text, raw_unit text, accepted numeric, rejected numeric, reason text, custom text, seq int)
      ), items AS MATERIALIZED (
        SELECT x.*, i.material_id, i.grade, i.finish, i.thickness, i.width, i.length, i.diameter,
          i.specs, i.uom, m.uom AS base_unit,
          CASE WHEN x.unit = m.uom THEN 1 WHEN x.unit = 'MT' AND m.uom = 'KG' THEN 1000
            WHEN x.unit = 'KG' AND m.uom = 'MT' THEN 0.001 END AS factor,
          CASE x.unit WHEN 'MT' THEN x.accepted * 1000 WHEN 'KG' THEN x.accepted END AS kg
        FROM requested x JOIN ${db}.purchase_order_items i ON i.id = x.item
        JOIN locked p ON p.id = i.order_id
        JOIN ${db}.material_masters m ON m.id = i.material_id AND m.plant_id = ${plantId}::uuid
        WHERE upper(trim(i.uom)) = upper(trim(x.raw_unit))
      ), totals AS (
        SELECT item, sum(accepted) AS good, sum(rejected) AS bad FROM items GROUP BY item
      ), eligible AS MATERIALIZED (
        SELECT l.* FROM locked l JOIN ${db}.purchase_orders p ON p.id = l.id AND p.xmin = l.version
        WHERE (SELECT count(*) FROM items) = ${lines.length}
          AND EXISTS (SELECT 1 FROM ${db}.storage_locations s JOIN ${db}.warehouses w ON w.id = s.warehouse_id
            WHERE s.id = ${body.locationId}::uuid AND w.plant_id = ${plantId}::uuid)
          AND NOT EXISTS (SELECT 1 FROM ${db}.goods_receipts WHERE order_id = l.id AND status = 'draft')
          AND NOT EXISTS (SELECT 1 FROM items WHERE factor IS NULL
            OR round(accepted * factor,3) <> accepted * factor OR round(rejected * factor,3) <> rejected * factor)
          AND NOT EXISTS (SELECT 1 FROM totals t JOIN ${db}.purchase_order_items i ON i.id = t.item
            WHERE t.good + t.bad > i.qty - i.received_qty)
      ), counters AS (
        INSERT INTO ${db}.number_sequences AS n (plant_id,prefix,year,value)
        SELECT ${plantId}::uuid, v.* FROM eligible CROSS JOIN
          (VALUES ('STK',0,1),('BATCH',${year}::int,${automatic}::int)) v(prefix,year,value)
        WHERE v.value > 0 ORDER BY v.prefix DESC
        ON CONFLICT (plant_id,prefix,year) DO UPDATE SET value = n.value + excluded.value
        RETURNING prefix,value
      ), receipt AS (
        INSERT INTO ${db}.goods_receipts (id,plant_id,intended_plant_id,order_id,number,status,
          received_at,received_by,posted_at,posted_by,invoice_no,notes)
        SELECT ${uuidv7()}::uuid,${plantId}::uuid,${plantId}::uuid,${body.orderId}::uuid,
          '#STK-' || lpad(value::text,greatest(4,length(value::text)),'0'),'posted',
          now(),${userId}::uuid,now(),${userId}::uuid,${body.invoiceNo || null},${body.notes ?? null}
        FROM counters WHERE prefix = 'STK' RETURNING id,number,status,plant_id,posted_by
      ), batches AS (
        INSERT INTO ${db}.material_batches (id,plant_id,material_id,location_id,batch_no,grade,finish,
          thickness,width,length,diameter,weight,received_qty,received_uom,actual_weight_kg,quality_status,supplier_id,specs)
        SELECT i.batch,r.plant_id,i.material_id,${body.locationId}::uuid,
          coalesce(i.custom,'BATCH-' || ${String(year)}::text || '-' || lpad(b.num,greatest(5,length(b.num)),'0')),
          i.grade,i.finish,i.thickness,i.width,i.length,i.diameter,coalesce(i.kg,0),i.accepted+i.rejected,
          i.uom,i.kg,CASE WHEN i.accepted>0 THEN 'pass' ELSE 'rejected' END,p.supplier_id,i.specs
        FROM items i CROSS JOIN receipt r CROSS JOIN eligible p
        LEFT JOIN counters c ON c.prefix='BATCH'
        CROSS JOIN LATERAL (SELECT (c.value - ${automatic}::int + i.seq)::text AS num) b
        RETURNING id,plant_id,location_id
      ), details AS (
        INSERT INTO ${db}.goods_receipt_items (id,receipt_id,order_item_id,batch_id,location_id,delivered_qty,
          accepted_qty,rejected_qty,qty,uom,grade,finish,thickness,width,length,diameter,batch_no,internal_batch_no,
          inspection_status,rejection_reason)
        SELECT i.id,r.id,i.item,b.id,b.location_id,i.accepted+i.rejected,i.accepted,i.rejected,i.accepted,
          i.uom,i.grade,i.finish,i.thickness,i.width,i.length,i.diameter,'',i.custom,
          CASE WHEN i.accepted=0 THEN 'rejected' WHEN i.rejected>0 THEN 'partial' ELSE 'accepted' END,i.reason
        FROM items i JOIN batches b ON b.id=i.batch CROSS JOIN receipt r
      ), balances AS (
        INSERT INTO ${db}.stock_balances (id,plant_id,batch_id,location_id,uom,available_qty,rejected_qty,updated_at)
        SELECT i.balance,b.plant_id,b.id,b.location_id,i.base_unit,i.accepted*i.factor,i.rejected*i.factor,now()
        FROM items i JOIN batches b ON b.id=i.batch
      ), ledger AS (
        INSERT INTO ${db}.stock_ledger (id,plant_id,batch_id,location_id,movement_type,qty,uom,reason,
          reference_type,reference_id,reference_line_id,performed_by)
        SELECT v.id,b.plant_id,b.id,b.location_id,v.kind,v.qty*i.factor,i.base_unit,v.reason,
          'goods_receipt',r.id,i.id,r.posted_by
        FROM items i JOIN batches b ON b.id=i.batch CROSS JOIN receipt r
        CROSS JOIN LATERAL (VALUES (i.movement,'stock_in',i.accepted,r.number),
          (i.rejection,'receipt_reject',i.rejected,coalesce(i.reason,r.number))) v(id,kind,qty,reason)
        WHERE v.qty>0
      ), updated AS (
        UPDATE ${db}.purchase_order_items i SET received_qty=i.received_qty+t.good,rejected_qty=i.rejected_qty+t.bad
        FROM totals t CROSS JOIN receipt WHERE i.id=t.item
      ), po AS (
        UPDATE ${db}.purchase_orders p SET updated_at=now(),status=(
          SELECT CASE WHEN bool_and(qty <= received_qty+coalesce(t.good,0)) THEN 'received'
            WHEN bool_or(received_qty+coalesce(t.good,0)>0) THEN 'partial' ELSE 'sent' END
          FROM ${db}.purchase_order_items i LEFT JOIN totals t ON t.item=i.id WHERE i.order_id=p.id)
        FROM eligible e WHERE p.id=e.id
      ), stats AS (
        INSERT INTO ${db}.plant_daily_stats AS d (plant_id,day,receipts_kg)
        SELECT r.plant_id,${day}::date,sum(i.kg) FROM receipt r CROSS JOIN items i
        GROUP BY r.plant_id HAVING sum(i.kg)>0
        ON CONFLICT (plant_id,day) DO UPDATE SET receipts_kg=d.receipts_kg+excluded.receipts_kg
      ), audit AS (
        INSERT INTO ${db}.audit_events (id,user_id,action,resource,resource_id)
        SELECT ${uuidv7()}::uuid,posted_by,'purchase.receipt.post','goods_receipt',id FROM receipt
      ), saved AS (
        INSERT INTO ${db}.idempotency_keys (id,user_id,route,key,response)
        SELECT ${uuidv7()}::uuid,posted_by,'purchase.receipt',${key},
          jsonb_build_object('id',id,'number',number,'status',status) FROM receipt RETURNING response
      )
      SELECT response FROM saved UNION ALL SELECT response FROM previous
    `;
    return rows[0]?.response ?? fallback();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.meta?.code === "23505") {
      const existing = await prisma.idempotencyKey.findUnique({
        where: { userId_route_key: { userId, route: "purchase.receipt", key } },
      });
      if (existing) return existing.response as Result;
      throw new AppError(409, "CONFLICT", "Duplicate stock entry. Check the batch number.");
    }
    throw error;
  }
}
