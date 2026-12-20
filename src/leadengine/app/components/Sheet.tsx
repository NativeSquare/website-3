import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** True below Tailwind's md breakpoint. Re-evaluates on rotate / resize. */
export function useIsMobile() {
  const q = '(max-width: 767px)';
  const [m, setM] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(q).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return m;
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * iOS-style bottom sheet. Springs up, the page behind scales back like a card stack, and a downward swipe
 * (from the handle, or from the content once it is scrolled to the top) drags it with the finger; let go past
 * the threshold or with a flick and it slides away and the page springs back. Portalled to <body> so the
 * transform on #app-shell never clips it.
 */
export function Sheet({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  const setProgress = (p: number) => document.documentElement.style.setProperty('--sheet-p', String(Math.min(1, Math.max(0, p))));

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('sheet-open');
    setProgress(0);
    return () => {
      html.classList.remove('sheet-open');
      html.style.removeProperty('--sheet-p');
    };
  }, []);

  const dismiss = () => {
    if (closing.current) return;
    closing.current = true;
    const el = panel.current;
    if (!el || reduced()) return onClose();
    el.style.transition = 'transform .28s cubic-bezier(.4,0,.6,1), opacity .28s ease';
    el.style.transform = 'translateY(110%)';
    el.style.opacity = '0.6';
    setProgress(1);
    window.setTimeout(onClose, 260);
  };

  // Drag to dismiss (native listeners: React's touch events are passive, so they cannot cancel the scroll).
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    let y0 = 0, dy = 0, active = false, fromHandle = false, lastY = 0, lastT = 0, vel = 0;
    const start = (e: TouchEvent) => {
      if (closing.current) return;
      const t = e.touches[0];
      y0 = lastY = t.clientY; lastT = performance.now(); dy = 0; vel = 0; active = false;
      fromHandle = !!(e.target as HTMLElement).closest('[data-sheet-handle]');
    };
    const move = (e: TouchEvent) => {
      if (closing.current) return;
      const t = e.touches[0];
      dy = t.clientY - y0;
      const now = performance.now();
      vel = (t.clientY - lastY) / Math.max(1, now - lastT); lastY = t.clientY; lastT = now;
      if (!active) {
        const atTop = (scroller.current?.scrollTop ?? 0) <= 0;
        if (dy > 8 && (fromHandle || atTop)) active = true;
        else return;
      }
      if (e.cancelable) e.preventDefault();
      const y = dy > 0 ? dy : -Math.pow(-dy, 0.6); // rubber band upwards
      el.style.transition = 'none';
      el.style.transform = `translateY(${y}px)`;
      setProgress(dy / el.offsetHeight);
    };
    const end = () => {
      if (!active || closing.current) return;
      active = false;
      if (dy > 130 || vel > 0.55) return dismiss();
      el.style.transition = 'transform .5s cubic-bezier(.22,1.25,.36,1)';
      el.style.transform = 'translateY(0)';
      setProgress(0);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={label}>
      <div className="backdrop-in absolute inset-0 bg-black/40" onClick={dismiss} />
      <div ref={panel} className="sheet-in absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-[28px] bg-stone-100 shadow-[0_-12px_40px_-12px_rgba(0,0,0,.45)] will-change-transform">
        <div data-sheet-handle className="flex shrink-0 cursor-grab justify-center pb-2 pt-3" onClick={dismiss} aria-label="Close">
          <span className="sheet-handle" />
        </div>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(20px,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A white iOS-style group card inside a Sheet. */
export function Group({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,.04)] ${className}`}>{children}</div>;
}
