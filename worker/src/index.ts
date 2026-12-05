import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { ensureGenesis } from './chain.js';
import { sessionPage, accessJwtGuard, fetchMetadataGuard } from './gate.js';
import { itemsRoutes } from './routes/items.js';
import { boxesRoutes } from './routes/boxes.js';
import { miscRoutes, imageRoutes } from './routes/misc.js';
import { certRoutes, chainRoutes } from './routes/cert.js';
import { aiRoutes } from './routes/ai.js';
import { atelierPublicRoutes, atelierWriteRoutes, sharePublicRoutes, sharesWriteRoutes } from './routes/vault.js';

const app = new Hono<{ Bindings: Env }>();

/** 结构化 JSON 请求日志（Workers Logs 可检索） */
const jsonLogger: MiddlewareHandler = async (c, next) => {
  const start = Date.now();
  await next();
  console.log(JSON.stringify({
    message: 'request',
    method: c.req.method,
    path: c.req.path,
    status: c.res.status,
    ms: Date.now() - start,
  }));
};

const onError = (err: Error, c: any) => {
  console.error(JSON.stringify({
    message: 'unhandled error',
    error: err instanceof Error ? err.message : String(err),
    path: c.req.path,
  }));
  return c.json({ error: '服务器内部错误' }, 500);
};
app.onError(onError);

const SPA_CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com/beacon.min.js/; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com/cdn-cgi/rum; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

/** 统一安全响应头（不覆盖路由自行设置的更严格策略，如 sessionPage 的 nonce CSP） */
const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.res.headers.has('X-Content-Type-Options')) c.res.headers.set('X-Content-Type-Options', 'nosniff');
  if (!c.res.headers.has('Referrer-Policy')) c.res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!c.res.headers.has('Cross-Origin-Opener-Policy')) c.res.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (!c.res.headers.has('Cross-Origin-Resource-Policy')) c.res.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  if (!c.res.headers.has('X-Frame-Options')) c.res.headers.set('X-Frame-Options', 'DENY');
  if (!c.res.headers.has('Content-Security-Policy')) c.res.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
};

app.use(jsonLogger);
app.use(securityHeaders);

// 创世区块懒初始化：每个 isolate 只做一次检查（latch 缓存的是全局不变量，非请求态数据）
let genesisChecked = false;
app.use('/api/*', async (c, next) => {
  if (!genesisChecked) {
    await ensureGenesis(c.env);
    genesisChecked = true;
  }
  await next();
});

app.get('/api/health', (c) => c.json({ ok: true, service: 'akasha', runtime: 'cloudflare-workers', time: new Date().toISOString() }));

const api = new Hono<{ Bindings: Env }>();

// 公开读通道
api.route('/items', itemsRoutes);
api.route('/boxes', boxesRoutes);
api.route('/cert', certRoutes);
api.route('/atelier', atelierPublicRoutes);
api.route('/s', sharePublicRoutes);
api.route('/', chainRoutes);
api.route('/', miscRoutes);

// 写通道：挂载在同一组路由，writeGate 只放行 /api/write/* 前缀；
// 先由 fetchMetadataGuard 拦截跨站写请求（在鉴权前拒绝），
// 再由 accessJwtGuard 直接校验 Access 注入的 JWT（纵深防御）。
api.use('/write/*', fetchMetadataGuard, accessJwtGuard);
api.route('/write/items', itemsRoutes);
api.route('/write/boxes', boxesRoutes);
api.route('/write/atelier', atelierWriteRoutes);
api.route('/write/shares', sharesWriteRoutes);
api.route('/write', miscRoutes); // /api/write/upload /api/write/ai /api/write/import 之前的通用挂载
api.route('/write/ai', aiRoutes);

// Access 验证完成的回程：允许跨站 GET 导航抵达并受 JWT 校验保护
app.get('/api/write/session', fetchMetadataGuard, accessJwtGuard, (c) => sessionPage(new URL(c.req.url)));

app.route('/api', api);
app.route('/', imageRoutes); // /images/:name（R2 直读）

// SPA 回退：静态资源由 Workers Static Assets 直接命中（不进 Worker），
// 未命中资源且非 API 的路径（如 /items/1、/b/AKS-XXXX）统一回退到 index.html
app.notFound(async (c) => {
  if (c.req.path.startsWith('/api/')) return c.json({ error: '接口不存在' }, 404);
  if (c.req.path.startsWith('/images/')) return c.text('Not Found', 404);
  const res = await c.env.ASSETS.fetch(new Request(new URL('/index.html', c.req.url).toString()));
  const headers = new Headers(res.headers);
  headers.set('Content-Security-Policy', SPA_CSP);
  headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, headers });
});

export default app;
