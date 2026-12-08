# VALOR42

Drag-and-drop business intelligence for a single CSV file, in the look of the VALOR Defence
Innovation Center. Named after Douglas Adams' 42: the answer to all known questions.

**To use it, open `VALOR42.html`.** It is one self-contained file (about 6.5 MB) with Plotly, the
demo data, the VALOR mark, the Fixel fonts and the app code inlined. Double-click it on Windows or
Mac and it opens in Chrome, Edge, Firefox or Safari. Nothing to install, no internet needed, and
data never leaves the computer. To share it, send that one file (or, better, the download page).

VALOR42 is the DWA42 engine (itself the Crossfoot engine, formerly QX42) with the VALOR skin and a
VALOR demo dataset. The 12 chart types, pivot engine, filters, sheets, calculated measures, theme
CSS, save/open and PNG/SVG/CSV export are unchanged.

## Look

From the VALOR brand kit (`VALOR/VALOR New Identity/`):

- Deep greens carry the structure: the green-950 `#0A2A24` top bar with the white halftone mark,
  green-900 `#0E3A32` dimension pills, primary buttons and table headers, green-800 `#155045` hover.
- Mint `#6FD383` is the accent: the rule under the bar, the call to action, measure pills, list
  markers. It is a fill or a rule, never text on white (2.1:1); text on mint is ink `#0F1713`.
- Mist `#EDF3EF` and border `#D5E0DA` for light surfaces; text ink `#0F1713` and `#4A5A53`.
  Every text pair keeps 4.5:1 or more.
- Fixel Display (headings, wordmark) and Fixel Text (UI), embedded whole as WOFF2 in
  `src/css/fonts.css` by `tools/make_fonts.py`. Fixel is by MacPaw, SIL Open Font License.
- The mark: the halftone cut (inline SVG, `src/js/brand.js`) in the bar and on the splash, always
  above 28px; the app icon and favicon use the kit's solid cut (white knockout PNG, not recoloured)
  on a green-950 tile, because they are shown at 16-32px.
- Chart themes **VALOR** (light) and **VALOR Night** (on green-950). Categorical palettes, same hue
  per slot:
  - VALOR: `#1C8455 #3A6FC4 #C4453A #8E5AB8 #6B8A00 #C2477F #A87A00 #00897A`
  - VALOR Night: `#4CB866 #5B8FE0 #E0684F #A07FD6 #8FA526 #D9679B #C08F20 #1FA89D`

  Both pass the dataviz validator (lightness band, chroma floor, adjacent colour-blind separation
  ΔE 11.2 light / 13.0 dark, normal-vision floor, 3:1 contrast against their own background). The
  light lead green is green-800's hue lifted to 4.7:1 on white; the dark lead is mint brought into
  the dark-mode lightness band. Heat ramps are one green: mist to green-900, green-900 to mint.

## Calculated measures (OLAP formulas)

Click **f(x) New calculation** (under the measures, or next to the Values shelf).

- **Guided**: pick a template (Ratio, Rate %, Difference, Product, Share of total, Per record),
  then the aggregate and field for A and B and the operator (÷ × + − %).
- **Formula**: type freely, with buttons for operators, aggregates and functions, and field chips.
  Errors are explained and the culprit is highlighted.
- A live preview shows the result in total and per member of a dimension. Format as Number,
  Percent, Currency $ or Currency €, with 0 to 2 decimals.

Grammar: `SUM AVG MEDIAN MIN MAX COUNT COUNTD` over one `[Field]` (or `COUNT(*)`), the operators
`+ - * / ^ ( )`, and `TOTAL(x)` (x over every row in view), `ROUND(x, n)`, `ABS(x)`, `SQRT(x)`.
`[Another calculation]` reuses a calculation by name. Every field sits inside an aggregate, so a
formula is evaluated per group: a rate is a total over a total, never an average of row rates.
Division by zero gives an empty cell. Calculations are saved with the layout.

The demo ships with four:

