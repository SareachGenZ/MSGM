BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_user_db' OR current_user <> 'user_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

INSERT INTO "Permission" (id,code,scope,description) VALUES
  ('20000000-0000-4000-8000-000000000029','gifts.history','EVENT',
   'Read private gift revisions, correction requests and review reasons');
UPDATE "Permission" SET description = 'Read event gifts and current verification status'
WHERE code = 'gifts.read';

INSERT INTO "RolePermission" (id,"roleId","permissionId")
SELECT gen_random_uuid(), id, '20000000-0000-4000-8000-000000000029'
FROM "Role" WHERE scope = 'EVENT' AND "isSystem" AND name IN ('OWNER','EVENT_ADMIN');

ALTER TABLE "RolePermission" ADD CONSTRAINT history_system_roles_only CHECK (
  "permissionId" <> '20000000-0000-4000-8000-000000000029' OR
  "roleId" IN ('30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003')
);
COMMIT;
