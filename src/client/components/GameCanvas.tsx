import { type PointerEvent as RPointerEvent, useEffect, useLayoutEffect, useRef } from 'react';
import type { Pt } from '../../geometry/index.ts';
import { Board } from '../lib/board.ts';
import { type Ghost, Renderer } from '../lib/renderer.ts';

export type CanvasEvents = {
  /** Coverage or camera count changed (throttled during drags). */
  onChange?: (b: Board) => void;
  onPlace?: (b: Board) => void;
  onRemove?: (b: Board) => void;
  onMoveEnd?: (b: Board) => void;
  onReject?: () => void;
};

type Props = CanvasEvents & {
  board: Board;
  interactive: boolean;
  reducedMotion: boolean;
  hint?: { p: Pt; r: number; start: number } | null;
  /** Increment to trigger the 100% bloom. */
  bloomKey?: number;
  ghost?: { cams: Pt[] } | null;
  /** 0..1 strength of the player's own light. */
  ownLight?: number;
  hatch?: boolean;
  label: string;
};

const HIT_PX = 24; // 48px touch target
const TAP_SLOP_PX = 8;
const RECOUNT_MS = 80;

export function GameCanvas(props: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const propsRef = useRef(props);
  useLayoutEffect(() => {
    propsRef.current = props;
  });
  const bloomRef = useRef<number | null>(null);
  const ghostRef = useRef<Ghost | null>(null);
  const ghostStartRef = useRef(0);
  const dragRef = useRef<
    | { kind: 'cam'; id: number; sx: number; sy: number; moved: boolean; lastRecount: number; pointer: number }
    | { kind: 'place'; sx: number; sy: number; pointer: number }
    | null
  >(null);

  // Layout + render loop.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const r = new Renderer(canvas);
    rendererRef.current = r;
    const relayout = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) r.layout(propsRef.current.board.gallery, rect.width, rect.height);
    };
    relayout();
    const ro = new ResizeObserver(relayout);
    ro.observe(wrap);
    let raf = 0;
    const loop = (t: number) => {
      const p = propsRef.current;
      const g = ghostRef.current;
      if (g) {
        const dur = p.reducedMotion ? 1 : 2600;
        g.progress = Math.min(1, (t - ghostStartRef.current) / dur);
      }
      const d = dragRef.current;
      r.draw({
        cams: p.board.cameras,
        activeId: d && d.kind === 'cam' ? d.id : null,
        time: t,
        hatch: p.hatch === false ? 0 : 1,
        reducedMotion: p.reducedMotion,
        hint: p.hint ?? null,
        bloomStart: p.reducedMotion ? null : bloomRef.current,
        ghost: g,
        ownLight: p.ownLight ?? 1,
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [props.board]);

  useEffect(() => {
    if (props.bloomKey) bloomRef.current = performance.now();
  }, [props.bloomKey]);

  useEffect(() => {
    const r = rendererRef.current;
    if (props.ghost && r) {
      ghostRef.current = { cams: props.ghost.cams, vps: r.ghostPolys(props.board.gallery, props.ghost.cams), progress: 0 };
      ghostStartRef.current = performance.now() + 250;
    } else {
      ghostRef.current = null;
    }
  }, [props.ghost, props.board]);

  const local = (e: RPointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!props.interactive || dragRef.current) return;
    const r = rendererRef.current!;
    const s = local(e);
    // Nearest camera within the touch radius.
    let best: { id: number; d: number } | null = null;
    for (const c of props.board.cameras) {
      const cs = r.toScreen(c.p);
      const d = Math.hypot(cs.x - s.x, cs.y - s.y);
      if (d <= HIT_PX && (!best || d < best.d)) best = { id: c.id, d };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (best) dragRef.current = { kind: 'cam', id: best.id, sx: s.x, sy: s.y, moved: false, lastRecount: 0, pointer: e.pointerId };
    else dragRef.current = { kind: 'place', sx: s.x, sy: s.y, pointer: e.pointerId };
  };

  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.kind !== 'cam' || d.pointer !== e.pointerId) return;
    const s = local(e);
    if (!d.moved && Math.hypot(s.x - d.sx, s.y - d.sy) < TAP_SLOP_PX) return;
    d.moved = true;
    const w = rendererRef.current!.toWorld(s.x, s.y);
    if (!props.board.canPlace(w)) return; // stay at the last valid spot
    const now = performance.now();
    const recount = now - d.lastRecount > RECOUNT_MS;
    props.board.move(d.id, w, recount);
    if (recount) {
      d.lastRecount = now;
      props.onChange?.(props.board);
    }
  };

  const onUp = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    dragRef.current = null;
    const b = props.board;
    if (d.kind === 'cam') {
      const cam = b.cameras.find((c) => c.id === d.id);
      if (!d.moved) {
        b.remove(d.id);
        props.onRemove?.(b);
      } else if (cam) {
        b.recount(cam);
        props.onMoveEnd?.(b);
      }
      props.onChange?.(b);
      return;
    }
    const s = local(e);
    if (Math.hypot(s.x - d.sx, s.y - d.sy) > TAP_SLOP_PX * 1.5) return;
    const w = rendererRef.current!.toWorld(s.x, s.y);
    if (!b.canPlace(w)) {
      props.onReject?.();
      return;
    }
    b.add(w);
    props.onPlace?.(b);
    props.onChange?.(b);
  };

  const onCancel = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.kind === 'cam') {
      const cam = props.board.cameras.find((c) => c.id === d.id);
      if (cam) props.board.recount(cam);
      props.onChange?.(props.board);
    }
  };

  return (
    <div ref={wrapRef} className="canvas-wrap">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={props.label}
        className={props.interactive ? 'board interactive' : 'board'}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      />
    </div>
  );
}

export { Board };
