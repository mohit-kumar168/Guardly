-- Older families stored their administrators only through User.familyId.
-- An explicit owner takes precedence over legacy access.
INSERT INTO "family_members" ("id", "familyId", "userId", "role")
SELECT gen_random_uuid(), u."familyId", u."id", 'OWNER'::"FamilyRole"
FROM "users" u
WHERE u."familyId" IS NOT NULL AND u."role" = 'PARENT' AND u."isActive"
  AND NOT EXISTS (
    SELECT 1 FROM "family_members" m WHERE m."familyId" = u."familyId" AND m."role" = 'OWNER'
  )
ON CONFLICT ("familyId", "userId") DO NOTHING;
