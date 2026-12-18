import { prisma } from "@/db";
import { primaryPlant, requirePage } from "@/lib/access";
import { PageHeader } from "@/components/ui";
import { RouteEditor } from "./route-editor";

export default async function ProductionRouting() {
  const plantId = primaryPlant(await requirePage("plant.manage"));
  const products = await prisma.materialMaster.findMany({
    where: { plantId, active: true, manufacturingAllowed: true },
    select: { id: true, code: true, name: true },
    orderBy: { name: "asc" },
  });
  const routes = await prisma.routingHeader.findMany({
    where: { plantId, active: true },
    select: { productId: true, id: true, name: true,
      operations: { orderBy: { sequence: "asc" }, select: { name: true, machineType: true } } },
  });
  return <div className="space-y-5">
    <PageHeader title="Production routing" detail="Set the stage sequence for future order releases. Existing jobs keep their original steps." />
    <RouteEditor products={products.map(p => ({ ...p, route: routes.find(r => r.productId === p.id) }))} />
  </div>;
}
