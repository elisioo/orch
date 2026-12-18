# coss ui: shadcn-style components built on Base UI (Cal.com). Clean, product-grade, with ready-made patterns.
- Components: coss ui (https://coss.com/ui/docs) instead of shadcn/ui. Read the docs and the component's own page before using it; do not guess props, since coss is built on Base UI, not Radix.
- Install through the shadcn CLI. New project: `npx shadcn@latest init @coss/style`. Existing project, all primitives: `npx shadcn@latest add @coss/ui`. One component: the add command shown on its docs page.
- Requires Tailwind CSS v4. If the project is on an older Tailwind, or already uses shadcn/ui on Radix, do not migrate it unasked: keep its library, follow the rest of this style, and say so in your summary. coss's migration guide is at https://coss.com/ui/docs/radix-shadcn-migration if the user asks to switch.
- Never mix coss and Radix-based shadcn versions of the same component in one project.
- Before building a common pattern (auth form, data table, date picker, empty state), check coss "particles" at https://coss.com/ui/particles and adapt one.
- Colour: the shadcn token names plus coss's `--info`, `--success`, `--warning` and `--destructive-foreground`; use those for status, not hard-coded colours.
- Surfaces, radius and motion: as in the shadcn style. Flat surfaces, 1px borders, the project's `--radius`, only the transitions the components ship with.
