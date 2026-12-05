# POC-05: Collaboration & CRDT Sync (Yjs + `y-prosemirror` + SQLite Authority)

**Date:** 2026-12-05
**Host:** macOS 27.2.1 (`arm64`, Apple M5, 16 GB RAM), Node.js `v26.7.0`
**Linked ADR:** `ADR-010` (Collaboration & CRDT Model)
**Status:** **PASSED (10/10 scenarios) — Yjs + `y-prosemirror` + Hocuspocus selected for Stage 6**

---

## 1. Installed Packages & Licenses

| Package | Version | License |
|---|---|---|
| `yjs` | `13.6.33` | **MIT** |
| `y-prosemirror` | `1.3.7` | **MIT** |
| `@hocuspocus/server` *(checked via npm)* | `4.9.0` | **MIT** |

---

## 2. Scenario Verification Matrix (Spec §12)

| # | Scenario | Observed Outcome | Result |
|---|---|---|---|
| 1 | Simultaneous typing (Client A + Client B) | Converged byte-identically (`length: 12`) | **PASS** |
| 2 | Independent section edits | Both sections converged cleanly across clients | **PASS** |
| 3 | Overlapping formatting marks (`y-prosemirror`) | Concurrent bold + italic marks converged (`pmA.eq(pmB) === true`) | **PASS** |
| 4 | Offline edit queue while disconnected | 2 local transactions queued reliably | **PASS** |
| 5 | Reconnection & replay | All offline edits reconciled with zero loss | **PASS** |
| 6 | Duplicate & out-of-order update delivery | Reversed + duplicated updates converged identically | **PASS** |
| 7 | Server restart recovery (SQLite `sync_updates` replay) | Fresh `Y.Doc` replayed SQLite update log; `clientC` matched exact text | **PASS** |
| 8 | Server-side authorization & immediate revocation | Viewer (`tok-carol`) & revoked editor (`tok-bob`) rejected with `PERMISSION_DENIED`; unauthorized edit never merged | **PASS** |
| 9 | Schema version guard | Mismatched `schemaVersion` rejected with `SCHEMA_UNSUPPORTED` | **PASS** |
| 10 | Large update batch (500 concurrent updates) | Merged and converged across clients in **117.23 ms** (`7,126 B` encoded state) | **PASS** |

---

## 3. Key Implementation Invariant Discovered

During initial POC-05 testing, direct server-side initialization of `Y.Doc` state outside the persisted `sync_updates` append log caused missing struct dependencies upon restart recovery. **Rule for Stage 6:** every initial seed and state transition on the collaboration authority must flow through the persisted update log before broadcasting to clients.
