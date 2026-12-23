import * as React from 'react';
import './glass-folder-cards.css';

/**
 * Glassmorphism Folder Cards by kedhareswer, https://21st.dev/@kedhareswer/components/glass-folder-cards
 * Cut down to what the Library page uses: the generated artwork, the add key and the menu are gone, and a file is
 * a link with a logo and name above its picture.
 *
 * Back to front: a back panel, the files, and a frosted front panel that blurs what sits behind it. Hover or focus
 * leans the front panel and lifts the files; opening it fans them out as links.
 */

export type FolderFile = { name: string; href: string; image: string; logo: string };

export type GlassFolderProps = {
  label: string;
  files: FolderFile[];
  /** `light` is milk glass, `dark` is smoked glass. */
  tone?: 'light' | 'dark';
  /** Width in px. Everything else scales with it. */
  width?: number;
  /** Delay in ms before the folder assembles itself, for staggering a row of them. */
  appearDelay?: number;
};

// The stage is drawn at 340 × 272 and scaled to `width`, so the shapes can be fixed paths.
const W = 340;
const H = 272;
const HEADROOM = 54; // room above the back panel for the files to rise into
const FRONT_H = 198;
const BACK_PATH =
  'M0 56A22 22 0 0 1 22 34L146 34C170 34 172 0 198 0L318 0A22 22 0 0 1 340 22L340 250A22 22 0 0 1 318 272L22 272A22 22 0 0 1 0 250Z';
const FRONT_PATH =
  'M0 22A22 22 0 0 1 22 0L118 0C144 0 146 32 172 32L318 32A22 22 0 0 1 340 54L340 176A22 22 0 0 1 318 198L22 198A22 22 0 0 1 0 176Z';

/** Where a file sits in the fan: -1 … 1 across the stack, 0 for one file. */
const fanSlot = (index: number, count: number) => (count <= 1 ? 0 : (index / (count - 1)) * 2 - 1);

export default function GlassFolder({ label, files, tone = 'light', width = W, appearDelay = 0 }: GlassFolderProps) {
  const rimId = React.useId();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const hitRef = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const [entered, setEntered] = React.useState(false);
  const k = width / W;
  const count = files.length + (files.length === 1 ? ' site' : ' sites');

  // Assemble the first time the folder is on screen.
  React.useEffect(() => {
    let timer = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        timer = window.setTimeout(() => setEntered(true), appearDelay);
      },
      { threshold: 0.25 },
    );
    io.observe(rootRef.current!);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, [appearDelay]);

  // Light and parallax follow the cursor through CSS variables, without re-rendering.
  React.useEffect(() => {
    const el = rootRef.current!;
    let raf = 0;
    let px = 0;
    let py = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.setProperty('--gf-px', px.toFixed(3));
        el.style.setProperty('--gf-py', py.toFixed(3));
      });
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const r = el.getBoundingClientRect();
      px = ((e.clientX - r.left) / r.width) * 2 - 1;
      py = ((e.clientY - r.top) / r.height) * 2 - 1;
      schedule();
    };
    const leave = () => {
      px = 0;
      py = 0;
      schedule();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Escape and a press outside close the folder.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      hitRef.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="gf-root"
      data-tone={tone}
      data-open={open || undefined}
      data-entered={entered || undefined}
      style={{ width, height: (H + HEADROOM) * k }}
    >
      <div className="gf-stage" style={{ transform: `translateY(${HEADROOM * k}px) scale(${k})` }}>
        <div className="gf-tilt">
          <div className="gf-shadow" aria-hidden="true" />
          <div className="gf-back" style={{ clipPath: `path('${BACK_PATH}')` }} aria-hidden="true" />
          <svg className="gf-rim gf-back-rim" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            <path d={BACK_PATH} />
          </svg>

          <div className="gf-front" style={{ clipPath: `path('${FRONT_PATH}')` }}>
            <div className="gf-tint" aria-hidden="true" />
            <div className="gf-spec" aria-hidden="true" />
            <svg className="gf-rim gf-front-rim" viewBox={`0 0 ${W} ${FRONT_H}`} aria-hidden="true">
              <defs>
                <linearGradient id={rimId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
                  <stop offset="0.35" stopColor="#fff" stopOpacity="0.35" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0.12" />
                </linearGradient>
              </defs>
              <path d={FRONT_PATH} stroke={`url(#${rimId})`} />
            </svg>
            <button
              ref={hitRef}
              type="button"
              className="gf-hit"
              aria-expanded={open}
              aria-label={`${label} folder, ${count}`}
              onClick={() => setOpen(!open)}
            />
            <div className="gf-label" aria-hidden="true">
              <span className="gf-title">{label}</span>
              <span className="gf-meta">{count}</span>
            </div>
          </div>

          {/* After the glass in tab order, beneath it on screen. Closed files cannot be reached. */}
          <ul className="gf-files" aria-label={`${label} folder contents`} inert={!open}>
            {files.map((file, i) => (
              <li key={file.href} className="gf-sheet-slot">
                <a
                  className="gf-sheet"
                  href={file.href}
                  target="_blank"
                  rel="noreferrer"
                  style={
                    {
                      '--gf-slot': fanSlot(i, files.length),
                      '--gf-depth': files.length - 1 - i,
                      zIndex: i + 1,
                    } as React.CSSProperties
                  }
                >
                  <span className="gf-sheet-head">
                    <img className="gf-sheet-logo" src={file.logo} alt="" width={24} height={24} draggable={false} />
                    <span className="gf-sheet-name">{file.name}</span>
                    <span className="sr-only">(opens in a new tab)</span>
                  </span>
                  <img className="gf-sheet-image" src={file.image} alt="" width={272} height={143} draggable={false} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
