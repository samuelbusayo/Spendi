PRAGMA foreign_keys=ON;
BEGIN;
CREATE TABLE users(id TEXT PRIMARY KEY NOT NULL, prefs TEXT NOT NULL CHECK(json_valid(prefs)));
CREATE TABLE accounts(id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES users, bank TEXT NOT NULL, mask TEXT, alias TEXT NOT NULL, currency TEXT NOT NULL CHECK(length(currency)=3), kind TEXT NOT NULL, owned INTEGER NOT NULL CHECK(owned IN(0,1)), included INTEGER NOT NULL CHECK(included IN(0,1)), archived_at TEXT, UNIQUE(owner,id,bank,currency));
CREATE TABLE connections(id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES users, channel TEXT NOT NULL, consent_at TEXT, revoked_at TEXT, cursor TEXT, synced_at TEXT);
CREATE TABLE batches(id TEXT PRIMARY KEY NOT NULL, conn TEXT NOT NULL REFERENCES connections, digest TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN('staged','committed','failed')), created TEXT NOT NULL, UNIQUE(conn,digest));
CREATE TABLE sources(id TEXT PRIMARY KEY NOT NULL,batch TEXT NOT NULL REFERENCES batches, source_key TEXT NOT NULL UNIQUE, evidence TEXT NOT NULL CHECK(json_valid(evidence)), parser TEXT NOT NULL);
CREATE TABLE categories(id TEXT PRIMARY KEY NOT NULL,label TEXT NOT NULL UNIQUE,parent TEXT REFERENCES categories);
CREATE TABLE rules(id TEXT PRIMARY KEY NOT NULL,account TEXT REFERENCES accounts, pattern TEXT NOT NULL, category TEXT NOT NULL REFERENCES categories, rank INTEGER NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN(0,1)));
CREATE TABLE tx(
id TEXT NOT NULL PRIMARY KEY,
owner TEXT NOT NULL,
account TEXT NOT NULL,
bank TEXT NOT NULL,
mask TEXT,
amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9007199254740991),
currency TEXT NOT NULL,
direction TEXT NOT NULL CHECK(direction IN ('credit', 'debit', 'unresolved')),
purpose TEXT NOT NULL CHECK(purpose IN ('earned', 'other', 'expense', 'internal', 'external_unknown', 'save', 'unsave', 'invest', 'divest', 'loan', 'principal', 'fee', 'refund', 'reversal', 'cash_out', 'cash_in', 'opening', 'unknown')),
occurred TEXT NOT NULL,
precision TEXT NOT NULL CHECK(precision IN ('day', 'minute', 'second')),
received TEXT,
imported TEXT NOT NULL,
original TEXT,
normalized TEXT,
user_note TEXT,
merchant TEXT,
category TEXT REFERENCES categories,
subcategory TEXT,
category_score INTEGER NOT NULL CHECK(category_score BETWEEN 0 AND 100),
detection_score INTEGER NOT NULL CHECK(detection_score BETWEEN 0 AND 100),
status TEXT NOT NULL CHECK(status IN ('pending', 'posted', 'failed', 'void')),
ref TEXT,
balance INTEGER CHECK(balance BETWEEN -9007199254740991 AND 9007199254740991),
narration TEXT NOT NULL CHECK(narration IN ('missing', 'unrecognised', 'present', 'supplied')),
review TEXT NOT NULL CHECK(review IN ('open', 'closed', 'later')),
reconciliation TEXT NOT NULL CHECK(reconciliation IN ('single', 'matched', 'candidate', 'conflict')),
transfer_id TEXT,
adjusts TEXT REFERENCES tx,
parser TEXT NOT NULL,
correction TEXT,
created TEXT NOT NULL,
updated TEXT NOT NULL,
deleted TEXT,
excluded INTEGER NOT NULL CHECK(excluded BETWEEN 0 AND 1),
essential INTEGER CHECK(essential BETWEEN 0 AND 1),
FOREIGN KEY(owner,account,bank,currency) REFERENCES accounts(owner,id,bank,currency)
) STRICT;
CREATE INDEX tx_period ON tx(currency,occurred);
CREATE INDEX tx_match ON tx(account,amount,direction,occurred);
CREATE INDEX tx_ref ON tx(account,ref);
CREATE TABLE tx_sources(source TEXT PRIMARY KEY NOT NULL REFERENCES sources, transaction_id TEXT NOT NULL REFERENCES tx);
CREATE INDEX provenance ON tx_sources(transaction_id);
CREATE TABLE links(a TEXT NOT NULL REFERENCES tx,b TEXT NOT NULL REFERENCES tx,kind TEXT NOT NULL,score INTEGER CHECK(score BETWEEN 0 AND 100),state TEXT NOT NULL, PRIMARY KEY(a,b,kind),CHECK(a<>b));
CREATE TABLE events(id TEXT PRIMARY KEY NOT NULL,subject TEXT NOT NULL,action TEXT NOT NULL,at TEXT NOT NULL,delta TEXT CHECK(json_valid(delta)));
CREATE TABLE reviews(id TEXT PRIMARY KEY NOT NULL,source TEXT REFERENCES sources,item TEXT REFERENCES tx,reason TEXT NOT NULL,state TEXT NOT NULL,until_at TEXT,CHECK(source IS NOT NULL OR item IS NOT NULL));
CREATE INDEX queue ON reviews(state,until_at);
CREATE TABLE snapshots(account TEXT NOT NULL REFERENCES accounts,at TEXT NOT NULL,amount INTEGER NOT NULL,origin TEXT NOT NULL,confirmed INTEGER NOT NULL CHECK(confirmed IN(0,1)),PRIMARY KEY(account,at,origin));
CREATE TABLE schedule(id TEXT PRIMARY KEY NOT NULL,account TEXT REFERENCES accounts,kind TEXT NOT NULL CHECK(kind IN('bill','income')), label TEXT NOT NULL,due TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),state TEXT NOT NULL,cadence TEXT,related TEXT REFERENCES tx);
CREATE INDEX due_dates ON schedule(state,due);
CREATE TABLE budgets(id TEXT PRIMARY KEY NOT NULL,category TEXT REFERENCES categories,start TEXT NOT NULL,end TEXT NOT NULL,cap INTEGER NOT NULL CHECK(cap>0),roll INTEGER NOT NULL DEFAULT 0,CHECK(end>start));
CREATE TABLE goals(id TEXT PRIMARY KEY NOT NULL,label TEXT NOT NULL,target INTEGER NOT NULL CHECK(target>0),initial INTEGER NOT NULL CHECK(initial>=0),start TEXT NOT NULL,deadline TEXT NOT NULL,priority INTEGER NOT NULL,account TEXT REFERENCES accounts,bill TEXT UNIQUE REFERENCES schedule,dates TEXT NOT NULL CHECK(json_valid(dates)),state TEXT NOT NULL,CHECK(deadline>=start));
CREATE TABLE contributions(id TEXT PRIMARY KEY NOT NULL,goal TEXT NOT NULL REFERENCES goals,at TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount<>0),item TEXT UNIQUE REFERENCES tx);
CREATE TABLE insights(id TEXT PRIMARY KEY NOT NULL,dedupe TEXT NOT NULL UNIQUE,payload TEXT NOT NULL CHECK(json_valid(payload)),expires TEXT NOT NULL,feedback TEXT);
CREATE TABLE notices(id TEXT PRIMARY KEY NOT NULL,dedupe TEXT NOT NULL UNIQUE,route TEXT NOT NULL,due TEXT NOT NULL,state TEXT NOT NULL,insight TEXT REFERENCES insights);
CREATE TABLE migrations(version INTEGER PRIMARY KEY, applied TEXT NOT NULL);
CREATE VIEW posted AS SELECT t.* FROM tx t JOIN accounts a ON t.account=a.id WHERE t.status='posted' AND t.excluded=0 AND t.deleted IS NULL AND t.reconciliation NOT IN('candidate','conflict') AND a.included=1;
CREATE VIEW flows AS SELECT t.*,substr(t.occurred,1,10) day,coalesce(o.category,t.category,'Unknown') bucket,coalesce(o.merchant,t.merchant,'Unknown') vendor,
CASE WHEN t.purpose IN('expense','fee') THEN t.amount WHEN t.purpose IN('refund','reversal') AND o.purpose IN('expense','fee') THEN -t.amount ELSE 0 END spend,
CASE WHEN t.purpose IN('earned','other') THEN t.amount WHEN t.purpose='reversal' AND o.purpose IN('earned','other') THEN -t.amount ELSE 0 END income
FROM posted t LEFT JOIN posted o ON o.id=t.adjusts;
COMMIT;
