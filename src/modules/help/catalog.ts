import type { SessionUser } from "@/lib/auth/session";
import { deskNavForSession, shopNavForSession } from "@/lib/permissions";
import { hasPermission } from "@/lib/rbac/authz";

type Feature = {
  title: string;
  purpose: string;
  steps: string[];
  href?: string;
  permissions?: string[];
};

type Guide = {
  purpose: string;
  features: Feature[];
};

function feature(title: string, purpose: string, steps: string[], permissions?: string[], href?: string): Feature {
  return { title, purpose, steps, permissions, href };
}

const guides: Record<string, Guide> = {
  "/dashboard": {
    purpose: "See the work and records available in your workspace.",
    features: [feature("Review the dashboard", "Find items that need attention and open the related module.", [
      "Review the summary cards and lists on Dashboard.",
      "Open the relevant record or use the sidebar to see the full list.",
    ])],
  },
  "/leads": {
    purpose: "Manage SS Metals enquiries from customer requirements through quotations and sales orders.",
    features: [
      feature("Find and track leads", "Use the list and Kanban to find enquiries by stage, owner or priority.", [
        "Choose a view or apply filters in Leads. Switch to Kanban to see records grouped by stage.",
        "Open a lead to see its products, quotations, activities and timeline.",
        "Use the star to bookmark a lead or Saved views to keep your current filters and layout.",
      ]),
      feature("Create or resume a lead", "Record customer requirements, material specifications and commercial details.", [
        "Open Create lead and use the Customer, Products and Follow-up tabs.",
        "Select an existing customer to access Past orders. Add the required products, dimensions, quantity and unit.",
        "Review the weight and amount fields. For Laser Cut Farma, use the dimension unit selector and laser cutting costing panel.",
        "Select Create lead to submit. Use My drafts to resume an incomplete entry.",
      ], ["lead.manage"], "/leads/new"),
      feature("My Follow-ups", "See scheduled calls, upcoming meetings, overdue tasks and lead follow-ups.", [
        "Open My Follow-ups from Leads or use Activity Reminders in the bottom bar.",
        "Select an activity to open the associated lead or task.",
        "Dismiss the reminder when you need more space. You can reopen it from the bottom bar.",
      ], undefined, "/leads/work-queue"),
      feature("Team Queue", "Review team activities and unassigned leads within your access.", [
        "Open My Follow-ups and select Team Queue.",
        "Choose the activity type or Unassigned leads, then open the record that needs action.",
      ], ["lead.manage"], "/leads/work-queue?view=team"),
      feature("Assign a lead task and log activity", "Give an employee a task or record the next customer interaction.", [
        "On an open lead, go to Open activities. Choose Add note, Create task, Schedule call or Schedule meeting.",
        "For a task, set the due date and select Assign to. Admins can select active employees in the plant. Managers can select direct reports.",
        "The assignee receives an in-app notification with a task link. Open the task to mark it complete.",
        "Use Reschedule to change an activity date or Log outcome to record the result of a scheduled call.",
      ], ["lead.manage", "dashboard.view"]),
      feature("Send or update a meeting invite", "Invite the customer to a site meeting or an online meeting.", [
        "Select Schedule meeting, then enter the subject, start and end time in IST and, for an in-person meeting, the location.",
        "Select Send calendar invite and confirm the invite email. Choose Online meeting for a Google Meet invite.",
        "Check invite status in Open activities. In-person invites require email configuration. Online invites require Google Calendar configuration.",
        "Use Reschedule or Cancel meeting to queue an update for the invite recipient.",
      ], ["lead.manage", "dashboard.view"]),
      feature("Transfer lead access", "Let another employee work on a selected lead while the creator retains access.", [
        "On a published lead you can transfer, choose Transfer lead.",
        "Select one or more eligible employees and save. Each selected employee receives an in-app notification.",
        "Open Transfer lead again to review the list or remove access.",
      ], ["lead.manage"]),
      feature("Update selected leads", "Assign an employee or change priority for multiple leads together.", [
        "Select eligible leads in the table and choose Assign leads or Change priority.",
        "Choose the employee or priority and apply the change. For assignment, keep the selection within a single plant.",
      ], ["lead.manage"]),
      feature("Prepare a quotation", "Turn requested product lines into a customer offer.", [
        "Open Quotations on the lead and create a draft. Review quantities, rates, GST, and terms.",
        "Request pricing approval when required. Once the quote can be sent, use its available delivery or download actions.",
      ], ["lead.manage"]),
      feature("Review quotation pricing", "Check an offer before it is sent to a customer.", [
        "Open the lead from the pricing approval notification.",
        "Review the quotation lines and rates in Quotations. Use the pricing approval action when the offer is ready.",
      ], ["quotation.approve"]),
      feature("Verify an enquiry", "Confirm the customer's requirement before progressing the lead.", [
        "Open the lead and choose the verification action when its stage allows it.",
        "Review the checklist and save your verification notes.",
      ], ["lead.verify"]),
      feature("Create a sales order from a lead", "Pass an eligible enquiry to the sales order workflow.", [
        "Open the lead and review the customer, items, pricing and delivery information.",
        "Use the available conversion action, confirm the order details, and open the linked Sales Order.",
      ], ["lead.convert"]),
      feature("Review lead reports", "Track conversion by source, follow-up performance and reasons leads were lost.", [
        "Open Reports from Leads and select the date range or employee filter available to you.",
        "Use the funnel and source breakdown to review how enquiries progressed.",
      ], undefined, "/leads/reports"),
    ],
  },
  "/sales": {
    purpose: "Track customer orders, their delivery dates, production and dispatch.",
    features: [
      feature("Review an order", "See what was ordered and how much has been produced or dispatched.", [
        "Find the customer or order number and open the record.",
        "Review required and promised delivery, product lines, quantities and linked production or dispatch information.",
      ]),
      feature("Submit for approval", "Send a draft order for approval before it proceeds to fulfilment.", [
        "Open the draft order and review customer, items and dates.",
        "Choose Submit for approval when it is available for the order.",
      ], ["sales.submit"]),
      feature("Approve and plan fulfilment", "Reserve trading stock or plan production for manufactured products.", [
        "Open the pending order and review quantities and availability.",
        "Choose the applicable approval action to reserve stock or plan with a bill of materials.",
      ], ["sales.approve"]),
    ],
  },
  "/purchase-orders": {
    purpose: "Order materials from suppliers and follow receipts against each purchase.",
    features: [
      feature("Create a purchase order", "Record the supplier, materials, quantities and agreed rates.", [
        "Choose Create purchase order and fill in the supplier and item lines.",
        "Save the order, then open its details to see the available next actions.",
      ]),
      feature("Track receipt progress", "Compare ordered, received and pending material quantities.", [
        "Find and open the purchase order.",
        "Review the item balances and linked goods receipts before arranging the next delivery.",
      ]),
    ],
  },
  "/suppliers": {
    purpose: "Maintain the supplier information used when purchasing materials.",
    features: [feature("Maintain a supplier record", "Keep vendor contact and business details available to purchasing.", [
      "Search Suppliers before creating a new record to avoid duplicates.",
      "Choose Create supplier and save the vendor details. Select that supplier when creating a purchase order.",
    ], undefined, "/suppliers/new")],
  },
  "/requisitions": {
    purpose: "Review net material shortages calculated from sales order requirements.",
    features: [feature("Review purchase requirements", "See which materials still need to be purchased after available supply is considered.", [
      "Open Requisitions and identify the relevant material.",
      "Review the net requirement and its source before moving to purchasing.",
    ])],
  },
  "/products": {
    purpose: "Maintain the product catalog, specifications and rates used in leads, inventory and orders.",
    features: [
      feature("Find a product and variant", "Confirm the SKU, grade, finish, dimensions, units and price of a product.", [
        "Search Product Catalog by product name or SKU. Open the product and review its variants and specifications.",
        "Use the edit action on the applicable product or variant to maintain its catalog data.",
      ]),
      feature("Create a catalog product", "Add a product for future enquiries or transactions.", [
        "Open the product creation form and choose the correct category and unit.",
        "Enter the product details, apply the relevant tax and pricing settings, and save.",
      ], undefined, "/products/new"),
    ],
  },
  "/inventory/price-books": {
    purpose: "Set customer and volume pricing while keeping catalog rates intact.",
    features: [feature("Create a price book", "Apply negotiated prices to quotations.", ["Choose Create price book and set the customer and validity dates.", "Add product rates and quantity limits, then save and review the prices on a quotation."])],
  },
  "/inventory/quotes": {
    purpose: "Track quotations across leads.",
    features: [feature("Review a quote", "Check revisions and approvals before sharing a document.", ["Find the quotation by lead or customer.", "Review the current revision and open the lead to manage the quotation."])],
  },
  "/inventory/invoices": {
    purpose: "Bill dispatched sales orders and track payments.",
    features: [feature("Create an invoice", "Bill quantities already dispatched.", ["Choose Create invoice and select the sales order.", "Check quantities, totals and due date before sending the invoice."])],
  },
  "/inventory/recurring-invoices": {
    purpose: "Manage repeating invoices from a saved invoice snapshot.",
    features: [feature("Schedule an invoice", "Reuse the terms of a sent invoice.", ["Open a sent invoice and choose Make recurring.", "Save the schedule and generate the next invoice when due."])],
  },
  "/inventory": {
    purpose: "Review available, reserved, QC hold and rejected material balances for your plant.",
    features: [
      feature("Check stock before planning", "See what is available and where it is held.", [
        "Open Inventory Overview and review the stock summary.",
        "Use Stock Register or Material Batches to narrow down the material and verify its status.",
      ], undefined, "/inventory/register"),
      feature("Understand stock movements", "Investigate how a balance changed.", [
        "Open Stock Movements and filter the material or period.",
        "Review posted entries and their references before making a stock correction.",
      ], undefined, "/inventory/ledger"),
    ],
  },
  "/production/routing": {
    purpose: "Manage the sequence of production stages.",
    features: [feature("Review a route", "Check the stages used for a product.", ["Open Production Routing and select the product route.", "Review the stages in their processing order."])],
  },
  "/inventory/outward": {
    purpose: "Issue stock from inventory.",
    features: [feature("Record an issue", "Track outgoing material.", ["Select the material and stock location.", "Check the available quantity before confirming the issue."])],
  },
  "/inventory/inward": {
    purpose: "Receive incoming stock.",
    features: [feature("Record a receipt", "Track material received from suppliers.", ["Select the purchase order and enter the received material and quantities.", "Review the batch details before posting the receipt."])],
  },
  "/stock-in": {
    purpose: "Identify purchase orders awaiting material receipt and open their receiving workflow.",
    features: [feature("Record a goods receipt", "Match a supplier delivery to the ordered material quantities.", [
      "Find the relevant purchase order in Stock In and check the pending quantities.",
      "If you have access to create receipts, open the receiving action and enter the delivered quantities and batch details.",
      "Review the receipt and any quality status before treating material as available.",
    ])],
  },
  "/stock-issue": {
    purpose: "Review material issues and shortage requests associated with jobs.",
    features: [feature("Find an issue or a related job", "Trace material supplied to production and open the linked record.", [
      "Locate the issue in Stock Issue using its material or job reference.",
      "Open the linked job or material request where available to review the requirement and issued quantity.",
    ])],
  },
  "/inventory/register": {
    purpose: "Look up current balances by material and unit.",
    features: [feature("Read a stock balance", "Check the quantity available for use and the quantity set aside.", [
      "Search for the material in Stock Register and open its details.",
      "Compare its available and reserved quantities before committing stock.",
    ])],
  },
  "/inventory/factories": {
    purpose: "See where material is physically held across accessible factories.",
    features: [feature("Compare factory balances", "Locate stock before planning an issue or transfer.", [
      "Open Stock by Factory and find the material.",
      "Review which location has the required stock and verify the usable balance.",
    ])],
  },
  "/inventory/batches": {
    purpose: "Track individual material lots and their available quantities.",
    features: [feature("Trace a lot", "Link received or produced stock to its batch and movement history.", [
      "Search for the material or batch number.",
      "Open the batch to check its location, status and associated records before using it.",
    ])],
  },
  "/inventory/ledger": {
    purpose: "Review posted movements that explain changes in inventory.",
    features: [feature("Trace a movement", "Find the source of a receipt, issue, transfer or correction.", [
      "Filter Stock Movements by the period or material.",
      "Open an entry to see its reference, quantities and affected locations.",
    ])],
  },
  "/inventory/qc": {
    purpose: "Review inspection status for materials in inventory.",
    features: [feature("Check a material's inspection state", "See whether stock is cleared, on hold or rejected.", [
      "Find the material or batch in QC & Inspection.",
      "Use the inspection result when deciding if a batch can be issued or reserved.",
    ])],
  },
  "/inventory/reservations": {
    purpose: "See stock committed to specific demand records.",
    features: [feature("Trace reserved stock", "Find why some physical stock cannot be promised to another order.", [
      "Find the material or reservation reference.",
      "Review the linked demand and remaining reserved quantity.",
    ])],
  },
  "/inventory/transfer": {
    purpose: "Move material between locations or factories while keeping the stock record traceable.",
    features: [feature("Post a transfer", "Move an available batch to its intended destination.", [
      "Choose source, destination, material or batch, and quantity on Stock Transfers.",
      "Review the units and availability before posting. Check the movement in Stock Movements after saving.",
    ])],
  },
  "/inventory/adjust": {
    purpose: "Correct recorded quantities when a verified count differs from the register.",
    features: [feature("Record a stock correction", "Document the quantity difference and its reason.", [
      "Check the batch, location and previous movements first.",
      "Enter the adjustment and its reason, then verify the resulting balance and ledger entry.",
    ])],
  },
  "/inventory/alerts": {
    purpose: "Identify materials that are low, short or in need of review.",
    features: [feature("Investigate a shortage", "Decide whether there is enough usable material to meet demand.", [
      "Open the relevant shortage alert and check the material balance.",
      "Review reservations and existing demand before requesting additional material.",
    ])],
  },
  "/inventory/reports": {
    purpose: "Review inventory summaries within the Inventory workspace.",
    features: [feature("Review inventory trends", "Track balances and material movements over time.", [
      "Open Inventory Reports and use the available filters.",
      "Open the related stock or movement records if a value needs investigation.",
    ])],
  },
  "/jobs": {
    purpose: "Assign production work to operators and follow each job step.",
    features: [
      feature("Assign a job step", "Give an operator a specific step of work with the correct equipment.", [
        "Open the required job from Job board.",
        "Review the operation and material, then select the operator and any machine or die required.",
        "Check the job status and submitted steps as work progresses.",
      ]),
      feature("Find waiting or active work", "Identify unassigned steps and work already in progress.", [
        "Use the waiting and active sections on the job board.",
        "Open a job to see which steps are ready, started or awaiting review.",
      ]),
    ],
  },
  "/job-approvals": {
    purpose: "Review shop-floor submissions and decide whether completed steps can advance.",
    features: [feature("Review a submitted step", "Check reported quantities and remarks before deciding.", [
      "Open the relevant submission from Step approvals.",
      "Review the completed work and use the available approval decision.",
    ])],
  },
  "/production": {
    purpose: "Plan and monitor the manufacture of finished goods.",
    features: [feature("Plan a production order", "Organize material requirements and work steps for a product.", [
      "Create a production order or open the one linked to a sales order.",
      "Review the product, bill of materials, material requirements and job status.",
      "Check the completed outputs and related jobs as the order progresses.",
    ])],
  },
  "/dispatch": {
    purpose: "Record outgoing finished goods and track shipments against sales orders.",
    features: [feature("Review and record a dispatch", "Check which order lines and quantities are ready to ship.", [
      "Find the relevant order or shipment in Dispatch.",
      "Confirm the delivery information and quantities, then use the available shipment action.",
      "Review dispatch progress against the sales order.",
    ])],
  },
  "/quality": {
    purpose: "Review material or production inspections and record quality decisions.",
    features: [feature("Decide an inspection", "Clear usable stock or keep problem material from progressing.", [
      "Open the inspection and verify the batch, quantities and findings.",
      "Record the appropriate decision and remarks. Check the updated quality status.",
    ])],
  },
  "/maintenance": {
    purpose: "Track equipment breakdowns that affect production availability.",
    features: [feature("Open or release a breakdown ticket", "Keep a down machine out of normal work until it is ready.", [
      "Use Open ticket, select the affected machine and describe the issue.",
      "When the machine is ready, use Release machine on the open ticket.",
    ])],
  },
  "/reports": {
    purpose: "Open operational summaries for sales, purchases, inventory and audit.",
    features: [feature("Choose and filter a report", "Review activity or investigate a business total.", [
      "Open Reports and choose the relevant report.",
      "Apply available filters and open a referenced record when you need more detail.",
    ])],
  },
  "/reports/purchase-orders": {
    purpose: "Analyze supplier orders and receipt progress.",
    features: [feature("Review pending purchases", "Find orders with material still to come in.", [
      "Open Purchase Order Reports and set the available supplier, period or status filters.",
      "Compare ordered, received and pending quantities before following up.",
    ])],
  },
  "/reports/sales-orders": {
    purpose: "Review sales order performance and fulfilment status.",
    features: [feature("Review order progress", "Identify orders that are open, completed or awaiting fulfilment.", [
      "Open Sales Order Reports and choose the relevant filters.",
      "Review order status and open the underlying order for dates or delivery details.",
    ])],
  },
  "/reports/inventory": {
    purpose: "Review stock and movement data for inventory reporting.",
    features: [feature("Drill into stock data", "Use summaries to find stock differences and review movements.", [
      "Choose the applicable filters on Inventory Reports.",
      "Cross-check a reported movement against the stock ledger when needed.",
    ])],
  },
  "/reports/audit-trail": {
    purpose: "Trace logged changes to records and the users who performed them.",
    features: [feature("Find an audit entry", "Check what action happened, when, and against which record.", [
      "Filter Audit Trail by the relevant period or action.",
      "Review the record, actor and change details shown for matching entries.",
    ])],
  },
  "/notifications": {
    purpose: "Review updates addressed to your account, including assignments and transfers.",
    features: [feature("Open an update", "Go directly to a record that needs your attention.", [
      "Open Notifications or the bell in the top bar.",
      "Select the message to open its linked record when one is available.",
    ])],
  },
  "/tasks": {
    purpose: "Review assigned work and its due dates, owners and status.",
    features: [
      feature("Create a task", "Give an action a subject, owner and due date.", [
        "Choose Create task and select an owner.",
        "Enter the subject, due date and priority as needed, then save.",
      ], undefined, "/tasks/new"),
      feature("Complete a lead task", "Close work assigned to you and update the lead timeline.", [
        "Open the task from your assignment notification or select your linked task in Tasks.",
        "Review the subject and due date, then select Mark complete when the work is done.",
      ]),
    ],
  },
  "/meetings": {
    purpose: "Review scheduled meetings, their time, location and host.",
    features: [
      feature("Create a meeting record", "Keep a scheduled meeting visible in the workspace.", [
        "Choose Create meeting and enter the title, host, start and end time.",
        "Choose the venue and enter the location or related reference as needed.",
        "For a customer calendar invite, use Schedule meeting from their lead.",
      ], undefined, "/meetings/new"),
    ],
  },
  "/calls": {
    purpose: "See calls that are scheduled or recorded, along with their timing and owner.",
    features: [feature("Create a call record", "Plan an outbound call or capture an inbound contact.", [
      "Choose Create call and enter the subject, owner, time and call type.",
      "Set the status and add relevant details. For lead calls, use the lead's Open activities to reschedule or log the outcome.",
    ], undefined, "/calls/new")],
  },
  "/users": {
    purpose: "Manage login accounts and the access each account needs.",
    features: [feature("Manage an account", "Add a user or review the roles and plant access on an existing login.", [
      "Search Directory or choose the action to create a user.",
      "Review the login details, available roles and plant access before saving.",
    ])],
  },
  "/employees": {
    purpose: "Manage staff records, reporting lines and employee-linked logins.",
    features: [feature("Maintain employee details", "Keep ownership, work assignment and reporting relationships current.", [
      "Open an employee record or create a new one.",
      "Review the designation, reporting senior and login settings, then save.",
    ])],
  },
  "/roles": {
    purpose: "Manage role definitions and the permissions assigned to each role.",
    features: [feature("Review role permissions", "Give users access to the actions needed for their work.", [
      "Open the relevant role and review its permissions by module.",
      "Save permitted changes and verify the resulting access through the user's assigned roles.",
    ])],
  },
  "/designations": {
    purpose: "Maintain the list of designations used by employee records.",
    features: [feature("Maintain a designation", "Keep job titles consistent when editing employee records.", [
      "Review the designation list for the required title.",
      "If you can manage designations, create or edit the record before assigning it to employees.",
    ])],
  },
  "/categories": {
    purpose: "Organize products into a catalog hierarchy for browsing and selection.",
    features: [feature("Maintain a category", "Keep similar materials and products grouped correctly.", [
      "Open Categories and review the current hierarchy.",
      "Create or edit the category and select its parent where applicable, then save.",
    ])],
  },
  "/settings": {
    purpose: "Review the configured defaults and master data for the plant.",
    features: [feature("Review plant configuration", "Confirm the operational setup used elsewhere in SS-Flow.", [
      "Open Plant setup and review the displayed master data.",
      "Use the corresponding master module for any record that requires maintenance.",
    ])],
  },
  "/material-requests": {
    purpose: "Review material shortages raised by shop-floor employees.",
    features: [feature("Review a shop-floor request", "Confirm how much material a job needs and make a decision.", [
      "Find the request and check its linked job, requested quantity and status.",
      "Use Approve material request when the request is ready and you have reviewed the details.",
    ])],
  },
  "/machines": {
    purpose: "Maintain machines and their availability for production jobs.",
    features: [feature("Maintain the machine register", "Keep equipment available for accurate job assignments and breakdown tracking.", [
      "Find the machine by name or code, or create a machine record.",
      "Check its details and status before assigning it to a job.",
    ])],
  },
  "/dies": {
    purpose: "Maintain dies used to perform production operations.",
    features: [feature("Review the die register", "Identify the correct die when preparing a job step.", [
      "Open Dies and locate the die by its code or name.",
      "Check the die details and status before selecting it for production work.",
    ])],
  },
  "/shop": {
    purpose: "See the work and alerts available in the shop-floor workspace.",
    features: [feature("Review your shift work", "Find current work and follow its progress.", [
      "Open the shop dashboard and review the displayed job and activity summaries.",
      "Use Jobs to open assigned work or Material to check a shortage request if those modules are available.",
    ])],
  },
  "/shop/jobs": {
    purpose: "Run job steps assigned to you and submit the results.",
    features: [feature("Execute a job step", "Report the work done on an assigned operation.", [
      "Open the assigned job and review the instructions and material.",
      "Start the available step, then submit the actual output and any required remarks when finished.",
    ])],
  },
  "/shop/requests": {
    purpose: "Raise a request when an assigned job needs material and track its status.",
    features: [feature("Request material", "Let the materials team know what a job is missing.", [
      "Open Material and select the relevant job and material.",
      "Enter the required quantity and reason, then submit the request and check its status here.",
    ])],
  },
  "/shop/history": {
    purpose: "Review your previous shop-floor activity and job submissions.",
    features: [feature("Find prior work", "Check what you previously started or submitted.", [
      "Open Activity in the shop workspace.",
      "Find the job or entry and review its time and status.",
    ])],
  },
  "/shop/alerts": {
    purpose: "Read workspace notifications addressed to your account.",
    features: [feature("Review an alert", "Find actions and updates related to your work.", [
      "Open Notifications from the shop workspace.",
      "Select a linked alert to open its relevant task or record.",
    ])],
  },
  "/shop/qc": {
    purpose: "Review shop-floor items waiting for inspection.",
    features: [feature("Work through the inspection queue", "Record the outcome of a pending quality check.", [
      "Open an entry from Inspection queue.",
      "Review the material or output and submit the applicable inspection result.",
    ])],
  },
};

