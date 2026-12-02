-- Lifecycle metadata may change; the original signed policy payload may not.
CREATE FUNCTION protect_policy_anchor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.kind = 'kpAnchors' THEN
        RAISE EXCEPTION 'Original policy payload anchors are immutable';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.kind = 'kpAnchors' THEN
        RAISE EXCEPTION 'A policy anchor must be created as a new immutable record';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER policy_anchor_immutable BEFORE UPDATE OR DELETE ON studio_document
FOR EACH ROW EXECUTE FUNCTION protect_policy_anchor();
