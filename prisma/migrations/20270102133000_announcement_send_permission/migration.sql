BEGIN;

INSERT INTO "permissions" ("id", "code", "name", "module", "description")
VALUES ('019b7655-b9c0-7b44-86a4-0eab9439fc40', 'announcement.send', 'Send announcements', 'General',
        'Create and send announcements to employees in the active plant.')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" IN ('admin', 'manager') AND p."code" = 'announcement.send'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- Explicit user permissions replace role permissions in SS-Flow. Preserve
-- announcement access for managers whose accounts already use an override.
INSERT INTO "user_permissions" ("user_id", "permission_id")
SELECT ur."user_id", p."id"
FROM "user_roles" ur
JOIN "roles" r ON r."id" = ur."role_id"
CROSS JOIN "permissions" p
WHERE r."code" = 'manager' AND p."code" = 'announcement.send'
  AND EXISTS (SELECT 1 FROM "user_permissions" up WHERE up."user_id" = ur."user_id")
ON CONFLICT ("user_id", "permission_id") DO NOTHING;

COMMIT;