const extraModules = [
  { href: "/roles", label: "Roles", group: "Access", permissions: ["role.manage"] },
  { href: "/designations", label: "Designations", group: "Access", permissions: ["designation.manage", "employee.manage"] },
  { href: "/categories", label: "Categories", group: "Masters", permissions: ["plant.manage"] },
  { href: "/settings", label: "Plant setup", group: "Masters", permissions: ["plant.manage"] },
  { href: "/material-requests", label: "Material request review", group: "Inventory", permissions: ["material.request.review"] },
  { href: "/machines", label: "Machines", group: "Maintenance", permissions: ["machine.manage"] },
  { href: "/dies", label: "Dies", group: "Maintenance", permissions: ["machine.manage"] },
  { href: "/stock-in", label: "Stock In", group: "Inventory", permissions: ["inventory.receive", "purchase.manage"] },
  { href: "/stock-issue", label: "Stock Issue", group: "Inventory", permissions: ["inventory.issue", "job.assign"] },
];

const activityModules = [
  { href: "/tasks", label: "Tasks", group: "Activities" },
  { href: "/meetings", label: "Meetings", group: "Activities" },
  { href: "/calls", label: "Calls", group: "Activities" },
];

export type HelpGuide = {
  href: string;
  label: string;
  group: string;
  purpose: string;
  features: Omit<Feature, "permissions">[];
};

