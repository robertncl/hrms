# Fonts

Self-hosted because the page CSP is `font-src 'self'` (see `src/index.html`):
no Google Fonts link will load, so every face the app sets must be a file here
and must be declared with `@font-face` against `/assets/fonts/…`.

| Family | Files | Used by | Licence |
|---|---|---|---|
| Inter | `Inter-{Regular,Medium,SemiBold,Bold}.woff2` | `--font-sans` / `--font-display`, the whole UI | OFL-1.1, `OFL.txt` |
| JetBrains Mono | `JetBrainsMono-{Regular,SemiBold}.woff2` | `--font-mono`: codes, IDs and keyboard hints | OFL-1.1, `OFL.txt` |

Both come with the ACME Corp Design System, and their `@font-face` rules are in
the vendored `src/styles/acme.css`. To update them, re-vendor that file and copy
the font files across with it.
