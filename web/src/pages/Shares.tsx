import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Ban, Download, ExternalLink, LockKeyhole, Plus, Share2, Upload } from 'lucide-react';
import { api } from '../api';
import { fmtTime, useVerified } from '../hooks';
import { exportItemsJson } from '../lib/export';
import type { ShareKind } from '../types';
import { CopyButton, EmptyState, Modal, Spinner, Tag, inputCls, selectCls, useToast } from '../components/ui';

const KIND_LABEL: Record<ShareKind, string> = {
  shrine: '角色神龛',
  box: '收纳盒特展',
  atelier: '痛包/摆阵',
  custom: '自定义列表',
};

export default function Shares() {
  const qc = useQueryClient();
  const toast = useToast();
  const { verified } = useVerified();
  const fileRef = useRef<HTMLInputElement>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ShareKind>('box');
  const [targetRef, setTargetRef] = useState('');
  const [showPrice, setShowPrice] = useState(false);
  const [importing, setImporting] = useState(false);

  const sharesQuery = useQuery({
    queryKey: ['shares'],
    queryFn: api.shares.list,
    enabled: verified,
  });
  const itemsQuery = useQuery({ queryKey: ['items', {}], queryFn: () => api.items.list({}) });
  const boxesQuery = useQuery({ queryKey: ['boxes'], queryFn: api.boxes.list });
  const atelierQuery = useQuery({ queryKey: ['atelier'], queryFn: api.atelier.list });

  const createShare = useMutation({
    mutationFn: () => {
      if (!targetRef.trim()) throw new Error('请选择或填写分享目标');
      return api.shares.create({ title: title.trim() || 'Akasha 馆藏特展', kind, targetRef: targetRef.trim(), showPrice });
    },
    onSuccess: async (res) => {
      qc.invalidateQueries({ queryKey: ['shares'] });
      setCreateOpen(false);
      const url = `${location.origin}/s/${res.share.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(`分享链接已创建并复制：/s/${res.share.token}`, 'ok');
      } catch {
        toast(`分享链接已创建：/s/${res.share.token}`, 'ok');
      }
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const revokeShare = useMutation({
    mutationFn: (id: number) => api.shares.revoke(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shares'] });
      toast('该分享链接已立即吊销，外网无法再打开', 'ok');
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const handleRestoreFile = async (file: File) => {
    if (!verified) {
      window.dispatchEvent(new Event('akasha:access'));
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const payload = {
        boxes: Array.isArray(parsed?.boxes) ? parsed.boxes : [],
        items: Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : [],
      };
      const res = await api.importBackup(payload);
      qc.invalidateQueries();
      toast(
        `增量恢复完成：新建 ${res.importedBoxes} 个盒子、${res.importedItems} 件藏品（跳过重复 ${res.skippedItems} 条）`,
        'ok',
      );
    } catch (e) {
      toast(`导入失败：${(e as Error).message}`, 'err');
    } finally {
      setImporting(false);
    }
  };

  const uniqueCharacters = Array.from(
    new Set((itemsQuery.data?.items ?? []).map((it) => it.character || it.series).filter(Boolean)),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-[10px] font-bold tracking-[0.22em] text-[var(--accent-text)]">
            06 / SHOWCASE & BACKUP
          </p>
          <h1 className="page-title mt-1 font-black tracking-tight text-[var(--ink-primary)]">
            分享与备份
            <span className="ml-2.5 align-baseline font-mono text-xs font-semibold tracking-wider text-[var(--ink-muted)]">
              SHARES & VAULT
            </span>
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            签发可控脱敏的 `/s/:token` 只读展馆链接，随时撤回；同时提供全库 JSON 完整导出与幂等增量恢复。
          </p>
        </div>

        {verified && (
          <button
            type="button"
            onClick={() => {
              setKind('box');
              setTargetRef(boxesQuery.data?.boxes[0]?.code ?? '');
              setTitle('');
              setShowPrice(false);
              setCreateOpen(true);
            }}
            className="btn-interactive flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white"
          >
            <Plus size={14} aria-hidden="true" /> 签发只读分享链接
          </button>
        )}
      </div>

      {/* 完整备份与恢复 */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
        <h2 className="text-sm font-black text-[var(--ink-primary)]">档案全库备份与增量恢复</h2>
        <p className="mt-1 text-xs text-[var(--ink-muted)]">
          导出的 JSON 包含全部盒子与藏品结构数据；恢复时自动按盒码与藏品信息跳过已有条目，避免重复写入。
        </p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              const items = itemsQuery.data?.items ?? [];
              const boxes = boxesQuery.data?.boxes ?? [];
              exportItemsJson(items, undefined, boxes);
              toast(`已导出完整备份（${boxes.length} 盒 + ${items.length} 件）`, 'ok');
            }}
            className="btn-interactive flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-inset)] px-4 py-2 text-xs font-bold text-[var(--ink-primary)]"
          >
            <Download size={14} aria-hidden="true" /> 下载完整 JSON 备份
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => {
              if (!verified) {
                window.dispatchEvent(new Event('akasha:access'));
                return;
              }
              fileRef.current?.click();
            }}
            className="btn-interactive flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-4 py-2 text-xs font-bold text-[var(--accent-text)] hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <Upload size={14} aria-hidden="true" /> {importing ? '正在恢复…' : '从 JSON 备份增量恢复'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleRestoreFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </section>

      {/* 已签发分享列表 */}
      <section className="space-y-3">
        <h2 className="font-mono text-xs font-bold tracking-wider text-[var(--ink-secondary)]">
          ISSUED SHOWCASE TOKENS · 已签发展示链接
        </h2>

        {!verified ? (
          <EmptyState
            icon={<LockKeyhole size={24} />}
            title="需要写入验证以查看分享令牌"
            hint="为防止未授权访客枚举你的秘密分享链接，分享管理台受 Cloudflare Access 保护。"
            action={
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event('akasha:access'))}
                className="btn-interactive rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white"
              >
                通过验证查看
              </button>
            }
          />
        ) : sharesQuery.isLoading ? (
          <div className="flex justify-center py-14"><Spinner /></div>
        ) : sharesQuery.data?.shares.length ? (
          <div className="space-y-2.5">
            {sharesQuery.data.shares.map((s) => {
              const shareUrl = `${location.origin}/s/${s.token}`;
              return (
                <div
                  key={s.id}
                  className={`flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-4 py-3 shadow-xs ${
                    s.revoked ? 'opacity-55' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag>{KIND_LABEL[s.kind]}</Tag>
                      <Tag color={s.revoked ? '#64748b' : '#087f5b'}>{s.revoked ? '已撤回' : '生效中'}</Tag>
                      {s.showPrice && <Tag color="#b45309">含估值</Tag>}
                      <span className="truncate text-sm font-black text-[var(--ink-primary)]">{s.title}</span>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)]">
                      <span>/s/{s.token}</span>
                      <span>· 目标 {s.targetRef}</span>
                      <span>· {fmtTime(s.createdAt)}</span>
                    </p>
                  </div>

                  {!s.revoked && (
                    <div className="flex items-center gap-1.5">
                      <CopyButton text={shareUrl} label="复制分享地址" />
                      <Link
                        to={`/s/${s.token}`}
                        className="btn-interactive flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-primary)]"
                      >
                        <ExternalLink size={12} aria-hidden="true" /> 预览
                      </Link>
                      <button
                        type="button"
                        disabled={revokeShare.isPending}
                        onClick={() => revokeShare.mutate(s.id)}
                        className="btn-interactive flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-bold text-rose-500"
                      >
                        <Ban size={12} aria-hidden="true" /> 吊销
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Share2 size={24} />}
            title="还没有签发过展示链接"
            hint="你可以把某个收纳盒、角色神龛或痛包方案打包成只读展示链接，默认脱敏隐藏价格、渠道备注与盒内秘密。"
          />
        )}
      </section>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="签发只读脱敏分享链接">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createShare.mutate();
          }}
        >
          <label className="block text-xs font-semibold text-[var(--ink-secondary)]">
            分享类型
            <select
              value={kind}
              onChange={(e) => {
                const nextKind = e.target.value as ShareKind;
                setKind(nextKind);
                if (nextKind === 'box') setTargetRef(boxesQuery.data?.boxes[0]?.code ?? '');
                else if (nextKind === 'shrine') setTargetRef(uniqueCharacters[0] ?? '');
                else if (nextKind === 'atelier') setTargetRef(String(atelierQuery.data?.layouts[0]?.id ?? ''));
              }}
              className={`${selectCls} mt-1`}
            >
              <option value="box">收纳盒特展</option>
              <option value="shrine">角色神龛</option>
              <option value="atelier">痛包/摆阵方案</option>
            </select>
          </label>

          <label className="block text-xs font-semibold text-[var(--ink-secondary)]">
            选择展示目标
            {kind === 'box' ? (
              <select value={targetRef} onChange={(e) => setTargetRef(e.target.value)} className={`${selectCls} mt-1`}>
                {boxesQuery.data?.boxes.map((b) => (
                  <option key={b.id} value={b.code}>{b.name}（{b.code}）</option>
                ))}
              </select>
            ) : kind === 'shrine' ? (
              <select value={targetRef} onChange={(e) => setTargetRef(e.target.value)} className={`${selectCls} mt-1`}>
                {uniqueCharacters.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            ) : (
              <select value={targetRef} onChange={(e) => setTargetRef(e.target.value)} className={`${selectCls} mt-1`}>
                {atelierQuery.data?.layouts.map((l) => (
                  <option key={l.id} value={String(l.id)}>{l.name}</option>
                ))}
              </select>
            )}
          </label>

          <label className="block text-xs font-semibold text-[var(--ink-secondary)]">
            展馆标题
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="如：我的白子专属吧唧柜"
              className={`${inputCls} mt-1`}
            />
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              checked={showPrice}
              onChange={(e) => setShowPrice(e.target.checked)}
              className="size-4 accent-[var(--accent-primary)]"
            />
            在分享页面公开单品估值（默认仅展示藏品本身，备注与秘密永远隐藏）
          </label>

          <button
            type="submit"
            disabled={createShare.isPending}
            className="btn-interactive w-full rounded-lg bg-[var(--accent-primary)] py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            {createShare.isPending ? '生成中…' : '创建并复制分享链接'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
