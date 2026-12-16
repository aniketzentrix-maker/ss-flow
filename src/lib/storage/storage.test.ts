import assert from "node:assert/strict";
import test from "node:test";
import { assertSafeUpload, fileExtension, sanitizeOriginalFilename } from "@/lib/storage/file-validation";
import { buildObjectKey, isR2ObjectKey, STORAGE_ROOT_PREFIX } from "@/lib/storage/upload-config";

test("buildObjectKey uses ss-flow root and uuid filename, not original name", () => {
  const key = buildObjectKey({
    module: "leads",
    plantId: "plant-1",
    purpose: "design-files",
    fileId: "01a1916a-d2fc-7cc9-badb-1f3e749df37f",
    extension: "png",
  });
  assert.equal(
    key,
    `${STORAGE_ROOT_PREFIX}/leads/plant-1/design-files/01a1916a-d2fc-7cc9-badb-1f3e749df37f.png`,
  );
  assert.ok(!key.includes("customer-drawing"));
  assert.ok(isR2ObjectKey(key));
  assert.equal(isR2ObjectKey("01a1916a-local-basename.jpeg"), false);
});

test("assertSafeUpload rejects executables and bad images", () => {
  assert.throws(
    () =>
      assertSafeUpload({
        originalName: "virus.exe",
        mimeType: "application/octet-stream",
        sizeBytes: 10,
        profile: "general",
      }),
    /not allowed/i,
  );

  const peHeader = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
  assert.throws(
    () =>
      assertSafeUpload({
        originalName: "fake.png",
        mimeType: "image/png",
        sizeBytes: peHeader.length,
        body: peHeader,
        profile: "images",
      }),
    /Executable|does not match PNG/i,
  );
});

test("assertSafeUpload accepts PNG magic", () => {
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  assert.doesNotThrow(() =>
    assertSafeUpload({
      originalName: "ok.png",
      mimeType: "image/png",
      sizeBytes: png.length,
      body: png,
      profile: "design-files",
    }),
  );
});

test("filename helpers", () => {
  assert.equal(fileExtension("A.B.JPEG"), "jpeg");
  assert.equal(sanitizeOriginalFilename("../../etc/passwd.png"), "passwd.png");
});
