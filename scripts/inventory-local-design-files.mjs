/**
 * Dry-run inventory of legacy local lead design files (Phase 10).
 * Does NOT upload, delete, or modify DB. Review before any R2 migration.
 *
 * Usage: node scripts/inventory-local-design-files.mjs
 */
import fs from "node:fs";
import path from "node:path";

const roots = [
  path.join(process.cwd(), ".data", "lead-design-files"),
  path.join(process.cwd(), "public", "uploads", "leads", "design-files"),
];

const rows = [];
for (const root of roots) {
  if (!fs.existsSync(root)) continue;
  for (const name of fs.readdirSync(root)) {
    const full = path.join(root, name);
    const st = fs.statSync(full);
    if (!st.isFile()) continue;
    rows.push({
      root: path.relative(process.cwd(), root),
      name,
      bytes: st.size,
      mtime: st.mtime.toISOString(),
    });
  }
}

console.log(JSON.stringify({ count: rows.length, files: rows }, null, 2));
console.log(
  "\nNext steps (manual): copy each file to R2 under ss-flow/leads/... , update lead_design_files.storage_key, verify GET, then archive local copies. Do not delete until verified.",
);
