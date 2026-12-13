import type { LedgerDatabase } from './connection';

export const migrations = [
  `CREATE TABLE profiles (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('guest','email')),
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX single_guest ON profiles(kind) WHERE kind = 'guest';
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), name TEXT NOT NULL,
    currency TEXT NOT NULL, balance_kobo INTEGER CHECK(balance_kobo IS NULL OR (typeof(balance_kobo) = 'integer' AND abs(balance_kobo) <= 9007199254740991)), balance_as_of TEXT,
    UNIQUE(profile_id, id), UNIQUE(profile_id, name, currency)
  );
  CREATE TABLE sources (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id),
    kind TEXT NOT NULL CHECK(kind IN ('manual','csv','pdf','sms','gmail')),
    name TEXT NOT NULL, last_sync_at TEXT, sync_cursor TEXT, enabled INTEGER NOT NULL DEFAULT 1,
    UNIQUE(profile_id, id)
  );
  CREATE UNIQUE INDEX manual_source ON sources(profile_id, kind) WHERE kind = 'manual';
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), account_id TEXT,
    date TEXT NOT NULL, direction TEXT CHECK(direction IN ('credit','debit')),
    amount_kobo INTEGER NOT NULL CHECK(typeof(amount_kobo) = 'integer' AND amount_kobo > 0 AND amount_kobo <= 9007199254740991),
    currency TEXT NOT NULL, status TEXT CHECK(status IN ('posted','pending','failed','reversed')),
    reference TEXT, narration TEXT, purpose TEXT CHECK(purpose IN ('income','expense','fee','own_transfer','loan','savings','refund','reversal')), category TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(profile_id,id), FOREIGN KEY(profile_id,account_id) REFERENCES accounts(profile_id,id)
  );
  CREATE INDEX transactions_profile_date ON transactions(profile_id, date DESC);
  CREATE TABLE transaction_sources (
    profile_id TEXT NOT NULL, source_id TEXT NOT NULL, source_key TEXT NOT NULL, transaction_id TEXT NOT NULL,
    PRIMARY KEY(profile_id,source_id,source_key),
    FOREIGN KEY(profile_id,source_id) REFERENCES sources(profile_id,id),
    FOREIGN KEY(profile_id,transaction_id) REFERENCES transactions(profile_id,id)
  );
  CREATE TABLE reviews (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), transaction_id TEXT NOT NULL,
    reason TEXT NOT NULL, resolved_at TEXT, created_at TEXT NOT NULL,
    FOREIGN KEY(profile_id,transaction_id) REFERENCES transactions(profile_id,id),
    UNIQUE(transaction_id,reason)
  );
  CREATE TABLE bills (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), name TEXT NOT NULL,
    amount_kobo INTEGER NOT NULL CHECK(typeof(amount_kobo) = 'integer' AND amount_kobo > 0 AND amount_kobo <= 9007199254740991), currency TEXT NOT NULL,
    due_date TEXT NOT NULL, recurrence TEXT, paid_transaction_id TEXT,
    FOREIGN KEY(profile_id,paid_transaction_id) REFERENCES transactions(profile_id,id)
  );
  CREATE TABLE goals (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), name TEXT NOT NULL,
    target_kobo INTEGER NOT NULL CHECK(typeof(target_kobo) = 'integer' AND target_kobo > 0 AND target_kobo <= 9007199254740991), currency TEXT NOT NULL,
    deadline TEXT NOT NULL, schedule_json TEXT NOT NULL DEFAULT '[]', UNIQUE(profile_id,id)
  );
  CREATE TABLE contributions (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), goal_id TEXT NOT NULL,
    amount_kobo INTEGER NOT NULL CHECK(typeof(amount_kobo) = 'integer' AND amount_kobo != 0 AND abs(amount_kobo) <= 9007199254740991), date TEXT NOT NULL, transaction_id TEXT,
    FOREIGN KEY(profile_id,goal_id) REFERENCES goals(profile_id,id),
    FOREIGN KEY(profile_id,transaction_id) REFERENCES transactions(profile_id,id)
  );
  CREATE TABLE preferences (
    profile_id TEXT NOT NULL REFERENCES profiles(id), key TEXT NOT NULL, value_json TEXT NOT NULL,
    PRIMARY KEY(profile_id,key)
  );`,
  // v2: persistent corrections, learned rules, cross-source/refund links, goal plans, notification inbox.
  `ALTER TABLE transactions ADD COLUMN user_edited INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE transactions ADD COLUMN deferred_until TEXT;
  ALTER TABLE transactions ADD COLUMN classified_by TEXT;
  CREATE INDEX transactions_reference ON transactions(profile_id, reference) WHERE reference IS NOT NULL;
  CREATE TABLE category_rules (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), pattern TEXT NOT NULL,
    direction TEXT NOT NULL CHECK(direction IN ('credit','debit','any')),
    purpose TEXT NOT NULL CHECK(purpose IN ('income','expense','fee','own_transfer','loan','savings','refund','reversal')),
    category TEXT, created_at TEXT NOT NULL, UNIQUE(profile_id, pattern, direction)
  );
  CREATE TABLE transaction_links (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id),
    transaction_id TEXT NOT NULL, target_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('refund','reversal','own_transfer')),
    status TEXT NOT NULL CHECK(status IN ('suggested','confirmed','rejected')), created_at TEXT NOT NULL,
    UNIQUE(profile_id, transaction_id, target_id),
    FOREIGN KEY(profile_id,transaction_id) REFERENCES transactions(profile_id,id),
    FOREIGN KEY(profile_id,target_id) REFERENCES transactions(profile_id,id)
  );
  ALTER TABLE goals ADD COLUMN kind TEXT NOT NULL DEFAULT 'custom' CHECK(kind IN ('custom','rent'));
  ALTER TABLE goals ADD COLUMN recurrence TEXT CHECK(recurrence IS NULL OR recurrence IN ('yearly'));
  ALTER TABLE goals ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','archived'));
  ALTER TABLE goals ADD COLUMN created_at TEXT;
  ALTER TABLE goals ADD COLUMN source_transaction_id TEXT;
  CREATE UNIQUE INDEX contributions_transaction ON contributions(profile_id, transaction_id) WHERE transaction_id IS NOT NULL;
  CREATE TABLE notifications (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), kind TEXT NOT NULL, dedupe_key TEXT NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, public_body TEXT NOT NULL, transaction_id TEXT, goal_id TEXT,
    created_at TEXT NOT NULL, delivered_at TEXT, read_at TEXT, UNIQUE(profile_id, dedupe_key)
  );`,
  // v3: Insights gist history. Each row keeps the story and a metrics snapshot for later comparison.
  `CREATE TABLE insight_briefs (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id), created_at TEXT NOT NULL,
    scope TEXT NOT NULL CHECK(scope IN ('week','month','quarter','year')), period_from TEXT NOT NULL, period_to TEXT NOT NULL,
    tone TEXT NOT NULL CHECK(tone IN ('pidgin','english')), source TEXT NOT NULL CHECK(source IN ('ai','offline')), model TEXT,
    story_json TEXT NOT NULL, metrics_json TEXT NOT NULL
  );
  CREATE INDEX insight_briefs_profile ON insight_briefs(profile_id, created_at DESC);`,
  // Preserve the original transaction instant and recipient separately from a description.
  `ALTER TABLE transactions ADD COLUMN gmail_at TEXT;
  ALTER TABLE transactions ADD COLUMN counterparty TEXT;
  ALTER TABLE transactions ADD COLUMN category_score REAL;
  CREATE INDEX gmail_age ON transactions(profile_id,gmail_at) WHERE gmail_at IS NOT NULL AND user_edited=0;`,
  // When the AI sorter last answered for a row, so each older Gmail debit is sent at most once.
  `ALTER TABLE transactions ADD COLUMN ai_checked_at TEXT;`,
];

export async function migrate(db: LedgerDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  await db.transactionAsync(async tx => {
    const row = await tx.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const version = row?.user_version ?? 0;
    if (version > migrations.length) throw new Error('This database requires a newer version of Spendi.');
    for (let index = version; index < migrations.length; index++) {
      await tx.execAsync(migrations[index]!);
      await tx.execAsync(`PRAGMA user_version = ${index + 1}`);
    }
  });
}
