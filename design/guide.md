## Start from what exists
- Read the project's DESIGN.md (if any), its theme tokens (Tailwind config, CSS variables in the global stylesheet), and its existing components before changing anything.
- Extend that system. Never introduce a second colour palette, font stack, radius scale, or component library next to the one already in use.
- If the project does not use Tailwind and shadcn/ui, do not migrate it. Apply the principles below with the tools it has, and say so in your summary.

## Base: shadcn/ui
- Build from shadcn/ui components (https://ui.shadcn.com/docs/components). Add one with `npx shadcn@latest add <component>`.
- Check `components/ui` first; reuse what is installed before adding more.
- Style through the theme tokens (`bg-background`, `text-muted-foreground`, `border`, `ring`), not hard-coded colours.

## What good looks like
- Hierarchy: one clear primary action per view. Size, weight and colour tell the user what matters first.
- Spacing: one spacing scale, used consistently. Generous whitespace; related things close, unrelated things apart.
- Typography: at most two families. A real type scale. Body text at a readable size and line length.
- Colour: mostly neutral, one accent used sparingly and with meaning. Contrast of at least 4.5:1 for text.
- Every state is designed: hover, focus-visible, active, disabled, loading, empty, error, success. An empty list and a failed request are screens too.
- Responsive from a phone width up. Touch targets at least 44px. No horizontal scroll.
- Dark mode works if the project has it.
- Motion has a purpose: it shows where something came from or that something happened. 150-300ms, eased, and switched off under `prefers-reduced-motion`.
- Accessible: semantic elements, labels on every input, full keyboard use, visible focus, alt text.
- Real copy: specific labels and messages for this product, not placeholder marketing phrases.

## What makes an interface look machine-made (avoid)
- A purple-to-blue gradient on everything, or gradient text for headings.
- Emoji standing in for icons. Use the project's icon set (lucide-react with shadcn).
- A grid of identical cards with the same shadow and radius for every kind of content.
- Everything centred, everything the same weight.
- Glass blur, glow and shadow stacked for decoration.
- Mixed corner radii, mixed shadows, off-scale spacing values.
- Animation on everything, or animation that delays the user.

## Third-party components
- Use only free, open-source components. Never sign up, log in, start a trial, or pay for anything. Skip anything marked Pro or paid unless DESIGN.md says the project holds a licence.
- Reach for a library from the reference list only when there is a real gap (a chart, a transition, a dashboard block). One extra library for a feature is plenty.
- Read the library's own documentation before using it; do not guess its API or install command.
- Install only the components you use, and list every one in your summary with where it came from.
