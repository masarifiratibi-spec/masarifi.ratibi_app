/**
 * SQLite schema and migration entry for offline financial records.
 *
 * Owns the only direct expo-sqlite access in the foundation. Other modules
 * read/write offline records through LocalRecordsRepository, not the database
 * handle. Constitution Principle V and research Decision 3.
 */

import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { File } from 'expo-file-system';
import {
  isDevPrivacyDeletionEnabled,
  resolveClientMode
} from '@/config/client-runtime';
import { isDeletionOwnerFenced } from './deletion-completion-journal';
import { withTransactionDraftWrite } from './transaction-draft-snapshots';

const DATABASE_NAME = 'masarifi.db';
const CURRENT_SCHEMA_VERSION = 19;
const LEGACY_OWNER_KEY = 'masarifi.database.legacyOwnerHash';
const DATABASE_KEY_PREFIX = 'masarifi.database.key.';
const LEGACY_MIGRATION_TABLE = '_masarifi_migration_state';
const DATABASE_PURGE_PREFIX = 'masarifi.database.purge.';
const QUARANTINE_STATE_PREFIX = 'masarifi.database.quarantineState.';
const QUARANTINE_KEY_PREFIX = 'masarifi.database.quarantineKey.';
const purgeInspectionClosures = new Map<string, Promise<void>>();

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let databaseClosePromise: Promise<void> | null = null;
let databaseLifecycleQueue: Promise<void> = Promise.resolve();
let activeDatabase: SQLite.SQLiteDatabase | null = null;
let databaseName = DATABASE_NAME;
let databaseOwnerHash: string | null = null;
let databaseOwnerId: string | null = null;
let recoveryListener: ((ownerId: string) => void) | undefined;

export function configureDatabaseRecoveryListener(
  listener?: (ownerId: string) => void
): void {
  recoveryListener = listener;
}

/** Explicit recovery preserves the unreadable encrypted original and its sidecars. */
export async function quarantineUnrecoverableDatabase(
  ownerId: string,
  confirmation: 'PRESERVE_ENCRYPTED_ORIGINAL'
): Promise<void> {
  if (confirmation !== 'PRESERVE_ENCRYPTED_ORIGINAL')
    throw new Error('recovery confirmation required');
  await withTransactionDraftWrite(() =>
    enqueueDatabaseLifecycle(async () => {
      assertDatabaseOwner(ownerId);
      const hash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        ownerId
      );
      if (hash !== databaseOwnerHash) throw new Error('stale database owner');
      await closeActiveDatabase();
      const metadataKey = `masarifi.database.quarantine.${hash}`;
      const saved = await quarantinedDatabaseName(hash);
      const name = ownerDatabaseName(hash);
      const backup = saved ?? `${name}.unrecoverable-${Date.now()}`;
      const state = await quarantineState(hash, saved);
      const storageKey = `${DATABASE_KEY_PREFIX}${hash}`;
      const originalKey = await SecureStore.getItemAsync(storageKey);
      if (state?.phase === 'complete') {
        if (databaseFilesExist(name) || originalKey !== null)
          throw new Error('recovery backup already retained');
        return;
      }
      // Check every destination before moving anything. A retry may resume a
      // partial move, but may never replace a previously preserved artifact.
      for (const suffix of ['', '-wal', '-shm']) {
        if (
          databaseFile(`${name}${suffix}`).exists &&
          databaseFile(`${backup}${suffix}`).exists
        )
          throw new Error('recovery backup already retained');
      }
      await SecureStore.setItemAsync(metadataKey, backup);
      if ((await SecureStore.getItemAsync(metadataKey)) !== backup)
        throw new Error('recovery record unavailable');
      await saveQuarantineState(hash, backup, 'prepared');
      const backupKey = `${QUARANTINE_KEY_PREFIX}${hash}`;
      const retainedKey = await SecureStore.getItemAsync(backupKey);
      if (originalKey !== null) {
        if (retainedKey !== null && retainedKey !== originalKey)
          throw new Error('recovery key conflict');
        await SecureStore.setItemAsync(backupKey, originalKey);
        if ((await SecureStore.getItemAsync(backupKey)) !== originalKey)
          throw new Error('recovery key unavailable');
      }
      for (const suffix of ['', '-wal', '-shm']) {
        const source = databaseFile(`${name}${suffix}`);
        if (source.exists) source.move(databaseFile(`${backup}${suffix}`));
      }
      if (databaseFilesExist(name))
        throw new Error('database quarantine incomplete');
      if ((await SecureStore.getItemAsync(storageKey)) !== originalKey)
        throw new Error('recovery key changed');
      await SecureStore.deleteItemAsync(storageKey);
      if ((await SecureStore.getItemAsync(storageKey)) !== null)
        throw new Error('recovery key remains');
      await saveQuarantineState(hash, backup, 'complete');
    })
  );
}

async function quarantineState(
  ownerHash: string,
  backup: string | null
): Promise<{ phase: 'prepared' | 'complete' } | null> {
  const raw = await SecureStore.getItemAsync(
    `${QUARANTINE_STATE_PREFIX}${ownerHash}`
  );
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error();
    const state = parsed as Record<string, unknown>;
    if (
      Object.keys(state).sort().join(',') !==
        'backup,ownerHash,phase,version' ||
      state.version !== 1 ||
      state.ownerHash !== ownerHash ||
      !backup ||
      state.backup !== backup ||
      (state.phase !== 'prepared' && state.phase !== 'complete')
    )
      throw new Error();
    return { phase: state.phase };
  } catch {
    throw new Error('invalid recovery record');
  }
}

