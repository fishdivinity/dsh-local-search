# Changelog

Chinese entries live in [CHANGELOG.md](CHANGELOG.md). Entries up to 0.2.1 are archived with the English they shipped with; 0.3.0 onward is written in both files.

## 0.5.1 — 2026-12-14

**Installs on DSH 0.3**: the supported range reaches `0.3.x`, and the tool surface was checked against 0.3.0 item by item (React 19, the Native/PTC registry, the `host` field). `0.2.x` stays supported through a rolling window — the current minor line plus the two before it; when DSH ships a new minor, the oldest line drops off in the same release. No tool name, argument, output field or error code changed.

- `package`: `engines.dsh` and the five DSH peer dependencies gain `>=0.3.0-0 <0.4.0-0` — 0.3.0 pre-releases (rc included) and 0.3.x releases install, while 0.4 pre-releases stay refused.
- `package`: the five `@deepseek-ai/dsh-*` development dependencies move to `0.3.0-rc.1`, so type checking and tests now run against the real 0.3.0 types; `engines.node` stays `>=24.9.0`, so 0.2.1 / 0.2.2 hosts still install.
- `search`: the system prompt states that the five tools read the DSH host only; when a session targets another execution host the host refuses the call (`HOST_UNSUPPORTED`), so the model no longer treats them as a way to search elsewhere.
- `docs`: the "local machine only" boundary uses the 0.3 wording — declaring no `ToolDefinition.host` means local, and a call targeting another execution host is refused with `HOST_UNSUPPORTED` (`ENVIRONMENT_UNSUPPORTED` on 0.2.x); both READMEs, `llms.txt` and `docs/architecture.md` follow.
- `docs`: both READMEs state the support window (current line plus the two before it), and the badge's upper bound moves to `<0.4.0`.
- `test`: a React 19 guard on the client half — only `react`, only `createElement` / `useEffect` / `useState`, none of the removed APIs, and no bundled React in the manifest.
- `test`: the tool-definition guard now asserts `host` is undeclared (every tool still carries `output.schema` / `render` / `execute`), and the range check gains a window assertion — at most three minor lines, the newest being the line the plugin follows.
- `dev`: `scripts/changelog-archive.mjs` archives the oldest entry into `docs/CHANGELOG-archive*.md` once the root changelog holds more than five versions, pinning relative links to that version's tag; `--check` only reports.
- `dev`: `scripts/release-check.mjs` checks version / release notes / changelog date / whether archiving is due / the package allowlist locally before a release.
- `docs`: the root changelogs keep the newest five versions (minor and patch alike); 0.4.1 and earlier moved into the two archives.
- `package`: version bumped to 0.5.1 (patch: install range, prompt and docs only; no outward shape changed).

## 0.5.0 — 2026-11-30

**Results can say how many matches exist and how many were checked**: a file-name result is no longer one capped page with no total, and a content result says whether the index still answers for that query.

- `search`: file-name results carry the total. When Everything can count the whole match set the first line reads "N of M" and names the `offset` for the next page; when it cannot, the page is reported as-is instead of failing the search.
- `search`: `local_search_files` takes an optional `offset` (0-based) to read a later page; `limit` stays the page size, and paging stops at 10,000 — narrow the query beyond that. Omitting `offset` means the first page, so existing calls do not change.
- `search`: content results re-read the first three hits and put `verified 2/3` on the first line. A failed or timed-out lookup reads `not verified` — "cannot check" rather than "not in the index". Only the first three merged hits are checked, read-only, with no index writes.
- `search`: an empty content result now says `No content matches (not every file is indexed).` — zero matches means the index has no match, not that the document lacks the text.
- `page`: the configuration page no longer borrows the host's UI controls — buttons, switch, backend picker, dialogs and the form are drawn by the page, still using only theme tokens, so a deployment without those controls keeps working.
- `page`: dialogs gained keyboard and screen-reader behaviour: Escape closes, focus moves to the first control on open and returns to the trigger on close, Tab stays inside, the supporting sentence is announced as the dialog description, and results are announced when they land.
- `page`: leaving the page and coming back no longer resurrects an unsaved draft.
- `docs`: the READMEs document `offset` / `nextOffset` / `verified` / `checked`; `docs/troubleshooting.md` gains a "Result trust" section; `docs/architecture.md` describes the result surface.
- `package`: the supported range covers DSH 0.2.1–0.2.3 (pre-releases included); 0.3 and later are refused. `engines.node` stays `>=24.9.0`, below DSH 0.2.3's own floor, so the plugin still installs on 0.2.1 / 0.2.2 hosts. `llms.txt` now ships in the package.
- `test`: new tests for the result-trust contract, paging (including excluded paths and the real `-n` behaviour), the sampling budget, the tool's real return value, and the dialogs' keyboard and accessibility behaviour; 305 → 348 tests.

## 0.4.4 — 2026-11-17

**Whole-disk search no longer fails just because a drive is gone**: if none (or only some) of the configured search roots exist, content search says so and keeps searching the workspace instead of failing the whole call — on 0.4.3 a changed drive letter broke it.

