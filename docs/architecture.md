# Architecture

`@fishdivinity/dsh-local-search` is a native Cordis **Host** plugin. It registers five model-facing tools and talks to two local indexes; it does not use MCP and does not run a separate server process.

## Data flow

```
Agent
  -> local_search_files      -> files engine (Everything / es.exe)
  -> local_search_content    -> content engine (Anytxt JSON-RPC)
  -> local_search_fragments  -> content engine.fragments(ref)
  -> local_search_read       -> content engine.read(ref)
  -> local_search_status     -> engine status + configured roots
```

`lib/engines.js` is the provider registry:

- files engine: `{ name, search(args), probe(args) }`
- content engine: `{ name, search(args), fragments(args), read(args), probe(args) }`

`auto` (or an omitted `engine`) resolves the backend configured for that capability — `files.backend` / `content.backend` — so the default is a setting rather than the registry order; an explicit value still resolves by registry name. Tool names and `engine` values stay stable when a backend is added; the registry and the backend module change. Content items carry `engine` plus a self-describing `ref` (`<engine>:<id>`) so `local_search_read`/`local_search_fragments` cannot silently resolve a ref against the wrong backend.

## Result surface

`lib/result.js` is the single place that shapes what the model sees, and the optional fields say how much of the answer is known:

- Files: `{ items, truncated, total?, nextOffset? }`. `total` comes from a second `-get-result-count` call made only when the raw page is full; a failed or timed-out count leaves the key absent instead of failing the search. It is counted **before** the exclusion filter, so `M` in `N of M` can exceed the rows this plugin will ever return. `nextOffset` is `offset +` the raw page size, not the filtered item count: `-viewport-offset` counts raw rows, so deriving the next page from `items.length` would repeat a row whenever an excluded path sat in the page. `truncated` is `total > nextOffset` when the total is known, and "the raw page was full" otherwise; the exclusion filter must not turn a full page into a quiet "no files found". `local_search_files` accepts `offset` (0-based) and renders `N of M path(s)` with `nextOffset` in the footer.
- Content: `{ items, total, truncated, verified?, checked? }`. The tool samples the first three hits after the roots are merged and re-reads each through the content engine's `fragments`; `checked` counts the lookups that answered and `verified` those that still returned a fragment. The pair is omitted when nothing answered, so an absent pair reads as "not verified" rather than "the documents are unchanged". The counts are checked again on the production path (`withVerification`), not only in the constructor: `checked` is positive and never exceeds the returned item count. Sampling never filters, reorders, or writes anything, and each lookup has its own short budget so a hung RPC cannot turn a successful search into a timeout.

## Two outputs, one probe

Every backend answers one question about itself through `probe(args)`: `{ state: 'ready', version?, path? }`, `{ state: 'ready', url }`, or `{ state, detail, code, message }` where `state` is one of `missing-tool`, `missing-index`, `down`. `missing-index` exists for backends whose tool is present but whose index is not (a future `updatedb`/Recoll adapter); neither Windows backend can tell that apart today, so neither reports it.

`lib/probe.js` only aggregates — it no longer knows any engine — and normalises each answer into the two outputs the plugin keeps apart:

- **Model-facing output**: `ok`, `code`, `message`, plus the version and the path/URL of the engine it is actually talking to. `local_search_status` renders exactly that (`formatStatus`) and nothing else. No fix, no hint, no plugin/DSH version, no platform, no four-state name.
- **User-facing output**: the four states, the page's fix line (`detail`), versions, roots, probe time. The configuration card, `GET /dsh-local-search/api/status`, `GET /dsh-local-search/api/diagnose` and `docs/troubleshooting.md` are the only places that explain *why*.

The split is load-bearing: a model holding `pwsh`, `grep` and `glob` will turn "install `es.exe`" or "start the service" into an environment repair, while the correct move is to fall back to `grep`/`glob` and say the local index is unavailable. Two gates keep it that way: `probeEngines` hands the model-facing shape only when the caller does not pass `detail: true`, and `test/format.test.js` pins that a status object carrying `state` / `detail` / `hint` renders byte-identically.

## Boundaries

