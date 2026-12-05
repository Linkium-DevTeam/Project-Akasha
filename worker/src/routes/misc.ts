import { Hono } from 'hono';
import { one, query, run } from '../db.js';
import { writeGate } from '../gate.js';
import { createBox, createItem } from '../services.js';

export const miscRoutes = new Hono<{ Bindings: Env }>();

/** 随机对象名（Web Crypto，无需 node:crypto） */
const randomKey = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');

miscRoutes.use('/upload', writeGate); // 上传是写操作，走 /api/write/upload 时才放行

const MAX_OBJECT_BYTES = 12 * 1024 * 1024; // 浏览器端已压缩，单图 12MB 上限只是防御

/* ---------- 图片上传（浏览器已完成 WebP 压缩 + 取色，这里只存 R2 + 写索引） ---------- */

interface UploadMeta {
  width: number;
  height: number;
  palette: string[];
  dhash?: string;
}

miscRoutes.post('/upload', async (c) => {
  const body = await c.req.parseBody();
  let metas: UploadMeta[];
  try {
    metas = JSON.parse(String(body['meta'] ?? '[]'));
  } catch {
    return c.json({ error: 'meta 字段格式错误' }, 400);
  }
  if (!Array.isArray(metas) || metas.length === 0) return c.json({ error: '没有收到图片' }, 400);
  if (metas.length > 9) return c.json({ error: '一次最多 9 张' }, 400);

  const sortBase = Number(c.req.query('sort') ?? 0);
  const results = [];

  for (let i = 0; i < metas.length; i++) {
    const full = body[`full_${i}`];
    const thumb = body[`thumb_${i}`];
    if (typeof full !== 'object' || full === null || !('arrayBuffer' in full)) {
      return c.json({ error: `缺少第 ${i + 1} 张原图` }, 400);
    }
    if (typeof thumb !== 'object' || thumb === null || !('arrayBuffer' in thumb)) {
      return c.json({ error: `缺少第 ${i + 1} 张缩略图` }, 400);
    }
    if (!/^image\/(webp|png)$/.test(full.type)) {
      return c.json({ error: `不支持的类型：${full.type}` }, 400);
    }
    if (full.size > MAX_OBJECT_BYTES || thumb.size > MAX_OBJECT_BYTES) {
      return c.json({ error: '图片过大' }, 400);
    }

    const ext = full.type.includes('png') ? 'png' : 'webp';
    const key = `img_${Date.now().toString(36)}${randomKey()}.${ext}`;
    const thumbKey = `thumb_${key.replace(/^img_/, '')}`;

    // File 本身是合法的 R2PutValue：直传流式内容，不在 isolate 里整块缓冲
    await Promise.all([
      c.env.BUCKET.put(key, full, { httpMetadata: { contentType: full.type } }),
      c.env.BUCKET.put(thumbKey, thumb, { httpMetadata: { contentType: thumb.type } }),
    ]);

    const dhash = /^[0-9a-f]{16}$/i.test(String(metas[i].dhash ?? '')) ? String(metas[i].dhash).toLowerCase() : '';
    const { lastInsertRowid } = await run(
      c.env.DB,
      'INSERT INTO images (item_id, file, thumb, width, height, palette, dhash, sort, created_at) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)',
      key, thumbKey, Number(metas[i].width) || 0, Number(metas[i].height) || 0,
      JSON.stringify(metas[i].palette ?? []), dhash, sortBase + i, new Date().toISOString(),
    );
    results.push({
      id: lastInsertRowid,
      url: `/images/${key}`,
      thumbUrl: `/images/${thumbKey}`,
      width: metas[i].width,
      height: metas[i].height,
      palette: metas[i].palette ?? [],
      dhash,
    });
  }
  return c.json({ images: results }, 201);
});

/* ---------- 图片静态服务（R2 直读 + 强缓存，挂根路径 /images） ---------- */

export const imageRoutes = new Hono<{ Bindings: Env }>();

imageRoutes.get('/images/:name', async (c) => {
  const name = c.req.param('name');
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) return c.text('Bad Request', 400);
  const obj = await c.env.BUCKET.get(name);
  if (!obj) return c.text('Not Found', 404);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Content-Type', obj.httpMetadata?.contentType ?? 'image/webp');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('ETag', obj.httpEtag);
  return c.body(obj.body, 200, Object.fromEntries(headers));
});

/* ---------- 盒码解析（Aether Lens 扫码目标） ---------- */

miscRoutes.get('/resolve/:code', async (c) => {
  const code = c.req.param('code').trim().toUpperCase();
  const box = await one(c.env.DB, 'SELECT id, code, name, location FROM boxes WHERE code = ?', code);
  if (!box) return c.json({ error: '未找到该盒码' }, 404);
  return c.json({ box });
});

/* ---------- JSON 备份增量恢复（受 writeGate 保护） ---------- */

miscRoutes.use('/import', writeGate);

