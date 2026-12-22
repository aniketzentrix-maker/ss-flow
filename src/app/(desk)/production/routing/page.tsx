import { Planner } from "@/components/inventory/production-panels";
import { catalogOptions } from "@/modules/masters/catalog-stock";
import { prisma } from "@/db";
import { primaryPlant, requirePage } from "@/lib/access";
import { PageHeader } from "@/components/ui";
import { RouteEditor } from "./route-editor";

export default async function ProductionRouting() {
  const plantId = primaryPlant(await requirePage("plant.manage"));
  const products = (await catalogOptions([plantId])).filter(p => p.manufacturingAllowed);
  const routes = await prisma.routingHeader.findMany({
    where: { plantId, active: true },
    select: { productId: true, id: true, name: true,
      operations: { orderBy: { sequence: "asc" }, select: { name: true, machineType: true } } },
  });
  return <div className="space-y-5">
    <PageHeader title="Production routing" detail="Set the stage sequence for future order releases. Existing jobs keep their original steps." />
    <Planner plantId={plantId} master/>
    <h2 className="font-semibold">Job card routing</h2>
    <RouteEditor products={products.map(p => ({ ...p, route: routes.find(r => r.productId === p.id) }))} />
  </div>;
}