- **Read-only toward the model**: no write, delete, index-sync, OCR, export, or settings tool is registered. The package's only writes are settings edits the Host validates and persists: the page's own saves, the 0.2 key migration, and the first-run autoconfiguration.
- **Host-local execution**: the five tools read this machine's indexes, so they declare no `host`; DSH refuses their calls when a session targets another execution host (`HOST_UNSUPPORTED`; `ENVIRONMENT_UNSUPPORTED` before 0.2.3-alpha.4 renamed the field). Declaring `independent` would silently search the local machine under a remote session, while `bound` would promise a remote `exec.host` that `es.exe` and Anytxt cannot serve.
- Four read-only HTTP routes (`status`, `describe`, `diagnose`, `locales`) answer the page; none of them writes, spawns a path a request names, or serves CORS headers.
- `GET /api/diagnose` is the one human-facing surface that carries machine identity: plugin/DSH versions, `profile`, `shell`, `remote`, OS, node, roots plus the default scope, the configured paths, endpoint, limits and backends, each engine's state with the address it tried, the first-run outcome (including a write error), and probe time. It redacts `os.homedir()` and `DSH_HOME` to `~` before the text leaves the Host; anything else is shown as written, because pasting it into an issue is the user's decision.
- `es.exe` is spawned with a fixed argv and the model text after `--`; state-changing switches are unreachable.
- Anytxt is called only through `Search`, `GetResult`, `GetFragmentAll`, and `GetRawTextByFID`.
- Network access is limited to the configured local Anytxt endpoint.
- Results and document excerpts are capped; the plugin never auto-starts Anytxt or Everything.

## Configuration split

| File | Owner | Contains |
|---|---|---|
| `cordis.patch.yml` in this package | plugin author | The bundle patch row and `config: {}` defaults. It must ship with the package. |
| profile `cordis.patch.yml` | user/profile | Machine-specific overrides such as `files.everything.esPath`, `scopes.workRoot`, `scopes.personalRoot`. Not in this repo. |
| `Config` schema in `lib/schema.js` | plugin | Field names, defaults, validation. `lib/index.js` re-exports it. |

A user config override is a profile concern; the package patch must stay neutral so the same tarball works on every machine.

## Config page

The browser half (`lib/client.js`) registers **`plugins.item`** — the list the
Plugins page shows as its **Official plugins** group — and contributes one card,
exactly the way `dsh-github` contributes its GitHub card. The card shows the
one-liner (`view: 'summary'`) and opens the plugin's own page (`view: 'page'`)
with the form and its save control.

The card's `id` is not cosmetic: the page resolves the form with
`formFor(item.id)`, and that answers only for an id the Host serves as a
settings namespace — the row id this bundle's patch declares. So `id` is
`fishdivinity-local-search`; the package name would resolve no form and the page
would render its "settings namespace not served" line.

Two neighbouring slots do not fit a schema-driven form, and the page code says
so: `plugins.bundle.config` is rendered with **no form at all** (it exists for
bundles that draw and store their own settings, as `dsh-cost-meter` does), and
`plugins.row.config` can host the same form one level deeper, behind the row's
configure control. This package uses the card, because it is the surface a user
can find. Settings' "Built-in plugins" inventory is read-only and never carries
this page.

The card's artwork is the page's, not ours: `itemArtwork(id)` resolves against a
hard-coded map of the four built-in pages (`shell`, `agent-loop`, `subagent`,
`web-search`) and falls back to `PluginArtworkDefault`. No slot option and no
manifest field changes it, which is why `dsh-github` shows the same default
crystal. The package's own `icon.svg` (a multi-colour gradient, wired through
`package.json` `icon` and the `./icon` export) is what the bundle card in
Installed plugins, the npm page, and the README show. A deployment that needs its
own artwork on that card would have to contribute a sidebar panel instead.

The form is two capability sections followed by three plain ones. **File names** and
**File contents** each open with a backend selector and show only the selected
backend's fields; **Search scopes**, **Limits** and **Startup** are the same
whichever backend runs, so they close the page. The Test button sits at the foot of
the grid in the section that owns the field marked `probeEndpoint`, which keeps it
beside the address it probes instead of letting it drift down the page.

`describe` also carries `platform: { os, pathStyle }`. The page uses it to decide
how it rewrites a path draft: drive letters and backslashes are normalised only on
Windows, so a `/home/me` typed into a profile that later moves to another machine
is not silently turned into `\home\me`. `~` is not expanded on the page: the Host
expands it for validation and for use, and a save writes back the Host's resolved
path, so a stored profile carries an absolute path. A hand-written `~/x` in the
profile keeps working because it is expanded where it is used. `test/client.test.js` compares the page's rewriting with the Host's
implementation across both path styles.

