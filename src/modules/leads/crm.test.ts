import test from "node:test";
import assert from "node:assert/strict";
import { leadViewQuery, viewChange } from "./views";
import { workSchema } from "./work";
import { isOpenLeadStatus } from "./follow-up";

test("saved lead views keep CRM settings and remove pagination and unrelated fields", () => {
  const query = leadViewQuery("layout=board&owner=me&page=4&saved=1&due=1&hide=phone,priority,bogus&size=25&sort=oldest&tab=discarded&userId=other");
  assert.equal(query, "owner=me&saved=1&due=1&sort=oldest&layout=board&size=25&hide=phone%2Cpriority");
  assert.equal(leadViewQuery("q=SS+%26+Metal&status=FOLLOW_UP"), "q=SS+%26+Metal&status=FOLLOW_UP");
  assert.equal(leadViewQuery("page=5"), "");
});

test("views reject malformed employee IDs, layouts, and blank names", () => {
  const view = { action: "save", name: " Needs follow-up ", query: "overdue=1" };
  assert.equal(viewChange.parse(view).action, "save");
  for (const patch of [{ query: "assigneeId=abc" }, { query: "layout=bad" }, { name: "  " }]) {
    assert.equal(viewChange.safeParse({ ...view, ...patch }).success, false);
  }
});

test("scheduled activities require valid dates and chronological meeting times", () => {
  const meeting = { kind: "meeting", subject: "Check drawing", location: "Factory",
    startsAt: "2027-01-05T10:00:00+05:30", endsAt: "2027-01-05T10:30:00+05:30" };
  assert.ok(workSchema.safeParse(meeting).success);
  assert.equal(workSchema.safeParse({ ...meeting, endsAt: meeting.startsAt }).success, false);
  assert.equal(workSchema.safeParse({ ...meeting, endsAt: "2027-01-05T09:00:00+05:30" }).success, false);
  assert.equal(workSchema.safeParse({ kind: "task", subject: "Follow up", date: "2027-02-30" }).success, false);
  assert.equal(workSchema.safeParse({ kind: "call", subject: "  ", startsAt: meeting.startsAt }).success, false);
});

test("draft and closed leads are excluded from open follow-ups", () => {
  for (const status of ["DRAFT", "DISCARDED", "CONVERTED", "LOST", "REJECTED"]) {
    assert.equal(isOpenLeadStatus(status), false);
  }
  assert.ok(isOpenLeadStatus("CONTACTED"));
});
