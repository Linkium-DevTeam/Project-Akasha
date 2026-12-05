-- Project Akasha · 0003 Vault Pro (复数数量 / 预售定尾款 / 视觉指纹 / 摆阵画布 / 只读分享)

ALTER TABLE items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE items ADD COLUMN deposit REAL;
ALTER TABLE items ADD COLUMN balance REAL;
ALTER TABLE items ADD COLUMN due_month TEXT NOT NULL DEFAULT '';

ALTER TABLE images ADD COLUMN dhash TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_images_dhash ON images(dhash);

CREATE TABLE IF NOT EXISTS atelier_layouts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  preset     TEXT NOT NULL DEFAULT 'a3-itabag',
  canvas_w   INTEGER NOT NULL DEFAULT 1200,
  canvas_h   INTEGER NOT NULL DEFAULT 800,
  bg_color   TEXT NOT NULL DEFAULT '#f6f5f0',
  items_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shares (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token      TEXT NOT NULL UNIQUE,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL,
  target_ref TEXT NOT NULL DEFAULT '',
  show_price INTEGER NOT NULL DEFAULT 0,
  revoked    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shares_token ON shares(token);
