# Claude Code

This project uses the Payload CMS skill at `.claude/skills/payload/`.
Start with `.claude/skills/payload/SKILL.md` for a quick reference, then see `.claude/skills/payload/reference/` for detailed docs.

## Payload 3 + 4

The plugin supports both majors (`payload: ^3.0.0 || ^4.0.0-beta.12`). The dev harness runs on v4.

- **Local API access:** v4 defaults `overrideAccess` to `false`; v3 defaulted to `true`. Every Local API call in `src/` passes `overrideAccess` explicitly: `true` for the plugin's own writes and webhook lookups, `false` plus `req` for the widget's reads.
- **Collection defaults:** v4 turns on `versions` and `authorship` by default, and `sms-logs` sets both to `false`. A new collection must decide both.
- **Admin styling:** use v4 `--color-*` tokens, with the v3 `--theme-*` variable as the `var()` fallback.
- **Dev build:** `pnpm exec next build dev` skips Next's type-check (`dev/next.config.mjs`), because the dev app's generated slugs reject `src`'s string slugs. Regenerate the import map (`pnpm dev:generate-importmap`) after a Payload bump.
