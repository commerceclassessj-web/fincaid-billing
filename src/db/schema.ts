// Each firm is one SQLite database. Migrations run in order and the applied
// version is kept in PRAGMA user_version.
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE parties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'customer',          -- customer | supplier | both
    reg_type TEXT NOT NULL DEFAULT 'unregistered',  -- regular | composition | unregistered | sez | overseas
    gstin TEXT, legal_name TEXT, state_code TEXT,
    address TEXT, city TEXT, pincode TEXT, phone TEXT, email TEXT, pan TEXT,
    opening_balance REAL NOT NULL DEFAULT 0,        -- positive = receivable (Dr), negative = payable (Cr)
    credit_days INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'goods',             -- goods | service
    hsn TEXT, unit TEXT NOT NULL DEFAULT 'PCS',
    gst_rate REAL NOT NULL DEFAULT 0, cess_rate REAL NOT NULL DEFAULT 0,
    sale_price REAL NOT NULL DEFAULT 0, purchase_price REAL NOT NULL DEFAULT 0, mrp REAL,
    price_incl_tax INTEGER NOT NULL DEFAULT 0,
    opening_stock REAL NOT NULL DEFAULT 0, low_stock REAL NOT NULL DEFAULT 0,
    track_stock INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE vouchers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,          -- sale | purchase | sale_return | purchase_return | quotation | proforma | challan
    number TEXT NOT NULL,
    seq INTEGER,                 -- numeric part, for gap detection
    fy TEXT NOT NULL,
    date TEXT NOT NULL,
    party_id INTEGER REFERENCES parties(id),
    party_snapshot TEXT,         -- JSON copy of party details at billing time
    place_of_supply TEXT,
    reverse_charge INTEGER NOT NULL DEFAULT 0,
    tax_mode TEXT NOT NULL,      -- intra | inter | none
    status TEXT NOT NULL DEFAULT 'active',  -- active | cancelled
    taxable REAL NOT NULL DEFAULT 0, cgst REAL NOT NULL DEFAULT 0, sgst REAL NOT NULL DEFAULT 0,
    igst REAL NOT NULL DEFAULT 0, cess REAL NOT NULL DEFAULT 0, round_off REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    paid REAL NOT NULL DEFAULT 0, payment_mode TEXT,
    ref_no TEXT, ref_date TEXT,  -- supplier bill no for purchases / original invoice for returns
    notes TEXT, extra TEXT,      -- JSON: vehicle no, transport, custom fields
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX ux_voucher_number ON vouchers(type, fy, number);

  CREATE TABLE voucher_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    voucher_id INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
    item_id INTEGER REFERENCES items(id),
    description TEXT NOT NULL, hsn TEXT, unit TEXT,
    qty REAL NOT NULL DEFAULT 0, rate REAL NOT NULL DEFAULT 0, discount_pct REAL NOT NULL DEFAULT 0,
    price_incl_tax INTEGER NOT NULL DEFAULT 0,
    gst_rate REAL NOT NULL DEFAULT 0, cess_rate REAL NOT NULL DEFAULT 0,
    taxable REAL NOT NULL DEFAULT 0, cgst REAL NOT NULL DEFAULT 0, sgst REAL NOT NULL DEFAULT 0,
    igst REAL NOT NULL DEFAULT 0, cess REAL NOT NULL DEFAULT 0, amount REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX ix_lines_voucher ON voucher_lines(voucher_id);
  CREATE INDEX ix_lines_item ON voucher_lines(item_id);

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (datetime('now')),
    action TEXT NOT NULL, entity TEXT NOT NULL, entity_id INTEGER, detail TEXT
  );
  `,
]

// v2: invoice series, bill discount, other charges, due date
MIGRATIONS.push(`
  ALTER TABLE vouchers ADD COLUMN series TEXT NOT NULL DEFAULT 'main';
  ALTER TABLE vouchers ADD COLUMN period TEXT;
  ALTER TABLE vouchers ADD COLUMN bill_discount REAL NOT NULL DEFAULT 0;
  ALTER TABLE vouchers ADD COLUMN bill_discount_pct REAL NOT NULL DEFAULT 0;
  ALTER TABLE vouchers ADD COLUMN due_date TEXT;
  ALTER TABLE vouchers ADD COLUMN source_id INTEGER;
  ALTER TABLE voucher_lines ADD COLUMN kind TEXT NOT NULL DEFAULT 'item';
  ALTER TABLE voucher_lines ADD COLUMN gross REAL NOT NULL DEFAULT 0;
  ALTER TABLE voucher_lines ADD COLUMN mrp REAL;
  ALTER TABLE voucher_lines ADD COLUMN source_line_id INTEGER;
  UPDATE vouchers SET period = fy;
  UPDATE voucher_lines SET gross = taxable;
  CREATE INDEX ix_vouchers_series ON vouchers(type, series, period, seq);
`)

// v3: accounts (ledgers + double-entry postings), e-invoice/e-way data
MIGRATIONS.push(`
  CREATE TABLE ledgers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    group_code TEXT NOT NULL,
    opening_balance REAL NOT NULL DEFAULT 0,   -- positive = Dr, negative = Cr
    sys TEXT UNIQUE,                           -- fixed system ledgers: cash, bank, sales, out_cgst ...
    note TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE postings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    voucher_id INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    acct TEXT NOT NULL,                        -- P<party id> or L<ledger id>
    amount REAL NOT NULL,                      -- positive = Dr, negative = Cr
    note TEXT,
    line_no INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX ix_post_acct ON postings(acct, date);
  CREATE INDEX ix_post_voucher ON postings(voucher_id);
  ALTER TABLE vouchers ADD COLUMN einv TEXT;   -- JSON: irn, ack no/date, signed QR, e-way bill no/date
  CREATE INDEX ix_vouchers_source ON vouchers(source_id);
`)

// v4: optional item features: barcode, second unit, batch and expiry
MIGRATIONS.push(`
  ALTER TABLE items ADD COLUMN barcode TEXT;
  ALTER TABLE items ADD COLUMN alt_unit TEXT;
  ALTER TABLE items ADD COLUMN alt_factor REAL;     -- 1 alt unit = alt_factor base units
  CREATE INDEX ix_items_barcode ON items(barcode);
  ALTER TABLE voucher_lines ADD COLUMN batch_no TEXT;
  ALTER TABLE voucher_lines ADD COLUMN expiry TEXT;  -- YYYY-MM
  ALTER TABLE voucher_lines ADD COLUMN unit_factor REAL NOT NULL DEFAULT 1;   -- base units per line unit
`)
