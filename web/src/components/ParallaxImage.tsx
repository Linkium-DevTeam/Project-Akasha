import { useEffect, useRef, type PointerEvent } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform, useMotionTemplate } from 'framer-motion';
import { useGyro } from '../hooks';

/**
 * Parallax Artifact：2.5D 视差挂件。
 * 桌面端跟随鼠标，移动端使用陀螺仪；尊重 prefers-reduced-motion 并保留纵向滚动。
 */
export default function ParallaxImage({
  src,
  alt,
  width,
  height,
  accent = '#5f78f0',
  badges,
  viewTransitionName,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  accent?: string;
  badges?: string[];
  viewTransitionName?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const gyro = useGyro(!reducedMotion);

  const px = useMotionValue(0); // -1 ~ 1
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 180, damping: 18 });
  const sy = useSpring(py, { stiffness: 180, damping: 18 });

  const rotateY = useTransform(sx, [-1, 1], [-14, 14]);
  const rotateX = useTransform(sy, [-1, 1], [12, -12]);
  const glareX = useTransform(sx, [-1, 1], ['-30%', '130%']);
  const glareY = useTransform(sy, [-1, 1], ['-30%', '130%']);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX} ${glareY}, rgba(255,255,255,0.55), transparent 55%)`;
  const shadowX = useTransform(sx, [-1, 1], ['-26px', '26px']);
  const shadowY = useTransform(sy, [-1, 1], ['14px', '22px']);

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    px.set(((e.clientX - rect.left) / rect.width) * 2 - 1);
    py.set(((e.clientY - rect.top) / rect.height) * 2 - 1);
  };
  const onPointerLeave = () => { px.set(0); py.set(0); };

  // 陀螺仪驱动（仅在移动设备有读数且未开启减少动态效果时生效）
  useEffect(() => {
    if (reducedMotion) {
      px.set(0);
      py.set(0);
      return;
    }
    if (gyro) { px.set(gyro.x); py.set(gyro.y); }
  }, [gyro, px, py, reducedMotion]);

  return (
    <div
      ref={ref}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="relative flex touch-pan-y items-center justify-center py-6 [perspective:1200px]"
      style={{ background: `radial-gradient(ellipse 70% 60% at 50% 42%, ${accent}26, transparent 70%)` }}
    >
      {/* 底部投影 */}
      <motion.div
        aria-hidden="true"
        className="absolute bottom-4 h-5 w-3/5 rounded-[100%] blur-lg"
        style={reducedMotion ? { background: `${accent}55` } : { background: `${accent}55`, x: shadowX, y: shadowY }}
      />
      <motion.div
        className="relative overflow-hidden rounded-lg ring-1 ring-[var(--border-subtle)]"
        style={{
          ...(reducedMotion ? undefined : { rotateX, rotateY, transformStyle: 'preserve-3d' }),
          viewTransitionName,
        }}
      >
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          fetchPriority="high"
          className="max-h-[62dvh] w-auto select-none object-contain"
          draggable={false}
        />
        {!reducedMotion && (
          <motion.div aria-hidden="true" className="artifact-glare pointer-events-none absolute -inset-8" style={{ background: glare }} />
        )}
        {/* 悬浮徽章（景深层） */}
        {badges?.map((b, i) => (
          <span
            key={b}
            className="glass absolute rounded-md px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[var(--ink-primary)] shadow-md"
            style={{ top: 12 + i * 30, right: 12, transform: reducedMotion ? undefined : 'translateZ(46px)' }}
          >
            {b}
          </span>
        ))}
      </motion.div>
    </div>
  );
}
