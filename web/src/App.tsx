import { Suspense, lazy } from 'react';
import { Navigate, Outlet, RouterProvider, createBrowserRouter, isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import Layout from './components/Layout';
import { ToastProvider, Spinner } from './components/ui';
import Gallery from './pages/Gallery';
import ItemDetail from './pages/ItemDetail';
import Boxes from './pages/Boxes';
import BoxDetail from './pages/BoxDetail';
import BoxByCode from './pages/BoxByCode';
import Certificate from './pages/Certificate';
import ChainPage from './pages/ChainPage';
import Insights from './pages/Insights';
import Shrines from './pages/Shrines';
import Shares from './pages/Shares';
import SharedView from './pages/SharedView';

// 体积较大的交互画布与扫码库单独分包，按需加载
const Lens = lazy(() => import('./pages/Lens'));
const Atelier = lazy(() => import('./pages/Atelier'));

function RootProviders() {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <Outlet />
      </ToastProvider>
    </MotionConfig>
  );
}

function RouteErrorFallback() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : '页面加载时发生未知错误';

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] p-6 text-center shadow-lg">
        <p className="font-mono text-xs font-bold tracking-widest text-[var(--accent-text)]">AKASHA VAULT · 异常捕获</p>
        <h1 className="mt-2 text-lg font-black text-[var(--ink-primary)]">视图渲染中断</h1>
        <p className="mt-2 text-xs leading-relaxed text-[var(--ink-muted)]">{message}</p>
        <button
          type="button"
          onClick={() => location.assign('/')}
          className="btn-interactive mt-4 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white"
        >
          返回藏品馆首页
        </button>
      </div>
    </div>
  );
}

const loadingFallback = <div className="flex justify-center py-24"><Spinner className="size-8" /></div>;

const router = createBrowserRouter([
  {
    element: <RootProviders />,
    errorElement: <RouteErrorFallback />,
    children: [
      {
        path: '/s/:token',
        element: <SharedView />,
      },
      {
        element: <Layout />,
        children: [
          { path: '/', element: <Gallery /> },
          { path: '/items/:id', element: <ItemDetail /> },
          { path: '/boxes', element: <Boxes /> },
          { path: '/boxes/:id', element: <BoxDetail /> },
          { path: '/b/:code', element: <BoxByCode /> },
          { path: '/shrines', element: <Shrines /> },
          { path: '/shrines/:name', element: <Shrines /> },
          { path: '/atelier', element: <Suspense fallback={loadingFallback}><Atelier /></Suspense> },
          { path: '/lens', element: <Suspense fallback={loadingFallback}><Lens /></Suspense> },
          { path: '/cert/:itemId', element: <Certificate /> },
          { path: '/chain', element: <ChainPage /> },
          { path: '/insights', element: <Insights /> },
          { path: '/shares', element: <Shares /> },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
