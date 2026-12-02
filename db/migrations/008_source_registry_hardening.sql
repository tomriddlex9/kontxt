-- 007 has already been applied locally: harden through an additive migration,
-- preserving the checksum and every existing metadata/published record.
-- Explicit pg_temp last prevents temporary relations shadowing definer tables.
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION studio_source_scope_allowed(text,text,text) SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION studio_source_manage_allowed(text,text,text,text) SET search_path TO pg_catalog,%I,pg_temp',current_schema());
END $$;

-- Owner eligibility is checked again in the INSERT statement, independently of
-- application preflight. An inactive owner must not prevent an admin disabling
-- an existing source, so this restriction belongs only to insertion.
ALTER POLICY source_insert ON studio_source_connection WITH CHECK (
  studio_source_manage_allowed(organization_id,business_unit_id,domain,owner_id)
  AND created_by=current_setting('app.user_id',true)
  AND EXISTS (SELECT 1 FROM studio_user u JOIN studio_source_membership m ON m.user_id=u.id
    WHERE u.id=studio_source_connection.owner_id AND u.active AND m.active
      AND u.roles::jsonb ? 'data_owner' AND u.domains::jsonb ? studio_source_connection.domain
      AND m.organization_id=studio_source_connection.organization_id
      AND m.business_unit_id=studio_source_connection.business_unit_id
      AND m.domain=studio_source_connection.domain)
);
