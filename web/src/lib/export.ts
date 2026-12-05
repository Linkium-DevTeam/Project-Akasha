import type { Item, ItemStatus } from '../types';
import { CONDITION_LABEL, STATUS_LABEL, TYPE_LABEL } from '../types';
import { fmtDate, fmtMoney } from '../hooks';

/**
 * Builds a complete PATCH payload for `api.items.update` so partial edits
 * (like quick-move or status changes) preserve all existing fields required by the API.
 */
export function buildItemUpdatePayload(
  item: Item,
  patch: Partial<{
    boxId: number | null;
    status: ItemStatus;
    quantity: number;
    price: number | null;
    deposit: number | null;
    balance: number | null;
    dueMonth: string;
  }> = {},
) {
  return {
    name: item.name,
    series: item.series,
    character: item.character,
    type: item.type,
    status: patch.status ?? item.status,
    condition: item.condition,
    quantity: patch.quantity ?? item.quantity ?? 1,
    price: patch.price !== undefined ? patch.price : item.price,
    deposit: patch.deposit !== undefined ? patch.deposit : (item.deposit ?? null),
    balance: patch.balance !== undefined ? patch.balance : (item.balance ?? null),
    dueMonth: patch.dueMonth !== undefined ? patch.dueMonth : (item.dueMonth ?? ''),
    currency: item.currency,
    purchasedAt: item.purchasedAt,
    notes: item.notes,
    barcode: item.barcode,
    tags: item.tags,
    boxId: patch.boxId !== undefined ? patch.boxId : item.boxId,
    imageIds: item.images.map((im) => im.id),
  };
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports items as UTF-8 BOM CSV compatible with Microsoft Excel.
 */
export function exportItemsCsv(items: Item[], filename?: string): void {
  const headers = [
    '编号',
    '名称',
    '系列',
    '角色',
    '类型',
    '状态',
    '成色',
    '数量',
    '单价',
    '定金',
    '尾款',
    '预计补款月',
    '币种',
    '购入日期',
    '收纳盒码',
    '收纳盒名称',
    '条形码',
    '标签',
    '备注',
    '收录时间',
  ];

  const rows = items.map((it) => [
    `NO.${String(it.id).padStart(4, '0')}`,
    it.name,
    it.series,
    it.character,
    TYPE_LABEL[it.type] ?? it.type,
    STATUS_LABEL[it.status] ?? it.status,
    CONDITION_LABEL[it.condition] ?? it.condition,
    it.quantity ?? 1,
    it.price ?? '',
    it.deposit ?? '',
    it.balance ?? '',
    it.dueMonth ?? '',
    it.currency,
    it.purchasedAt ? it.purchasedAt.slice(0, 10) : '',
    it.box?.code ?? '',
    it.box?.name ?? '',
    it.barcode,
    it.tags.join(' | '),
    it.notes,
    it.createdAt,
  ]);

  const csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const date = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, filename ?? `akasha-archive-${date}.csv`);
}

/**
 * Exports items as formatted JSON backup.
 */
export function exportItemsJson(items: Item[], filename?: string, boxes?: unknown[]): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    count: items.length,
    ...(boxes ? { boxes } : {}),
    items,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const date = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, filename ?? `akasha-archive-${date}.json`);
}

function loadCanvasImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * Renders a 900x1200 collectible showcase card PNG onto an HTML canvas and returns its Blob.
 */
