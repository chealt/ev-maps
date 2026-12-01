# CSS Guidelines

How to write CSS in this repository so it stays easy to change: little
repetition, low specificity, values from variables. They follow common
industry practice (MDN's and web.dev's guidance on the cascade and
specificity, CUBE CSS's "global first, then compose" approach, and the
rules of the [Stylelint standard config][stylelint]) adapted to this code
base. Biome lints the CSS (`bun run lint:css` in `packages/app` and
`packages/ui`); the [CSS sustainability check][check] reviews every pull
request that changes CSS against these guidelines.

[stylelint]: https://github.com/stylelint/stylelint-config-standard
[check]: ../.github/css-sustainability-check.md

## Where Styles Go

- **Component styles** live next to the component, in its own `.css` file
  (co-located), and style only that component's classes.
- **`packages/app/src/layouts/global.css`** holds only what every page
  shares: the CSS variables (design tokens), base styles for elements and
  attributes (e.g. one `[hidden] { display: none !important }` instead of
  one per component), and utilities. No component styles.
- A rule two or more components need goes in `global.css` once (a base
  style, a utility or a variable), or into a shared component; don't copy
  it.

## Themes

The app supports a light and a dark theme. Users pick System, Light or Dark
in the account menu (`ThemePicker`), which sets `data-theme` on `<html>`
(no attribute means "follow the system").

- Define every color token once in `global.css` with both values, using
  `light-dark(light, dark)`. `color-scheme` on `:root` picks the value, so
  components never need theme-specific selectors.
- Use semantic tokens in components (`--color-surface`, `--color-text`,
  `--color-primary-light-text`) so both themes work without extra CSS.

```css
:root {
  --color-surface: light-dark(#ffffff, #0f172a);
}
```

## Variables for All Values

- Take colors, spacing, font sizes and weights, radii, shadows, durations
  and z-indexes from the variables in `global.css` (`var(--spacing-md)`,
  not `1rem`). Add a variable when a value is used twice or carries
  meaning; don't add one per component.
- Keep z-indexes to the scale in `global.css` (`--z-dropdown`,
  `--z-modal`, …), so layers don't escalate to `z-index: 9999`.
- Use relative units: `rem` for sizes and type, so the user's font size is
  respected; `px` only for hairlines such as borders.

```css
/* ❌ Bad */
.card {
  padding: 12px;
  color: #475569;
}

/* ✅ Good */
.card {
  padding: var(--spacing-sm);
  color: var(--color-text-muted);
}
```

## Class Names

Don't use BEM (`block__element--modifier`). Combine short class names
instead:

- **Block**: the component's root element gets a descriptive, unique class,
  e.g. `.app-header` or `.charger-details`. Use a semantic tag for it where one
  fits (`<header>`, `<aside>`, `<form>`), but style the class, not the tag:
  all CSS is global, so `header { }` would style every header on the page.
- **Children**: short classes such as `.title`, `.subtitle` or `.name`,
  styled only through nesting under the block.
- **Modifiers**: extra classes on the same element, such as `.primary`,
  `.small` or `.active`, styled only in combination (`&.primary`). Never style
  a modifier on its own.
- Don't give a modifier the same name as another component's block class
  (e.g. a button size called `icon` would pick up the `Icon` component's
  `.icon` styles).

```astro
<header class="app-header">
  <h1 class="title">EV Maps</h1>
  <p class="subtitle">Find electric vehicle charging stations near you</p>
</header>

<button class="button primary small">Locate Me</button>
```

```css
.app-header {
  .title {
    font-weight: var(--font-weight-bold);
  }

  .subtitle {
    color: var(--color-text-muted);
  }
}

.button {
  &.primary {
    background: var(--color-primary);
  }

  &.small {
    font-size: var(--font-size-xs);
  }
}
```

```css
/* ❌ Bad - BEM */
.app-header__subtitle {
}
.button--primary {
}
```

## Keep Specificity Low

- Style classes, not IDs or tags (all CSS is global), and don't qualify a
  class with a tag (`div.card`).
- Nest one level under the component's block where possible; never chain
  more than needed to reach the element.

  ```css
  /* ❌ Bad */
  .charger-details .section .list .item .text {
  }

  /* ✅ Good */
  .charger-details {
    .text {
    }
  }
  ```

- Don't win with `!important` or a longer selector: fix the rule that
  loses. `!important` is only for base rules and utilities that must beat
  every component (like `[hidden]`), with a `biome-ignore` saying why.
- Wrap a shared base selector in `:where()` to keep its specificity at
  zero when components should override it easily.

## Don't Repeat Yourself

- The same declarations in several components belong in one place: a base
  rule, a utility class or a shared component.
- Use the utility classes for common one-off patterns (`.text-center`,
  `.visually-hidden`) rather than a new class with one declaration.
- Merge media queries for the same breakpoint in a file, and don't restate
  in a modifier what the block already sets.

## No Dead or Redundant CSS

- Delete the rules of classes no markup uses any more, in the pull request
  that removes the markup.
- Don't restate the browser's default (`display: block` on a `div`) or what
  a base rule already sets, and don't override a declaration on the next
  line.
- Use a longhand when you mean one side (`margin-block-start`), not a
  shorthand that also resets the others.

## Layout and Robustness

- Space items with flex or grid and `gap`, rather than margins on each
  child.
- Avoid fixed heights and widths for content; use `min-` and `max-` sizes,
  so longer translations and larger font sizes fit.
- Prefer logical properties (`margin-inline`, `padding-block`,
  `inset-inline-start`) to physical ones.
- Write mobile first: base styles for small screens, `min-width` media
  queries (or container queries) for larger ones.
- Respect `prefers-reduced-motion` in animations and transitions, and style
  `:focus-visible` instead of removing outlines.
