# Reviewing pull requests in this repository

`@kazamap/grid` is a React data grid for spatial data on TanStack Table (v8) and TanStack Virtual: floating filters,
virtual scrolling and block loading through a `dataSource`, pending edits, saved column defaults, and a geometry plugin
(`@kazamap/grid/geometry`) that shows and edits geometry columns on MapLibre GL JS with `@kazamap/react-maplibre-draw`.
Apps depend on its behaviour: the README and the JSDoc of `src/types.ts` are what users read.

## What to look for, most important first

1. **Bugs.** Wrong filtering, sorting or row identity, edits lost or applied to the wrong row, block loading that
   requests the same rows twice or shows stale rows after a filter change, focus and selection that point at a row no
   longer there, listeners, timers or map instances left behind on unmount
2. **Behaviour changes.** A change of what a prop does, of a default, of keyboard handling or of what is saved needs a
   reason in the pull request, and the README and `src/types.ts` JSDoc updated with it
3. **Rendering cost.** Rows are drawn again only when something about them changes (see "Things to know" in the
   README). Point out new work done for every row on every render, values recreated on each render that are passed
   down as props or dependencies, and closures that read state the row memo does not know about
4. **Edits are proposals.** Pending edits stay pending until the app saves them; the grid does not change the app's
   data in place
5. **Accessibility**: the grid's roles and `aria-*` attributes, focus that stays visible and reachable from the
   keyboard, labels on every control, both locales complete
6. **Tests.** Logic without a DOM is tested next to it (`src/core/*.test.ts`), the grid and hooks in jsdom. A behaviour
   change without a test is worth a comment

## Conventions (do not flag these as problems)

- Components and plain functions in PascalCase, hooks starting with `use`, file names in snake_case
- Prettier with single quotes and `arrowParens: avoid`
- Everything is in English except the Japanese locale (`GRID_LOCALE_JA`). Code comments explain the code as it is, not
  how it came to be

## Security

A separate workflow reviews security on the code without comments (`.github/workflows/security-review.yml`). Still
point out anything that feeds cell values or data into `innerHTML`, `dangerouslySetInnerHTML` or URLs, evaluates
strings from data, stores data the app did not ask to be stored, adds network requests, or widens the permissions of a
workflow.
