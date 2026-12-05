import { Hono } from 'hono';
import { now, one, query, run } from '../db.js';
import { writeGate } from '../gate.js';
import { attachImagesAndBoxes, type ItemRow } from './items.js';

interface AtelierLayoutRow {
  id: number;
  name: string;
  preset: string;
  canvas_w: number;
  canvas_h: number;
  bg_color: string;
  items_json: string;
  created_at: string;
  updated_at: string;
}

interface ShareRow {
  id: number;
  token: string;
  title: string;
  kind: 'shrine' | 'box' | 'atelier' | 'custom';
  target_ref: string;
  show_price: number;
  revoked: number;
  created_at: string;
}

function serializeLayout(r: AtelierLayoutRow) {
  let placements: unknown[] = [];
  try {
    const parsed = JSON.parse(r.items_json || '[]');
    if (Array.isArray(parsed)) placements = parsed;
  } catch {
    placements = [];
  }
  return {
    id: r.id,
    name: r.name,
    preset: r.preset,
    canvasW: r.canvas_w,
    canvasH: r.canvas_h,
    bgColor: r.bg_color,
    placements,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function serializeShare(r: ShareRow) {
  return {
    id: r.id,
    token: r.token,
    title: r.title,
    kind: r.kind,
    targetRef: r.target_ref,
    showPrice: Boolean(r.show_price),
    revoked: Boolean(r.revoked),
    createdAt: r.created_at,
  };
}

/** 严格脱敏外部分享 DTO：永远剥离备注、定尾款、条形码与盒子隐藏秘密 */
function redactSharedItem(it: Record<string, any>, showPrice: boolean) {
  return {
    id: it.id,
    name: it.name,
    series: it.series,
    character: it.character,
    type: it.type,
    status: it.status,
    condition: it.condition,
    quantity: it.quantity ?? 1,
    price: showPrice ? it.price : null,
    currency: it.currency,
    tags: it.tags,
    box: it.box ? { id: it.box.id, code: it.box.code, name: it.box.name, color: it.box.color } : null,
    images: it.images,
    createdAt: it.createdAt,
  };
}

function randomToken(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

/* ---------- 摆阵画布公开读路由 (/api/atelier) ---------- */
export const atelierPublicRoutes = new Hono<{ Bindings: Env }>();

atelierPublicRoutes.get('/', async (c) => {
  const rows = await query<AtelierLayoutRow>(
    c.env.DB,
    'SELECT * FROM atelier_layouts ORDER BY updated_at DESC, id DESC LIMIT 100',
  );
  return c.json({ layouts: rows.map(serializeLayout) });
});

atelierPublicRoutes.get('/:id', async (c) => {
  const row = await one<AtelierLayoutRow>(c.env.DB, 'SELECT * FROM atelier_layouts WHERE id = ?', Number(c.req.param('id')));
  if (!row) return c.json({ error: '摆阵方案不存在' }, 404);
  return c.json({ layout: serializeLayout(row) });
});

/* ---------- 摆阵画布写路由 (/api/write/atelier) ---------- */
export const atelierWriteRoutes = new Hono<{ Bindings: Env }>();
atelierWriteRoutes.use('*', writeGate);

atelierWriteRoutes.get('/', async (c) => {
  const rows = await query<AtelierLayoutRow>(
    c.env.DB,
    'SELECT * FROM atelier_layouts ORDER BY updated_at DESC, id DESC LIMIT 100',
  );
  return c.json({ layouts: rows.map(serializeLayout) });
});

atelierWriteRoutes.post('/', async (c) => {
  const b = await c.req.json().catch(() => ({} as Record<string, unknown>));
  const name = String(b.name ?? '').trim();
  if (!name) return c.json({ error: '方案名称不能为空' }, 400);
  const ts = now();
  const res = await run(
    c.env.DB,
    `INSERT INTO atelier_layouts (name, preset, canvas_w, canvas_h, bg_color, items_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    name,
    String(b.preset ?? 'a3-itabag'),
    Math.max(400, Math.min(2400, Number(b.canvasW ?? 1200) || 1200)),
    Math.max(400, Math.min(2400, Number(b.canvasH ?? 800) || 800)),
    String(b.bgColor ?? '#f6f5f0'),
    JSON.stringify(Array.isArray(b.placements) ? b.placements : []),
    ts,
    ts,
  );
  const created = await one<AtelierLayoutRow>(c.env.DB, 'SELECT * FROM atelier_layouts WHERE id = ?', res.lastInsertRowid);
  return c.json({ layout: serializeLayout(created!) }, 201);
});

atelierWriteRoutes.patch('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = await one<AtelierLayoutRow>(c.env.DB, 'SELECT * FROM atelier_layouts WHERE id = ?', id);
  if (!existing) return c.json({ error: '摆阵方案不存在' }, 404);
  const b = await c.req.json().catch(() => ({} as Record<string, unknown>));
  const name = String(b.name ?? existing.name).trim();
  if (!name) return c.json({ error: '方案名称不能为空' }, 400);
  await run(
    c.env.DB,
    `UPDATE atelier_layouts SET name = ?, preset = ?, canvas_w = ?, canvas_h = ?, bg_color = ?, items_json = ?, updated_at = ?
     WHERE id = ?`,
    name,
    String(b.preset ?? existing.preset),
    Math.max(400, Math.min(2400, Number(b.canvasW ?? existing.canvas_w) || existing.canvas_w)),
    Math.max(400, Math.min(2400, Number(b.canvasH ?? existing.canvas_h) || existing.canvas_h)),
    String(b.bgColor ?? existing.bg_color),
    b.placements !== undefined ? JSON.stringify(Array.isArray(b.placements) ? b.placements : []) : existing.items_json,
    now(),
    id,
  );
  const updated = await one<AtelierLayoutRow>(c.env.DB, 'SELECT * FROM atelier_layouts WHERE id = ?', id);
  return c.json({ layout: serializeLayout(updated!) });
});

atelierWriteRoutes.delete('/:id', async (c) => {
  const { changes } = await run(c.env.DB, 'DELETE FROM atelier_layouts WHERE id = ?', Number(c.req.param('id')));
  if (!changes) return c.json({ error: '摆阵方案不存在' }, 404);
  return c.json({ ok: true });
});

/* ---------- 分享管理写路由 (/api/write/shares) ---------- */
export const sharesWriteRoutes = new Hono<{ Bindings: Env }>();
sharesWriteRoutes.use('*', writeGate);

sharesWriteRoutes.get('/', async (c) => {
  const rows = await query<ShareRow>(c.env.DB, 'SELECT * FROM shares ORDER BY id DESC LIMIT 100');
  return c.json({ shares: rows.map(serializeShare) });
});

sharesWriteRoutes.post('/', async (c) => {
  const b = await c.req.json().catch(() => ({} as Record<string, unknown>));
  const kind = String(b.kind ?? '') as ShareRow['kind'];
  if (!['shrine', 'box', 'atelier', 'custom'].includes(kind)) {
    return c.json({ error: '不支持的分享类型' }, 400);
  }
  const title = String(b.title ?? '').trim() || 'Akasha 馆藏特展';
  const targetRef = String(b.targetRef ?? '').trim();
  const showPrice = b.showPrice ? 1 : 0;
  const token = randomToken();
  const ts = now();

  const res = await run(
    c.env.DB,
    'INSERT INTO shares (token, title, kind, target_ref, show_price, revoked, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    token, title, kind, targetRef, showPrice, ts,
  );
  const created = await one<ShareRow>(c.env.DB, 'SELECT * FROM shares WHERE id = ?', res.lastInsertRowid);
  return c.json({ share: serializeShare(created!) }, 201);
});

sharesWriteRoutes.delete('/:id', async (c) => {
  const { changes } = await run(c.env.DB, 'UPDATE shares SET revoked = 1 WHERE id = ?', Number(c.req.param('id')));
  if (!changes) return c.json({ error: '分享不存在' }, 404);
  return c.json({ ok: true });
});

/* ---------- 只读脱敏特展页公开路由 (/api/s/:token) ---------- */
export const sharePublicRoutes = new Hono<{ Bindings: Env }>();

sharePublicRoutes.get('/:token', async (c) => {
  const token = c.req.param('token').trim();
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(token)) return c.json({ error: '无效的分享链接' }, 404);
  const share = await one<ShareRow>(c.env.DB, 'SELECT * FROM shares WHERE token = ? AND revoked = 0', token);
  if (!share) return c.json({ error: '该展示链接不存在或已被主人撤回' }, 404);

  const showPrice = Boolean(share.show_price);
  let rawItems: ItemRow[] = [];
  let boxInfo: Record<string, unknown> | null = null;
  let atelierLayout: ReturnType<typeof serializeLayout> | null = null;

  if (share.kind === 'box') {
    const box = await one<Record<string, any>>(
      c.env.DB,
      'SELECT id, code, name, location, capacity, color, created_at FROM boxes WHERE code = ? OR id = ?',
      share.target_ref.toUpperCase(),
      Number(share.target_ref) || -1,
    );
    if (!box) return c.json({ error: '分享的收纳盒已移除' }, 404);
    boxInfo = {
      id: box.id, code: box.code, name: box.name, location: box.location,
      capacity: box.capacity, color: box.color, createdAt: box.created_at,
    };
    rawItems = await query<ItemRow>(
      c.env.DB,
      'SELECT * FROM items WHERE box_id = ? ORDER BY created_at DESC, id DESC LIMIT 500',
      box.id,
    );
  } else if (share.kind === 'shrine') {
    rawItems = await query<ItemRow>(
      c.env.DB,
      'SELECT * FROM items WHERE character = ? OR series = ? ORDER BY created_at DESC, id DESC LIMIT 500',
      share.target_ref,
      share.target_ref,
    );
  } else if (share.kind === 'atelier') {
    const row = await one<AtelierLayoutRow>(
      c.env.DB,
      'SELECT * FROM atelier_layouts WHERE id = ?',
      Number(share.target_ref) || -1,
    );
    if (!row) return c.json({ error: '分享的摆阵方案已移除' }, 404);
    atelierLayout = serializeLayout(row);
    const ids = [...new Set((atelierLayout.placements as Array<{ itemId?: number }>).map((p) => Number(p.itemId)).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length > 0) {
      const ph = `(${ids.map(() => '?').join(',')})`;
      rawItems = await query<ItemRow>(c.env.DB, `SELECT * FROM items WHERE id IN ${ph}`, ...ids);
    }
  } else if (share.kind === 'custom') {
    let ids: number[] = [];
    try {
      const parsed = JSON.parse(share.target_ref || '[]');
      if (Array.isArray(parsed)) ids = parsed.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    } catch {
      ids = [];
    }
    if (ids.length > 0) {
      const ph = `(${ids.map(() => '?').join(',')})`;
      rawItems = await query<ItemRow>(c.env.DB, `SELECT * FROM items WHERE id IN ${ph} ORDER BY id DESC`, ...ids);
    }
  }

  const attached = await attachImagesAndBoxes(c.env.DB, rawItems);
  const redactedItems = attached.map((it) => redactSharedItem(it, showPrice));

  return c.json({
    share: {
      title: share.title,
      kind: share.kind,
      targetRef: share.target_ref,
      showPrice,
      createdAt: share.created_at,
    },
    box: boxInfo,
    layout: atelierLayout,
    items: redactedItems,
  });
});