The page's third plain section is a single hand-drawn switch,
`checkEnginesOnStart`. It controls the **startup health check**, not the first-run
configuration: with it on, `lib/index.js` probes once after `apply` (whether or not
`autoConfigured` is already set) and publishes the result as `describe.health`
(`{ pending, failures, checkedAt, disabled }`) without writing any config. Off means
no probe, no card, and `health.disabled: true`; the manual Test button and the
first-run pass are unaffected. Failures carry `{ engine, state, detail, code }`,
which is what the card needs to pick its fix line.

The plugin's own copy ships in two layers. `zh`/`en` stay in `lib/client.js` as a
synchronous baseline: `apply` cannot await a request, or a slow route would hold
the tools registration hostage, and the first frame (card title, loading line) must
not flash the wrong language. Every other language is a `lib/locales/<lang>.json`
pack of values only, served by `GET /api/locales` and registered only for
languages the shell already knows (`ctx.locale.getSnapshot().locales`). There is no
`addLanguage`: inventing a language would put an entry in the shell's picker whose
only translated surface is this card. `locale/<lang>.json` (title and description
for the plugin list) is a separate, optional layer.

Two more page surfaces belong to 0.4. A **Copy diagnostics** button under the
description opens the page's dialog with the `GET /api/diagnose` text in a selectable
`<textarea>` and a copy control; a refused clipboard falls back to manual select,
never to a single "copy failed" line. And when the startup check found a failure,
a card in `shell.overlay` (bottom-right, theme tokens only, `role="status"`) lists
each failed engine with its fix. The card re-probes `/api/status` every 20 seconds
and removes itself once both engines answer, because the engines can start after
the harness does; a failed re-probe is retried rather than dropping the card. The
user's dismissal is remembered per tab (session storage), so a reload or a bundle
reload does not resurrect it; the `checkEnginesOnStart` switch is still what stops
the check across sessions.

The field grid seats two columns from 656px up and one below, with the grid capped
at 1100px: two columns at full width are 2×542, the same as before, and a ~700px
container still gets two columns of ~342. The column count comes from a
`matchMedia('(min-width: 656px)')` query, not from `auto-fit`: a single minimum
column width cannot satisfy both "two columns at 700px" (needs ≤342px) and "no
third column at 1100px" (needs >366px). Each field also sits in a plain wrapper: it
carries the blur check (`focusout` bubbles up from the input) and caps a cell at
560px, so the one-column fallback is not stretched across the page either.

Two token names bite here. State colours live under
`--dsw-alias-state-{error,warn,success}-primary`; a name that does not exist falls
back silently to inherited text colour, which is how an alert once rendered as
ordinary body copy. The blocked-save line and the reset notices share one red,
non-bold style. Links use `--dsw-alias-link`, not `--dsw-alias-brand-primary` —
the brand token is a near-neutral, so links styled with it read as plain text.

These constraints hold the page together:

- **Volatile fields are the seam.** Only a `.volatile()` field is served to the
  browser and writable from it. The nested leaves are the volatile ones
  (`files.everything.esPath`, `content.anytxt.url`, …), and the page writes them
  back with `settings.mutate` using their nested path; `lib/config.js` therefore
  returns a plain snapshot per tool call, and no module may cache a live reference.
- **The Host owns the topology; the client owns the wording.**
  `GET /dsh-local-search/api/describe` answers with the sections, each capability's
  registered backends, every field's path, type and hard cap, and the reset recipe;
  `lib/client.js` turns the returned keys into zh/en copy and renders them. The
  topology is schema fact — `lib/fields.js` holds the path, the type and the cap, and
  both `lib/schema.js` and `lib/describe.js` read that one table — while the sentences are
  UI text that has to ship in
  the browser half. Keys are dotted (`field.esPath.label`, `section.files`,
  `dialog.reset.title`) and derived from the field's own path, so a language pack is
  a flat `{ key: value }` tree whose key set is exactly the baseline's. A backend
  without a `labelKey` simply renders its registry name, so only a product with a
  curated name needs one.
- **`timeoutMs` stays out.** `defineTool` fixes each deadline at registration,
  so a page edit could not take effect without reloading the row; it remains a
  profile-YAML setting.
