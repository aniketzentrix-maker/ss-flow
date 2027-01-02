-- Preserve each existing account's effective role permissions before the
-- application switches to per-user permission assignments.
INSERT INTO ss_flow.user_permissions (user_id, permission_id)
SELECT DISTINCT ur.user_id, rp.permission_id
FROM ss_flow.user_roles ur
JOIN ss_flow.role_permissions rp ON rp.role_id = ur.role_id
WHERE NOT EXISTS (
  SELECT 1
  FROM ss_flow.user_permissions existing
  WHERE existing.user_id = ur.user_id
)
ON CONFLICT (user_id, permission_id) DO NOTHING;