export function helpGuidesForSession(session: SessionUser, workspace: "desk" | "shop"): HelpGuide[] {
  // Use the same role and permission visibility as the active workspace.
  const modules = workspace === "shop"
    ? shopNavForSession(session.permissions, session.roles)
    : deskNavForSession(session.permissions, session.roles, session.employeeId)
        .filter(item => item.group !== "Shop floor");
  const shopOnly = workspace === "shop" && !session.permissions.has("dashboard.view") && session.permissions.has("job.execute");
  const externalOnly = session.roles.size > 0 &&
    [...session.roles].every(role => role === "customer" || role === "supplier");
  const candidates = [
    ...modules,
    ...(shopOnly || externalOnly ? [] : extraModules.filter(item => item.permissions.some(code => hasPermission(session, code)))),
    ...(!shopOnly && !externalOnly && hasPermission(session, "dashboard.view") ? activityModules : []),
  ];
  const seen = new Set<string>();

  return candidates.flatMap(item => {
    if (seen.has(item.href)) return [];
    seen.add(item.href);
    if (shopOnly && item.group !== "Shop floor") return [];
    if (["/shop/jobs", "/shop/history"].includes(item.href) && !session.employeeId) return [];
    const guide = guides[item.href];
    if (!guide) return [];

    const features = guide.features
      .filter(feature => {
        if (feature.href === "/leads/reports" && session.transfersOnly) return false;
        if (feature.href === "/leads/work-queue?view=team" && session.transfersOnly) return false;
        return !feature.permissions || feature.permissions.every(code => hasPermission(session, code));
      })
      .map(({ title, purpose, steps, href }) => ({ title, purpose, steps, href }));

    return [{ href: item.href, label: item.label, group: item.group, purpose: guide.purpose, features }];
  });
}