| Calculation | Formula |
|---|---|
| Selection Rate % | `SUM([Participants]) / COUNT(*)` |
| Funds Raised per Participant | `SUM([Funds Raised ($)]) / SUM([Participants])` |
| Contract Value per Participant | `SUM([Contract Value ($)]) / SUM([Participants])` |
| Share of Contract Value | `SUM([Contract Value ($)]) / TOTAL(SUM([Contract Value ($)]))` |

Fields named like scores, rates, shares, `per`, `TRL` or `Size` start as Average (Team Size,
TRL at Entry/Exit, TRL Gain, Selection Score, Satisfaction Score); the others start as Sum.

## Groups (manual value grouping)

Click **GRP New group** (under the calculations), or right-click a dimension and choose
**Group values…**. Pick the dimension to group, tick values (search, then Enter ticks what the
search found), click **Group** and name the group. **+ Add ticked** moves values into an existing
group; a chip's × takes a value out. The values left in no group go to **Other** (renamable), or
keep their own value.

The result is a new text dimension, listed under **Groups** with a GRP tag: drag it to Columns,
Rows, Color or Filters like any column, in the pivot, the charts and the CSV export. Right-click
it to edit, duplicate or delete it. A new group goes straight to Rows. Groups are saved with the
layout (autosave per file, and `.valor42.json` workbooks); renaming one updates its pills and
filters, deleting one removes them. Text and numeric dimensions can be grouped; dates cannot (use
their Year, Quarter or Month level instead).

Engine: `syncGroups()` in `src/js/app.js` materializes each grouping as a field of type `string`
with a `group` property holding its definition (`{ name, source, groups: [{ name, values }],
other }`). It is rebuilt from the source column whenever a grouping changes or a file loads, and
is left out of the file's identity, the field count and the saved column list.


## Pick marks: keep only, filter out, drill

