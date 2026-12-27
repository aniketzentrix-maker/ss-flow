import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveLeadReportScope } from "./report-scope";
import type { SessionUser } from "@/lib/auth/session";

function session(partial: Partial<SessionUser>): SessionUser {
  return {
    userId: "u1",
    email: "a@b.com",
    name: "Test",
    employeeId: "emp1",
    plantIds: ["p1"],
    permissions: new Set(),
    roles: new Set(),
    ...partial,
  };
}

describe("lead report scope", () => {
  it("admins see all unless assignee filter passed", () => {
    const s = session({ roles: new Set(["admin"]), permissions: new Set(["lead.view"]) });
    assert.deepEqual(resolveLeadReportScope(s), { scopedToSelf: false });
    assert.deepEqual(resolveLeadReportScope(s, "other-emp"), {
      assigneeId: "other-emp",
      scopedToSelf: false,
    });
  });

  it("non-admin reports use lead access regardless of assignee filter", () => {
    const s = session({ permissions: new Set(["lead.view"]), employeeId: "emp1" });
    assert.deepEqual(resolveLeadReportScope(s, "other"), {
      scopedToSelf: true,
    });
  });
});
