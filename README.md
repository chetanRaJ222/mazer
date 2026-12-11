# ForgeOps: a customised Mazer admin dashboard

This is a fork of [Mazer](https://github.com/zuramai/mazer), the open-source Bootstrap 5 admin template (MIT licence), adapted into an **operations dashboard for a steel hot-strip mill**. The original template is still in the repository. The new work is a re-theme, three new data-driven pages, and a small data layer that serves the same UI from either a local `data.json` or a REST API.

| Dashboard | Dark mode |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.jpg) | ![Dark mode](docs/screenshots/dashboard-dark.jpg) |
| **Production batches** | **Equipment** |
| ![Batches](docs/screenshots/batches.jpg) | ![Equipment](docs/screenshots/equipment.jpg) |

---

## 1. Setup

Requirements: Node 18 or newer, and Yarn or npm.

```bash
git clone <your-fork-url> forgeops && cd forgeops
yarn install          # or: npm install

yarn dev              # dev server at http://localhost:5173
yarn build            # production build into dist/
yarn preview          # serve the built dist/
yarn test             # unit tests for the data logic (node:test, no extra deps)
```

`index.html` opens the new dashboard. **Production Batches** and **Equipment** are in the sidebar. The original Mazer pages are listed under the *Mazer Template* heading.

### Choosing a data source

The UI never calls `fetch` directly. All data goes through `src/assets/js/ops/api.js`, which supports two modes:

