import type { Item, ItemType } from '../types';

export interface SpectrumSwatch {
  id: string;
  label: string;
  hex: string;
}

export const SPECTRUM_SWATCHES: SpectrumSwatch[] = [
  { id: 'crimson', label: '绯红', hex: '#e11d48' },
  { id: 'amber', label: '琥珀', hex: '#d97706' },
  { id: 'gold', label: '明黄', hex: '#eab308' },
  { id: 'jade', label: '翡绿', hex: '#059669' },
  { id: 'sky', label: '晴蓝', hex: '#0284c7' },
  { id: 'cobalt', label: '群青', hex: '#3b5bdb' },
  { id: 'violet', label: '紫罗', hex: '#7c3aed' },
  { id: 'ink', label: '曜黑', hex: '#1f2937' },
  { id: 'snow', label: '雪白', hex: '#e5e7eb' },
];

/**
 * Computes a 64-bit horizontal gradient perceptual hash (dHash, 16 hex chars)
 * from an ImageBitmap on a 9x8 grayscale canvas.
 */
export function computeDHashFromBitmap(src: ImageBitmap): string {
  const w = 9;
  const h = 8;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.drawImage(src, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  let hex = '';
  let nibble = 0;
  let bitCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w - 1; x++) {
      const bit = luma[y * w + x] > luma[y * w + x + 1] ? 1 : 0;
      nibble = (nibble << 1) | bit;
      bitCount++;
      if (bitCount === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bitCount = 0;
      }
    }
  }
  return hex;
}

export async function computeDHashFromBlob(blob: Blob): Promise<string> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  try {
    return computeDHashFromBitmap(bmp);
  } finally {
    bmp.close?.();
  }
}

export async function computeDHashFromVideo(video: HTMLVideoElement): Promise<string> {
  if (!video.videoWidth || !video.videoHeight) return '';
  const bmp = await createImageBitmap(video);
  try {
    return computeDHashFromBitmap(bmp);
  } finally {
    bmp.close?.();
  }
}

const POPCNT4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== 16 || b.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    const va = Number.parseInt(a[i], 16);
    const vb = Number.parseInt(b[i], 16);
    if (Number.isNaN(va) || Number.isNaN(vb)) return 64;
    dist += POPCNT4[va ^ vb];
  }
  return dist;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 6) return null;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return [r, g, b];
}

/** Perceptual Redmean RGB distance (~0..765). */
export function colorDistanceHex(hexA: string, hexB: string): number {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return 999;
  const rMean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db,
  );
}

export function minPaletteDistance(palette: string[], targetHex: string): number {
  if (!palette.length) return 999;
  let min = 999;
  for (const c of palette) {
    const d = colorDistanceHex(c, targetHex);
    if (d < min) min = d;
  }
  return min;
}

export interface DuplicateHit {
  item: Item;
  reason: string;
  score: number;
}

export function findSimilarItems(
  catalog: Item[],
  probe: {
    excludeId?: number;
    barcode?: string;
    name?: string;
    character?: string;
    type?: ItemType;
    dhashes?: string[];
  },
): DuplicateHit[] {
  const hits: DuplicateHit[] = [];
  const norm = (s: string) => s.trim().toLowerCase();
  const qBarcode = probe.barcode?.trim() ?? '';
  const qName = norm(probe.name ?? '');
  const qChar = norm(probe.character ?? '');
  const qDhashes = (probe.dhashes ?? []).filter((h) => h.length === 16);

  for (const item of catalog) {
    if (probe.excludeId && item.id === probe.excludeId) continue;

    let bestScore = 0;
    let bestReason = '';

    if (qBarcode && item.barcode && item.barcode.trim() === qBarcode) {
      bestScore = 100;
      bestReason = `条形码 ${qBarcode} 完全一致`;
    }

    if (qDhashes.length && item.images.length) {
      let minDist = 64;
      for (const qh of qDhashes) {
        for (const im of item.images) {
          if (!im.dhash) continue;
          const d = hammingDistanceHex(qh, im.dhash);
          if (d < minDist) minDist = d;
        }
      }
      if (minDist <= 10) {
        const s = 96 - minDist * 2;
        if (s > bestScore) {
          bestScore = s;
          bestReason = `视觉图像指纹高度相似 (距 ${minDist})`;
        }
      }
    }

    if (qName && qName.length >= 2 && norm(item.name) === qName) {
      const s = 86;
      if (s > bestScore) {
        bestScore = s;
        bestReason = '藏品名称与库内档案一致';
      }
    }

    if (qChar && norm(item.character) === qChar && (!probe.type || item.type === probe.type)) {
      const s = 72;
      if (s > bestScore) {
        bestScore = s;
        bestReason = `同角色「${item.character}」同品类已有记录`;
      }
    }

    if (bestScore > 0) {
      hits.push({ item, reason: bestReason, score: bestScore });
    }
  }

  return hits.toSorted((a, b) => b.score - a.score).slice(0, 4);
}
