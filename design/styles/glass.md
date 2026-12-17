# Glass: translucent layered surfaces with blur and depth, like frosted panels over a rich background.
- Use glass on a few floating layers only: navigation bar, cards over imagery, dialogs, primary buttons. Body content stays on solid surfaces so text is readable.
- A glass surface is: semi-transparent fill, `backdrop-filter: blur()`, a 1px light inner border, a soft shadow. Define it once as a utility or component and reuse it.
- It needs something behind it: a soft gradient mesh or imagery as the page background, kept low-contrast.
- Text on glass must still reach 4.5:1 contrast; raise the fill opacity until it does.
- Provide a solid fallback where `backdrop-filter` is unsupported and under `prefers-reduced-transparency`.
- Library: Liquid Glass UI for WebGL glass buttons and panels if the project allows it (see DESIGN.md for the link); otherwise build the effect in CSS on top of shadcn/ui components.
- In this style, blur and translucency are intended. The general guide's warning about glass applies only to using it everywhere.