async function saveQuarantineState(
  ownerHash: string,
  backup: string,
  phase: 'prepared' | 'complete'
): Promise<void> {
  const key = `${QUARANTINE_STATE_PREFIX}${ownerHash}`;
  const raw = JSON.stringify({ version: 1, ownerHash, backup, phase });
  await SecureStore.setItemAsync(key, raw);
  if ((await SecureStore.getItemAsync(key)) !== raw)
    throw new Error('recovery record unavailable');
}

async function quarantinedDatabaseName(
  ownerHash: string
): Promise<string | null> {
  const saved = await SecureStore.getItemAsync(
    `masarifi.database.quarantine.${ownerHash}`
  );
  if (
    saved !== null &&
    (!saved.startsWith(`${ownerDatabaseName(ownerHash)}.unrecoverable-`) ||
      !/^[a-zA-Z0-9.-]+$/.test(saved))
  )
    throw new Error('invalid recovery record');
  return saved;
}

export async function hasQuarantinedOwnerDatabase(
  ownerId: string
): Promise<boolean> {
  assertDatabaseOwner(ownerId);
  const hash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    ownerId
  );
  return (await quarantinedDatabaseName(hash)) !== null;
}

/** A cached session alone does not establish a live database binding. */
export function isDatabaseOwnerUnbound(): boolean {
  return databaseOwnerId === null && databaseOwnerHash === null;
}

export async function configureDatabaseOwner(userId: string): Promise<void> {
  return withTransactionDraftWrite(async () => {
    assertDatabaseOwner(userId);
    await enqueueDatabaseLifecycle(async () => {
      if (
        isDevPrivacyDeletionEnabled() &&
        (await isDeletionOwnerFenced(userId))
      )
        throw new Error('deleted database owner');
      const ownerHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        userId
      );
      if (ownerHash === databaseOwnerHash) return;
      await closeActiveDatabase();
      databaseOwnerHash = ownerHash;
      databaseOwnerId = userId;
      databaseName = ownerDatabaseName(ownerHash);
    });
  });
}

/** Only after confirmed server erasure or sync-first logout with explicit unsynced-data removal. */
export async function purgeAccountDatabase(ownerId: string): Promise<void> {
  return withTransactionDraftWrite(async () => {
    assertDatabaseOwner(ownerId);
    await enqueueDatabaseLifecycle(async () => {
      const ownerHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        ownerId
      );
      if (databaseOwnerHash === ownerHash) {
        await closeActiveDatabase();
        databaseOwnerHash = null;
        databaseOwnerId = null;
        databaseName = DATABASE_NAME;
      }
      const quarantined = await quarantinedDatabaseName(ownerHash);
      await quarantineState(ownerHash, quarantined);
      const ownerFilename = ownerDatabaseName(ownerHash);
      const targets = await prepareDatabasePurge(
        ownerId,
        ownerHash,
        quarantined
      );
      removeDatabaseFiles(ownerFilename);
      if (databaseFilesExist(ownerFilename))
        throw new Error('database files remain');
      for (const retained of targets.filter(
        (name) => name !== ownerFilename && name !== DATABASE_NAME
      )) {
        removeDatabaseFiles(retained);
        if (databaseFilesExist(retained))
          throw new Error('quarantined database files remain');
      }
      if (
        targets.includes(DATABASE_NAME) &&
        (await SecureStore.getItemAsync(LEGACY_OWNER_KEY)) === ownerHash
      ) {
        removeDatabaseFiles(DATABASE_NAME);
        if (databaseFilesExist(DATABASE_NAME))
          throw new Error('legacy database files remain');
        await SecureStore.deleteItemAsync(LEGACY_OWNER_KEY);
      }
      const storageKey = `${DATABASE_KEY_PREFIX}${ownerHash}`;
      await SecureStore.deleteItemAsync(storageKey);
      if ((await SecureStore.getItemAsync(storageKey)) !== null)
        throw new Error('database key remains');
      for (const prefix of [QUARANTINE_KEY_PREFIX, QUARANTINE_STATE_PREFIX]) {
        const key = `${prefix}${ownerHash}`;
        await SecureStore.deleteItemAsync(key);
        if ((await SecureStore.getItemAsync(key)) !== null)
          throw new Error('database recovery metadata remains');
      }
      const quarantineKey = `masarifi.database.quarantine.${ownerHash}`;
      await SecureStore.deleteItemAsync(quarantineKey);
      if ((await SecureStore.getItemAsync(quarantineKey)) !== null)
        throw new Error('database recovery metadata remains');
      const purgeKey = `${DATABASE_PURGE_PREFIX}${ownerHash}`;
      await SecureStore.deleteItemAsync(purgeKey);
      if ((await SecureStore.getItemAsync(purgeKey)) !== null)
        throw new Error('database purge receipt remains');
    });
  });
}

