# Forester Theme

A custom theme for [Forester](https://www.jonmsterling.com/jms-005P.xml), based on [forester-base-theme](https://git.sr.ht/~jonsterling/forester-base-theme) by Jon Sterling.

## Customizations

This theme extends the base Forester theme with the following additions:

- **Interactive knowledge graph** (`graph.js`) -- Cytoscape.js-powered visualization of semantic relations between concepts, with clickable nodes that open content cards.
- **Hover preview cards** (`hover-card.js`) -- hovering over a local tree link shows a floating card with the linked tree's title, taxon, and content preview (including rendered LaTeX).
- **Card-style transclusions** -- transcluded definitions, theorems, and other taxon-typed blocks are rendered as bordered cards with color-coded left edges.
- **Floating table of contents** -- collapsible TOC panel anchored to the left edge.
- **CJK font support** -- Source Han Sans / Serif for Chinese, Japanese, and Korean text.

## Setup

This theme is intended to be used as a git submodule inside a Forester project:

```
git submodule add <this-repo-url> theme
```

### Fonts

Font files are excluded from this repository. To set up fonts locally:

1. **KaTeX fonts**: copy from `node_modules/katex/dist/fonts/` after running `npm install`, or download from [KaTeX releases](https://github.com/KaTeX/KaTeX/releases) (MIT license).
2. **Inria Sans**: download from [Google Fonts](https://fonts.google.com/specimen/Inria+Sans) (OFL-1.1 license).
3. **Source Han Sans / Serif** (optional, for CJK): download from [Adobe](https://github.com/adobe-fonts/source-han-sans) (OFL-1.1 license).

Place all font files in the `fonts/` directory.

### JavaScript bundle

The `forester.js` bundle includes KaTeX and ninja-keys. To rebuild after modifying `javascript-source/forester.js`:

```
cd theme
./bundle-js.sh
```

## License

The base theme is licensed under CC0-1.0. Custom additions follow the same license. See `LICENSES/` for details on bundled dependencies.
