-- Machine callers are principals, never fabricated human login accounts.
CREATE TABLE studio_principal (
    id varchar(80) PRIMARY KEY,
    kind varchar(16) NOT NULL CHECK (kind IN ('user', 'app', 'agent')),
    name varchar(160) NOT NULL,
    active boolean NOT NULL,
    created_at varchar(40) NOT NULL
);
INSERT INTO studio_principal (id, kind, name, active, created_at)
SELECT id, 'user', name, active, created_at FROM studio_user;

CREATE TABLE studio_api_client (
    id varchar(80) PRIMARY KEY REFERENCES studio_principal(id),
    secret_hash text NOT NULL,
    domains json NOT NULL,
    context_ids json NOT NULL,
    employee_ids json NOT NULL,
    rate_limit_per_s integer NOT NULL CHECK (rate_limit_per_s BETWEEN 1 AND 100),
    grant_version integer NOT NULL CHECK (grant_version > 0),
    sync_status varchar(20) NOT NULL CHECK (sync_status IN ('pending', 'synced')),
    created_by varchar(80) NOT NULL REFERENCES studio_user(id),
    last_used_at varchar(40)
);
ALTER TABLE studio_run DROP CONSTRAINT studio_run_caller_id_fkey;
ALTER TABLE studio_run ADD CONSTRAINT studio_run_caller_id_fkey
    FOREIGN KEY (caller_id) REFERENCES studio_principal(id);

CREATE FUNCTION sync_user_principal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM studio_principal WHERE id = NEW.id AND kind <> 'user') THEN
        RAISE EXCEPTION 'A human identity cannot replace a machine principal';
    END IF;
    INSERT INTO studio_principal (id, kind, name, active, created_at)
    VALUES (NEW.id, 'user', NEW.name, NEW.active, NEW.created_at)
    ON CONFLICT (id) DO UPDATE SET name = NEW.name, active = NEW.active;
    RETURN NEW;
END;
$$;
CREATE TRIGGER user_principal_sync AFTER INSERT OR UPDATE OF name, active ON studio_user
FOR EACH ROW EXECUTE FUNCTION sync_user_principal();
GRANT SELECT, INSERT, UPDATE, DELETE ON studio_principal, studio_api_client TO studio_app;