async function prepareDatabasePurge(
  ownerId: string,
  ownerHash: string,
  quarantined: string | null
): Promise<string[]> {
  const key = `${DATABASE_PURGE_PREFIX}${ownerHash}`;
  const existing = await SecureStore.getItemAsync(key);
  const targets = [
    ownerDatabaseName(ownerHash),
    ...(quarantined ? [quarantined] : [])
  ];
  if ((await SecureStore.getItemAsync(LEGACY_OWNER_KEY)) === ownerHash)
    targets.push(DATABASE_NAME);
  if (existing !== null) {
    // A partial filesystem removal cannot be inspected again. Its previously
    // verified target list survives until every file and key has been removed.
    try {
      const value: unknown = JSON.parse(existing);
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error();
      const record = value as Record<string, unknown>;
      if (
        Object.keys(record).sort().join(',') !== 'ownerHash,targets,version' ||
        record.version !== 1 ||
        record.ownerHash !== ownerHash ||
        !Array.isArray(record.targets) ||
        record.targets.length < 1 ||
        record.targets.length > 3
      )
        throw new Error();
      const saved = record.targets;
      if (
        saved.some(
          (name) =>
            typeof name !== 'string' ||
            !(
              name === DATABASE_NAME ||
              name === ownerDatabaseName(ownerHash) ||
              (name.startsWith(
                `${ownerDatabaseName(ownerHash)}.unrecoverable-`
              ) &&
                /^[a-zA-Z0-9.-]+$/.test(name))
            )
        ) ||
        new Set(saved).size !== saved.length ||
        targets.some((name) => !saved.includes(name))
      )
        throw new Error();
      return saved as string[];
    } catch {
      throw new Error('database purge attribution unavailable');
    }
  }
  for (const name of targets)
    await assertDatabaseTrackingOwnership(
      name,
      ownerId,
      ownerHash,
      name !== DATABASE_NAME,
      name === quarantined
    );
  const raw = JSON.stringify({ version: 1, ownerHash, targets });
  await SecureStore.setItemAsync(key, raw);
  if ((await SecureStore.getItemAsync(key)) !== raw)
    throw new Error('database purge receipt unavailable');
  return targets;
}

async function assertDatabaseTrackingOwnership(
  name: string,
  ownerId: string,
  ownerHash: string,
  encrypted: boolean,
  quarantined: boolean
): Promise<void> {
  const pendingClose = purgeInspectionClosures.get(name);
  if (pendingClose) await pendingClose;
  if (!databaseFile(name).exists) {
    if (databaseFilesExist(name))
      throw new Error('database purge attribution unavailable');
    return;
  }
  const key = encrypted
    ? await SecureStore.getItemAsync(
        `${quarantined ? QUARANTINE_KEY_PREFIX : DATABASE_KEY_PREFIX}${ownerHash}`
      )
    : null;
  if (encrypted && (!key || !/^[a-f0-9]{64}$/i.test(key)))
    throw new Error('database purge attribution unavailable');
  // Inspect only the existing file, with its retained key and an independent
  // connection. Never migrate, regenerate keys or replace another active owner.
  const db = await SQLite.openDatabaseAsync(name, { useNewConnection: true });
  try {
    if (key) {
      await db.execAsync(`PRAGMA key = "x'${key}'";`);
      const cipher = await db.getFirstAsync<{ cipher_version: string }>(
        'PRAGMA cipher_version'
      );
      if (!cipher?.cipher_version)
        throw new Error('database purge attribution unavailable');
    }
    await db.execAsync('PRAGMA query_only = ON;');
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('schema_migrations','sms_import_queue','sms_import_queue_v3')"
    );
    if (tables.some((table) => table.name === 'schema_migrations')) {
      const schema = await db.getFirstAsync<{ version: number | null }>(
        'SELECT MAX(version) AS version FROM schema_migrations'
      );
      if (
        !schema ||
        typeof schema.version !== 'number' ||
        schema.version > CURRENT_SCHEMA_VERSION
      )
        throw new Error('database purge attribution unavailable');
    }
    for (const table of ['sms_import_queue', 'sms_import_queue_v3']) {
      if (!tables.some((entry) => entry.name === table)) continue;
      // Only attribution leaves SQLite; foreign message/operation payloads are not decoded.
      const rows = await db.getAllAsync<{
        id: string;
        valid: number;
        owner_id: unknown;
        version: unknown;
      }>(
        `SELECT id,json_valid(payload) AS valid,
          CASE WHEN json_valid(payload) THEN json_extract(payload,'$.ownerId') END AS owner_id,
          CASE WHEN json_valid(payload) THEN json_extract(payload,'$.version') END AS version FROM ${table}`
      );
      if (
        rows.some(
          (row) =>
            row.id !== 'singleton' ||
            row.valid !== 1 ||
            row.owner_id !== ownerId ||
            row.version !== 1
        )
      )
        throw new Error('database contains retained tracking work');
    }
  } finally {
    const closing = db.closeAsync();
    purgeInspectionClosures.set(name, closing);
    await closing;
    purgeInspectionClosures.delete(name);
  }
}

function assertDatabaseOwner(ownerId: string): void {
  if (!ownerId || /^(?:mock|demo|fixture|test)(?:[-_]|$)/i.test(ownerId))
    throw new Error('invalid database owner');
}

function ownerDatabaseName(ownerHash: string): string {
  return `masarifi-${ownerHash.slice(0, 24)}.db`;
}

