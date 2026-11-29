# ADR 0010: Channel Title Storage Format — Canonical "#name"

## Status

Accepted

## Context

1. **Two storage formats coexisted.** The deep channel subsystem (commit `3d8d3af5`) writes channel
   session titles as `#name` (`createSession`, `rename`, `updateSession` run `normalizeChannelName`
   then prefix a hash). Channels created before it kept bare names. The mixed formats surfaced as a
   double-hash display bug (#27): display seams that draw their own hash decoration concatenated it
   onto a title that already carried one.
2. **Channel names are stricter than titles.** `normalizeChannelName` enforces `^[a-z0-9_-]+$` — the
   name is the `#`-mention routing key. A title such as `smalltalk-删除` can never form a valid name,
   so the rename path can never migrate it.

## Decision

1. **Canonical stored format for channel session titles: `#name`.** This matches the write path the
   deep channel subsystem introduced; the write path stays unchanged.
2. **Display and reader seams strip before decorating.** `withHashPrefix` (history-search) and the
   sidebar's clean-title pattern remove any leading hash from stored values, then add exactly one.
   Readers should stay tolerant of stray legacy formats.
3. **Legacy bare-name titles migrate through the product's own path**, not direct database surgery:
   `scripts/migrate-channel-titles.mjs` (dry-run by default) renames such channels via
   `updateSession`, which is idempotent. Titles whose characters cannot form a valid channel name are
   collected as failures; session 98 (`smalltalk-删除`) was removed with the owner's consent instead
   of being migrated.

## Consequences

- New code may assume a channel title starts with `#`, but readers remain tolerant of stray legacy
  values, so pre-migration backups restore into a still-working app.
- Creating a channel whose name contains characters outside `^[a-z0-9_-]+$` fails at creation, by
  design; pick an ASCII name and put display nuance in the description.
- The migration script remains as a record; re-running it reports no work needed.
