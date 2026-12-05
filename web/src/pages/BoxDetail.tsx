import { useEffect, useId, useMemo, useState } from 'react';
import type React from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Download, Lock, MapPin, Nfc, PackagePlus, Plus, QrCode, Search, Share2, ShieldQuestion, Sparkles } from 'lucide-react';
import { api } from '../api';
import { useVerified } from '../hooks';
import { buildItemUpdatePayload } from '../lib/export';
import { CopyButton, EmptyState, Modal, Spinner, Tag, useToast } from '../components/ui';
import ItemCard from '../components/ItemCard';
import ItemForm, { type ItemFormInitial } from '../components/ItemForm';
import BoxForm from '../components/BoxForm';

export default function BoxDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const scanned = params.get('scan') === '1'; // 从二维码 / NFC 抵达
  const qc = useQueryClient();
  const toast = useToast();
  const codeId = useId();

  const [formOpen, setFormOpen] = useState(false);
  const [formInitial, setFormInitial] = useState<ItemFormInitial | undefined>({ boxId: Number(id) });
  const [boxFormOpen, setBoxFormOpen] = useState(false);
  const [packOpen, setPackOpen] = useState(false);
  const [packQuery, setPackQuery] = useState('');
  const [packSelected, setPackSelected] = useState<Set<number>>(new Set());
  const [packBusy, setPackBusy] = useState(false);
  const [qrData, setQrData] = useState('');
  const [nfcState, setNfcState] = useState<'idle' | 'writing' | 'done' | 'fail'>('idle');
  const packSearchId = useId();

  const query = useQuery({
    queryKey: ['box', id, scanned],
    queryFn: () => api.boxes.get(id!, scanned),
  });
  const { verified } = useVerified();
  const box = query.data?.box;

  const items = useQuery({
    queryKey: ['items', { boxId: String(id) }],
    queryFn: () => api.items.list({ boxId: String(id) }),
    enabled: !!box,
  });

  const allItems = useQuery({
    queryKey: ['items', {}],
    queryFn: () => api.items.list({}),
    enabled: packOpen,
  });

  const unboxedItems = useMemo(() => {
    const list = (allItems.data?.items ?? []).filter((it) => !it.box);
    const needle = packQuery.trim().toLowerCase();
    return needle
      ? list.filter((it) => `${it.name} ${it.series} ${it.character}`.toLowerCase().includes(needle))
      : list;
  }, [allItems.data, packQuery]);

  const packIntoBox = async () => {
    if (!box) return;
    const chosen = unboxedItems.filter((it) => packSelected.has(it.id));
    if (!chosen.length) return;
    setPackBusy(true);
    let okCount = 0;
    try {
      for (const it of chosen) {
        await api.items.update(it.id, buildItemUpdatePayload(it, { boxId: box.id }));
        okCount++;
      }
      qc.invalidateQueries({ queryKey: ['box', id] });
      qc.invalidateQueries({ queryKey: ['items'] });
      qc.invalidateQueries({ queryKey: ['boxes'] });
      qc.invalidateQueries({ queryKey: ['chain'] });
      toast(`已将 ${okCount} 件藏品收入「${box.name}」`, 'ok');
      setPackSelected(new Set());
      setPackOpen(false);
    } catch (e) {
      toast(`收入中断（已完成 ${okCount}/${chosen.length}）：${(e as Error).message}`, 'err');
    } finally {
      setPackBusy(false);
    }
  };

  const boxUrl = box ? `${location.origin}/b/${box.code}` : '';

  useEffect(() => {
    if (box) QRCode.toDataURL(boxUrl, { margin: 1, width: 360, color: { dark: '#1c2333', light: '#ffffff' } })
      .then(setQrData).catch(() => {});
  }, [box, boxUrl]);

  const revealSecret = useMutation({
    mutationFn: () => api.boxes.get(id!, true),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['box', id] }),
  });

  const shareBox = useMutation({
    mutationFn: () => {
      if (!box) throw new Error('盒子未就绪');
      return api.shares.create({
        title: `${box.name} · 收纳盒特展`,
        kind: 'box',
        targetRef: box.code,
        showPrice: false,
      });
    },
    onSuccess: async (res) => {
      qc.invalidateQueries({ queryKey: ['shares'] });
      const url = `${location.origin}/s/${res.share.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(`收纳盒分享链接已复制：/s/${res.share.token}`, 'ok');
      } catch {
        toast(`分享链接已生成：/s/${res.share.token}`, 'ok');
      }
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  /** Soul Bind：把盒码 URL 写入 NFC 标签 */
  const bindNfc = async () => {
    if (!('NDEFReader' in window)) { toast('此设备/浏览器不支持 Web NFC（需要 Android Chrome）', 'err'); return; }
    try {
      setNfcState('writing');
      const ndef = new (window as any).NDEFReader();
      await ndef.write({ records: [{ recordType: 'url', data: boxUrl }] });
      setNfcState('done');
      toast('灵魂绑定完成！触碰标签即可直达此盒 ✦', 'ok');
    } catch (e: any) {
      setNfcState('fail');
      toast(`绑定失败：${e?.message ?? e}`, 'err');
    }
  };

  if (query.isLoading) return <div className="flex justify-center py-24"><Spinner className="size-8" /></div>;
  if (query.isError || !box) {
    return (
      <EmptyState
        icon={<ShieldQuestion size={26} />} title="盒子不存在"
        action={<Link to="/lens" className="rounded-xl bg-gradient-to-r from-aether-500 to-aether-600 px-4 py-2 text-xs font-bold text-white">去透镜扫一扫</Link>}
      />
    );
  }

  return (
    <div className="space-y-5" style={{ '--accent': box.color } as React.CSSProperties}>
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          onClick={() => navigate('/boxes')}
          className="btn-interactive min-h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          ← 收纳盒索引
        </button>
        {verified && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={shareBox.isPending}
              onClick={() => shareBox.mutate()}
              className="btn-interactive flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--accent-text)] hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <Share2 size={13} aria-hidden="true" /> 分享此盒
            </button>
            <button
              type="button"
              onClick={() => setBoxFormOpen(true)}
              className="btn-interactive min-h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              编辑盒子
            </button>
          </div>
        )}
      </div>

      {/* 盒头 */}
      <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-6 shadow-xs">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5" style={{ background: box.color }} />
        <div className="flex flex-wrap items-center gap-5 pt-1">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                id={codeId}
                className="rounded border px-2.5 py-0.5 font-mono text-sm font-black tracking-[0.2em]"
                style={{
                  background: `color-mix(in oklab, ${box.color} 10%, transparent)`,
                  borderColor: `color-mix(in oklab, ${box.color} 28%, transparent)`,
                  color: box.color,
                }}
              >
                {box.code}
              </span>
              <CopyButton
                targetId={codeId}
                label={`复制盒码 ${box.code}`}
                className="text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--accent-text)]"
              />
            </div>
            <h1 className="page-title mt-2 truncate font-black text-[var(--ink-primary)]">{box.name}</h1>
            {box.location && (
              <p className="mt-1 flex items-center gap-1 text-xs text-[var(--ink-muted)]">
                <MapPin size={12} aria-hidden="true" />{box.location}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <Tag>{box.count} 件藏品</Tag>
              <Tag color="#64748b">{box.capacity > 0 ? `容量 ${box.capacity}` : '不限容量'}</Tag>
              {box.hasSecret && <Tag color="#6d28d9">🔒 隐藏内容</Tag>}
            </div>
          </div>

          {/* 实体贴纸二维码（强制浅色纸面以确保扫码率） */}
          <div className="certificate-paper flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-aether-200 p-2.5 shadow-xs">
            {qrData ? (
              <img src={qrData} alt={`盒码 ${box.code} 二维码`} width={104} height={104} className="size-26 rounded-md" />
            ) : (
              <div aria-hidden="true" className="flex size-26 items-center justify-center rounded-md bg-slate-50"><QrCode size={36} className="text-slate-400" /></div>
            )}
            {qrData && (
              <a
                href={qrData}
                download={`akasha-${box.code}.png`}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-aether-700 hover:underline"
              >
                <Download size={10} aria-hidden="true" /> 下载贴纸
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        {/* 盒内藏品 */}
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-bold tracking-wider text-[var(--ink-secondary)]">
              BOX SPECIMENS · 盒内藏品
            </h2>
            <div className="flex items-center gap-2">
              {verified && (
                <button
                  type="button"
                  onClick={() => { setPackSelected(new Set()); setPackQuery(''); setPackOpen(true); }}
                  className="btn-interactive flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-[11px] font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                >
                  <PackagePlus size={12} aria-hidden="true" /> 收入未入盒藏品
                </button>
              )}
              <button
                type="button"
                onClick={() => { setFormInitial({ boxId: box.id }); setFormOpen(true); }}
                className="btn-interactive flex min-h-8 items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-xs"
              >
                <Plus size={12} aria-hidden="true" /> 放入藏品
              </button>
            </div>
          </div>
          {items.isLoading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : items.data?.items.length ? (
            <div className="akasha-specimen-grid">
              {items.data.items.map((item, i) => <ItemCard key={item.id} item={item} index={i} compact />)}
            </div>
          ) : (
            <EmptyState icon={<Sparkles size={24} />} title="盒子还空着" hint="把第一件收藏放入这只盒子吧。" />
          )}
        </div>

        {/* 侧栏：NFC + 隐藏内容 */}
        <aside className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 text-center shadow-xs">
            <span aria-hidden="true" className="mx-auto flex size-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-inset)] text-[var(--accent-primary)]">
              <Nfc size={20} />
            </span>
            <h2 className="mt-2.5 text-sm font-black text-[var(--ink-primary)]">Soul Bind · NFC 绑定</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {'NDEFReader' in window
                ? '把手机贴近空白 NFC 标签，写入盒码传送门。'
                : '当前浏览器不支持 Web NFC。用 Android Chrome 打开即可绑定。'}
            </p>
            <button
              type="button"
              onClick={bindNfc}
              disabled={nfcState === 'writing' || !('NDEFReader' in window)}
              className="btn-interactive mt-3 w-full rounded-lg bg-[var(--accent-primary)] py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40"
            >
              {nfcState === 'writing' ? '贴近标签中…' : nfcState === 'done' ? '✓ 已绑定（可重写）' : '写入 NFC 标签'}
            </button>
          </div>

          {/* 隐藏内容 */}
          <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-[var(--ink-primary)]">
              <ShieldQuestion size={15} className="text-violet-500" aria-hidden="true" /> 隐藏内容
            </h2>
            {box.secret !== undefined ? (
              <p className="mt-2.5 rounded-lg border border-violet-500/20 bg-violet-500/10 px-3.5 py-3 text-sm font-medium leading-relaxed text-violet-700 dark:text-violet-300">
                ✦ {box.secret}
              </p>
            ) : box.hasSecret ? (
              <div className="mt-2.5 text-center">
                <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-4 text-xs leading-relaxed text-[var(--ink-muted)]">
                  <Lock size={14} className="mx-auto mb-1 text-violet-500" aria-hidden="true" />
                  这只盒子里藏了一句话。<br />通过 NFC 或扫描盒上二维码抵达时自动揭晓。
                </p>
                <button
                  type="button"
                  onClick={() => revealSecret.mutate()}
                  className="btn-interactive mt-2 rounded-md px-2 py-1 text-[11px] font-bold text-violet-500 hover:underline"
                >
                  我就在盒子跟前，直接揭晓 →
                </button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--ink-muted)]">这只盒子还没有隐藏内容。编辑盒子可以写一句给未来的话。</p>
            )}
          </div>
        </aside>
      </div>

      <ItemForm open={formOpen} onClose={() => setFormOpen(false)} initial={formInitial} />
      <BoxForm open={boxFormOpen} onClose={() => setBoxFormOpen(false)} initial={box as any} />
      <Modal open={packOpen} onClose={() => setPackOpen(false)} title={`收入未入盒藏品 → ${box.name}`} wide>
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
            <Search size={14} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <label htmlFor={packSearchId} className="visually-hidden">筛选未入盒藏品</label>
            <input
              id={packSearchId}
              type="search"
              value={packQuery}
              onChange={(e) => setPackQuery(e.target.value)}
              placeholder="筛选未入盒藏品名称 / 系列 / 角色…"
              className="w-full min-w-0 bg-transparent text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus-visible:outline-none"
            />
          </div>

          {allItems.isLoading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : unboxedItems.length ? (
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
              {unboxedItems.map((it) => {
                const checked = packSelected.has(it.id);
                return (
                  <label
                    key={it.id}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-xs transition ${
                      checked
                        ? 'border-[var(--accent-primary)] bg-aether-500/10'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setPackSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(it.id)) next.delete(it.id);
                          else next.add(it.id);
                          return next;
                        })
                      }
                      className="size-4 accent-[var(--accent-primary)]"
                    />
                    {it.images[0] ? (
                      <img src={it.images[0].thumbUrl} alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-solid)]">💠</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-[var(--ink-primary)]">{it.name}</span>
                      <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                        {[it.series, it.character].filter(Boolean).join(' · ') || '未填写系列'}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-[var(--ink-muted)]">所有藏品都已入盒啦 ✦</p>
          )}

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
            <span className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
              已选 {packSelected.size} 件
            </span>
            <button
              type="button"
              disabled={packSelected.size === 0 || packBusy}
              onClick={packIntoBox}
              className="btn-interactive rounded-xl bg-gradient-to-r from-aether-500 to-aether-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-aether-500/25 disabled:opacity-40"
            >
              {packBusy ? '移入中…' : `确认收入盒子 (${packSelected.size})`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
