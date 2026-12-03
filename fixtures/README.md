# ADF fixtures

Real Confluence page bodies (atlas_doc_format) dumped from the dev site via the
DriftGuard project page → "Fetch page ADF". Save each as `<name>.json` containing
only the `adf` object. Phase 1 parser tests run against these files.

Wanted:
- `decisions-page.json` — a page with a Decision block (2+ decision items)
- `meeting-notes.json` — a page with an Action items list: one task with @mention + date, one done task