| Mode | How to use it | What happens |
| --- | --- | --- |
| **Mock (default)** | open any page normally | Loads `src/assets/static/data/data.json` with a simulated ~350 ms latency. Edits to batches are kept in `localStorage`, and the *Reset to data.json* link on the Batches page discards them. |
| **REST** | run `yarn api` in a second terminal, then add `?api=rest` to the URL | Calls a real REST server. `yarn api` copies `data.json` to `db.json` and serves it with [json-server](https://github.com/typicode/json-server) on port 3001, so `GET/POST/PATCH/DELETE /batches` really persist. Use `&base=https://your-api` to point at any other server with the same routes. |

Two more URL flags help when demoing:

- `?fail=1` makes the mock API fail, so you can see the error card and its **Retry** button.
- `?latency=2000` slows the mock API down, so you can see the loading skeletons.

#### API contract (REST mode)

| Method | Route | Returns |
| --- | --- | --- |
| GET | `/meta`, `/user` | single objects |
| GET | `/production` | `[{ date, planned, actual, rejectedTonnes, energyKwhPerTonne }]` |
| GET | `/equipment` | `[{ id, name, type, line, status, utilisation, temperatureC, lastService, runHours }]` |
| GET | `/alerts` | `[{ id, level, title, message, time }]` |
| GET / POST | `/batches` | `[{ id, heatNo, grade, line, tonnes, status, yieldPct, operator, startedAt }]` |
| PATCH / DELETE | `/batches/:id` | updated batch / empty |

---

## 2. What changed

### UI and theme
- **New brand colour.** Mazer's indigo `#435ebe` became steel-teal `#0b6e8a`, with an orange accent. The change is made through the SCSS variables (`_variables.scss` and the dark-theme variables), so every Bootstrap component picks it up: buttons, links, pagination, form focus and so on.
- **All new styles live in one partial**, `src/assets/scss/custom/_forgeops.scss`, imported last from `app.scss`. That keeps the diff against upstream small and easy to review.
- **New components**: a sidebar brand mark, KPI cards with a trend delta, status badges, loading skeletons, an alert feed, equipment status tiles and cards, sortable table headers, filter pills, a toast helper and a confirm modal.
- **Sidebar**: a new *Mill Operations* section. The original dashboard was moved to `mazer-dashboard.html`, and the rest of the template stays reachable.
- **Dark mode**: every new component uses Bootstrap CSS variables (`--bs-tertiary-bg`, `--bs-*-subtle` and so on). ApexCharts can't read CSS, so a `MutationObserver` watches `data-bs-theme` and re-themes the charts when the user switches modes.
- **Responsive**: KPI cards show two per row on phones. Table columns hide progressively at the `md`, `lg` and `xl` breakpoints, and wide tables scroll sideways. The add/edit modal goes fullscreen on small screens.

### New pages

**Dashboard (`index.html`)**
- KPI cards (output, plan attainment, first-pass quality, energy intensity) are **computed in the browser from the raw daily production data** for the selected range (7, 14 or 30 days). Each one is compared with the previous period of the same length. Energy is "good when it goes down", so its delta is coloured the other way round.
- An ApexCharts combo chart shows actual output against plan, and a donut shows grade mix computed from batches. Because the mix is derived from batches, it changes when you edit batches.
- Also on the page: the latest batches, a dismissible alert feed, and equipment status tiles that link to the Equipment page pre-filtered (for example `ops-equipment.html?status=fault`), plus a service-overdue warning.

**Production Batches (`ops-batches.html`)**
- Debounced search, and filters for status, grade and line. The filter options are built from the data.
- Click or keyboard sorting on every column, with `aria-sort`. Pagination with ellipses and a page-size selector.
- **Table state is synced to the URL**, so `?q=sae&sort=tonnes&dir=asc` can be bookmarked or shared.
- **Create, edit and delete** run through a Bootstrap modal form. Validation shows field-level messages, a spinner shows on save, toasts confirm the result, and deletes ask for confirmation first.
- **Export CSV** downloads every row that matches the current filters, not only the visible page.

**Equipment (`ops-equipment.html`)**
- Status filter pills with counts, search, and four sort orders. Each asset gets a card with utilisation, temperature, run hours and a days-since-service flag (overdue after 90 days).

### Data
- `src/assets/static/data/data.json` contains sample data: 30 days of production, 48 batches, 12 assets and 4 alerts.
- Anything that can be derived (KPIs, grade mix, equipment counts, overdue service) is **not** stored in the JSON. It is calculated from the raw records, so the figures can never disagree with the data.

---

## 3. How the code is organised

```
src/
├── index.html, ops-batches.html, ops-equipment.html   ← Nunjucks pages using Mazer's master layout
├── sidebar-items.json                                 ← menu (Mazer builds the sidebar from this)
└── assets/
    ├── static/data/data.json                          ← sample data
    ├── scss/custom/_forgeops.scss                     ← all new styles
    └── js/ops/                                        ← ES modules, bundled by Vite
        ├── config.js     runtime config + URL flags
        ├── api.js        data layer: mock (data.json + localStorage) or REST (fetch)
        ├── logic.js      pure functions: KPIs, grade mix, query/sort/paginate, validation, CSV
        ├── ui.js         DOM helpers: escaping, formatting, badges, toast, confirm, chart theme
        └── pages/        one entry module per page (dashboard.js, batches.js, equipment.js)
tests/logic.test.mjs     ← unit tests for logic.js
```

Each page module follows the same flow:

1. **`load()`** calls `api.*`, using `Promise.all` where the calls are independent, and stores the result in a `state` object. While it waits, the page shows skeletons that the Nunjucks template renders. If the call fails, `renderError()` shows a message with a **Retry** button.
2. **`render*()`** functions turn the state into HTML. Values that come from data always pass through `escapeHtml()`, because in REST mode the data comes from a server.
3. **Events** update the state and call render again. Lists use event delegation: one listener on the `<tbody>` handles every row's edit and delete buttons, so nothing needs re-binding after a re-render. Changing the date range re-renders from the existing state without calling the API again.

Why it is split this way:

- **`logic.js` has no DOM and no `fetch`**, so the core behaviour is unit-tested in Node (`yarn test`: 9 tests).
- **`api.js` hides where data comes from.** Mock and REST expose the same async methods, so moving to a real backend is a config change rather than a rewrite.
- **No new runtime dependencies.** Everything uses what Mazer already ships: Bootstrap 5 JS (modal, toast), ApexCharts and Bootstrap Icons. The only addition is `json-server`, a dev dependency for the optional REST mode.

---

## 4. Testing done

- `yarn test`: the unit tests for KPI maths, filtering, sorting, pagination, validation and CSV escaping all pass.
- I clicked through every feature in Chromium against both the production build and the dev server: search, filters, sorting, paging, create (including validation errors), edit, delete, CSV export, URL state, range switching, alert dismissal, equipment filters, `?fail=1` and REST mode against json-server.
- Layout checked at 390 px (phone) and 1440 px (desktop), in light and dark mode.

## Credits

Built on [Mazer](https://github.com/zuramai/mazer) by Saugi (MIT licence, see `LICENSE`). The original README is at [`docs/MAZER_README.md`](docs/MAZER_README.md). All data is fictional.
