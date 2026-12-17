# Motion-rich: a calm layout that comes alive through animation and transitions.
- Layout and colour stay as restrained as the shadcn style; the personality is in how things move.
- Animate: page and section entrances (once), list items appearing, modals, menus, toasts, button press feedback, number changes, loading to loaded.
- Timing: 150-300ms for interface feedback, up to 500ms for entrances; ease-out in, ease-in out; stagger lists by 30-50ms.
- Nothing may delay the user: content is usable immediately, and no animation replays on every scroll.
- All of it switches off under `prefers-reduced-motion`.
- Libraries: beUI and Arc UI (free components) for animated components; Transitions.dev (free ones) for modal, menu, toast and loader transitions.