export async function generateShowcaseCardPng(item: Item, accentHex = '#5f78f0'): Promise<Blob> {
  const W = 900;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 渲染');

  const dark = document.documentElement.matches(':has(> head > meta[name="color-scheme"][content="dark"])') ||
    (!document.documentElement.matches(':has(> head > meta[name="color-scheme"][content="light"])') &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  if (dark) {
    bg.addColorStop(0, '#0c0d11');
    bg.addColorStop(0.55, '#12141a');
    bg.addColorStop(1, '#0c0d11');
  } else {
    bg.addColorStop(0, '#f6f5f0');
    bg.addColorStop(0.55, '#ffffff');
    bg.addColorStop(1, '#efede4');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ambient accent glow
  const glow = ctx.createRadialGradient(W * 0.25, H * 0.18, 20, W * 0.25, H * 0.18, 560);
  glow.addColorStop(0, `${accentHex}28`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  const pad = 44;
  drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 20);
  ctx.fillStyle = dark ? 'rgba(20, 22, 28, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(20, 22, 27, 0.14)';
  ctx.stroke();

  // Header strip inside card
  const innerX = pad + 36;
  const innerW = W - (pad + 36) * 2;
  ctx.font = '700 20px ui-monospace, Consolas, monospace';
  ctx.fillStyle = accentHex;
  ctx.fillText(`NO.${String(item.id).padStart(4, '0')}`, innerX, pad + 56);

  ctx.textAlign = 'right';
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillStyle = dark ? '#9fb0d4' : '#5d6984';
  ctx.fillText(`${TYPE_LABEL[item.type]} · ${STATUS_LABEL[item.status]}`, innerX + innerW, pad + 56);
  ctx.textAlign = 'left';

  // Artwork stage
  const imgX = innerX;
  const imgY = pad + 82;
  const imgW = innerW;
  const imgH = 620;

  ctx.save();
  drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 26);
  ctx.clip();
  ctx.fillStyle = dark ? '#0a0f1c' : '#e8eefb';
  ctx.fillRect(imgX, imgY, imgW, imgH);

  const primaryImg = item.images[0];
  let drewImage = false;
  if (primaryImg?.url) {
    try {
      const loaded = await loadCanvasImage(primaryImg.url);
      const scale = Math.min(imgW / loaded.width, imgH / loaded.height);
      const dw = loaded.width * scale;
      const dh = loaded.height * scale;
      const dx = imgX + (imgW - dw) / 2;
      const dy = imgY + (imgH - dh) / 2;
      ctx.drawImage(loaded, dx, dy, dw, dh);
      drewImage = true;
    } catch {
      drewImage = false;
    }
  }
  if (!drewImage) {
    ctx.font = '600 42px system-ui, sans-serif';
    ctx.fillStyle = accentHex;
    ctx.textAlign = 'center';
    ctx.fillText('AKASHA ARCHIVE', imgX + imgW / 2, imgY + imgH / 2 + 12);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  // Palette bar below image
  const palette = primaryImg?.palette?.length ? primaryImg.palette.slice(0, 5) : [accentHex];
  const barY = imgY + imgH + 20;
  const swatchW = innerW / palette.length;
  ctx.save();
  drawRoundedRect(ctx, imgX, barY, innerW, 10, 5);
  ctx.clip();
  palette.forEach((c, idx) => {
    ctx.fillStyle = c;
    ctx.fillRect(imgX + idx * swatchW, barY, swatchW + 1, 10);
  });
  ctx.restore();

  // Title & subtitle
  const textY = barY + 64;
  ctx.fillStyle = dark ? '#eef2ff' : '#141b2d';
  ctx.font = '900 40px system-ui, "Noto Sans SC", "PingFang SC", sans-serif';
  const titleText = item.name.length > 22 ? `${item.name.slice(0, 21)}…` : item.name;
  ctx.fillText(titleText, innerX, textY);

  ctx.fillStyle = dark ? '#b6c2de' : '#424d66';
  ctx.font = '600 22px system-ui, "Noto Sans SC", "PingFang SC", sans-serif';
  const subParts = [item.series, item.character].filter(Boolean);
  ctx.fillText(subParts.length ? subParts.join(' · ') : TYPE_LABEL[item.type], innerX, textY + 42);

  // Meta pills row
  const metaY = textY + 78;
  const colW = (innerW - 24) / 3;
  const metas = [
    { k: '收纳位置', v: item.box ? `${item.box.code} · ${item.box.name}` : '未入盒' },
    { k: '购入价格', v: fmtMoney(item.price, item.currency) },
    { k: '收录日期', v: fmtDate(item.purchasedAt || item.createdAt) },
  ];

  metas.forEach((m, idx) => {
    const mx = innerX + idx * (colW + 12);
    drawRoundedRect(ctx, mx, metaY, colW, 92, 18);
    ctx.fillStyle = dark ? 'rgba(9, 14, 26, 0.72)' : 'rgba(228, 235, 249, 0.72)';
    ctx.fill();
    ctx.fillStyle = dark ? '#8e9cb8' : '#5d6984';
    ctx.font = '700 15px system-ui, "Noto Sans SC", sans-serif';
    ctx.fillText(m.k, mx + 16, metaY + 32);

    ctx.fillStyle = dark ? '#eef2ff' : '#141b2d';
    ctx.font = '800 20px system-ui, "Noto Sans SC", sans-serif';
    const val = m.v.length > 13 ? `${m.v.slice(0, 12)}…` : m.v;
    ctx.fillText(val, mx + 16, metaY + 66);
  });

  // Footer seal
  const footY = H - pad - 34;
  ctx.fillStyle = dark ? '#8e9cb8' : '#5d6984';
  ctx.font = '700 16px ui-monospace, Consolas, monospace';
  ctx.fillText('PROJECT AKASHA · 虚实收纳档案馆', innerX, footY);

  ctx.textAlign = 'right';
  ctx.fillStyle = accentHex;
  ctx.fillText(`VERIFIED ARCHIVE #${item.id}`, innerX + innerW, footY);
  ctx.textAlign = 'left';

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('生成展示卡失败'))), 'image/png');
  });
}

export function downloadShowcaseCard(blob: Blob, item: Item): void {
  const safeName = item.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '-').slice(0, 32) || `item-${item.id}`;
  triggerBlobDownload(blob, `akasha-card-${safeName}.png`);
}
