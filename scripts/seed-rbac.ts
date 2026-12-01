import { seedRbacCatalog } from "@/lib/rbac/seed-rbac";

async function main() {
  await seedRbacCatalog();
  console.log("RBAC catalog seeded: permissions + system role maps updated.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
