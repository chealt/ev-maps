# The CSS Sustainability Check

You are checking one pull request of this repository: does the CSS it
adds or changes stay maintainable, and does the code base's CSS around it?
Read the CSS sections of `docs/DEVELOPMENT_GUIDELINES.md` first (co-located
CSS, `packages/app/src/layouts/global.css` only for variables, base styles
and utilities, CSS variables for all values), and skim `global.css` for the
base rules, utilities and variables that already exist. Biome lints the CSS
(`bun run lint:css`): don't repeat what a linter catches (syntax, unknown
properties, duplicate properties in one block).

Below are the pull request's changed files and its diff (cut short when
it's long: then read the files themselves). Focus on the change, but grep
the rest of `packages/app` and `packages/ui` for what it repeats. Look for:

1. **Repetition:** the same rule, or the same group of declarations, in
   several components (e.g. a per-component `[hidden] { display: none }`
   where one base rule in `global.css` does it for all). Say where the one
   shared rule, utility or variable should live.
2. **Over-specificity:** long selector chains, IDs, element-qualified
   classes (`div.card`), nesting deeper than needed, `!important`, or
   selectors that fight another rule instead of fixing it.
3. **Hard-coded values:** colors, spacing, sizes, radii, shadows,
   durations or z-indexes where a CSS variable exists or should.
4. **Misplaced CSS:** component styles in `global.css`, or base styles and
   utilities copied into components; inline styles where a class belongs.
5. **Dead or redundant CSS:** rules for classes no markup uses,
   declarations that restate the default or what a base rule already sets,
   overrides that undo the line above.
6. **Other common issues:** magic numbers, physical properties where
   logical ones fit the rest of the code, media queries that duplicate
   each other, layout done with fixed sizes where flex or grid fits.

Judge from the code: grep before you call something unused or repeated.
Don't flag something you're not sure of, or a style preference with no
cost; say what you'd check instead. Only the CSS is in question.

Write your report in Markdown for the pull request's author, short: for
each problem, the file (and line), what's wrong in one or two sentences,
and the concrete fix. Put problems the pull request introduces first, then
existing ones nearby that are worth a follow-up (these don't fail the
check). If the CSS is fine, say so in a sentence. Make the last line of
your report exactly `VERDICT: OK` when the pull request's CSS is
sustainable, or `VERDICT: CHANGES NEEDED` when what it adds or changes
should be fixed.
