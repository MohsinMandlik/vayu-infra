-- 006_call_events_immutability.sql
-- Enforces append-only immutability on call_events at the PostgreSQL database level.
-- UPDATE is unconditionally prohibited.
-- Direct DELETE is prohibited unless executed inside an explicit maintenance transaction
-- with: SET LOCAL vayu.allow_event_cleanup = 'true';
-- Parent FK cascades (pg_trigger_depth() > 1) are permitted so GDPR/retention/test parent deletes stay consistent.

CREATE OR REPLACE FUNCTION prevent_call_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'call_events is append-only; UPDATE is prohibited (id=%)', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF pg_trigger_depth() > 1 THEN
            RETURN OLD;
        END IF;
        IF COALESCE(current_setting('vayu.allow_event_cleanup', true), '') = 'true' THEN
            RETURN OLD;
        END IF;
        RAISE EXCEPTION 'call_events is append-only; direct DELETE is prohibited without vayu.allow_event_cleanup=true (id=%)', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_call_events_immutable ON call_events;
CREATE TRIGGER trg_call_events_immutable
    BEFORE UPDATE OR DELETE ON call_events
    FOR EACH ROW
    EXECUTE FUNCTION prevent_call_events_mutation();