/** Explicit sign-out discards ephemeral imports before releasing the owner. */
export async function clearDatabaseOwner(
  discardSmsQueueFor?: string,
  options: { preservePendingWork?: boolean } = {}
): Promise<void> {
  return withTransactionDraftWrite(async () => {
    await enqueueDatabaseLifecycle(async () => {
      if (databaseClosePromise) await databaseClosePromise;
      if (
        discardSmsQueueFor !== undefined &&
        (await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          discardSmsQueueFor
        )) !== databaseOwnerHash
      )
        throw new Error('stale database owner');
      try {
        if (discardSmsQueueFor !== undefined && !options.preservePendingWork) {
          databasePromise ??= createAndMigrate();
          activeDatabase = await databasePromise;
          await withKeyedTransaction(
            activeDatabase,
            databaseOwnerHash,
            async (transaction) => {
              await transaction.runAsync('DELETE FROM sms_import_queue');
              await transaction.runAsync('DELETE FROM sms_diagnostic_archive');
            }
          );
        }
      } finally {
        await closeActiveDatabase();
        databaseOwnerHash = null;
        databaseOwnerId = null;
        databaseName = DATABASE_NAME;
      }
    });
  });
}

export async function openDatabase(
  expectedUserId?: string
): Promise<SQLite.SQLiteDatabase> {
  return enqueueDatabaseLifecycle(async () => {
    if (databaseClosePromise) await databaseClosePromise;
    if (
      expectedUserId !== undefined &&
      (await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        expectedUserId
      )) !== databaseOwnerHash
    )
      throw new Error('stale database owner');
    if (resolveClientMode() === 'live' && !databaseOwnerHash)
      throw new Error('database owner required');
    if (!databasePromise) {
      const opening = createAndMigrate();
      databasePromise = opening;
      opening.catch(() => {
        if (databasePromise === opening) databasePromise = null;
      });
    }
    activeDatabase = await databasePromise;
    return activeDatabase;
  });
}

/**
 * Reset the cached connection. Test-only seam; production code never calls it.
 */
export function resetDatabaseForTests(): void {
  databasePromise = null;
  databaseClosePromise = null;
  databaseLifecycleQueue = Promise.resolve();
  activeDatabase = null;
  purgeInspectionClosures.clear();
}

export function runExclusiveDatabaseTransaction(
  database: SQLite.SQLiteDatabase,
  operation: (transaction: SQLite.SQLiteDatabase) => Promise<void>
): Promise<void> {
  return enqueueDatabaseLifecycle(async () => {
    if (databaseClosePromise) await databaseClosePromise;
    if (resolveClientMode() === 'live' && database !== activeDatabase)
      throw new Error('stale database owner');
    await withKeyedTransaction(database, databaseOwnerHash, operation);
  });
}

async function withKeyedTransaction(
  database: SQLite.SQLiteDatabase,
  ownerHash: string | null,
  operation: (transaction: SQLite.SQLiteDatabase) => Promise<void>
): Promise<void> {
  const key = ownerHash ? await databaseKey(ownerHash) : null;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    // Expo's exclusive transaction has its own connection and SQLCipher key.
    if (key) await transaction.execAsync(`PRAGMA key = "x'${key}'";`);
    await operation(transaction);
  });
}

async function createAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const ownerHash = databaseOwnerHash;
  if (ownerHash) {
    if (
      (await SecureStore.getItemAsync(
        `${DATABASE_PURGE_PREFIX}${ownerHash}`
      )) !== null
    )
      throw new Error('database purge incomplete');
    const backup = await quarantinedDatabaseName(ownerHash);
    const state = await quarantineState(ownerHash, backup);
    if (
      state?.phase === 'prepared' ||
      (backup &&
        !state &&
        !databaseFile(databaseName).exists &&
        databaseFilesExist(databaseName))
    )
      throw new Error('database quarantine incomplete');
  }
  const targetExisted = ownerHash ? databaseFile(databaseName).exists : false;
  let removeLegacyAfterMigration = false;
  const key = ownerHash
    ? await databaseKey(ownerHash, !databaseFilesExist(databaseName))
    : null;
  const db = await SQLite.openDatabaseAsync(databaseName);
  try {
    if (ownerHash) {
      await db.execAsync(`PRAGMA key = "x'${key}'";`);
      const cipher = await db.getFirstAsync<{ cipher_version: string }>(
        'PRAGMA cipher_version'
      );
      if (!cipher?.cipher_version) throw new Error('SQLCipher unavailable');
      removeLegacyAfterMigration = !targetExisted
        ? await migrateLegacyDatabase(db, ownerHash)
        : await verifyLegacyMigration(db, ownerHash);
      await db.getFirstAsync('SELECT count(*) AS count FROM sqlite_master');
    }
    await runMigrations(db, ownerHash);
  } catch (error) {
    await db.closeAsync();
    if (ownerHash && !targetExisted && !removeLegacyAfterMigration)
      removeDatabaseFiles(databaseName);
    throw error;
  }
  if (removeLegacyAfterMigration) {
    try {
      removeDatabaseFiles(DATABASE_NAME);
    } catch (error) {
      await db.closeAsync();
      throw error;
    }
  }
  return db;
}

async function verifyLegacyMigration(
  db: SQLite.SQLiteDatabase,
  ownerHash: string
): Promise<boolean> {
  if (
    databaseFilesExist(DATABASE_NAME) &&
    (await SecureStore.getItemAsync(LEGACY_OWNER_KEY)) === ownerHash
  ) {
    let marker: { value: string } | null;
    try {
      marker = await db.getFirstAsync<{ value: string }>(
        `SELECT value FROM ${LEGACY_MIGRATION_TABLE} WHERE key = 'legacy-export-owner'`
      );
    } catch {
      throw new Error('legacy database migration incomplete');
    }
    if (marker?.value !== ownerHash)
      throw new Error('legacy database migration incomplete');
    return true;
  }
  return false;
}

