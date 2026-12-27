INSERT INTO "permissions" ("id", "code", "name", "module", "description")
VALUES (gen_random_uuid(), 'lead.direct_order', 'Create Direct Sales Order Without Approval', 'Leads',
        'Email a quotation and create a draft sales order from a new Success lead without manager approval.')
ON CONFLICT ("code") DO NOTHING;
