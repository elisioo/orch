// The design sites on the Library page, grouped into folders. `id` names the pictures in library-images/:
// <id>-cover.webp (544 × 286) and <id>-logo.webp (96 × 96).
// A folder fans out at most MAX_FILES files, so start a new folder rather than overfilling one.
export const MAX_FILES = 4;

export const LIBRARY = [
  {
    id: "components",
    label: "Components",
    links: [
      { id: "bencho", name: "Bencho", note: "Interactive React blocks to tweak and copy", href: "https://bencho.dev/" },
      { id: "boardui", name: "BoardUI", note: "React components for dashboards and agent interfaces", href: "https://www.boardui.com/components" },
      { id: "arcui", name: "Arc UI", note: "Animated components and blocks for shadcn and Next.js", href: "https://uiarc.dev/" },
      { id: "horizonx", name: "Bloom Widgets", note: "Widget pack by HorizonX, a paid library", href: "https://horizonx.so/explore/bloom-widgets" },
    ],
  },
  {
    id: "motion",
    label: "Motion",
    links: [
      { id: "beui", name: "beUI", note: "Open-source animated React components", href: "https://beui.dev/components/motion" },
      { id: "transitions", name: "Transitions.dev", note: "Essential UI transitions to copy and paste", href: "https://transitions.dev/library.html" },
      { id: "libraries", name: "Libraries.dev", note: "Mood recognition: a UI that adapts to how it is used", href: "https://libraries.dev/mood-recognition" },
    ],
  },
  {
    id: "inspiration",
    label: "Inspiration",
    links: [
      { id: "motionsites", name: "MotionSites", note: "Living portrait hero, a 3D creator site template", href: "https://motionsites.ai/design/living-portrait-hero" },
      { id: "deebpro", name: "DeebPro", note: "Product and brand design shots on Dribbble", href: "https://dribbble.com/DeebPro" },
      { id: "spline", name: "Spline", note: "3D design tool that runs in the browser", href: "https://spline.design/" },
    ],
  },
];