async function closeActiveDatabase(): Promise<void> {
  const active = databasePromise;
  if (active) {
    // Expo evicts native handles before closing; a failed close needs a restart,
    // because repeating closeAsync can resolve without closing the old handle.
    let database: SQLite.SQLiteDatabase;
    try {
      database = await active;
    } catch (failure) {
      if (databasePromise === active) {
        databasePromise = null;
        activeDatabase = null;
      }
      throw failure;
    }
    databaseClosePromise ??= database.closeAsync();
    await databaseClosePromise;
  }
  databasePromise = null;
  databaseClosePromise = null;
  activeDatabase = null;
}

function enqueueDatabaseLifecycle<T>(operation: () => Promise<T>): Promise<T> {
  const result = databaseLifecycleQueue.then(operation);
  databaseLifecycleQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

async function databaseKey(
  ownerHash: string,
  allowCreate = false
): Promise<string> {
  const storageKey = `${DATABASE_KEY_PREFIX}${ownerHash}`;
  const stored = await SecureStore.getItemAsync(storageKey);
  if (stored && /^[0-9a-f]{64}$/i.test(stored)) return stored.toLowerCase();
  if (!allowCreate && databaseFilesExist(ownerDatabaseName(ownerHash))) {
    if (databaseOwnerId) recoveryListener?.(databaseOwnerId);
    throw new Error('DATABASE_KEY_RECOVERY_REQUIRED');
  }
  const bytes = await Crypto.getRandomBytesAsync(32);
  const key = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  await SecureStore.setItemAsync(storageKey, key);
  return key;
}

async function migrateLegacyDatabase(
  db: SQLite.SQLiteDatabase,
  ownerHash: string
): Promise<boolean> {
  const legacy = databaseFile(DATABASE_NAME);
  if (!legacy.exists) return false;
  const claimedOwner = await SecureStore.getItemAsync(LEGACY_OWNER_KEY);
  if (claimedOwner !== ownerHash) return false;
  const legacyPath = legacy.uri.replace(/'/g, "''");
  await db.execAsync(`ATTACH DATABASE '${legacyPath}' AS legacy KEY '';`);
  try {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM legacy.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    );
    const before = await tableCounts(db, 'legacy', tables);
    await db.execAsync("SELECT sqlcipher_export('main', 'legacy');");
    const after = await tableCounts(db, 'main', tables);
    if (tables.some(({ name }) => before.get(name) !== after.get(name)))
      throw new Error('legacy database row-count mismatch');
  } finally {
    await db.execAsync('DETACH DATABASE legacy;');
  }
  await withKeyedTransaction(db, ownerHash, async (transaction) => {
    await transaction.execAsync(`
      CREATE TABLE IF NOT EXISTS ${LEGACY_MIGRATION_TABLE} (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      INSERT OR REPLACE INTO ${LEGACY_MIGRATION_TABLE} (key, value)
      VALUES ('legacy-export-owner', '${ownerHash}');
    `);
  });
  await SecureStore.setItemAsync(LEGACY_OWNER_KEY, ownerHash);
  return true;
}

function removeDatabaseFiles(name: string): void {
  let failure: unknown;
  for (const candidate of [`${name}-wal`, `${name}-shm`, name]) {
    const file = databaseFile(candidate);
    if (!file.exists) continue;
    try {
      file.delete();
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure !== undefined) throw failure;
}

function databaseFilesExist(name: string): boolean {
  return [name, `${name}-wal`, `${name}-shm`].some(
    (candidate) => databaseFile(candidate).exists
  );
}

async function tableCounts(
  db: SQLite.SQLiteDatabase,
  schema: 'main' | 'legacy',
  tables: readonly { name: string }[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const { name } of tables) {
    const identifier = name.replace(/"/g, '""');
    const row = await db.getFirstAsync<{ count: number }>(
      `SELECT count(*) AS count FROM ${schema}."${identifier}"`
    );
    if (!row || !Number.isSafeInteger(row.count) || row.count < 0)
      throw new Error('invalid legacy database row count');
    counts.set(name, row.count);
  }
  return counts;
}

function databaseFile(name: string): File {
  const directory = SQLite.defaultDatabaseDirectory;
  return new File(
    directory.startsWith('/') ? `file://${directory}` : directory,
    name
  );
}

async function runMigrations(
  db: SQLite.SQLiteDatabase,
  ownerHash: string | null
): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
  `);
  await withKeyedTransaction(db, ownerHash, async (transaction) => {
    await transaction.execAsync(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);

    const migrations = parseMigrations(`
    -- migration:19
    CREATE TABLE notification_preferences_v19 (
      id TEXT PRIMARY KEY NOT NULL CHECK (id = 'singleton' OR id GLOB 'account:?*'),
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    INSERT INTO notification_preferences_v19 SELECT id, payload, updated_at FROM notification_preferences;
    DROP TABLE notification_preferences;
    ALTER TABLE notification_preferences_v19 RENAME TO notification_preferences;
    CREATE INDEX idx_notification_preferences_updated_at ON notification_preferences(updated_at DESC);

    -- migration:18
    CREATE TABLE IF NOT EXISTS sms_diagnostic_archive (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sms_diagnostic_archive_v3 (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL
    );

    -- migration:17
    CREATE TABLE IF NOT EXISTS sms_import_queue_v3 (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      payload TEXT NOT NULL
    );

    -- migration:16
    CREATE TABLE IF NOT EXISTS query_read_cache (
      query_key TEXT NOT NULL,
      locale TEXT NOT NULL,
      schema_version INTEGER NOT NULL,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(query_key, locale)
    );

    -- migration:10
    CREATE TABLE IF NOT EXISTS sync_state (
      domain TEXT PRIMARY KEY,
      cursor TEXT NOT NULL,
      last_mutation_id TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_mutation_queue (
      operation_id TEXT PRIMARY KEY,
      domain TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      schema_version INTEGER NOT NULL DEFAULT 1 CHECK(schema_version = 1),
      depends_on TEXT NOT NULL DEFAULT '[]',
      operation TEXT NOT NULL,
      resource_id TEXT,
      base_version INTEGER,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER,
      last_error_code TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sync_mutation_queue_ready
      ON sync_mutation_queue(status, next_attempt_at, created_at, operation_id);

    CREATE TABLE IF NOT EXISTS sync_id_mappings (
      domain TEXT NOT NULL,
      local_id TEXT NOT NULL,
      server_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(domain, local_id),
      UNIQUE(domain, server_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sync_id_mappings_server
      ON sync_id_mappings(domain, server_id);

    CREATE TABLE IF NOT EXISTS sync_resource_state (
      domain TEXT NOT NULL,
      server_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK(version >= 0),
      deleted_at INTEGER,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(domain, server_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sync_resource_state_version
      ON sync_resource_state(domain, version, server_id);

    ALTER TABLE offline_entries ADD COLUMN amount_minor INTEGER;

    UPDATE offline_entries
      SET amount_minor=CAST(round(amount * 100) AS INTEGER)
      WHERE abs(amount) <= 90071992547409.91 AND amount * 100 = round(amount * 100);

    UPDATE offline_entries
      SET last_error_key='legacy_amount_review_required'
      WHERE amount_minor IS NULL;

    -- migration:9
    CREATE TABLE IF NOT EXISTS settings_profile (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- migration:8
    CREATE TABLE IF NOT EXISTS demo_seed_markers (
      id TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );

    -- migration:1
    CREATE TABLE IF NOT EXISTS offline_entries (
      local_id TEXT PRIMARY KEY,
      amount REAL NOT NULL,
      currency_code TEXT NOT NULL,
      category_key TEXT NOT NULL,
      note TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_error_key TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_offline_entries_sync_status
      ON offline_entries(sync_status);

    -- migration:2
    CREATE TABLE IF NOT EXISTS finance_accounts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS finance_categories (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      parent_id TEXT,
      status TEXT NOT NULL,
      merged_into_id TEXT,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(parent_id) REFERENCES finance_categories(id),
      FOREIGN KEY(merged_into_id) REFERENCES finance_categories(id)
    );

    CREATE TABLE IF NOT EXISTS finance_transactions (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      account_id TEXT NOT NULL,
      destination_account_id TEXT,
      category_id TEXT,
      occurred_at INTEGER NOT NULL,
      type TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      sync_status TEXT NOT NULL,
      review_status TEXT NOT NULL,
      normalized_title TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(account_id) REFERENCES finance_accounts(id),
      FOREIGN KEY(destination_account_id) REFERENCES finance_accounts(id),
      FOREIGN KEY(category_id) REFERENCES finance_categories(id)
    );

    CREATE TABLE IF NOT EXISTS finance_drafts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS finance_corrections (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      expires_at INTEGER,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE TABLE IF NOT EXISTS finance_operations (
      id TEXT PRIMARY KEY,
      operation_id TEXT NOT NULL UNIQUE,
      transaction_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE TABLE IF NOT EXISTS finance_exchange_rates (
      pair TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      as_of INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS finance_sync_conflicts (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE INDEX IF NOT EXISTS idx_finance_transactions_date ON finance_transactions(occurred_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_finance_transactions_account ON finance_transactions(account_id);
    CREATE INDEX IF NOT EXISTS idx_finance_transactions_category ON finance_transactions(category_id);
    CREATE INDEX IF NOT EXISTS idx_finance_transactions_filters ON finance_transactions(type, source, status, sync_status, review_status);
    CREATE INDEX IF NOT EXISTS idx_finance_transactions_search ON finance_transactions(normalized_title);

    -- migration:3
    CREATE TABLE IF NOT EXISTS tracking_events (
      id TEXT PRIMARY KEY,
      source_fingerprint TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      decision_status TEXT NOT NULL,
      occurred_at INTEGER,
      source_text_expires_at INTEGER,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_reviews (
      id TEXT PRIMARY KEY,
      detected_event_id TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(detected_event_id) REFERENCES tracking_events(id)
    );

    CREATE TABLE IF NOT EXISTS tracking_duplicates (
      id TEXT PRIMARY KEY,
      detected_event_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY(detected_event_id) REFERENCES tracking_events(id)
    );

    CREATE TABLE IF NOT EXISTS tracking_senders (
      id TEXT PRIMARY KEY,
      normalized_sender TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_history (
      id TEXT PRIMARY KEY,
      detected_event_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      occurred_at INTEGER NOT NULL,
      FOREIGN KEY(detected_event_id) REFERENCES tracking_events(id)
    );

    CREATE TABLE IF NOT EXISTS tracking_feedback (
      id TEXT PRIMARY KEY,
      detected_event_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      undo_expires_at INTEGER NOT NULL,
      FOREIGN KEY(detected_event_id) REFERENCES tracking_events(id)
    );

    CREATE INDEX IF NOT EXISTS idx_tracking_events_status ON tracking_events(decision_status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tracking_events_expiry ON tracking_events(source_text_expires_at);
    CREATE INDEX IF NOT EXISTS idx_tracking_reviews_status ON tracking_reviews(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tracking_history_date ON tracking_history(occurred_at DESC, id DESC);

    -- migration:4
    CREATE TABLE IF NOT EXISTS voice_category_preferences (
      id TEXT PRIMARY KEY,
      merchant_key TEXT NOT NULL UNIQUE,
      merchant_label TEXT NOT NULL,
      category_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(category_id) REFERENCES finance_categories(id)
    );

    -- migration:5
    CREATE TABLE IF NOT EXISTS planning_salary_profiles (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS planning_salary_receipts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      salary_profile_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL UNIQUE,
      operation_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'linked',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(salary_profile_id) REFERENCES planning_salary_profiles(id),
      FOREIGN KEY(transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE TABLE IF NOT EXISTS planning_budgets (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      period_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      updated_at INTEGER NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_planning_budgets_active_period
      ON planning_budgets(period_key)
      WHERE status != 'deleted';

    CREATE TABLE IF NOT EXISTS planning_category_budgets (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      budget_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(budget_id) REFERENCES planning_budgets(id),
      FOREIGN KEY(category_id) REFERENCES finance_categories(id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_planning_category_budgets_active
      ON planning_category_budgets(budget_id, category_id)
      WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS planning_obligations (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      direction TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      next_due_date TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_planning_obligations_status
      ON planning_obligations(direction, status, next_due_date);

    CREATE TABLE IF NOT EXISTS planning_obligation_schedule_items (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      obligation_id TEXT NOT NULL,
      due_date TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(obligation_id) REFERENCES planning_obligations(id)
    );

    CREATE INDEX IF NOT EXISTS idx_planning_schedule_due
      ON planning_obligation_schedule_items(obligation_id, due_date);

    CREATE TABLE IF NOT EXISTS planning_obligation_payments (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      obligation_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL UNIQUE,
      operation_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'posted',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(obligation_id) REFERENCES planning_obligations(id),
      FOREIGN KEY(transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE TABLE IF NOT EXISTS planning_savings_goals (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      target_date TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_planning_goals_status
      ON planning_savings_goals(status, target_date);

    CREATE TABLE IF NOT EXISTS planning_goal_movements (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      goal_id TEXT NOT NULL,
      linked_transaction_id TEXT,
      operation_id TEXT NOT NULL UNIQUE,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(goal_id) REFERENCES planning_savings_goals(id),
      FOREIGN KEY(linked_transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE INDEX IF NOT EXISTS idx_planning_goal_movements_goal
      ON planning_goal_movements(goal_id, linked_transaction_id);

    CREATE TABLE IF NOT EXISTS planning_drafts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_planning_drafts_kind
      ON planning_drafts(kind, updated_at DESC);

    CREATE TABLE IF NOT EXISTS planning_sync_conflicts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      entity_kind TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_planning_conflicts_status
      ON planning_sync_conflicts(status, entity_kind, entity_id);

    -- migration:6
    CREATE TABLE IF NOT EXISTS report_schedules (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      next_delivery_at INTEGER,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_report_schedules_status
      ON report_schedules(status, next_delivery_at);

    CREATE TABLE IF NOT EXISTS report_output_attempts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      operation_id TEXT NOT NULL UNIQUE,
      schedule_id TEXT,
      retry_of_attempt_id TEXT,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at INTEGER NOT NULL,
      completed_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_report_attempts_status
      ON report_output_attempts(status, requested_at DESC);

    CREATE INDEX IF NOT EXISTS idx_report_attempts_schedule
      ON report_output_attempts(schedule_id, requested_at DESC);

    -- migration:7
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      event_key TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      read_at INTEGER,
      deleted_at INTEGER,
      sync_status TEXT NOT NULL,
      occurred_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_lifecycle
      ON notifications(category, read_at, deleted_at, sync_status, occurred_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_notification_preferences_updated_at
      ON notification_preferences(updated_at DESC);

    CREATE TABLE IF NOT EXISTS assistant_consent (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assistant_consent_status
      ON assistant_consent(status, updated_at DESC);

    CREATE TABLE IF NOT EXISTS assistant_conversations (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assistant_conversations_lifecycle
      ON assistant_conversations(status, updated_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS assistant_responses (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assistant_responses_conversation
      ON assistant_responses(conversation_id, created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS assistant_action_previews (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      response_id TEXT NOT NULL,
      operation_id TEXT UNIQUE,
      status TEXT NOT NULL,
      expires_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_assistant_previews_lifecycle
      ON assistant_action_previews(response_id, status, expires_at);

    CREATE TABLE IF NOT EXISTS subscription_state (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_subscription_state_lifecycle
      ON subscription_state(status, updated_at DESC);

    CREATE TABLE IF NOT EXISTS subscription_operations (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      operation_id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_subscription_operations_lifecycle
      ON subscription_operations(kind, status, requested_at DESC);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_support_tickets_lifecycle
      ON support_tickets(status, updated_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS support_drafts (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_support_drafts_lifecycle
      ON support_drafts(mode, status, updated_at DESC);

    CREATE TABLE IF NOT EXISTS support_operations (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      operation_id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_support_operations_lifecycle
      ON support_operations(kind, status, requested_at DESC);

    -- migration:11
    UPDATE finance_transactions
    SET category_id = NULL
    WHERE type = 'transfer' AND category_id IS NOT NULL;

    UPDATE finance_transactions
    SET payload = json_set(payload, '$.categoryId', NULL)
    WHERE type = 'transfer'
      AND json_extract(payload, '$.categoryId') IS NOT NULL;

    UPDATE offline_entries
    SET amount_minor = CAST(round(amount * 100) AS INTEGER),
        last_error_key = CASE
          WHEN last_error_key = 'legacy_amount_review_required' THEN NULL
          ELSE last_error_key
        END
    WHERE currency_code IN ('SAR', 'AED', 'QAR', 'EGP', 'USD', 'EUR', 'GBP')
      AND abs(amount) <= 90071992547409.91
      AND abs(amount * 100 - round(amount * 100)) < 0.000001;

    UPDATE offline_entries
    SET amount_minor = NULL,
        last_error_key = CASE
          WHEN last_error_key IS NULL OR last_error_key = 'legacy_amount_review_required'
            THEN 'legacy_amount_review_required'
          ELSE last_error_key
        END
    WHERE currency_code IN ('SAR', 'AED', 'QAR', 'EGP', 'USD', 'EUR', 'GBP')
      AND (
        abs(amount) > 90071992547409.91
        OR abs(amount * 100 - round(amount * 100)) >= 0.000001
      );

    UPDATE offline_entries
    SET amount_minor = CAST(round(amount * 1000) AS INTEGER),
        last_error_key = CASE
          WHEN last_error_key = 'legacy_amount_review_required' THEN NULL
          ELSE last_error_key
        END
    WHERE currency_code IN ('KWD', 'BHD', 'OMR', 'JOD')
      AND abs(amount) <= 9007199254740.991
      AND abs(amount * 1000 - round(amount * 1000)) < 0.000001;

    UPDATE offline_entries
    SET amount_minor = NULL,
        last_error_key = CASE
          WHEN last_error_key IS NULL OR last_error_key = 'legacy_amount_review_required'
            THEN 'legacy_amount_review_required'
          ELSE last_error_key
        END
    WHERE currency_code IN ('KWD', 'BHD', 'OMR', 'JOD')
      AND (
        abs(amount) > 9007199254740.991
        OR abs(amount * 1000 - round(amount * 1000)) >= 0.000001
      );

    UPDATE offline_entries
    SET amount_minor = CAST(round(amount) AS INTEGER),
        last_error_key = CASE
          WHEN last_error_key = 'legacy_amount_review_required' THEN NULL
          ELSE last_error_key
        END
    WHERE currency_code = 'JPY'
      AND abs(amount) <= 9007199254740991
      AND abs(amount - round(amount)) < 0.000001;

    UPDATE offline_entries
    SET amount_minor = NULL,
        last_error_key = CASE
          WHEN last_error_key IS NULL OR last_error_key = 'legacy_amount_review_required'
            THEN 'legacy_amount_review_required'
          ELSE last_error_key
        END
    WHERE currency_code = 'JPY'
      AND (
        abs(amount) > 9007199254740991
        OR abs(amount - round(amount)) >= 0.000001
      );

    -- migration:12
    CREATE TABLE IF NOT EXISTS planning_payment_matches (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      transaction_id TEXT,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(transaction_id) REFERENCES finance_transactions(id)
    );

    CREATE INDEX IF NOT EXISTS idx_planning_payment_matches_status
      ON planning_payment_matches(status, updated_at DESC, id DESC);

    -- migration:13
    CREATE TABLE IF NOT EXISTS sms_import_queue (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      payload TEXT NOT NULL
    );

    -- migration:14
    CREATE TABLE IF NOT EXISTS voice_operation_journal (
      id TEXT PRIMARY KEY CHECK (id = 'singleton'),
      attempt_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision >= 0),
      payload TEXT NOT NULL
    );

    -- migration:15
    CREATE TABLE IF NOT EXISTS voice_batch_operations (
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision >= 0), payload TEXT NOT NULL
    );

  `);

    const applied = await transaction.getAllAsync<{ version: number }>(
      'SELECT version FROM schema_migrations ORDER BY version'
    );
    const appliedVersions = new Set(applied.map((row) => row.version));

    for (let version = 1; version <= CURRENT_SCHEMA_VERSION; version += 1) {
      if (appliedVersions.has(version)) continue;
      const sql = migrations.get(version);
      if (!sql) throw new Error(`missing schema migration ${version}`);
      await transaction.execAsync(sql);
      await transaction.runAsync(
        'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        version,
        Date.now()
      );
    }
  });
}

function parseMigrations(source: string): Map<number, string> {
  const migrations = new Map<number, string>();
  const parts = source.split(/-- migration:(\d+)/);
  for (let index = 1; index < parts.length; index += 2)
    migrations.set(Number(parts[index]), parts[index + 1].trim());
  return migrations;
}
