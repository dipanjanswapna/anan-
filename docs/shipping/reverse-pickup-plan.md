# Reverse pickup plan

Status: not wired.

- No verified courier reverse-pickup endpoint exists in this repo.
- Courier pickup API (KI-107) also lacks official endpoint/panel IDs.
- Next action: obtain official reverse-pickup request schema and auth from each
  courier, add a pure payload builder and mocked HTTP test, then call it from a
  new `requestReversePickup` step. Do not guess endpoints.
