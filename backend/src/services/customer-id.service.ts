import { prisma, type Tx } from '../config/prisma';
import { getSettings } from './settings.service';

/**
 * Customer IDs are PREFIX + number (default CID100001, CID100002, …).
 * Numbers come from a PostgreSQL sequence per prefix. Sequences never block
 * concurrent transactions, so imports can create customers in parallel; the
 * trade-off is that a number may be skipped when a save fails.
 */

// Prefixes are validated as [A-Z][A-Z0-9-]{0,9}, so the derived name is always a safe identifier.
export const sequenceName = (prefix: string) => `customer_id_seq_${prefix.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

const ensured = new Map<string, number>();

/**
 * Resolves a sequence by reading pg_class (a fresh MVCC read). A plain
 * 'name'::regclass lookup can return a stale "does not exist" on a pooled
 * connection that looked the name up before another connection created it.
 */
const SEQ_OID = `(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relname = $1 AND c.relkind = 'S' AND n.nspname = current_schema())`;

/** Creates the prefix's sequence if needed and moves it up to the configured start number (never down). */
export async function ensureCustomerIdSequence(prefix: string, start: number): Promise<string> {
  const name = sequenceName(prefix);
  const startAt = Math.max(1, Math.floor(start));
  if (ensured.get(name) === startAt) return name;
  // Runs on its own autocommit connection so it never aborts a caller's transaction.
  try {
    await prisma.$executeRawUnsafe(`CREATE SEQUENCE IF NOT EXISTS "${name}" MINVALUE 1 START WITH ${startAt}`);
  } catch {
    // Another process created it at the same moment.
  }
  await prisma.$queryRawUnsafe(
    `SELECT setval(${SEQ_OID}, GREATEST($2::bigint, (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "${name}")), false)::text`,
    name,
    startAt,
  );
  ensured.set(name, startAt);
  return name;
}

/** Forget cached sequence state (tests drop sequences between suites). */
export function resetCustomerIdCache() {
  ensured.clear();
}

/** The number the next generated ID will use (before skipping numbers already taken). */
export async function peekNextCustomerNumber(prefix: string, start: number): Promise<number> {
  const name = sequenceName(prefix);
  const [exists] = await prisma.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT ${SEQ_OID} IS NOT NULL AS ok`, name);
  if (!exists?.ok) return start;
  const [row] = await prisma.$queryRawUnsafe<{ next: number }[]>(
    `SELECT (CASE WHEN is_called THEN last_value + 1 ELSE last_value END)::int AS next FROM "${name}"`,
  );
  return Math.max(start, row?.next ?? start);
}

/** Highest numeric suffix already used with this prefix (e.g. preserved legacy IDs). */
async function highestUsedNumber(tx: Tx, prefix: string): Promise<number> {
  const pattern = `^${prefix.replace(/[^A-Z0-9]/g, (c) => `\\${c}`)}[0-9]{1,9}$`;
  const rows = await tx.$queryRawUnsafe<{ max: number | null }[]>(
    `SELECT MAX(CAST(SUBSTRING(id FROM $1::int) AS INTEGER)) AS max FROM (
       SELECT "customerId" AS id FROM "Customer" WHERE "customerId" ~ $2
       UNION ALL
       SELECT alias AS id FROM "CustomerIdAlias" WHERE alias ~ $2
     ) ids`,
    prefix.length + 1,
    pattern,
  );
  return rows[0]?.max ?? 0;
}

/** Allocates the next free Customer ID, skipping numbers already used (e.g. preserved legacy IDs). */
export async function generateCustomerId(tx: Tx): Promise<string> {
  const { customerIdPrefix: prefix, customerIdStart: start } = await getSettings(tx);
  const seq = await ensureCustomerIdSequence(prefix, start);
  for (let attempt = 0; attempt < 5; attempt++) {
    // Next number and "is it already used?" in a single round trip.
    const [row] = await tx.$queryRawUnsafe<{ value: number; taken: boolean }[]>(
      `SELECT n.v::int AS value,
              EXISTS (SELECT 1 FROM "Customer" WHERE "customerId" = $2::text || n.v::text)
              OR EXISTS (SELECT 1 FROM "CustomerIdAlias" WHERE alias = $2::text || n.v::text) AS taken
       FROM (SELECT nextval(${SEQ_OID}) AS v) n`,
      seq,
      prefix,
    );
    if (!row.taken) return `${prefix}${row.value}`;
    // Collided with a preserved ID: jump past the highest number in use and retry.
    const highest = await highestUsedNumber(tx, prefix);
    await tx.$queryRawUnsafe(`SELECT setval(${SEQ_OID}, $2::bigint, true)::text`, seq, Math.max(row.value, highest));
  }
  throw new Error('Unable to allocate a unique Customer ID');
}
