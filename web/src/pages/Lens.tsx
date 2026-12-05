import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrowserMultiFormatReader, type Result } from '@zxing/library';
import {
  ArrowRight, Camera, Flashlight, FlashlightOff, ImageUp, Keyboard, ScanLine,
} from 'lucide-react';
import { api } from '../api';
import { fmtMoney } from '../hooks';
import { computeDHashFromBlob, computeDHashFromVideo, findSimilarItems, type DuplicateHit } from '../lib/vision';
import { TYPE_LABEL } from '../types';
import type { Item } from '../types';
import { useToast } from '../components/ui';
import ItemForm from '../components/ItemForm';

type CamState = 'idle' | 'starting' | 'on' | 'denied' | 'unavailable';

export default function Lens() {
  const navigate = useNavigate();
  const toast = useToast();
  const manualId = useId();
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const [cam, setCam] = useState<CamState>('idle');
  const [manual, setManual] = useState('');
  const [hit, setHit] = useState<{ kind: 'box' | 'item'; text: string; item?: Item } | null>(null);
  const [dupHits, setDupHits] = useState<DuplicateHit[] | null>(null);
  const [dupChecking, setDupChecking] = useState(false);
  const [torch, setTorch] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formBarcode, setFormBarcode] = useState('');

  const extractBoxCode = (text: string): string | null => {
    const urlMatch = text.match(/\/b\/([A-Z0-9-]{2,16})/i);
    if (urlMatch) return urlMatch[1].toUpperCase();
    const aksMatch = text.match(/AKS-[A-Z0-9]{3,8}/i);
    return aksMatch ? aksMatch[0].toUpperCase() : null;
  };

  useEffect(() => {
    const reader = new BrowserMultiFormatReader();
    readerRef.current = reader;
    setCam('starting');
    reader.decodeFromConstraints(
      { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } },
      videoRef.current!,
      (result: Result | undefined) => {
        if (!result) return;
        const text = result.getText().trim();
        const now = Date.now();
        if (text === lastRef.current.text && now - lastRef.current.at < 2500) return;
        lastRef.current = { text, at: now };
        navigator.vibrate?.(60);
        handleText(text);
      },
    ).then(() => setCam('on')).catch((err: Error) => {
      if (err.name === 'NotAllowedError') setCam('denied');
      else setCam('unavailable');
    });

    return () => {
      reader.reset();
      const stream = videoRef.current?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleText = async (text: string) => {
    const code = extractBoxCode(text);
    if (code) {
      try {
        const { box } = await api.resolve(code);
        setHit({ kind: 'box', text: `${box.name}（${box.code}）` });
        setTimeout(() => navigate(`/boxes/${box.id}?scan=1`), 500);
        return;
      } catch { /* 不是有效盒码，继续按条码处理 */ }
    }
    const res = await api.items.list({ barcode: text });
    if (res.items.length > 0) {
      setHit({ kind: 'item', text, item: res.items[0] });
    } else {
      setHit({ kind: 'item', text });
      setFormBarcode(text);
    }
  };

  const onManual = async () => {
    const code = manual.trim().toUpperCase();
    if (!code) return;
    try {
      const { box } = await api.resolve(code);
      navigate(`/boxes/${box.id}?scan=1`);
    } catch {
      toast(`没找到盒码 ${code}`, 'err');
    }
  };

  const runVisualDuplicateCheck = async (dhash: string) => {
    if (!dhash) {
      toast('未能提取当前画面指纹，请重试', 'err');
      return;
    }
    setDupChecking(true);
    try {
      const { items } = await api.items.list({});
      const matched = findSimilarItems(items, { dhashes: [dhash] });
      setHit(null);
      setDupHits(matched);
      if (matched.length === 0) toast('未发现视觉相似藏品 · 可放心收谷 ✦', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setDupChecking(false);
    }
  };

  const checkLiveFrameDuplicate = async () => {
    if (!videoRef.current || cam !== 'on') return;
    const dhash = await computeDHashFromVideo(videoRef.current);
    await runVisualDuplicateCheck(dhash);
  };

  const decodeFromFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    try {
      const result = await readerRef.current!.decodeFromImageUrl(url);
      setDupHits(null);
      handleText(result.getText());
    } catch {
      // 无条码时自动切换为以图防吃重检索
      try {
        const dhash = await computeDHashFromBlob(file);
        await runVisualDuplicateCheck(dhash);
      } catch {
        toast('没能从这张图里识别码或指纹', 'err');
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const toggleTorch = async () => {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    try {
      const caps = (track.getCapabilities() as any);
      if (!caps.torch) { toast('这个摄像头没有闪光灯', 'err'); return; }
      await track.applyConstraints({ advanced: [{ torch: !torch }] } as any);
      setTorch(!torch);
    } catch { toast('闪光灯切换失败', 'err'); }
  };

  return (
    <div className="mx-auto max-w-lg">
      <h1 className="visually-hidden">Aether Lens 透镜扫码</h1>

      {/* HUD 取景框（强制深色光学界面） */}
      <div className="lens-hud relative aspect-[3/4] overflow-hidden rounded-xl border border-white/15 shadow-2xl">
        <video
          ref={videoRef}
          aria-hidden="true"
          className="absolute inset-0 size-full object-cover"
          playsInline muted
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(5,8,20,0.74)_100%)]" />
        {(cam === 'on' || cam === 'starting') && (
          <div aria-hidden="true" className="scanline-stage">
            <div className="scanline" />
          </div>
        )}
        <div aria-hidden="true" className="hud-corner tl" />
        <div aria-hidden="true" className="hud-corner tr" />
        <div aria-hidden="true" className="hud-corner bl" />
        <div aria-hidden="true" className="hud-corner br" />

        <div className="absolute left-4 top-4 flex items-center gap-2">
          <span className="glass-dark flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-black tracking-[0.18em] text-sky-200">
            <ScanLine size={13} aria-hidden="true" /> AETHER LENS
          </span>
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${cam === 'on' ? 'bg-emerald-400 animate-pulse' : cam === 'starting' ? 'bg-amber-300' : 'bg-rose-400'}`}
          />
        </div>

        {cam === 'on' && (
          <div className="absolute right-4 top-4 flex items-center gap-2">
            <button
              type="button"
              disabled={dupChecking}
              onClick={checkLiveFrameDuplicate}
              className="glass-dark btn-interactive flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-sky-100 disabled:opacity-50"
            >
              <Camera size={14} aria-hidden="true" />
              {dupChecking ? '查重中…' : '拍照查重'}
            </button>
            <button
              type="button"
              onClick={toggleTorch}
              aria-label={torch ? '关闭闪光灯' : '开启闪光灯'}
              aria-pressed={torch}
              className="glass-dark btn-interactive flex min-h-9 min-w-9 items-center justify-center rounded-lg p-2 text-sky-100"
            >
              {torch ? <FlashlightOff size={17} aria-hidden="true" /> : <Flashlight size={17} aria-hidden="true" />}
            </button>
          </div>
        )}

        {(cam === 'denied' || cam === 'unavailable' || cam === 'starting') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-10 text-center">
            <ScanLine size={40} className="text-sky-300/80" aria-hidden="true" />
            <p className="text-sm font-bold text-sky-100">
              {cam === 'starting' ? '正在唤醒透镜…' : cam === 'denied' ? '相机权限被拒绝了' : '这台设备没有可用的相机'}
            </p>
            <p className="text-[11px] leading-relaxed text-sky-200/70">
              {cam === 'starting'
                ? '请允许浏览器使用相机。'
                : '可以手动输入盒码，或用「从图片识别」解码相册里的二维码照片。'}
            </p>
          </div>
        )}

        {/* 识别结果与防吃重浮层 */}
        <div role="status" className="absolute inset-x-3 bottom-3 space-y-2">
          {dupHits !== null && (
            <div className="glass-dark rounded-xl p-3 text-sky-100">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] font-bold tracking-widest text-sky-300">
                  {dupHits.length ? `DUPLICATE ALERT · 匹配到 ${dupHits.length} 件相似谷子` : 'CLEAR · 库内暂无同图记录'}
                </p>
                <button
                  type="button"
                  onClick={() => setDupHits(null)}
                  className="text-[10px] text-sky-300 hover:underline"
                >
                  关闭
                </button>
              </div>
              {dupHits.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {dupHits.slice(0, 3).map(({ item: m, reason }) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => navigate(`/items/${m.id}`)}
                      className="flex w-full items-center gap-2.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-left hover:bg-white/15"
                    >
                      {m.images[0] ? (
                        <img src={m.images[0].thumbUrl} alt="" width={36} height={36} className="size-9 shrink-0 rounded object-cover" />
                      ) : (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded bg-white/10">💠</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold">{m.name}</span>
                        <span className="block truncate text-[10px] text-sky-200/75">
                          {reason} · {m.box ? `在 ${m.box.code}` : '未入盒'}
                        </span>
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {hit && (
            hit.kind === 'box' ? (
              <div className="glass-dark rounded-2xl px-4 py-3 text-sky-100">
                <p className="text-[10px] font-bold tracking-widest text-sky-300">BOX LOCATED</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-sm font-bold">
                  {hit.text} <ArrowRight size={14} className="animate-pulse" aria-hidden="true" />
                </p>
              </div>
            ) : hit.item ? (
              <button
                type="button"
                onClick={() => navigate(`/items/${hit.item!.id}`)}
                className="glass-dark btn-interactive flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sky-100"
              >
                {hit.item.images[0]
                  ? <img src={hit.item.images[0].thumbUrl} width={44} height={44} className="size-11 rounded-xl object-cover" alt="" />
                  : <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-xl bg-white/10 text-lg">💠</span>}
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold tracking-widest text-sky-300">ITEM FOUND · {TYPE_LABEL[hit.item.type]}</span>
                  <span className="block truncate text-sm font-bold">{hit.item.name}</span>
                  <span className="block text-[10px] text-sky-200/70 tabular-nums">
                    {hit.item.box ? `在 ${hit.item.box.code} · ${hit.item.box.name}` : '未入盒'} · {fmtMoney(hit.item.price, hit.item.currency)}
                  </span>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : (
              <div className="glass-dark rounded-2xl px-4 py-3 text-sky-100">
                <p className="text-[10px] font-bold tracking-widest text-amber-300">UNKNOWN · 未收录</p>
                <p className="mt-0.5 font-mono text-xs">{hit.text}</p>
                <button
                  type="button"
                  onClick={() => { setFormBarcode(hit.text); setFormOpen(true); }}
                  className="mt-1.5 text-[11px] font-bold text-sky-300 underline decoration-dotted"
                >
                  收录这件谷子 →
                </button>
              </div>
            )
          )}
        </div>
      </div>

      {/* 手动输入 + 图片解码 */}
      <div className="mt-4 space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-4 shadow-xs">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onManual();
          }}
        >
          <Keyboard size={15} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
          <label htmlFor={manualId} className="visually-hidden">手动输入盒码</label>
          <input
            id={manualId}
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="手动输入盒码，如 AKS-9R5Z"
            className="w-full bg-transparent font-mono text-sm uppercase tracking-widest text-[var(--ink-primary)] placeholder:normal-case placeholder:tracking-normal placeholder:text-[var(--ink-muted)] focus-visible:outline-none"
          />
          <button
            type="submit"
            className="btn-interactive shrink-0 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-bold text-white"
          >
            解析
          </button>
        </form>
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-[11px] font-semibold text-[var(--ink-muted)]">
          <span>支持：Akasha 盒码 QR · EAN · UPC · Code 128</span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="btn-interactive flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-bold text-[var(--accent-text)] hover:underline"
          >
            <ImageUp size={13} aria-hidden="true" /> 从图片识别
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) decodeFromFile(f); e.target.value = ''; }} />
      </div>

      <ItemForm open={formOpen} onClose={() => setFormOpen(false)} initial={{ barcode: formBarcode }} />
    </div>
  );
}
