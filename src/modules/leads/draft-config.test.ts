import assert from "node:assert/strict";
import test from "node:test";
import {
  leadDraftReminderHours,
  leadDraftResumePath,
} from "@/modules/leads/draft-config";
import { canTransitionLead } from "@/modules/leads/status";
import { isOpenLeadStatus } from "@/modules/leads/follow-up";

test("draft reminder hours default to 2 and stay positive", () => {
  const prev = process.env.LEAD_DRAFT_REMINDER_HOURS;
  delete process.env.LEAD_DRAFT_REMINDER_HOURS;
  assert.equal(leadDraftReminderHours(), 2);
  process.env.LEAD_DRAFT_REMINDER_HOURS = "0.05";
  assert.equal(leadDraftReminderHours(), 0.05);
  process.env.LEAD_DRAFT_REMINDER_HOURS = "-1";
  assert.equal(leadDraftReminderHours(), 2);
  if (prev == null) delete process.env.LEAD_DRAFT_REMINDER_HOURS;
  else process.env.LEAD_DRAFT_REMINDER_HOURS = prev;
});

test("DRAFT is not an open pipeline status and only transitions to NEW", () => {
  assert.equal(isOpenLeadStatus("DRAFT"), false);
  assert.equal(canTransitionLead("DRAFT", "NEW"), true);
  assert.equal(canTransitionLead("DRAFT", "CONTACTED"), false);
  assert.equal(leadDraftResumePath("abc"), "/leads/new?draftId=abc");
});
