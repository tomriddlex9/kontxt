-- Additive source metadata foundation. Published v1 artifacts remain untouched.
CREATE TABLE studio_organization (
  id varchar(80) PRIMARY KEY, name varchar(160) NOT NULL
);
CREATE TABLE studio_business_unit (
  id varchar(80) PRIMARY KEY,
  organization_id varchar(80) NOT NULL REFERENCES studio_organization(id),
  name varchar(160) NOT NULL, UNIQUE(id, organization_id)
);
CREATE TABLE studio_source_membership (
  user_id varchar(80) NOT NULL REFERENCES studio_user(id),
  organization_id varchar(80) NOT NULL,
  business_unit_id varchar(80) NOT NULL,
  domain varchar(80) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(user_id, organization_id, business_unit_id, domain),
  FOREIGN KEY(business_unit_id, organization_id) REFERENCES studio_business_unit(id, organization_id)
);
CREATE TABLE studio_source_connection (
  id varchar(80) PRIMARY KEY,
  organization_id varchar(80) NOT NULL,
  business_unit_id varchar(80) NOT NULL,
  domain varchar(80) NOT NULL,
  name varchar(160) NOT NULL,
  kind varchar(40) NOT NULL CHECK(kind IN ('upload','postgres','mysql','sqlserver','databricks','snowflake',
    'bigquery','s3','azure_blob','adls_gen2','gcs','rest','odata')),
  owner_id varchar(80) NOT NULL REFERENCES studio_user(id),
  configuration json NOT NULL,
  status varchar(40) NOT NULL DEFAULT 'unconfigured' CHECK(status IN ('unconfigured','disabled')),
  created_by varchar(80) NOT NULL REFERENCES studio_user(id),
  created_at varchar(40) NOT NULL,
  updated_at varchar(40) NOT NULL,
  FOREIGN KEY(business_unit_id, organization_id) REFERENCES studio_business_unit(id, organization_id)
);
CREATE INDEX ix_studio_source_connection_scope ON studio_source_connection(organization_id,business_unit_id,domain,id);

-- One-time explicit migration of existing domain grants to the default BU.
-- Future users require explicit provisioning; reseeding cannot restore revocations.
INSERT INTO studio_organization VALUES ('org_local','Local organization');
INSERT INTO studio_business_unit VALUES ('bu_default','org_local','Default business unit');
INSERT INTO studio_source_membership(user_id,organization_id,business_unit_id,domain,active)
  SELECT DISTINCT u.id,'org_local','bu_default',d.value,u.active
  FROM studio_user u CROSS JOIN LATERAL jsonb_array_elements_text(u.domains::jsonb) d(value);

-- Definer reads avoid recursive membership RLS. Bind the trusted schema below;
-- callers cannot select another identity or use the legacy app.is_admin bypass.
CREATE FUNCTION studio_source_scope_allowed(org text, bu text, requested_domain text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM studio_source_membership m JOIN studio_user u ON u.id=m.user_id
    WHERE m.organization_id=org AND m.business_unit_id=bu
      AND m.user_id=current_setting('app.user_id',true) AND m.active AND u.active
      AND (requested_domain IS NULL OR m.domain=requested_domain)
      AND u.domains::jsonb ? m.domain
      AND u.roles::jsonb ?| ARRAY['admin','domain_admin','context_owner','policy_owner','data_owner','reviewer']
  )
$$;
CREATE FUNCTION studio_source_manage_allowed(org text, bu text, requested_domain text, source_owner text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT studio_source_scope_allowed(org,bu,requested_domain) AND EXISTS (
    SELECT 1 FROM studio_user u WHERE u.id=current_setting('app.user_id',true) AND u.active
      AND (u.roles::jsonb ?| ARRAY['admin','domain_admin']
        OR (u.roles::jsonb ? 'data_owner' AND u.id=source_owner))
  )
$$;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION studio_source_scope_allowed(text,text,text) SET search_path TO pg_catalog,%I',current_schema());
  EXECUTE format('ALTER FUNCTION studio_source_manage_allowed(text,text,text,text) SET search_path TO pg_catalog,%I',current_schema());
END $$;
REVOKE ALL ON FUNCTION studio_source_scope_allowed(text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION studio_source_manage_allowed(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION studio_source_scope_allowed(text,text,text) TO studio_app;
GRANT EXECUTE ON FUNCTION studio_source_manage_allowed(text,text,text,text) TO studio_app;

ALTER TABLE studio_organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_business_unit ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_source_membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_source_connection ENABLE ROW LEVEL SECURITY;
CREATE POLICY source_organization_read ON studio_organization FOR SELECT USING (
  EXISTS(SELECT 1 FROM studio_business_unit b WHERE b.organization_id=studio_organization.id
    AND studio_source_scope_allowed(b.organization_id,b.id,NULL))
);
CREATE POLICY source_business_unit_read ON studio_business_unit FOR SELECT USING (
  studio_source_scope_allowed(organization_id,id,NULL)
);
CREATE POLICY source_membership_read ON studio_source_membership FOR SELECT USING (
  studio_source_scope_allowed(organization_id,business_unit_id,domain)
);
CREATE POLICY source_read ON studio_source_connection FOR SELECT USING (
  studio_source_scope_allowed(organization_id,business_unit_id,domain)
);
CREATE POLICY source_insert ON studio_source_connection FOR INSERT WITH CHECK (
  studio_source_manage_allowed(organization_id,business_unit_id,domain,owner_id)
  AND created_by=current_setting('app.user_id',true)
);
CREATE POLICY source_update ON studio_source_connection FOR UPDATE USING (
  studio_source_manage_allowed(organization_id,business_unit_id,domain,owner_id)
) WITH CHECK (studio_source_manage_allowed(organization_id,business_unit_id,domain,owner_id));
GRANT SELECT ON studio_organization,studio_business_unit,studio_source_membership TO studio_app;
GRANT SELECT,INSERT,UPDATE ON studio_source_connection TO studio_app;

-- The only update command in this milestone is idempotent disable.
CREATE FUNCTION studio_source_metadata_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-'status'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'updated_at')
    OR (OLD.status='disabled' AND NEW.status <> 'disabled') THEN
    RAISE EXCEPTION 'Source metadata requires a versioned command';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER source_metadata_immutable BEFORE UPDATE ON studio_source_connection
  FOR EACH ROW EXECUTE FUNCTION studio_source_metadata_immutable();
