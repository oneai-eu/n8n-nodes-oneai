# `openapi.json` — provenance

Without this file every drift report is unfalsifiable: a "drift" finding only means something if you
can say *drifted from what*. Regenerate the snapshot and update every field below in the same change.

| | |
|---|---|
| **Source repository** | oneAI platform (`forgejo.onedeploy.dev/oneai/oneai`) |
| **Git ref** | tag `v2026.12.13` (the production release) |
| **Commit** | `59274b98b348c24d276a80b60b76aab7a1101171` |
| **Commit date** | 2026-12-13T08:44:51+00:00 |
| **Commit subject** | `feat(redaction): merge overlapping matches and also match values written in other forms (#4623)` |
| **Snapshot taken** | 2026-12-20 |
| **Generator** | `npx tsx src/scripts/update-openapi.ts` (Yedra `app.build()`) |
| **Working tree** | a checkout of the tag; the generator ran with placeholder environment variables, not a real `.env`, so no secret was read |
| **SHA-256** | `f79949c0e71e42cb85a869f793f5ef4db39353ad2864f43260e6209b30dfaa5c` |
| **Size** | 1 171 074 bytes |
| **Contents** | 431 paths / 537 operations |

## What changed against the previous snapshot

Previous: `2c29f06b21b164839345af849f6834fc1c4a5449`, 2026-10-27, 311 paths / 395 operations,
SHA-256 `ea880621a329d86808959ef27a49f455370f59a96c674e336188fb8b8cf494a0`.

The file is larger mostly because the generator now writes it pretty-printed and because of the
new surface (workflows, canvas apps, workspaces). `scripts/drift-check.mjs` against this document
finds **0 failures** on the shipped surface of 74 operations. One removal matters: the dataset
schema `PATCH` endpoint is gone, which is why `dataset:updateSchema` is a named exemption in the
drift check and ends in a clear error.

## Regenerating

```bash
# from a CHECKOUT of oneai at the ref you want to measure against
npx tsx src/scripts/update-openapi.ts     # writes ./openapi.json
cp openapi.json <this repo>/openapi/openapi.json
# then update every row of the table above, including the hash
```

The check refuses to run against a spec with zero paths, and warns loudly below a plausible floor —
see the vacuity guards in `scripts/drift-check.mjs`. It cannot, however, detect that a *valid* spec is
simply old. That is what the commit and date above are for, and why they are not optional.