miscRoutes.post('/import', async (c) => {
  const b = await c.req.json<{ boxes?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }>().catch(() => ({} as { boxes?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }));
  const rawBoxes = Array.isArray(b.boxes) ? b.boxes.slice(0, 100) : [];
  const rawItems = Array.isArray(b.items) ? b.items.slice(0, 500) : [];

  const existingBoxes = await query<{ id: number; code: string }>(c.env.DB, 'SELECT id, code FROM boxes');
  const boxMap = new Map(existingBoxes.map((bx) => [bx.code.toUpperCase(), bx.id]));
  let importedBoxes = 0;

  for (const bx of rawBoxes) {
    const code = String(bx.code ?? '').trim().toUpperCase();
    const name = String(bx.name ?? '').trim();
    if (!name) continue;
    if (code && boxMap.has(code)) continue;
    try {
      const created = await createBox(c.env, {
        code: code || undefined,
        name,
        location: String(bx.location ?? ''),
        capacity: Number(bx.capacity ?? 0) || 0,
        color: String(bx.color ?? '#3b5bdb'),
      });
      boxMap.set(String(created.code).toUpperCase(), Number(created.id));
      importedBoxes++;
    } catch {
      // Skip invalid or colliding box codes safely.
    }
  }

  const existingItems = await query<{ name: string; series: string; character: string; type: string }>(
    c.env.DB,
    'SELECT name, series, character, type FROM items',
  );
  const existingKeys = new Set(existingItems.map((it) => `${it.name}|${it.series}|${it.character}|${it.type}`));

  let importedItems = 0;
  let skippedItems = 0;
  for (const it of rawItems) {
    const name = String(it.name ?? '').trim();
    if (!name) continue;
    const series = String(it.series ?? '').trim();
    const character = String(it.character ?? '').trim();
    const type = String(it.type ?? 'badge');
    const key = `${name}|${series}|${character}|${type}`;
    if (existingKeys.has(key)) {
      skippedItems++;
      continue;
    }

    const boxObj = (it.box && typeof it.box === 'object' ? it.box : null) as { code?: string } | null;
    const targetCode = String(boxObj?.code ?? '').trim().toUpperCase();
    let boxId = targetCode ? boxMap.get(targetCode) ?? null : null;
    if (!boxId && boxObj?.code && String((boxObj as any).name ?? '').trim()) {
      try {
        const autoBox = await createBox(c.env, {
          code: targetCode,
          name: String((boxObj as any).name).trim(),
          location: String((boxObj as any).location ?? ''),
          color: String((boxObj as any).color ?? '#3b5bdb'),
        });
        boxId = Number(autoBox.id);
        boxMap.set(targetCode, boxId);
        importedBoxes++;
      } catch {
        boxId = null;
      }
    }

    await createItem(c.env, {
      name,
      series,
      character,
      type,
      status: String(it.status ?? 'owned'),
      condition: String(it.condition ?? 'mint'),
      quantity: Math.max(1, Math.floor(Number(it.quantity ?? 1) || 1)),
      price: it.price == null ? null : Number(it.price),
      deposit: it.deposit == null ? null : Number(it.deposit),
      balance: it.balance == null ? null : Number(it.balance),
      dueMonth: String(it.dueMonth ?? ''),
      currency: String(it.currency ?? 'CNY'),
      purchasedAt: String(it.purchasedAt ?? ''),
      notes: String(it.notes ?? ''),
      barcode: String(it.barcode ?? ''),
      tags: Array.isArray(it.tags) ? it.tags.map((t) => String(t)) : [],
      boxId,
      imageIds: [],
    });
    existingKeys.add(key);
    importedItems++;
  }

  return c.json({ importedBoxes, importedItems, skippedItems }, 201);
});

/* ---------- 统计 ---------- */

miscRoutes.get('/stats', async (c) => {
  const items = (await one<{ c: number }>(c.env.DB, "SELECT COUNT(*) AS c FROM items WHERE status != 'wished'"))!.c;
  const totalQty = (await one<{ q: number | null }>(c.env.DB, "SELECT SUM(COALESCE(quantity, 1)) AS q FROM items WHERE status != 'wished'"))?.q ?? 0;
  const boxes = (await one<{ c: number }>(c.env.DB, 'SELECT COUNT(*) AS c FROM boxes'))!.c;
  const value = (await one<{ v: number | null }>(c.env.DB, "SELECT SUM(COALESCE(price, 0) * COALESCE(quantity, 1)) AS v FROM items WHERE status = 'owned'"))?.v ?? 0;
  const orderedCount = (await one<{ c: number }>(c.env.DB, "SELECT COUNT(*) AS c FROM items WHERE status = 'ordered'"))!.c;
  const pendingBalance = (await one<{ b: number | null }>(c.env.DB, "SELECT SUM(COALESCE(balance, 0) * COALESCE(quantity, 1)) AS b FROM items WHERE status = 'ordered'"))?.b ?? 0;
  const byType = await query<{ type: string; c: number }>(c.env.DB, 'SELECT type, COUNT(*) AS c FROM items GROUP BY type');
  const recent = (await query<{ id: number }>(c.env.DB, 'SELECT id FROM items ORDER BY created_at DESC, id DESC LIMIT 6')).map((r) => r.id);
  return c.json({
    items,
    totalQty: totalQty ?? 0,
    boxes,
    value: value ?? 0,
    orderedCount,
    pendingBalance: pendingBalance ?? 0,
    byType: byType.map((r) => ({ type: r.type, count: r.c })),
    recent,
  });
});