- **`esEncoding` is a control, not a schema gate.** The page offers `gbk` /
  `utf-8`, while the schema keeps a free string: 0.1 accepted any
  `TextDecoder` label and fell back to UTF-8, so a union here would refuse to
  activate a profile that worked yesterday. The page normalizes the saved label
  through the `aliases` describe supplies, so an old `utf8` lands on the right
  segment instead of being rewritten on save.
- **No per-field badge or reset.** The page is the only surface that writes these
  values, so marking each row "set on this page" carries no information, and a
  reset button per row invites clearing one field without seeing what the others
  will fall back to. One **Reset** control runs the same pass as the first-run
  configuration: it clears the engine and limit fields, probes once, refills
  `esPath` and the Anytxt address when the probe found them (skipping a value that
  equals the default), and pins the marker. `describe.reset` carries that recipe, so
  the page does not hardcode which fields a reset touches; `scopes` is absent from
  the list because those are paths the user typed. It sits just under the
  description and asks in a dialog before writing.
- **Confirmations and results are dialogs.** Reset, a save the pre-save check
  refused, the Test connection result and the diagnostics text all use the page's
  own `Dialog`: a fixed overlay with `role="dialog"`, `aria-modal`, the title as its
  accessible name, the supporting sentence as its accessible description
  (`aria-describedby`), Escape and mask-click to close, focus moved to the first
  control on open, Tab cycling inside it, and focus returned to the trigger on close.
  Its body is a polite live region, so a result that replaces "testing…" is announced
  instead of waiting to be tabbed to. It does not portal and needs no `react-dom`; the
  page still ships no CSS, and every colour comes from the same `--dsw-*` tokens the
  old `Modal` used. There is no fallback layer to fall back from any more: the
  dialog is always available.
- **No CSS of its own.** The form is built from the page's own controls — labelled
  text fields, a switch, a wrapping choice group, buttons, the form frame and the
  dialog — all styled inline from theme tokens, so a UI skin still restyles them for
  free. The choice group is a `radiogroup` (these options have no panels behind
  them) that gives every segment its content width and wraps instead of truncating:
  four translated labels, Russian's 28-character `Текущее рабочее пространство`
  against a ~200px segment, used to paint over their neighbours. The engine card
  draws its own `div` because the shell's `Toast` is top-centre, auto-dismissing and
  `pointer-events: none`, which cannot hold a close button or wait for a repair; its
  close control is the same hand-drawn button.
- **The client manifest names services, not a UI package.**
  `dsh.client.inject` lists `@deepseek-ai/dsh-client-locale`, `-ui-slots` and
  `-ui-plugin-manager`. The page no longer borrows any component:
  `@deepseek-ai/dsh-client-ui-primitives` is neither required nor declared as a peer,
  so a deployment whose module table lacks it still renders the whole card. A name
  in `dsh.client.inject` only orders activation (one without a graph row is
  skipped), which is why the services are declared and the UI package is not. The
  half itself declares `exports.inject = ['slots', 'locale']`, which keeps `apply`
  unrun until both services exist; no in-code guard repeats that.
- **Four read-only routes share one guard.** A page cannot POST to the local
  Anytxt JSON-RPC (cross-origin on both sides), and it cannot know which backends
  the Host registered, so the Host serves `GET /dsh-local-search/api/status`,
  `/api/describe`, `/api/diagnose` and `/api/locales` as `exact` routes on the bare
  `webServer`. All four refuse anything but `GET`/`HEAD`, and all four answer a
  browser-marked cross-site request (`Sec-Fetch-Site`, or an `Origin` that is not
  this Host) with `CROSS_SITE_REFUSED`: a plain GET still spends an `es.exe` spawn on
  one route, hands out this machine's backend names on another, and would hand out
  the machine's identity on the third. None sends CORS headers, so a foreign page
  cannot read the answer. `lib/probe.js` runs one probe for the status route and
  `local_search_status`, so the two answers cannot drift. `?anytxtUrl=` carries the
  address as typed, so testing never needs a save first, and that draft is accepted
  only as a loopback `http(s)` URL, so the route cannot be used as a
  request-forwarding proxy. `?esPath=` answers a narrower question — whether that
  path exists — and never starts the file it names: a route that spawns whatever
  path it is handed would be an execution interface, not a check. `?dir=`
  (repeatable, one per `allRoots` entry) answers the same question for the four
  scope paths, which the schema validates only when a tool call uses them. `~` is
  expanded before the check, so a `~`-rooted draft is answered the way a tool call
  would resolve it. A path that exists but is the wrong kind answers its own code
  (`DIR_NOT_DIRECTORY` for a file where a directory belongs, `ES_PATH_NOT_FILE` for
  the reverse), because "not found" and "wrong slot" call for different fixes.
  `?checkOnly=1` answers the draft checks alone and skips the probe, so a field can
  be checked when focus leaves it without paying for an `es.exe` spawn.
  `/api/diagnose` is never cached: a probe is never cached. `/api/locales` answers
  with a content-hash ETag and `cache-control: no-cache`, so the page revalidates on
  every load and a 304 costs no body.