Click a pivot cell or header, a bar, a point, a donut slice, a heatmap cell or a treemap tile to
select it; **Ctrl**/**⌘**+click adds or removes marks. Right-click opens the menu on the
selection (right-click on an unselected mark selects it alone first; **Ctrl**+right-click, or
Ctrl+click on a Mac, adds it to the selection and opens the menu). Esc clears the selection.

- **Keep only** / **Filter out**: marks on one text or numeric dimension update that field's
  ordinary checkbox filter. Marks that combine dimensions (a pivot cell is row × column, a stacked
  bar is category × color) or a date level (2024, 2024 Q3) make an exact **SEL** filter card
  listing the picked combinations: remove one line with its ×, or switch Keep only / Filter out.
- **Drill down to…**: keeps only the selection and adds the chosen dimension right after the
  deepest dimension the selection uses (rows first, else columns), or shows a finer date level
  (Year → Quarter → Month → Day).
- **Drill up**: undoes the last drill down (its dimension or date level, and its filter). With
  nothing to undo, it removes the innermost dimension, or shows a coarser date level.

These filters apply to the current sheet only, like any new filter (see Filters below). Box, histogram,
KPI and raw scatter points (one dot per row) are not selectable.

## Filters: this sheet or all sheets

A new filter (dropped on Filters, added from a field's menu, or made by Keep only, Filter out or
Drill down) applies to the **current sheet only**. Its **This sheet** button switches it to **All
sheets** (and back, onto the sheet you are on). The Filters tab and shelf show the filters that
apply to the sheet in view; filters set to all sheets are marked ALL on the shelf. **Duplicate**
copies a sheet's own filters to the new sheet; deleting a sheet deletes its own filters; **Clear**
removes the filters in view. Workbooks saved before this change keep their filters on all sheets.

## Pivot column widths

Drag the right edge of any pivot header to resize that column; double-click the edge to fit it to
its content again. Widths are kept per sheet (saved with the layout and the autosave). Labels wrap
to the new width; a number that no longer fits ends with an ellipsis (hover for the full value).
Code: `applyPivotWidths` and `bindPivotResize` in `src/js/app.js`, the `<colgroup>` and
`.col-resizer` grips in `src/js/pivot.js`.

## Demo data

> **Synthetic data.** The programme structure is real (DTSA hosted with SRI International,
> Defense Innovation Exchanges, Open Innovation Demo Days, Centers of Excellence sprints, joint
> R&D; Brave1 and UCDI as referral sources). Every startup, team, score, amount and outcome is
> invented, and the volume is inflated far beyond the real cohorts.

`src/samples/valor-programmes.csv` (also on the Demo button, and copied next to `VALOR42.html`),
made by `tools/make_demo_data.py` (fixed seed, standard library only). One row is one startup's
application to one programme edition, January 2023 to November 2026; extract date 30 November
2026, nothing after it. 5,836 applications (843 in 2023, 1,584 in 2024, 1,857 in 2025, 1,552 in
January to November 2026) from 4,127 invented startups to 37 editions of 5 programmes in Menlo
Park, Kyiv, Warsaw, Tokyo, Taipei and Manila; 2,088 participations (1,848 completed, 154 in
progress, 86 withdrawn), 3,748 rejected.

Fields: Application Date, Application ID, Startup, HQ Country, Region, Founded Year, Stage,
Domain, Dual-use, Battle-tested (deployed with Ukrainian units), Programme, Pillar, Edition,
Location, Referral Source, Team Size, TRL at Entry, TRL at Exit, TRL Gain, Selection Score,
Selected, Participants (1 if selected), Status (Rejected, Withdrawn, Completed, In progress),
Mentoring Hours, Investor Meetings, Funds Raised ($), Pilots, Contract Value ($), Partnerships,
Satisfaction Score (1-5). Outcomes are empty for rejected applications; TRL at Exit, TRL Gain and
Satisfaction only exist for completed participations. Funds Raised, Pilots and Contract Value
count the twelve months after the edition, cut at the extract date. Joint R&D 2026, CoE Sprint
Autonomy 2026 and Exchange Manila 2026 were still running on 30 November 2026 (In progress,
partial outcomes).

Stories built in, measured with pandas on the generated file:

1. **DTSA is selective**: 210 of 1,260 applicants selected (16.7 %, about 1 in 6). Demo days take
   50.0 %, exchanges 40.0 %, Centers of Excellence sprints 35.1 %, joint R&D 25.0 %.
2. **Referral changes the odds**: Brave1 referrals are selected 58.4 % of the time, alumni
   referrals 55.4 %, the open call 25.0 % (UCDI 46.6 %, investor network 37.4 %, embassies
   25.9 %). Inside DTSA: alumni 39.0 %, Brave1 35.4 %, open call 8.9 %.
3. **Domains shift** (share of applications, 2023 → 2026): EW & spectrum 7.4 % → 12.4 %, AI &
   autonomy 11.2 % → 16.2 %; aerial drones stay the largest every year but fall from 36.1 % to
   24.9 %; maritime & underwater goes 3.7 %, 4.4 %, 6.7 %, 9.3 % once the Asia-Pacific track
   starts (27.4 % of Asia-Pacific applicants are maritime, 4.7 % of the others).
4. **Asia-Pacific track**: 18 Asia-Pacific applications in 2023 and 2024 together, then 142 in
   2025 (7.6 %, Exchange Tokyo 2025) and 264 in 2026 (17.0 %, Exchange Taipei 2026 and Exchange
   Manila 2026).
5. **Battle-tested startups do better after the programme** (1,848 completed participations):
   62.2 % raised money (others 49.3 %), median funds raised $470,000 (others $0), median among
   those that raised $2.11 M (others $0.97 M); 29.0 % won a contract (others 6.6 %), and they hold
   90.7 % of the contract value.
6. **TRL gain** of completed participations: DTSA +1.52 on average, joint R&D +1.26, Centers of
   Excellence sprints +0.65, exchanges +0.11, demo days +0.03.
7. **Investor meetings track funds raised** (correlation 0.50 per startup, 0.39 per
   participation), and **contract value is concentrated**: 325 of 1,774 participating startups
   won a contract; the top 10 % of them (33 startups) hold 60.8 % of the $239 M, the top 5
   startups 30.6 %.
8. **Small pre-seed teams withdraw more**: pre-seed teams of three or fewer withdraw from 9.8 % of
   their participations (30 of 306), everyone else 3.1 % (56 of 1,782).

Also: satisfaction averages 4.52 for DTSA and 3.73 for demo days; funds raised scale with stage;
dual-use startups raise more, non-dual-use ones win larger contracts.

## Presets and deep links

`VALOR42.html#demo&preset=<name>&theme=valor|valor-night|corporate|arcade&dark|light&mute`

| Preset | View | Story |
|---|---|---|
| `table` | Selection Rate % by Programme × year, heat | DTSA takes 1 in 6 |
| `bar` | Applications by Referral Source, stacked by Selected | Brave1 and alumni get in more |
| `line` | Applications per quarter by Region | Asia-Pacific appears in 2025 |
| `scatter` | Investor Meetings vs Funds Raised per Startup, colour Battle-tested | meetings track money |
| `treemap` | Contract Value by Domain › Startup | a few startups hold most of it |
| `kpi` | Applications, Participants, Selection Rate %, Funds Raised per Participant | headline figures |
| `calc` | the four calculations by Battle-tested × Stage | battle-tested startups convert better |

## Folder layout

```
VALOR42/
├── VALOR42.html             the app: the only file users need
├── valor-programmes.csv     the demo data, next to the app (copied by build.py)
├── README.md
├── .gitignore               _site/, .DS_Store, __pycache__
├── .github/workflows/
│   └── pages.yml            builds and publishes the download page on every push to main
├── themes/                  example theme CSS files (valor, valor-night, corporate, arcade)
├── website/                 download page: index.html, css/site.css,
│                            assets/ (icon.svg, valor-halftone-white.svg, screens/*.jpg)
├── src/
│   ├── index.html           the app page (runs on its own for development)
│   ├── css/                 valor42.css (UI), fonts.css (Fixel, base64 WOFF2)
│   ├── js/                  app, brand, calc, charts, data, export, pivot, theme
│   ├── samples/             valor-programmes.csv, demo-data.js (the embedded copy)
│   └── vendor/              plotly.min.js
└── tools/
    ├── build.py             demo data + themes + VALOR42.html + CSV copy
    ├── pages.py             build.py, then assembles the download site in _site/
    ├── make_fonts.py        embeds the VALOR kit's Fixel WOFF2 files into src/css/fonts.css
    └── make_demo_data.py    the synthetic VALOR programmes table
```

## Build

```sh
python3 tools/build.py            # demo data + themes + VALOR42.html + valor-programmes.csv
python3 tools/build.py --no-data  # rebuild VALOR42.html only
python3 tools/make_fonts.py       # only when the fonts change (reads ../../VALOR New Identity/fonts)
```

Edit files in `src/`, then rebuild. Everything runs on the Python standard library.

## Compatibility

Older workbooks and themes keep working: `.dwa42.json`, `.qx42.json` and `.crossfoot.json`
workbooks open (new ones are saved as `.valor42.json`), and theme files with `--dwa42-*`,
`--qx42-*` or `--crossfoot-*` variables load (they are read as `--valor42-*`).

## Download page (GitHub Pages)

`website/` is the VALOR-style page where colleagues download the app, the demo CSV, or a starter
kit (zip with the app, the CSV, themes and a read-me). `.github/workflows/pages.yml` runs
`tools/pages.py` on every push to `main` and publishes `_site/` with GitHub Pages. The page links
to the repository named by `GITHUB_REPOSITORY` (locally: `gauthiervasseur/valor42`).

One-time setup for the `valor42` repository: push it to GitHub as `gauthiervasseur/valor42`, then
Settings › Pages › Build and deployment › Source: **GitHub Actions**. The page is then at
`https://gauthiervasseur.github.io/valor42/`. Re-run by hand: Actions › Pages › Run workflow.

Preview locally:

```sh
python3 tools/pages.py && python3 -m http.server 8642 -d _site   # http://127.0.0.1:8642
```

Share the page link rather than the file: mail filters often block HTML attachments. If the
repository is public, so are the page and the demo data, which is synthetic.
