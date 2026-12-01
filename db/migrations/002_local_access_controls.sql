-- Local development roles. Cloud identity and external secrets are intentionally deferred.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'studio_app') THEN
    CREATE ROLE studio_app LOGIN PASSWORD 'studio-app-local-only' NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;
GRANT CONNECT ON DATABASE context_studio TO studio_app;
GRANT USAGE ON SCHEMA public TO studio_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO studio_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO studio_app;
REVOKE UPDATE, DELETE, TRUNCATE ON studio_audit_event FROM studio_app;

CREATE FUNCTION studio_domain_allowed(value text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
      OR value = ANY(string_to_array(COALESCE(current_setting('app.domains', true), ''), ','))
$$;
ALTER TABLE studio_context ENABLE ROW LEVEL SECURITY;
CREATE POLICY context_domain ON studio_context
  USING (studio_domain_allowed(domain)) WITH CHECK (studio_domain_allowed(domain));
ALTER TABLE studio_document ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_domain ON studio_document
  USING (studio_domain_allowed(domain)) WITH CHECK (studio_domain_allowed(domain));
ALTER TABLE studio_run ENABLE ROW LEVEL SECURITY;
CREATE POLICY run_domain ON studio_run
  USING (studio_domain_allowed(domain)) WITH CHECK (studio_domain_allowed(domain));
ALTER TABLE studio_context_version ENABLE ROW LEVEL SECURITY;
CREATE POLICY version_domain ON studio_context_version
  USING (EXISTS (SELECT 1 FROM studio_context c WHERE c.id = context_id AND studio_domain_allowed(c.domain)))
  WITH CHECK (EXISTS (SELECT 1 FROM studio_context c WHERE c.id = context_id AND studio_domain_allowed(c.domain)));
ALTER TABLE studio_agent_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY agent_domain ON studio_agent_event
  USING (EXISTS (SELECT 1 FROM studio_context c WHERE c.id = context_id AND studio_domain_allowed(c.domain)))
  WITH CHECK (EXISTS (SELECT 1 FROM studio_context c WHERE c.id = context_id AND studio_domain_allowed(c.domain)));

CREATE FUNCTION studio_published_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.state IN ('live', 'needs_attention', 'expiring', 'retired') THEN
      RAISE EXCEPTION 'Published Context versions cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.state IN ('live', 'needs_attention', 'expiring', 'retired') AND (
      NEW.manifest::jsonb IS DISTINCT FROM OLD.manifest::jsonb OR
      (NEW.document::jsonb - 'state') IS DISTINCT FROM (OLD.document::jsonb - 'state') OR
      NEW.assembly::jsonb IS DISTINCT FROM OLD.assembly::jsonb OR
      NEW.version IS DISTINCT FROM OLD.version OR NEW.context_id IS DISTINCT FROM OLD.context_id
  ) THEN
    RAISE EXCEPTION 'Published Context content is immutable; create a working copy';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER published_version_immutable BEFORE UPDATE OR DELETE ON studio_context_version
  FOR EACH ROW EXECUTE FUNCTION studio_published_immutable();

CREATE FUNCTION studio_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit records are append-only'; END $$;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON studio_audit_event
  FOR EACH ROW EXECUTE FUNCTION studio_audit_immutable();
