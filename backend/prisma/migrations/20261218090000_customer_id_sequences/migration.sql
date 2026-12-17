-- Customer ID numbers move from the locked "Counter" row to PostgreSQL sequences
-- (one per prefix), so parallel imports no longer queue behind a single row lock.
-- Existing numbering continues where it left off.
DO $$
DECLARE
  r RECORD;
  seq TEXT;
BEGIN
  FOR r IN SELECT name, value FROM "Counter" WHERE name LIKE 'customerId:%' LOOP
    seq := 'customer_id_seq_' || regexp_replace(lower(substr(r.name, length('customerId:') + 1)), '[^a-z0-9]', '_', 'g');
    EXECUTE format('CREATE SEQUENCE IF NOT EXISTS %I MINVALUE 1', seq);
    PERFORM setval(quote_ident(seq), r.value, true);
  END LOOP;
END $$;

-- DropTable
DROP TABLE "Counter";