- **A save is verified before it lands.** The page asks the Host about the drafts
  describe marked `probeEndpoint` / `verifyPath` / `verifyDir`, and a failing answer
  holds the write and asks in a dialog, so writing a known-unreachable configuration
  takes a deliberate press. Path drafts are rewritten to one spelling first (upper-case
  drive letter, backslashes, no doubled or trailing separator; `allRoots` entry by
  entry) so the check and the write see the same string, while POSIX-style values are
  left alone for deployments that are not on Windows. The status route also answers the
  on-disk spelling of every draft it accepted, and the page writes that back, so
  `d:/alpha` lands as `D:\Alpha` rather than as a look-alike. The same checks run
  when focus leaves a path field (`?checkOnly=1`), so a wrong path is flagged under
  the input instead of waiting for the save. A hard rejection (400: no
  file, no directory, a refused address) is a wrong value rather than a transient one,
  so its dialog offers only closing. The gate is page-side because the Host's settings
  service owns the write and validates the schema, not reachability; refusing outright
  would also remove the legitimate order of saving an address and then starting the
  engine.
- **`content.anytxt.url` is loopback-only, enforced where it is used.** Both indexes
  describe this machine: `es.exe` is spawned here, and every Anytxt result
  carries a path that only resolves here. A remote endpoint would answer with
  another machine's paths, so `lib/anytxt.js` refuses it with
  `ANYTXT_ENDPOINT_REMOTE` — at call time, not at activation, so a profile that
  0.1 accepted still loads and only the content search reports the mistake.
  Tunnelling a remote index in lands it on loopback anyway, which is why the
  restriction costs nothing real.
- **First use configures what the probe found, once.** After `apply` and once the
  Loader has settled every entry (`settings.describe()` only lists active ones, so
  running earlier finds no namespace to write), `lib/bootstrap.js` moves the nine
  0.2 flat keys into the nested config and unsets them. While
  `files.everything.esPath` or `content.anytxt.url` is still unset on the user layer,
  it probes once and writes only what answered: a detected `es.exe` path, and an
  Anytxt address that differs from the default (the engine reports the port that
  answered, not the one it tried first, so a `:9921`-only install is recorded).
  The same write records `autoConfigured: true`, hidden from the page: from then on
  the pass never runs again, so a field the user cleared stays cleared instead of
  being refilled. A complete configuration skips the probe and only pins that
  marker, which is why there is no startup cost after the first run. A migration the
  settings layer refuses (a home patch overriding the profile) leaves the flat keys in
  place, which `readConfig` still reads, so the plugin keeps working; either write's
  refusal puts its reason in `autoconfig.error`, which the page prints under the
  description and the log keeps as a warning. A write the HMR transaction refuses
  (`HMR transactions cannot be nested`) is not a refusal: a hot-mounted plugin —
  installed, replaced, or removed while DSH runs — runs `apply` inside that
  transaction, so the pass stops, leaves `deferred` set, and the next page request
  re-runs it outside the transaction (an HTTP handler is not inside it). `describe`
  awaits that retry, so the page reports the settled result instead of an empty form.
  A plugin loaded by a cold start writes in the first pass and never defers.
  Every shape change is one row in
  `RETIRED_PATHS`, and all three consumers (read fallback, the hidden schema keys,
  the startup migration) share that list, so a profile may skip any number of
  versions: see `docs/config-migration.md`.
  Engine failures are not part of that pass — `describe.health` (the startup check)
  owns them, and the card in `shell.overlay` is the only thing that draws them.

A failing probe names the official download page for the engine that is
missing. That is the whole installation story: `es.exe` and Anytxt are separate
products whose licences allow use but not redistribution, so this package never
bundles them, downloads them, or installs them on the user's behalf.
