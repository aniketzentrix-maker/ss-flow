import Link from "next/link";
import { DeskListShell, DataTable } from "@/components/desk";
import { requireAnyPage } from "@/lib/access";
import { labelFor } from "@/lib/format";
import { listJobBoardOrders } from "@/lib/queries";

export default async function StockIssuePage() {
  const session = await requireAnyPage("inventory.issue", "job.assign");
  const orders = await listJobBoardOrders(session.plantIds);
  const rows = orders.flatMap((order) =>
    order.jobs
      .filter((job) => !["closed", "cancelled"].includes(job.status))
      .map((job) => ({ order, job })),
  );

  return (
    <DeskListShell
      title="Stock Issue"
      detail="Issue reserved material to the active production stage. Select a job to prepare batches, then start the job to post the issue."
    >
      <DataTable
        columns={[
          { id: "job", header: "Job", cell: (row) => row.job.number },
          { id: "workOrder", header: "Work order", cell: (row) => row.order.number },
          { id: "product", header: "Product", cell: (row) => row.order.product.name },
          { id: "stage", header: "Stage", cell: (row) => row.job.name },
          { id: "status", header: "Status", cell: (row) => labelFor(row.job.status) },
          {
            id: "action",
            header: "Action",
            stopRowClick: true,
            cell: (row) => (
              <div className="flex flex-wrap gap-3">
                <Link className="font-medium text-accent hover:underline" href={`/shop/requests?job=${row.job.id}`}>
                  Prepare issue
                </Link>
                <Link className="font-medium text-accent hover:underline" href={`/jobs/${row.job.id}`}>
                  View job
                </Link>
              </div>
            ),
          },
        ]}
        rows={rows}
        getRowKey={(row) => row.job.id}
        getRowHref={(row) => `/jobs/${row.job.id}`}
        emptyTitle="No active jobs"
        emptyDetail="Release a production order to create a stage-wise stock issue."
      />
    </DeskListShell>
  );
}