- `search`: whole-disk content search now explains a missing or partial set of roots and falls back to the workspace; on 0.4.3 the result carried two fields the local side did not know, so the output check rejected the whole call.
- `search`: both engines' data is shaped in one place before it reaches a tool — dates, refs and "is there more" are decided once; a backend that omits a field now fails loudly instead of quietly returning an empty list.
- `engines`: "which engine works, which one is down" is one table now: the status tool, the plugin card, the copyable diagnostics and the first-run auto-config all read it, so adding a backend no longer means editing several places.
- `page`: the plugin card works from the new status shape; each backend's status line and fix are derived from its name, so a new backend only needs its wording.
- `page`: the "read the environment, probe once" part of the diagnostics moved into its own file; `diagnose.js` only formats.
- `dev`: each of the five tools has its own file (they used to share one 415-line function); the time conversion has its own file too.
- `package`: the Node requirement is now 24.9 (matching DSH 0.2.2); the plugin manifest gains the `diagnose` / `locales` routes; a lockfile is added and CI uses `npm ci`.
- `quality`: development-time type checking (it does not ship); each tool's output shape is pinned with the executor's own validator.
- `test`: new tests for the result shape, route wiring, error codes against the docs, config schema and time conversion; 286 → 305 tests.
- `docs`: added "how to recover plugin config after safe mode"; the extension guide now says backends return raw data; the READMEs add the Node requirement and the development-dependency policy, and the Chinese startup-check paragraph now matches the English one.

## 0.4.3 — 2026-11-06

**False alarms go away by themselves**: when an engine starts after DSH, the bottom-right card removes itself once the engine answers; a timeout says timeout instead of "unreachable"; and a card the user closed does not come back after a reload.

- `page`: the startup check waits for the host to finish loading the plugin and retries only timeouts and connection failures — a missing tool or a rejected address will not fix itself and is reported immediately.
- `page`: the system prompt now points at local search for text-only extraction; a `python-docx` script is reserved for tables, styles, edits, a just-edited file, or an index miss.
- `page`: the page waits up to 60 seconds of real time (it no longer gives up after a fixed number of polls); a failed or error-status `describe` request is retried, with a 10-second cap per request.
- `page`: before the card appears the page checks `/api/status`, and every 20 seconds while it is shown — both engines healthy removes the card, a single recovery updates the rows inside it, and a failed check is retried instead of leaving the card on screen.
- `page`: a closed card is remembered per tab (one `sessionStorage` key, value `1`), so reloads and hot reloads do not bring it back; other tabs and the phone decide for themselves.
- `route`: `/api/status` writes its result back into `describe.health` when no draft address is involved, so `health` is no longer the result from startup.
- `page`: the timeout copy is shorter and no longer points at `timeoutMs` (which the probe budget ignores); `EVERYTHING_TIMEOUT` is no longer classified as "not running" in diagnostics.
- `page`: declares its own settings page (`settings.configure({ auto: false })`) so the host cannot generate a second form from the schema.
- `docs`: README and `docs/architecture.md` now describe the card as removing itself when the engines recover and as remembered per tab when closed; entries up to 0.2.1 move to `docs/CHANGELOG-archive.en.md`.
- `package`: the `engines.dsh` upper bound becomes `<0.3.0-0`, so 0.3 pre-releases are refused.
- `test`: new cases cover retrying only failures that can recover, a second client that must not show an out-of-date card, a closed card staying closed across reloads, an HTTP 500 not leaving the card on screen, and the card following the engine state.
- `package`: version raised to 0.4.3 (patch: false alarms and copy only, no new capability).

## 0.4.2 — 2026-11-05

**Long labels stay in their own space**: the four search-scope options no longer paint over each other and share one line whenever the window allows. **Diagnostics ask the assistant first**: the dialog now hands the text to the AI and opens an issue only when that fails.

- `page`: option fields (default scope, `es.exe` encoding) are a hand-drawn `radiogroup` — each segment takes its content width and wraps only when it must. The host `SegmentedControl` divides its width evenly and keeps labels on one line, so Russian's `Текущее рабочее пространство` (28 characters, about 240px) painted over its neighbour and the selected highlight inside a ~200px segment, and the control itself spilled out of its field cell.
- `page`: a field that spans the row (the default scope) no longer inherits the 560px cell; at ordinary window sizes the four choices fit on one line instead of a full-width band with a lone option on the second row.
- `page`: the selected state follows each option's own width rather than an equally divided sliding indicator, so uneven tracks cannot point at the wrong segment; arrow keys, Home and End skip disabled options.
- `page`: the diagnostics hint now says to copy the text and ask the AI first, opening an issue only when that fails; `issue` links the tracker, and the "home directory is already ~" clause is gone (the redaction itself is unchanged).
- `i18n`: the six language packs gain `diagnose.issue` and a retranslated `diagnose.hint`; the `{issue}` placeholder lets each language place the link.
- `docs`: `docs/architecture.md` records why this control is hand-drawn; `docs/troubleshooting.md` and both READMEs now say to ask the assistant first and open an issue only if that fails.
- `test`: pins the full-width cell, the radiogroup's wrapping and arrow keys, and the diagnostics link target.
- `package`: version raised to 0.4.2 (patch: user-visible fixes only, no new capability).

Versions up to 0.4.1 live in [docs/CHANGELOG-archive.en.md](docs/CHANGELOG-archive.en.md).
