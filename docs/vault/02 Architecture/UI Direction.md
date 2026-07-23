# UI Direction

> "this ui looks so basic my old one looks more modern"

Fair, and worth being precise about why rather than defensive.

## Why the old one feels richer

`quickmnu.dbf` holds **3,660 button definitions** — caption, picture, grid row and column, foreground colour, background colour, bold, font. Retalix's selling screen is a wall of coloured, pictured buttons.

Ours is a search box and a grey list.

For a 741-item catalogue a search box is genuinely faster — you cannot put 741 items on buttons, and typing three characters beats hunting through menus. But **the fast-movers are a different question.** A shop sells the same forty things all day, and for those, a labelled button you hit without looking beats typing every time. Retalix had both. We have one.

## Where the design was under-delivered

The brief asked for "bold, modern, slightly angular … big readable numbers, high contrast". What was built is honest and legible but austere:

- **No depth.** No shadows, no layering. Everything sits flat on one plane.
- **Yellow is barely used.** It appears on the primary button, the active nav marker and the total. The brand's most recognisable asset is nearly absent.
- **Tables are undifferentiated.** Rows of the same weight, no zebra striping, no hover state, no visual hierarchy between an item name and its code.
- **No product images.** Retalix put pictures on buttons; we show text.
- **The billing screen wastes its best asset.** The total is set at 64px, which is right — but it sits in a plain sidebar rather than commanding the screen.
- **Inline styles throughout.** Every component carries its own style object, so there is no shared vocabulary of surfaces, elevations or states, and consistency depends on my memory rather than on the code.

The design tokens in `src/ui/tokens.css` are sound — the palette, the contrast ratios, the 8pt grid, the 12° shear echoing the ZZ mark. They were simply never spent.

## What would actually change the feel

In rough order of impact per unit of work:

1. **A quick-button grid on the billing screen.** Configurable tiles for fast movers, in brand yellow and black, positioned on a grid — the Retalix idea, done cleanly. Biggest single change, and it closes the gap the shop actually notices.
2. **Depth and state.** Elevation on panels, a hover and active state on every row, zebra striping on tables. Cheap, and it is most of what "modern" means.
3. **Spend the yellow.** Accent bars on panel headers, the active row, section dividers, the sheared mark used as a repeating motif.
4. **A real component vocabulary.** Move the inline styles into a small set of shared components so consistency is structural rather than remembered.
5. **Product images.** Optional per product; they make a button grid legible at a glance.

None of this touches the data model, so it is safe work — it changes how the same screens look and feel, not what they do.

Related: [[Retalix Feature Gap]], [[Module Map]]
