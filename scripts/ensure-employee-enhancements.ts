/**
 * Safe one-shot:
 * - Seeds / upserts designation masters for every plant
 * - Grants every employee login UserPlantAccess to all plants (no factory restriction)
 */
import { prisma } from "../src/db";
import { seedDefaultDesignations } from "../src/lib/rbac/seed-rbac";

async function main() {
  const plants = await prisma.plant.findMany({ select: { id: true, code: true, name: true } });
  console.log(`Plants: ${plants.length}`);
  for (const plant of plants) {
    await seedDefaultDesignations(plant.id);
    console.log(`  designations upserted for ${plant.code}`);
  }

  const plantIds = plants.map((p) => p.id);
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, userId: { not: null } },
    select: { id: true, code: true, userId: true },
  });
  console.log(`Employee logins to sync: ${employees.length}`);
  for (const emp of employees) {
    if (!emp.userId) continue;
    await prisma.userPlantAccess.deleteMany({ where: { userId: emp.userId } });
    for (const plantId of plantIds) {
      await prisma.userPlantAccess.create({ data: { userId: emp.userId, plantId } });
    }
    console.log(`  ${emp.code} → all plants`);
  }
  console.log("Done.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
