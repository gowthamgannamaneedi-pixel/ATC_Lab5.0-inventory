-- ---------------------------------------------------------------------------
-- 1. Quantity rules
-- ---------------------------------------------------------------------------
ALTER TABLE packets
  ADD CONSTRAINT packets_non_negative CHECK (
    initial_qty > 0 AND total_qty >= 0 AND available_qty >= 0 AND issued_qty >= 0
    AND consumed_qty >= 0 AND damaged_qty >= 0 AND lost_qty >= 0 AND returned_qty >= 0),
  ADD CONSTRAINT packets_balanced CHECK (
    total_qty = available_qty + issued_qty + consumed_qty + damaged_qty + lost_qty);

ALTER TABLE component_issues
  ADD CONSTRAINT issues_quantities CHECK (
    quantity > 0 AND returned_qty >= 0 AND consumed_qty >= 0 AND damaged_qty >= 0
    AND lost_qty >= 0 AND outstanding_qty >= 0
    AND quantity = outstanding_qty + returned_qty + consumed_qty + damaged_qty + lost_qty),
  ADD CONSTRAINT issues_closed CHECK ((status = 'CLOSED') = (outstanding_qty = 0));

ALTER TABLE component_returns
  ADD CONSTRAINT returns_quantities CHECK (
    returned_qty >= 0 AND consumed_qty >= 0 AND damaged_qty >= 0 AND lost_qty >= 0
    AND returned_qty + consumed_qty + damaged_qty + lost_qty > 0);

ALTER TABLE inventory_transactions
  ADD CONSTRAINT txn_quantity CHECK (quantity > 0),
  ADD CONSTRAINT txn_balanced CHECK (
    delta_total = delta_available + delta_issued + delta_consumed + delta_damaged + delta_lost);

ALTER TABLE inventory_adjustments ADD CONSTRAINT adjustments_delta CHECK (delta <> 0);
ALTER TABLE components
  ADD CONSTRAINT components_quantities CHECK (default_packet_qty > 0 AND min_stock >= 0);

-- ---------------------------------------------------------------------------
-- 2. Packet counters are a projection of the ledger
-- ---------------------------------------------------------------------------
-- Inserting a ledger row is the only way to move stock: this trigger applies the
-- row's deltas to the packet, and the guard below rejects every other change.
CREATE FUNCTION apply_inventory_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p packets%ROWTYPE;
BEGIN
  UPDATE packets SET
    total_qty     = total_qty     + NEW.delta_total,
    available_qty = available_qty + NEW.delta_available,
    issued_qty    = issued_qty    + NEW.delta_issued,
    consumed_qty  = consumed_qty  + NEW.delta_consumed,
    damaged_qty   = damaged_qty   + NEW.delta_damaged,
    lost_qty      = lost_qty      + NEW.delta_lost,
    returned_qty  = returned_qty  + CASE WHEN NEW.type = 'RETURN' THEN NEW.quantity ELSE 0 END,
    version       = version + 1,
    updated_at    = now()
  WHERE id = NEW.packet_id
  RETURNING * INTO p;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Packet % does not exist', NEW.packet_id USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF p.component_id <> NEW.component_id THEN
    RAISE EXCEPTION 'Transaction component does not match the packet' USING ERRCODE = 'check_violation';
  END IF;
  NEW.available_after := p.available_qty;
  RETURN NEW;
END $$;

CREATE TRIGGER inventory_transactions_apply BEFORE INSERT ON inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION apply_inventory_transaction();

CREATE FUNCTION guard_packet_counters() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.total_qty <> 0 OR NEW.available_qty <> 0 OR NEW.issued_qty <> 0 OR NEW.consumed_qty <> 0
       OR NEW.damaged_qty <> 0 OR NEW.lost_qty <> 0 OR NEW.returned_qty <> 0 THEN
      RAISE EXCEPTION 'Packets start empty; stock is added by an inventory transaction' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF pg_trigger_depth() < 2 AND
     (NEW.total_qty, NEW.available_qty, NEW.issued_qty, NEW.consumed_qty, NEW.damaged_qty, NEW.lost_qty, NEW.returned_qty, NEW.status)
     IS DISTINCT FROM
     (OLD.total_qty, OLD.available_qty, OLD.issued_qty, OLD.consumed_qty, OLD.damaged_qty, OLD.lost_qty, OLD.returned_qty, OLD.status) THEN
    RAISE EXCEPTION 'Packet quantities can only change through an inventory transaction' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.code, NEW.qr_token, NEW.component_id, NEW.initial_qty)
     IS DISTINCT FROM (OLD.code, OLD.qr_token, OLD.component_id, OLD.initial_qty) THEN
    RAISE EXCEPTION 'Packet identity is immutable' USING ERRCODE = 'check_violation';
  END IF;

  NEW.status := (CASE
    WHEN NEW.issued_qty > 0 AND NEW.available_qty = 0 THEN 'ISSUED'
    WHEN NEW.issued_qty > 0 THEN 'PARTIALLY_ISSUED'
    WHEN NEW.available_qty > 0 AND NEW.consumed_qty > 0 THEN 'PARTIALLY_CONSUMED'
    WHEN NEW.available_qty > 0 AND NEW.returned_qty > 0 THEN 'RETURNED'
    WHEN NEW.available_qty > 0 THEN 'AVAILABLE'
    WHEN NEW.consumed_qty > 0 THEN 'CONSUMED'
    WHEN NEW.damaged_qty > 0 AND NEW.damaged_qty >= NEW.lost_qty THEN 'DAMAGED'
    WHEN NEW.lost_qty > 0 THEN 'LOST'
    ELSE 'CONSUMED'
  END)::"PacketStatus";
  RETURN NEW;
END $$;

CREATE TRIGGER packets_guard BEFORE INSERT OR UPDATE ON packets
  FOR EACH ROW EXECUTE FUNCTION guard_packet_counters();

-- ---------------------------------------------------------------------------
-- 3. Permanent history
-- ---------------------------------------------------------------------------
CREATE FUNCTION reject_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER inventory_transactions_immutable BEFORE UPDATE OR DELETE ON inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER inventory_transactions_no_truncate BEFORE TRUNCATE ON inventory_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER component_returns_immutable BEFORE UPDATE OR DELETE ON component_returns
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();

-- ---------------------------------------------------------------------------
-- 4. Component-level stock = sum of its packets
-- ---------------------------------------------------------------------------
CREATE VIEW component_stock WITH (security_invoker = true) AS
SELECT c.id AS component_id,
  COUNT(p.id)::int                        AS packet_count,
  COALESCE(SUM(p.total_qty), 0)::int      AS total_qty,
  COALESCE(SUM(p.available_qty), 0)::int  AS available_qty,
  COALESCE(SUM(p.issued_qty), 0)::int     AS issued_qty,
  COALESCE(SUM(p.consumed_qty), 0)::int   AS consumed_qty,
  COALESCE(SUM(p.damaged_qty), 0)::int    AS damaged_qty,
  COALESCE(SUM(p.lost_qty), 0)::int       AS lost_qty,
  COALESCE(SUM(p.returned_qty), 0)::int   AS returned_qty
FROM components c
LEFT JOIN packets p ON p.component_id = c.id AND p.voided_at IS NULL
GROUP BY c.id;

-- ---------------------------------------------------------------------------
-- 5. Supabase exposes `public` through its REST API with the browser's anon key.
--    RLS with no policies closes that door; only this API's connection gets in.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
