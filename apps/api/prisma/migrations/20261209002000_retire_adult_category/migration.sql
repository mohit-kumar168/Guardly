BEGIN;

-- Publish a new version so an already-paired device can retire its cached
-- adult category on the next successful sync. Keep old versions for history.
WITH candidates AS (
    SELECT p.id, p."childId", greatest(p."currentVersion", coalesce(v.version, 0)) + 1 AS version,
           coalesce(p.document, v.document) AS document
    FROM policies p
    LEFT JOIN LATERAL (
        SELECT pv.version, pv.document
        FROM policy_versions pv
        WHERE pv."policyId" = p.id
        ORDER BY pv.version DESC
        LIMIT 1
    ) v ON true
    WHERE jsonb_typeof(coalesce(p.document, v.document) #> '{web,blockedCategories}') = 'array'
      AND (coalesce(p.document, v.document) #> '{web,blockedCategories}') ? 'ADULT'
), updated AS (
    UPDATE policies p
    SET "currentVersion" = c.version,
        document = c.document || jsonb_build_object('version', c.version, 'issuedAt', to_jsonb(
            to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        ), 'web', (c.document -> 'web') || jsonb_build_object(
            'blockedCategories', (c.document #> '{web,blockedCategories}') - 'ADULT'
        )),
        "updatedAt" = statement_timestamp()
    FROM candidates c
    WHERE p.id = c.id
    RETURNING p.id, p."childId", p."currentVersion", p.document
), versions AS (
    INSERT INTO policy_versions (id, "policyId", version, document, "changeNote")
    SELECT gen_random_uuid(), id, "currentVersion", document, 'Retired predefined adult category'
    FROM updated
    RETURNING id
)
UPDATE devices d SET "desiredPolicyVersion" = u."currentVersion", "updatedAt" = statement_timestamp()
FROM updated u
WHERE d."childId" = u."childId" AND d.status = 'ACTIVE';

COMMIT;
