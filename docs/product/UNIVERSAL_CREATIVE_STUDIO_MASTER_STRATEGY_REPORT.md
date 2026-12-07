# Universal Creative Studio — Master Competitive Benchmark, Product Architecture & AI Strategy Report

**Prepared:** December 6, 2026  
**Sources Unified:**

1. [`writing-studio-competitive-review.pdf`](file:///Users/ritik/Documents/Studio/docs/product/writing-studio-competitive-review.pdf) (_The Writing Studio Benchmark_, December 2026 — live `1360×860` UI captures & teardown of **Scrivener, Ulysses, Atticus, Reedsy Studio, Dabble, Novelcrafter**).
2. Cross-Suite Web & Live Binary Benchmark Audit across **17 Products**: **Vellum, Atticus, Reedsy Studio, Scrivener 3, Ulysses, Dabble, Novelcrafter, Obsidian, Craft Docs, Notion, Affinity by Canva, Adobe InDesign, Canva, Zotero 7/8, BookBrush, Boxshot, Placeit, Sudowrite, and ProWritingAid**.
3. Spec §32 & Live API Provider Verification (**Groq, Jina AI, OpenRouter, Ollama**).

---

## Executive Verdict & Product Positioning

> **Positioning Thesis:** _"The calm, local-first book studio with the shortest path from sentence to finished book."_

Universal Creative Studio (UCS) already holds two structural advantages over almost every product in this category:

1. **Distinctive Editorial Identity:** Warm cream paper surfaces (`#FBF8F2`), restrained amber accents, clean serif book typography, light/dark/high-contrast semantic tokens ([`design-system.css`](file:///Users/ritik/Documents/Studio/packages/design-system/src/styles/design-system.css)), and local-first SQLite + portable package ownership give UCS more warmth and permanence than utility-gray tools or cloud SaaS editors.
2. **Unmatched End-to-End Pipeline Breadth:** No single competitor combines **Research & Citations → Long-Form Writing & Corkboard → Editorial Review → Spatial Composition → Multi-Format Publishing (PDF, EPUB 3.4, DOCX, HTML, Markdown) → Real-Time 3D Book Proofing → Local Sync & Sandboxed Extensions** inside one offline-first desktop application.

**Why UCS still feels incomplete compared to category leaders:**

- **Writing Studio (`Write`) feels chrome-heavy rather than quiet:** As measured in the `1360×860` capture review, **~300 px of chrome** (metadata chips, document title header, utility row, and a 21-button 77 px formatting bar expanding to 26 buttons inside tables) sits above the first line of prose, while **Focus Mode** only hides sidebars rather than entering a true distraction-free Composition Mode.
- **Navigation and forms crowd creative surfaces:** Global studio destinations are duplicated across top personas, the 12-item Left Navigator, and 13 action buttons on Project Overview, while Research, Review, Composition, and Publish stack admin-style `<form>` cards above creative canvases.
- **Several silos are only partially connected:** Scene cards (`sections`) do not drive manuscript prose or compilation order; `PublishStudioView` slices raw blocks instead of rendering true paginated sheets; `CompositionStudioView` lacks text-frame threading to manuscript chapters and carries ~428–508 px of vertical chrome; and `remote-endpoint` sync / several declared extension permissions remain stubs.
- **Optional AI (`Spec §32`) is designed on paper but not yet wired:** While three user-supplied BYOK keys (Groq, Jina, OpenRouter) are live and high-value, UCS has zero BYOK UI or runtime adapters—and needs `logger.ts` redaction + `electron.safeStorage` hardening first.

---

## Part 1 — Writing Studio Deep Benchmark (Synthesizing `writing-studio-competitive-review.pdf` + Full Code Audit)

### 1.1 Current `Write` Build Diagnosis (`1360×860`)

| Surface Element         | Current UCS Measurement / Reality                                                                                                                                                                     | Best-in-Class Competitor Pattern                                                                                                          | Exact Gap                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Prose Column**        | `652px` serif measure, calm cream canvas                                                                                                                                                              | **Ulysses / Reedsy**: Quiet paper, minimal persistent controls above prose                                                                | **Subtraction needed:** Keep the measure & typography; remove ~200 px of furniture above the first line                                                |
| **Formatting Bar**      | 21 static buttons (`77px`, 2 rows; 26 inside tables) in [`ManuscriptEditor.tsx`](file:///Users/ritik/Documents/Studio/apps/desktop/src/renderer/src/components/editor/ManuscriptEditor.tsx#L671-L932) | **Dabble / Atticus**: 1 compact 40 px row; **Ulysses / Reedsy / Craft**: floating selection bubble + `/` menu                             | Collapse to a single **40 px toolbar** + overflow (`⋯`), move _Save Revision_ to Inspector/Menu, add floating selection bar + `/` menu                 |
| **Navigator**           | Studio (6) + Library & Tools (7) above Documents (2); duplicated on Overview (13 buttons) & topbar                                                                                                    | **Ulysses**: Scene cards with title, excerpt, Draft/Revise/Final chip; **Scrivener**: Hierarchical Binder; **Obsidian**: Slim icon ribbon | Promote **Scene/Chapter Cards** (with excerpt & status) to top of Binder; move utility views into a slim **44 px icon ribbon** + `⌘K`                  |
| **Right Inspector**     | Flat stack (Outline, Revisions, Word Count, Document ID, Language, Timestamps)                                                                                                                        | **Scrivener / Zotero 7**: Tabbed / collapsible inspector; **Reedsy / Dabble**: Goals & Insights                                           | Replace flat dump with **4 Inspector Tabs** (_Outline · Notes · Comments · History_) and collapse IDs/paths into disclosures                           |
| **Goals & Rituals**     | Small `"Goal 12%"` chip + numeric input                                                                                                                                                               | **Reedsy**: Daily words, streak, check-ins, goal ring; **Dabble**: Sprint timer, today's word count                                       | Add a visual **Daily Goal Ring**, **7-Day Streak**, **Session Word Counter**, and built-in **Writing Sprint Timer** inside the Inspector               |
| **Focus / Composition** | Hides sidebars only; topbar, tab strip, and status bar remain visible                                                                                                                                 | **Scrivener Composition Mode / Ulysses Focus**: Full-bleed dimmed backdrop, centered paper, auto-hiding HUD                               | Rename current sidebar toggle to **Hide Panels** and ship a true **Composition Mode** hiding topbar, tabs, and status bar + optional Typewriter Scroll |

### 1.2 Competitor Matrix — Writing & Planning Studios

| Product              | Model & OS                                  | Workflow & UI Design                                                                                                                                   | Key Innovations to Borrow                                                                                                                                                    | Watch-Outs to Avoid                                                             |
| -------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Ulysses**          | Subscription ($39.99/yr) · Apple-only       | 3-pane (`⌘1/⌘2/⌘3`) + Dashboard (`⌘4`); **Material Sheets** excluded from counts/exports; faded Markdown XL syntax                                     | Scene cards with **excerpts + Draft/Revise/Final pills**; kinetic **Goal Progress Rings**; floating format pill; genuine Typewriter Scroll                                   | Apple lock-in; weaker spatial layout and research citation tooling              |
| **Scrivener 3**      | One-time ($59.99) · Win/Mac/iOS             | Hierarchical Binder → **Scrivenings Mode** (fuse folder scenes cleanly) / **Corkboard** / **Outliner** + Lockable Split + Tabbed Inspector + _Compile_ | **Tabbed Inspector** (_Synopsis, Notes, Snapshots, Comments_); **Scrivenings continuous editing**; pre-seeded _Draft / Research / Material / Front Matter_ folders           | Visually dated/dense chrome; intimidating Print/Ebook Compile UX                |
| **Atticus**          | One-time ($147) · Cross-platform            | Top **Writing ↔ Formatting** mode switcher; 1-row toolbar; compact status bar (_Saved, Export, Timer, Words_); right Habit panel + slide-out preview   | Clean **Writing / Formatting** rhythm; built-in **sprint/habit timer**; **Synced Blocks** (_About the Author_); 1,500+ Google Fonts + Custom Theme Builder                   | Editor typography is serviceable rather than editorial-grade                    |
| **Reedsy Studio**    | Free core + $4.99–$7.99/mo tiers · Web      | Dark icon rail + navy binder + white page; Planning Boards → **Pin Notes beside draft** → Suggesting Mode + **Timeline** scrubber → POD/EPUB           | **Daily Goal Ring + Check-Ins + 7-day Streak** in right Insights panel; **Pin-to-Sidebar** notes; real **inline Suggesting Mode** & margin comment threads                   | Web-first/limited offline; locked history past 30 days on free tier             |
| **Dabble**           | Cloud subscription                          | Clean rail (_Manuscript, Plots, Characters, Notebook_) + compact white canvas + **Goals / Notes / Plots** right tabs                                   | **Visible Sprint Timer**; today's word tally; clean _"Local / Saved"_ confidence indicator                                                                                   | Lightweight export/publishing & zero DTP layout                                 |
| **Novelcrafter**     | Subscription + BYOK                         | Planning grid/matrix + modular prompt workshop + always-adjacent **Codex Wiki**                                                                        | **Scene status & tag chips**; **Codex entity cross-referencing** (auto-links characters/locations/facts across prose)                                                        | Dense gray utility aesthetic (`planning-first`, intimidating for calm drafting) |
| **Obsidian & Craft** | Obsidian Free+Sync / Craft Pro (~$8–$10/mo) | **Obsidian**: 44 px Ribbon + collapsible sidebars + stacked panes + plugin store. **Craft**: hover-reveal handles, cards, `120–200ms` spring popovers  | **44 px Icon Ribbon** separating tools from manuscript; **hover-reveal controls**; **Side Peek** card drawers; **`120–200ms` ease-out motion**; inline YAML/Properties chips | Over-reliance on community setup (Obsidian) or Apple ecosystem lock-in (Craft)  |

---

## Part 2 — Cross-Suite Benchmark: Services, UI Motion, Models, Formatting, Templates & Automations

### 2.1 Publishing & Typesetting (**Vellum · Atticus · Reedsy**) vs. UCS [`PublishStudioView.tsx`](file:///Users/ritik/Documents/Studio/apps/desktop/src/renderer/src/components/PublishStudioView.tsx)

- **Structured Element Model:** Vellum & Atticus treat book parts as distinct typed elements (_Title Page, Copyright with ISBN/edition fields, Dedication, Epigraph, Prologue, Part, Chapter, Epilogue, Also By grid, About the Author Synced Block_) with per-target visibility (_Print Only vs. Ebook Only vs. Both_).
- **Micro-Typography & Paged Media Options:**
  - **Dynamic Gutters & Bleed:** Vellum and Reedsy automatically scale inner binding gutters based on page count and support full-bleed background images/chapter openers.
  - **Drop Caps & Lead-Ins:** Atticus supports N-line drop caps _and_ small-caps first-clause lead-ins automatically after chapters or custom SVG/PNG scene-break ornaments (while suppressing indent cleanly).
  - **Real Live Device Previewer:** Vellum & Atticus give the live paginated previewer ~65–70% of the screen beside a compact ~320 px configuration sidebar.
- **Concrete Live Bugs / Gaps Verified in UCS Publishing (`release/mac-arm64` build audit):**
  - **EPUB 3.4 works cleanly:** W3C `epubcheck` passed with `0 fatals / 0 errors / 0 warnings / 0 infos`.
  - **Print PDF Title Page Bug:** [`publishing.ts`](file:///Users/ritik/Documents/Studio/packages/project-format/src/publishing.ts#L450-L474) sets `text-align: center` on `.ucs-title-page`, which is overridden by the later `p { text-align: justify; }` rule—snapping subtitle, author, and edition left.
  - **PDF Table of Contents Lacks Page Numbers:** Chromium `printToPDF` ignores `target-counter()`, so TOC entries lack page numbers and leaders (needs a 2-pass measurement/injection step or bundled local Paged.js per [ADR-006](file:///Users/ritik/Documents/Studio/docs/adr/ADR-006-pagination-pdf-pipeline.md)).
  - **Publish UI Discards Backend HTML Preview:** [`PublishStudioView.tsx`](file:///Users/ritik/Documents/Studio/apps/desktop/src/renderer/src/components/PublishStudioView.tsx#L424-L479) fetches `previewRes.html` then drops it and slices AST blocks (`L973-L986`), diverging from real pagination.
  - **DOCX SVG Interop & Round-Trip:** `buildDocxArchive` embeds bare `.svg` without PNG fallback (`textutil` drops bare SVGs) and omits title page subtitle/edition, TOC, running headers, and captions; `import.docx` drops `<w:pBdr>` scene breaks (`importers.ts:624`).

### 2.2 Spatial Layout & DTP (**Affinity by Canva · InDesign · Canva**) vs. UCS [`CompositionStudioView.tsx`](file:///Users/ritik/Documents/Studio/apps/desktop/src/renderer/src/components/CompositionStudioView.tsx)

- **Affinity Unified Studio & Context Toolbar:** One unified `.af` app switches cleanly across _Vector · Pixel · Layout · AI_ using one top **Context Toolbar**, customizable **Studio Presets**, and a built-in **Script Panel** capable of batch-generating layout variants and placing folders of assets automatically.
- **InDesign Text Threading & Optical Margin Alignment:** Clickable frame **in-ports / out-ports** flow overset manuscript copy across pages continuously, **Parent Pages** propagate live changes safely, and **Optical Margin Alignment** hangs punctuation cleanly beyond column rules.
- **Figma UI3 Edge-Docked Panel Lesson:** Figma permanently abandoned floating sidebars with canvas gaps and returned to **edge-docked panels** + compact canvas HUD pills.
- **Verified UCS Gaps:** `CompositionStudioView` hides the global Inspector only to build a duplicate right sidebar, consumes `428–508 px` vertically above the pasteboard, clips Spread View at `72%` read-only width (`1360×860`), flags `OUTSIDE_MARGINS` warnings on `full-bleed` pages ([`composition.ts#L400-L414`](file:///Users/ritik/Documents/Studio/packages/domain/src/composition.ts#L400-L414)), uses narrow justified columns without `hyphens: auto`, lacks text-frame threading (`linkedNextFrameId`), and diverges from [ADR-008](file:///Users/ritik/Documents/Studio/docs/adr/ADR-008-composition-scene-model.md) (Konva).

### 2.3 Research & Citations (**Zotero 7/8 · Obsidian Better BibTeX**) vs. UCS [`ResearchStudioView.tsx`](file:///Users/ritik/Documents/Studio/apps/desktop/src/renderer/src/components/ResearchStudioView.tsx)

- **Zotero 7 Vertical Collapsible Inspector + Integrated Reader:** Replaced dense horizontal tabs with collapsible vertical sections, density toggles (_Compact / Comfortable_), and built-in tabbed PDF/EPUB highlighters.
- **Zotero 8 Unified Citation Dialog:** Instant `@citation` search bar with **Quick Select** (active/open sources surfaced first), one-click **Library Mode** toggle, inline page/line locators (`p. 42`), and automated `.bib` / bibliography generation.
- **Verified UCS Gaps:** 100% manual form entry (`Add Source` / `Add Annotation` cards stacked above list), no `.bib`/`.ris`/CSL-JSON/DOI import, no built-in PDF annotation viewer, no inline `@citation` insertion in ProseMirror, and no auto-compiled bibliography chapter.

### 2.4 3D Mockup Studios (**BookBrush · DIY Book Covers · Boxshot · Placeit**) vs. UCS [`Preview3DView.tsx`](file:///Users/ritik/Documents/Studio/apps/desktop/src/renderer/src/components/Preview3DView.tsx)

- **Models, Materials & Marketing Output:** Boxshot provides parametric **Hardcover Board Overhang + Hinge Groove**, **Paperback / Open Spread**, explicit spine width from page count & GSM, **Matte / Gloss UV / Linen Cloth / Metallic Foil** shaders, **HDRI** lighting, and **Page Edge Tinting**. BookBrush & Placeit add **Box Set stacks**, **Composite Device Scenes** (_Hardcover + E-Reader_), **1-click hero camera angles**, **Transparent Background PNG** cutouts, and **360° Turntable MP4/WebM loops**.
- **Verified UCS Gaps:** `Preview3DView.tsx` already features a genuine Three.js PBR `RoomEnvironment`, animated page-turn leaf, and `paginateStyledBlocks` canvas paginator, but lacks material finishes, cover board overhang, camera presets, transparent PNG export, turntable animation export, and parity with selected `bookStyle`/embedded images. Sample Book `cartographer-cover.svg` also overflows its `544 px` gold frame ([`studio-service.ts#L455`](file:///Users/ritik/Documents/Studio/packages/application/src/studio-service.ts#L455)).

### 2.5 Animations & Tactile UI Craft (**Craft · Ulysses · Notion**)

- Keep transitions strictly functional and fast (**120–200 ms**, `ease-out` entering / `ease-in` exiting, full `prefers-reduced-motion` support per WCAG AA).
- Apply **hover-reveal block controls**, **accordion height transitions** in collapsible Inspector sections, **smooth sidebar collapse** without jarring prose reflow, **kinetic goal rings**, and subtle active/focus feedback.

---

## Part 3 — AI Strategy, Live API Key Assessment & Security Blueprint (`Spec §32`)

### 3.1 Industry Stance: Why Local-First + Opt-In BYOK Wins

Publishing tools divide into **Craft Purists** (**Vellum, Atticus, Scrivener, Ulysses** — zero built-in generative AI so authors maintain clean copyright/human authorship compliance) and **Workshop/Productivity Tools** (**Novelcrafter, Zotero AI plugins, Affinity Canva AI, ProWritingAid, Craft, Notion** — supporting **BYOK** API keys, **local Ollama / LM Studio** endpoints, and deterministic prose diagnostics).

Per **Spec §32.1–§32.4** ([`UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md`](file:///Users/ritik/Documents/Studio/docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md#L2818-L2862)) and [ADR-013](file:///Users/ritik/Documents/Studio/docs/adr/ADR-013-telemetry-privacy-defaults.md):

- Core UCS **must remain 100% functional offline at USD $0** with AI **disabled by default**.
- AI output may **never overwrite manuscript prose automatically** — only user-triggered, passage-scoped suggestions (Review diff / Citation extraction / Alt-text / Summary).
- Zero hardcoded keys or plaintext credential storage inside `project.json`, `workspace.sqlite`, or `.ucs` archives.

### 3.2 Live Verification of User-Supplied API Credentials

Tested in-memory on December 6, 2026 (zero credentials written to disk):

| Provider         | Redacted Key          | Verified Status          | Observed Quotas, Models & Behavior                                                                                                                                                                                                                                                                                                                                                                                                                 | Best Role Inside UCS (`Spec §32` Optional BYOK)                                                                                                                                                                |
| ---------------- | --------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Groq**         | `gsk_HVyI...qEZF`     | **Active & Usable**      | **11 active models** including `openai/gpt-oss-120b` (`131K` ctx, `65,536` max completion tokens, tools/JSON/reasoning), `whisper-large-v3`, `whisper-large-v3-turbo`, `qwen/qwen3.8-27b`. Live test returned `HTTP 200` in **0.509 s** (`"OK"`). Rate limits: **1,000 req/day** & **8,000 tok/min**. _(Requires high `max_tokens` due to initial reasoning tokens.)_                                                                              | **Fast Passage Rewrites, Copy-Edit Suggestions (`ReviewSuggestion`), & Audio Interview Transcription** (`whisper-large-v3-turbo` → Research interview notes).                                                  |
| **Jina AI**      | `jina_784...cwdS`     | **Active & Usable**      | Authenticated `r.jina.ai` Reader returned `HTTP 200` at **500 RPM** (vs. 20 RPM anonymous). `POST /v1/embeddings` (`jina-embeddings-v3`, 1024 dims) and `POST /v1/rerank` (`jina-reranker-v2-base-multilingual`) returned `HTTP 200`. **30 catalog models** including **`jina-ai/jina-ocr-v1`**, **`jina-ai/jina-vlm`**, `ReaderLM-v2`, `jina-reranker-v3`/`v3.5`, `jina-embeddings-v5-*`. _(`s.jina.ai` timed out at 15 s; `/user/balance` 404.)_ | **Research Studio Web Capture (`r.jina.ai` → SHA-256 Markdown asset)**, **Archival PDF/Scan OCR (`jina-ocr-v1`)**, **Image Alt-Text (`jina-vlm`)**, and optional hybrid semantic search alongside SQLite FTS5. |
| **OpenRouter**   | `sk-or-v1-980...1752` | **Active (Free Tier)**   | `is_free_tier: true`, `total_credits: 0`, `free_model_daily_requests`: `3 used / 50 limit / 47 remaining` (`2026-12-06`). **428 models** total (**12 `:free` models**; `recursive/flint-v1.1:free` succeeded, `google/gemma-4-26b-a4b-it:free` hit upstream `429`). Tiny `openai/gpt-4o-mini` call succeeded (`$0.0000018` grace usage) despite `$0` credits.                                                                                      | **Secondary / Experimental Multi-Model Gateway** (BYOK fallback when Groq TPM is tight or user supplies funded credits).                                                                                       |
| **Ollama Cloud** | `eaca...mpac`         | **Blocked (`HTTP 402`)** | Authenticates validly (`402` vs `401` on bad key) and public catalog lists 27 models, but both `/api/chat` and `/v1/chat/completions` return **`HTTP 402` (_"Add usage credits or subscribe"_)**.                                                                                                                                                                                                                                                  | **Local `http://localhost:11434` Ollama primary** (100% offline/free without key); support `ollama.com` URL only when funded by user.                                                                          |

> **Security Hygiene Note:** Because three credentials are live and active, treat keys pasted into chat logs as potentially exposed and rotate them if needed before production use.

### 3.3 Required Architecture & Pre-Integration Guardrails in UCS

Currently [`security.ts`](file:///Users/ritik/Documents/Studio/apps/desktop/src/main/security.ts#L6-L57) enforces `connect-src 'none'` in production and zero outbound HTTP exists in `apps/` or `packages/`. Before wiring any BYOK adapter:

1. **Fix [`logger.ts`](file:///Users/ritik/Documents/Studio/packages/persistence-sqlite/src/logger.ts#L7-L60) Redaction Gap First:** Right now `REDACTED_KEYS` omits keys like `key`, `x-api-key`, `prompt`, `messages`, and `redactValue()` slices unmatched strings to 64 characters—which can leak an entire 56-character Groq/Ollama key if present inside an error string. Add regex scrubbing for `gsk_*`, `sk-or-v1-*`, `jina_*`, `sk-*`, `Bearer *`, and provider endpoints before any HTTP client runs.
2. **Add `SecretVaultPort` Backed by `electron.safeStorage`:** Encrypt BYOK credentials via OS keychain (`safeStorage.encryptString`) in Electron main process; fail cleanly if OS encryption is unavailable rather than storing plaintext keys in `workspace.sqlite`.
3. **Keep Provider Calls Strictly in Main Process (`AiProviderPort`):** Never weaken renderer `connect-src 'none'` or give plugin `vm` sandboxes network access. Enforce explicit user action + passage-level context preview + cancellation (`AbortController`) + non-destructive `ReviewSuggestion` diff flow per Spec §32.2–§32.3.

---

## Part 4 — Unified Execution Roadmap (P0 → P3)

Merging the Write-view priorities (`writing-studio-competitive-review.pdf`), live build bugfixes, cross-suite UX upgrades, and optional BYOK + local AI diagnostics:

### P0 — Quiet Writing Desk & Critical Live Bugfixes _(Highest Daily Impact)_

1. **Collapse `Write` Formatting Toolbar to One 40 px Row + Overflow:** Group block/mark/list/insert icons, add a hover/selection pill + `/` menu, and move _Save Revision_ to the Inspector/Document menu so prose starts above the fold (`<= 140 px` chrome vs ~300 px today).
2. **Ship True Composition Mode:** Hide topbar, tab bar, sidebars, and status bar behind a calm dimmed backdrop with centered `652 px` paper and optional **Typewriter Scrolling** + paragraph focus. Rename the existing panel toggle to **Hide Panels**.
3. **Tabbed Context Inspector (`Outline · Notes · Comments · History`):** Surface scene synopsis & Draft/Revise/Final status at top; tuck raw Document ID / language / timestamps behind a subtle disclosure; replace 13 Overview buttons with a calm Book Dashboard.
4. **Fix Verified Live Export & Sample Book Bugs Immediately:**
   - Center `.ucs-title-page p` (`subtitle`, `author`, `edition`) in [`publishing.ts`](file:///Users/ritik/Documents/Studio/packages/project-format/src/publishing.ts#L450-L474).
   - Shrink/wrap `"THE CARTOGRAPHER'S"` in `cartographer-cover.svg` ([`studio-service.ts#L455`](file:///Users/ritik/Documents/Studio/packages/application/src/studio-service.ts#L455)) inside its `544 px` border.
   - Exempt `full-bleed` pages/frames from `OUTSIDE_MARGINS` warnings in [`composition.ts#L400-L414`](file:///Users/ritik/Documents/Studio/packages/domain/src/composition.ts#L400-L414) and add `hyphens: auto` to justified narrow columns.

### P1 — Scene-First Binder, Writing Rituals & Real Previewer

1. **Scene-First Binder & 44 px Left Icon Ribbon:** Replace flat document lists with **Scene/Chapter Cards** (_Title, 1-line Excerpt, Word Count, Status badge_) grouped into _Front Matter / Chapters / Back Matter / Material Notes_ with drag-to-reorder compilation order; tuck secondary tools into a slim 44 px Obsidian-style Icon Ribbon.
2. **Visible Goal System & Rituals:** Add **Daily Target Ring**, **Session Word Delta**, **7-Day Streak**, and a compact **Writing Sprint Timer** inside the Inspector/Status bar.
3. **Vellum-Style Side-by-Side `PublishStudioView` + Two-Pass PDF TOC:** Render real paginated pages alongside a compact `320 px` style/ornament sidebar, compute real page numbers for Print PDF TOCs (evaluate bundled local Paged.js or two-pass layout measurement), and add PNG raster fallbacks for SVG images in DOCX + `<w:pBdr>` rule preservation on DOCX import.

### P2 — Connected Ecosystem, Local Diagnostics & 3D Studio Polish

1. **True Inline Comments, Suggesting Mode & `@` Citations:** Anchor review comments and tracked insertions/deletions directly in ProseMirror, integrate Zotero-8-style `@citation` lookup over a 3-pane Research library (`.bib`/`.ris`/DOI import), and allow side-by-side editable Split chapters + Pinned Research Notes.
2. **ProWritingAid-Style 100% Offline Prose Diagnostics + Codex Panel:** Add local non-AI reports (repeated words, passive voice, filter words, pacing/sentence-length variance) and a project **Codex** (_Characters, Locations, Terms_ with automatic prose mention links).
3. **Composition Studio Unity & Text Threading:** Move Composition Frame Properties into the unified Right Inspector, reduce top chrome by ~150 px, enable 1:1 editable 2-page Facing Spreads, and add linked text-frame overflow (`linkedNextFrameId`).
4. **Boxshot-Grade 3D Presentation:** Add _Hardcover Board Overhang vs. Paperback_, _Matte / Gloss / Linen_ material finishes, hero camera presets, **Transparent PNG** export, and 360° turntable WebM/MP4 export.

### P3 — Optional BYOK AI & Research Connectors (`Spec §32` + Logger/Vault Hardening)

1. **Security Foundation:** Implement regex secret scrubbing in `logger.ts` and OS-keychain `SecretVaultPort` (`electron.safeStorage`).
2. **Opt-In Local & BYOK Providers:** Support **Local Ollama** (`localhost:11434`), **Groq** (`openai/gpt-oss-120b` passage rewrites + `whisper-large-v3` audio transcription), **Jina AI** (`r.jina.ai` URL capture + `jina-ocr-v1` OCR + optional semantic embeddings), and **OpenRouter** inside an explicit consent-gated Assistant / Research Capture workflow.

---

## Validation Metrics (From Benchmark Review)

Track impact across each release wave using concrete UX instrumentation:

- **Time-to-first-keystroke** for new and reopened manuscripts.
- **Composition Mode adoption** (% of writing sessions) & average words per session.
- **Formatting discovery:** selection-pill / `/` slash command / keyboard shortcuts vs. toolbar clicks.
- **Goal engagement:** daily goal completion rate & 7-day streak retention.
- **Export reliability:** automated W3C `epubcheck` zero-error rate + pixel/title-page/TOC verification on rendered Print PDFs & DOCX archives.
- **Write-view SUS / CSAT** before vs. after P0 chrome reduction.
