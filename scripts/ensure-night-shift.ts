import { prisma } from "../src/db";
import { uuidv7 } from "../src/lib/ids";

async function main() {
  const plants = await prisma.plant.findMany({ select: { id: true, code: true } });
  for (const plant of plants) {
    await prisma.shift.upsert({
      where: { plantId_name: { plantId: plant.id, name: "Night" } },
      update: { startTime: "21:00", endTime: "05:00" },
      create: {
        id: uuidv7(),
        plantId: plant.id,
        name: "Night",
        startTime: "21:00",
        endTime: "05:00",
      },
    });
    console.log(`Night shift ready for ${plant.code}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
