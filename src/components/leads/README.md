# CRM view dependencies

| Screen | View and data | Write path and checks |
| --- | --- | --- |
| /leads | LeadWorkspace, ListView, LeadListFilters, listLeads and leadDashboardStats | lead.view and leadScope restrict both views. LeadRowActions retains the existing delete confirmation. There is no bulk mutation endpoint. |
| /leads?view=kanban | KanbanView and LEAD_STATUS_FLOW_ORDER on the same paginated data | The server supplies allowed targets from manualLeadStatusOptions, lead control and recipient checks. POST /api/v1/leads/{id}/status checks the latest record. Contacted takes a follow-up and Lost takes a reason. Open the record for verification, offers and conversion. |
| /leads/new | FormView and LeadCreateForm with the existing catalog, UOM, customer, employee and draft queries | POST /api/v1/leads/draft autosaves partial snapshots. POST /api/v1/leads validates and promotes the original draft. Direct orders use finalize-success with generate, send and order stages. |
| /leads/{id}/edit | FormView and LeadEditForm | Existing lead.manage or recipient scope and /header validation. Alternate phone is saved by create and autosave and shown in detail. The header edit contract has no alternate phone field. |
| /leads/{id}/add-product | FormView and LeadCreateForm in append mode | /items-add uses existing product, design upload, quantity, UOM, dimension, profile, weight, Laser Cut and Farma Cut logic. LeadRequestedItemsPanel uses /items with pricingVersion and confirmation. |
| /leads/{id} | leadDetail, FormView, LeadStageTracker, ActivityTimeline, status history, related sales order | TransferLeadForm uses /transfer with employeeIds and updatedAt. Only the creator or the permitted admin for creatorless leads can change recipients. LeadActivityForm uses /activity. The query limits activity and status history to 50 and 100 entries respectively. |
| Quotation dialog | LeadQuotationsDialog preserves notification links. LeadQuotationsPanel and LeadSentQuotationDownloads handle drafts, approvals and sent PDFs. | /api/v1/leads/{id}/quotations and /api/v1/quotations/{id} actions retain approval checks, version conflicts, GST, email and offer updates. LeadDetailActions uses /verify and /convert. |
| /leads/reports | PageToolbar, AutoFilters and SimpleTable | resolveLeadReportScope and reportLeadAnalytics retain assignee scope, dates, conversion totals and breakdowns. |

## Query semantics

The legacy assigneeId parameter filters the creator's employee record on the main list.
The assigned parameter filters the actual employee assignment. Neither grants access.
The from and to dates use inclusive Indian calendar days. Sorting, searching and
pagination run on the server. Grouping, selection and stage counts cover one page.
Discarded drafts retain their separate query and fixed page size of 20.

## Verification

Run npm test for the standard suite. The two tests in
src/modules/leads/access.integration.test.ts require LEAD_ACCESS_TEST=1 and
a disposable PostgreSQL database on 127.0.0.1 with the current schema.
They write records. Keep both DATABASE_URL and DIRECT_URL pointed at that test database.
