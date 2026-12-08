/* VALOR42 - application controller: state, drag & drop, shelves, filters, sheets. */
(function () {
  'use strict';
  const T = window.VALOR42;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let uidN = 1;
  const uid = (p) => p + uidN++ + Math.random().toString(36).slice(2, 6);
  const VERSION = '1.0.0';

  /* =============================================================== storage */

  const store = {
    get(k, d) { try { const v = localStorage.getItem('valor42.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('valor42.' + k, JSON.stringify(v)); } catch (e) { /* private mode / quota */ } },
  };

  /* ================================================================= sound */

  const SFX = {
    on: store.get('sfx', false),
    ctx: null,
    tunes: {
      pick: [[523, 0.035], [784, 0.045]],
      drop: [[880, 0.05], [1175, 0.1]],
      remove: [[392, 0.05], [262, 0.05], [196, 0.09]],
      click: [[1046, 0.025]],
      start: [[523, 0.08], [659, 0.08], [784, 0.08], [1046, 0.18]],
      error: [[196, 0.12], [147, 0.2]],
      filter: [[880, 0.03], [1175, 0.05]],
    },
    play(name) {
      if (!this.on) return;
      try {
        this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
        const ctx = this.ctx;
        let t = ctx.currentTime + 0.005;
        for (const [f, d] of this.tunes[name] || []) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'sine'; o.frequency.value = f;
          g.gain.setValueAtTime(0.06, t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + d);
          o.connect(g).connect(ctx.destination);
          o.start(t); o.stop(t + d + 0.01);
          t += d;
        }
      } catch (e) { /* audio unavailable */ }
    },
  };

  /* ================================================================= state */

  const S = {
    ds: null, idx: null,
    sheets: [], active: 0, filters: [],
    theme: null, themeCss: null, themeWarnings: [],
    leftTab: 'fields', fieldSearch: '',
    lastPivot: null, pendingGame: null,
    calcs: [], // calculated measures: { id, name, formula, format, decimals }
    groups: [], // manual groupings: { id, name, source, groups: [{ name, values }], other ('Other', or null to keep each value) }
  };

  function newSheet(name) {
    return {
      id: uid('s'), name, mark: 'auto',
      shelves: { columns: [], rows: [], values: [], color: [] },
      opts: { totals: true, subtotals: true, heat: false, sort: 'label', labels: false, allPoints: false },
      pivotSort: null,
    };
  }
  const sheet = () => S.sheets[S.active];
  const SHELVES = ['columns', 'rows', 'values', 'color'];

  function defaultGrain(f) {
    const [a, b] = T.extent(S.ds, f);
    if (a === null) return 'year';
    const days = (b - a) / 86400000;
    return days > 6 * 365 ? 'year' : days > 60 ? 'month' : 'day';
  }
  function aggFor(f, shelf) {
    if (shelf === 'values' && f.role === 'dimension' && f.type !== 'date') return 'countd';
    return T.defaultAgg(f);
  }
  function newPill(field, shelf) {
    const f = S.ds.byName[field];
    return { id: uid('p'), field, agg: aggFor(f, shelf), grain: f.type === 'date' ? defaultGrain(f) : null };
  }
  const isMeasureField = (f) => f.type === 'records' || f.role === 'measure';
  const isCalc = (f) => !!f && f.type === 'calc';
  const isGroup = (f) => !!f && !!f.group;
  // Fields the app derives (calculations, groupings): never part of the CSV's identity, roles or saved columns.
  const isDerived = (f) => isCalc(f) || isGroup(f);
  const dataFieldCount = (ds) => ds.fields.filter((f) => f.type !== 'records' && !isDerived(f)).length;

  // A filter applies to one sheet (flt.sheet = its id) or, without a sheet, to every sheet.
  const applies = (flt) => !flt.sheet || flt.sheet === sheet().id;
  const viewFilters = () => S.filters.filter(applies);
  function refilter() { S.idx = S.ds ? T.filterIndex(S.ds, viewFilters()) : null; }

  /* ========================================================= render loop */

  let raf = 0;
  const dirty = new Set();
  function invalidate(...parts) {
    (parts.length ? parts : ['all']).forEach((p) => dirty.add(p));
    if (!raf) raf = requestAnimationFrame(flush);
  }
  function flush() {
    raf = 0;
    const all = dirty.has('all');
    const d = (k) => all || dirty.has(k);
    const doViz = d('viz');
    const parts = { fields: d('fields'), shelves: d('shelves'), filters: d('filters'), theme: d('theme'), sheets: d('sheets') };
    dirty.clear();
    renderTabs();
    if (parts.fields) renderFields();
    if (parts.shelves) { renderShelves(); renderMarks(); }
    if (parts.filters) renderFilters();
    if (parts.theme) renderTheme();
    if (parts.sheets) renderSheets();
    renderStatus();
    if (doViz) renderViz();
    autosave();
  }

  /* ============================================================ left tabs */

  function renderTabs() {
    $$('.sidebar .tab').forEach((b) => {
      const on = b.dataset.tab === S.leftTab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on);
    });
    $$('.sidebar .panel').forEach((p) => (p.hidden = p.id !== 'panel-' + S.leftTab));
    const n = viewFilters().filter(T.isActive).length;
    $('#filterCount').textContent = n ? String(n) : '';
  }

  /* =============================================================== fields */

  const TYPE_TAG = { string: 'ABC', number: '#', date: 'DATE', records: '#' };

  function renderFields() {
    const card = $('#datasetCard');
    if (!S.ds) {
      card.innerHTML = '<div class="ds-empty">No data yet<br><span>Load a CSV and ask your first question</span></div>';
      $('#dimList').innerHTML = ''; $('#meaList').innerHTML = ''; $('#calcList').innerHTML = ''; $('#groupList').innerHTML = '';
      return;
    }
    card.innerHTML = `<div class="ds-name" title="${esc(S.ds.name)}">${esc(S.ds.name)}</div>
      <div class="ds-meta">${S.ds.n.toLocaleString()} rows · ${dataFieldCount(S.ds)} fields</div>`;
    const q = S.fieldSearch.trim().toLowerCase();
    const item = (f) => {
      if (isCalc(f)) {
        const err = T.measureSpec(S.ds, { field: f.name }).error;
        return `<li class="field mea calc${err ? ' has-error' : ''}" data-drag="field" data-field="${esc(f.name)}" tabindex="0"
          title="${esc(f.name)} = ${esc(f.calc.formula)}${err ? '\n⚠ ' + esc(err) : ''}\nDrag to Values, double-click to add, right-click to edit">
          <span class="ftype t-calc">f(x)</span><span class="fname">${esc(f.name)}</span>${err ? '<span class="calc-warn" aria-label="Error">!</span>' : ''}
          <button class="calc-edit" data-calc-edit="${esc(f.name)}" title="Edit calculation" aria-label="Edit ${esc(f.name)}">✎</button></li>`;
      }
      if (isGroup(f)) {
        const g = f.group;
        return `<li class="field dim grp" data-drag="field" data-field="${esc(f.name)}" tabindex="0"
          title="${esc(f.name)} · groups the values of ${esc(g.source)} into ${g.groups.length} group${g.groups.length === 1 ? '' : 's'}${g.other === null ? '' : ' + ' + esc(g.other)}\nDrag to a shelf, double-click to add, right-click to edit">
          <span class="ftype t-group">GRP</span><span class="fname">${esc(f.name)}</span>
          <button class="calc-edit" data-group-edit="${esc(f.name)}" title="Edit group" aria-label="Edit ${esc(f.name)}">✎</button></li>`;
      }
      return `<li class="field ${isMeasureField(f) ? 'mea' : 'dim'}" data-drag="field" data-field="${esc(f.name)}" tabindex="0"
        title="${esc(f.name)} · ${f.type.toUpperCase()} · drag to a shelf, double-click to add, right-click for options">
        <span class="ftype t-${f.type}">${TYPE_TAG[f.type]}</span><span class="fname">${esc(f.name)}</span></li>`;
    };
    const match = (f) => !q || f.name.toLowerCase().includes(q);
    const dims = S.ds.fields.filter((f) => !isMeasureField(f) && !isGroup(f) && match(f));
    const meas = S.ds.fields.filter((f) => isMeasureField(f) && !isCalc(f) && match(f));
    const calcs = S.ds.fields.filter((f) => isCalc(f) && match(f));
    const groups = S.ds.fields.filter((f) => isGroup(f) && match(f));
    $('#dimList').innerHTML = dims.map(item).join('') || '<li class="field-none">NONE</li>';
    $('#meaList').innerHTML = meas.map(item).join('') || '<li class="field-none">NONE</li>';
    $('#calcList').innerHTML = calcs.map(item).join('');
    $('#groupList').innerHTML = groups.map(item).join('');
  }

  /* ============================================================== shelves */

  function pillLabel(p, shelf) {
    const f = S.ds.byName[p.field];
    if (shelf === 'values' || (shelf === 'color' && isMeasureField(f))) return T.measureSpec(S.ds, p).label;
    if (f.type === 'date') return T.dimSpec(S.ds, p).label;
    return f.name;
  }
  function pillHTML(p, shelf) {
    const f = S.ds.byName[p.field];
    const asMeasure = shelf === 'values' || (shelf === 'color' && isMeasureField(f));
    const menu = asMeasure || f.type === 'date';
    const calcCls = isCalc(f) ? ' calc' : isGroup(f) ? ' grp' : '';
    return `<div class="pill ${asMeasure ? 'mea' : 'dim'}${calcCls}${p.id === justDropped ? ' just-dropped' : ''}" data-drag="pill" data-shelf="${shelf}" data-pill="${p.id}" tabindex="0"
      title="${menu ? 'Click for options · ' : ''}Drag to move · drag off to remove">
      <span class="pill-text">${esc(pillLabel(p, shelf))}</span>${menu ? '<span class="pill-caret">▾</span>' : ''}<button class="pill-x" data-remove title="Remove" aria-label="Remove">×</button></div>`;
  }
  let justDropped = null;

  const filterTitle = (flt) => (flt.kind === 'pick' ? flt.dims.map(dimLabel).join(' × ') : flt.field);
  const filterUses = (flt, name) => flt.field === name || (flt.dims || []).some((d) => d.field === name);

  function filterSummary(flt) {
    const f = S.ds.byName[flt.field];
    if (flt.kind === 'pick') return (flt.mode === 'exclude' ? 'Out ' : 'Only ') + flt.tuples.length;
    if (flt.kind === 'set') {
      const total = T.domain(S.ds, f).length;
      return (total - flt.excluded.length) + '/' + total;
    }
    const fmt = flt.kind === 'daterange' ? T.fmtDay : T.fmtNum;
    if (flt.min != null && flt.max != null) return fmt(flt.min) + '…' + fmt(flt.max);
    if (flt.min != null) return '≥ ' + fmt(flt.min);
    if (flt.max != null) return '≤ ' + fmt(flt.max);
    return 'ALL';
  }

  function renderShelves() {
    const ws = $('.workspace');
    ws.classList.toggle('no-data', !S.ds);
    for (const shelf of SHELVES) {
      const zone = $(`.shelf-drop[data-drop="${shelf}"]`);
      const pills = S.ds ? sheet().shelves[shelf] : [];
      zone.innerHTML = pills.map((p) => pillHTML(p, shelf)).join('') ||
        `<span class="shelf-hint">${{ columns: 'Drop fields here', rows: 'Drop fields here', values: 'Drop measures', color: 'Split by' }[shelf]}</span>`;
    }
    const fz = $('.shelf-drop[data-drop="filters"]');
    fz.innerHTML = S.ds && viewFilters().length
      ? viewFilters().map((flt) => `<button class="pill flt${T.isActive(flt) ? ' on' : ''}${flt.sheet ? '' : ' all-sheets'}" data-goto-filter="${flt.id}" title="${flt.sheet ? 'This sheet only' : 'All sheets'} · open in the Filters tab">
          <span class="pill-text">${esc(filterTitle(flt))} <em>${esc(filterSummary(flt))}</em></span></button>`).join('')
      : '<span class="shelf-hint">Drop to filter</span>';
    justDropped = null;
  }

  /* ================================================================ marks */

  const ICONS = {
    auto: ['...#....', '...#....', '.#.#.#..', '..###...', '#######.', '..###...', '.#.#.#..', '...#....'],
    table: ['########', '#..#...#', '########', '#..#...#', '#..#...#', '########', '#..#...#', '########'],
    bar: ['........', '......##', '......##', '...##.##', '...##.##', '##.##.##', '##.##.##', '########'],
    stacked: ['......##', '......##', '...##...', '...##.##', '##....##', '...##.##', '##.##.##', '########'],
    line: ['........', '......#.', '.....#.#', '#...#...', '.#.#....', '..#.....', '........', '########'],
    area: ['........', '......#.', '.....###', '#...####', '##.#####', '########', '########', '########'],
    scatter: ['......#.', '..#.....', '.....#..', '.#..#...', '...#..#.', '#.......', '..#.#...', '........'],
    pie: ['..####..', '.######.', '###..###', '##....##', '##....##', '###..###', '.######.', '..####..'],
    heatmap: ['##.#.##.', '##.#.##.', '........', '#.##.#.#', '#.##.#.#', '........', '###.#.##', '###.#.##'],
    treemap: ['####.###', '####.###', '####....', '####.#.#', '.......#', '###.##.#', '###.##.#', '###.##.#'],
    box: ['..#..#..', '.###.#..', '.#.####.', '.###.#.#', '.#.#.###', '.###..#.', '..#...#.', '........'],
    histogram: ['........', '...##...', '..####..', '..####..', '.######.', '.######.', '########', '########'],
    kpi: ['########', '#.####.#', '#.####.#', '.######.', '..####..', '...##...', '..####..', '.######.'],
  };
  function pixelIcon(name) {
    const rows = ICONS[name] || ICONS.auto;
    let r = '';
    rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === '#') r += `<rect x="${x}" y="${y}" width="1" height="1"/>`; });
    return `<svg class="px-icon" viewBox="0 0 8 8" aria-hidden="true" shape-rendering="crispEdges" fill="currentColor">${r}</svg>`;
  }

  function renderMarks() {
    const bar = $('#markBar');
    if (!S.ds) { bar.innerHTML = ''; $('#vizOptions').innerHTML = ''; return; }
    const sh = sheet();
    const resolved = T.Charts.resolveMark(S.ds, sh);
    bar.innerHTML = T.Charts.MARKS.map((m) => {
      const cls = ['mark-btn'];
      if (sh.mark === m.id) cls.push('is-active');
      if (sh.mark === 'auto' && m.id === resolved) cls.push('is-auto');
      return `<button class="${cls.join(' ')}" data-mark="${m.id}" title="${esc(m.tip)}">${pixelIcon(m.id)}<span>${m.label}</span></button>`;
    }).join('');
    renderOptions(resolved);
  }

  function renderOptions(mark) {
    const sh = sheet(), o = sh.opts;
    const tog = (k, label, tip) => `<button class="opt${o[k] ? ' on' : ''}" data-opt="${k}" title="${tip}">${label}</button>`;
    let h = '';
    if (mark === 'table') {
      h += tog('totals', 'Totals', 'Grand totals') + tog('subtotals', 'Subtotals', 'Subtotals for each outer row group') + tog('heat', 'Heat', 'Shade cells by value');
    }
    if (['bar', 'stacked', 'line', 'area', 'heatmap'].includes(mark)) h += tog('labels', 'Labels', 'Show values on the marks');
    if (mark === 'scatter') h += tog('allPoints', 'All points', 'Plot every row instead of a 30,000-row sample (slower on big files). Only applies when no dimension is on Rows or Columns.');
    if (['bar', 'stacked'].includes(mark)) {
      const lab = { label: 'A→Z', desc: 'high→low', asc: 'low→high' }[o.sort || 'label'];
      h += `<button class="opt on" data-opt-sort title="Sort categories (dates always stay in time order)">Sort ${lab}</button>`;
    }
    $('#vizOptions').innerHTML = h;
  }

  /* ============================================================== filters */

  function addFilter(field) {
    const f = S.ds.byName[field];
    if (!f || f.type === 'records') return;
    let flt = viewFilters().find((x) => x.field === field && x.kind !== 'pick');
    if (!flt) {
      flt = { id: uid('f'), sheet: sheet().id, field, kind: T.filterKind(f), excluded: [], min: null, max: null, keepNull: true, search: '' };
      S.filters.push(flt);
    }
    S.leftTab = 'filters';
    invalidate('filters', 'shelves');
    requestAnimationFrame(() => {
      const card = $(`.filter-card[data-fid="${flt.id}"]`);
      if (card) { card.scrollIntoView({ block: 'nearest' }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 900); }
    });
  }

  const MAX_LIST = 300;
  function setListHTML(flt) {
    const f = S.ds.byName[flt.field];
    const dom = T.domain(S.ds, f);
    const ex = new Set(flt.excluded);
    const q = (flt.search || '').toLowerCase();
    const spec = T.dimSpec(S.ds, { field: f.name, grain: 'exact' });
    let shown = 0, h = '';
    for (let j = 0; j < dom.length && shown < MAX_LIST; j++) {
      const d = dom[j], label = spec.fmt(d.value);
      if (q && !label.toLowerCase().includes(q)) continue;
      shown++;
      h += `<label class="chk"><input type="checkbox" data-vi="${j}"${ex.has(d.value) ? '' : ' checked'}><span class="chk-box"></span><span class="chk-label" title="${esc(label)}">${esc(label)}</span><span class="chk-count">${d.count.toLocaleString()}</span></label>`;
    }
    if (!shown) h = '<div class="filter-empty">No match</div>';
    else if (shown >= MAX_LIST) h += `<div class="filter-empty">Showing ${MAX_LIST} - search to narrow</div>`;
    return h;
  }

  const scopeBtn = (flt) => `<button class="scope${flt.sheet ? '' : ' all'}" data-fscope aria-pressed="${!flt.sheet}" title="${flt.sheet ? 'Applies to this sheet only: click to apply it to all sheets' : 'Applies to all sheets: click to keep it on this sheet only'}">${flt.sheet ? 'This sheet' : 'All sheets'}</button>`;

  function filterCardHTML(flt) {
    const f = S.ds.byName[flt.field];
    if (flt.kind === 'pick') {
      const rows = flt.tuples.map((t, j) => `<div class="pick-row"><span title="${esc(t.map((k, i) => keyLabel(flt.dims[i], k)).join(' · '))}">${esc(t.map((k, i) => keyLabel(flt.dims[i], k)).join(' · '))}</span><button class="pill-x" data-ftuple="${j}" title="Take out of this filter">×</button></div>`).join('');
      return `<div class="filter-card on pick" data-fid="${flt.id}">
        <div class="filter-head"><span class="ftype t-pick">SEL</span><span class="filter-name">${esc(filterTitle(flt))}</span>
        <span class="filter-sum">${esc(filterSummary(flt))}</span>${scopeBtn(flt)}<button class="pill-x" data-fremove title="Remove filter">×</button></div>
        <div class="filter-body"><div class="pick-mode">${flt.mode === 'exclude' ? 'Filtered out from the view' : 'Kept only, picked in the view'}<button class="mini" data-fmode>${flt.mode === 'exclude' ? 'Keep only instead' : 'Filter out instead'}</button></div>
        <div class="pick-list">${rows}</div></div></div>`;
    }
    let body = '';
    if (flt.kind === 'set') {
      const total = T.domain(S.ds, f).length;
      body = `<div class="filter-tools">
          <input class="search small" data-fsearch placeholder="Search…" title="${total.toLocaleString()} distinct values" value="${esc(flt.search || '')}">
          <button class="mini" data-fall title="Select all (matching search)">All</button><button class="mini" data-fnone title="Clear all (matching search)">None</button><button class="mini" data-finv title="Invert">Invert</button>
        </div><div class="chk-list">${setListHTML(flt)}</div>`;
    } else {
      const [lo, hi] = T.extent(S.ds, f);
      const isDate = flt.kind === 'daterange';
      const type = isDate ? 'date' : 'number';
      const show = (v) => (v == null ? '' : isDate ? T.fmtDay(v) : v);
      const ph = (v) => (v == null ? '' : isDate ? T.fmtDay(v) : T.fmtNum(v));
      body = `<div class="range-row"><label>From<input class="num" type="${type}" data-fmin value="${show(flt.min)}" placeholder="${ph(lo)}" ${isDate ? `min="${ph(lo)}" max="${ph(hi)}"` : 'step="any"'}></label>
        <label>To<input class="num" type="${type}" data-fmax value="${show(flt.max)}" placeholder="${ph(hi)}" ${isDate ? `min="${ph(lo)}" max="${ph(hi)}"` : 'step="any"'}></label></div>
        <div class="range-foot"><span>Range ${esc(ph(lo))} → ${esc(ph(hi))}</span>
        <label class="chk inline"><input type="checkbox" data-fnull${flt.keepNull !== false ? ' checked' : ''}><span class="chk-box"></span><span class="chk-label">Keep empty</span></label>
        <button class="mini" data-freset>Reset</button></div>`;
    }
    return `<div class="filter-card${T.isActive(flt) ? ' on' : ''}" data-fid="${flt.id}">
      <div class="filter-head"><span class="ftype t-${f.type}">${TYPE_TAG[f.type]}</span><span class="filter-name">${esc(f.name)}</span>
      <span class="filter-sum">${esc(filterSummary(flt))}</span>${scopeBtn(flt)}<button class="pill-x" data-fremove title="Remove filter">×</button></div>
      <div class="filter-body">${body}</div></div>`;
  }

  function renderFilters() {
    const panel = $('#panel-filters');
    if (!S.ds) { panel.innerHTML = '<div class="panel-empty">Load a CSV first</div>'; return; }
    const here = viewFilters(), elsewhere = S.filters.length - here.length;
    const opts = S.ds.fields.filter((f) => f.type !== 'records' && !here.some((x) => x.field === f.name && x.kind !== 'pick'))
      .map((f) => `<option value="${esc(f.name)}">${esc(f.name)}</option>`).join('');
    panel.innerHTML = `<div class="filter-top">
        <select class="select" id="addFilter"><option value="">+ Add filter…</option>${opts}</select>
        ${here.length ? '<button class="mini" data-fclear title="Remove the filters of this sheet, and those set to all sheets">Clear</button>' : ''}
      </div>
      <div class="filter-hint">New filters apply to <b>${esc(sheet().name)}</b> only: switch one to <b>All sheets</b> with its scope button. Drop any field here or on the Filters shelf.${elsewhere ? ` <span class="filter-elsewhere">${elsewhere} more on other sheets.</span>` : ''}</div>
      ${here.map(filterCardHTML).join('') || '<div class="panel-empty drop-me">Drop a field here<br>to start filtering</div>'}`;
  }

  function updateFilterChrome(flt) {
    const card = $(`.filter-card[data-fid="${flt.id}"]`);
    if (card) {
      card.classList.toggle('on', T.isActive(flt));
      $('.filter-sum', card).textContent = filterSummary(flt);
    }
  }

  let filterTimer = 0;
  function filtersChanged(flt) {
    if (flt) updateFilterChrome(flt);
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => { refilter(); invalidate('viz', 'shelves'); }, 60);
  }

  function bindFilterPanel() {
    const panel = $('#panel-filters');
    const fltOf = (el) => { const c = el.closest('.filter-card'); return c && S.filters.find((x) => x.id === c.dataset.fid); };
    panel.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'addFilter') { if (t.value) { addFilter(t.value); SFX.play('filter'); } return; }
      const flt = fltOf(t);
      if (!flt) return;
      if (t.dataset.vi !== undefined) {
        const v = T.domain(S.ds, S.ds.byName[flt.field])[+t.dataset.vi].value;
        const ex = new Set(flt.excluded);
        if (t.checked) ex.delete(v); else ex.add(v);
        flt.excluded = Array.from(ex);
        SFX.play('click');
      } else if (t.matches('[data-fmin],[data-fmax]')) {
        const raw = t.value;
        const v = raw === '' ? null : flt.kind === 'daterange' ? T.parseDate(raw) : parseFloat(raw);
        flt[t.matches('[data-fmin]') ? 'min' : 'max'] = Number.isFinite(v) ? v : null;
      } else if (t.matches('[data-fnull]')) {
        flt.keepNull = t.checked;
      } else return;
      filtersChanged(flt);
    });
    panel.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.matches('[data-fsearch]')) return;
      const flt = fltOf(t);
      flt.search = t.value;
      $('.chk-list', t.closest('.filter-card')).innerHTML = setListHTML(flt);
    });
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.matches('[data-fclear]')) { S.filters = S.filters.filter((x) => !applies(x)); SFX.play('remove'); refilter(); invalidate('filters', 'shelves', 'viz'); return; }
      const flt = fltOf(b);
      if (!flt) return;
      if (b.matches('[data-fremove]')) {
        S.filters = S.filters.filter((x) => x !== flt);
        SFX.play('remove'); refilter(); invalidate('filters', 'shelves', 'viz'); return;
      }
      if (b.matches('[data-fscope]')) {
        flt.sheet = flt.sheet ? null : sheet().id;
        SFX.play('click'); toast(flt.sheet ? 'Filter applies to this sheet only' : 'Filter applies to all sheets'); invalidate('filters', 'shelves'); return;
      }
      if (b.matches('[data-ftuple]')) {
        flt.tuples.splice(+b.dataset.ftuple, 1);
        if (!flt.tuples.length) S.filters = S.filters.filter((x) => x !== flt);
        SFX.play('remove'); refilter(); invalidate('filters', 'shelves', 'viz'); return;
      }
      if (b.matches('[data-fmode]')) {
        flt.mode = flt.mode === 'exclude' ? 'keep' : 'exclude';
        SFX.play('click'); refilter(); invalidate('filters', 'shelves', 'viz'); return;
      }
      if (b.matches('[data-freset]')) { flt.min = flt.max = null; flt.keepNull = true; invalidate('filters'); filtersChanged(flt); return; }
      if (b.matches('[data-fall],[data-fnone],[data-finv]')) {
        const f = S.ds.byName[flt.field];
        const spec = T.dimSpec(S.ds, { field: f.name, grain: 'exact' });
        const q = (flt.search || '').toLowerCase();
        const dom = T.domain(S.ds, f).filter((d) => !q || spec.fmt(d.value).toLowerCase().includes(q)).map((d) => d.value);
        const ex = new Set(flt.excluded);
        if (b.matches('[data-fall]')) dom.forEach((v) => ex.delete(v));
        else if (b.matches('[data-fnone]')) dom.forEach((v) => ex.add(v));
        else dom.forEach((v) => (ex.has(v) ? ex.delete(v) : ex.add(v)));
        flt.excluded = Array.from(ex);
        $('.chk-list', b.closest('.filter-card')).innerHTML = setListHTML(flt);
        SFX.play('click');
        filtersChanged(flt);
      }
    });
  }

  /* ================================================================ theme */

  function setTheme(css, opts = {}) {
    let parsed;
    try { parsed = T.Theme.parse(css); } catch (e) { toast(e.message, 'error'); SFX.play('error'); return false; }
    // A built-in theme (stored, saved in a workbook, or an older copy of a themes/ file)
    // always loads in its current version, so palette updates reach everyone.
    const builtIn = T.Theme.PRESETS[parsed.theme.name];
    if (builtIn && css !== builtIn && /^\s*\/\* VALOR42 theme:/.test(css)) { css = builtIn; parsed = T.Theme.parse(css); }
    S.theme = parsed.theme; S.themeCss = css; S.themeWarnings = parsed.warnings;
    store.set('themeCss', css);
    T.Theme.apply(parsed, $('#viz')).then(() => invalidate('viz'));
    invalidate('theme', 'viz', 'status');
    if (!opts.silent) {
      toast('Theme loaded: ' + S.theme.name + (parsed.warnings.length ? ' (' + parsed.warnings.length + ' warnings)' : ''));
      SFX.play('drop');
    }
    return true;
  }

  function renderTheme() {
    const t = S.theme;
    if (!t) return;
    const sw = t.palette.map((c, j) => `<span class="swatch" style="background:${esc(c)}" title="${j + 1}: ${esc(c)}"><b>${j + 1}</b></span>`).join('');
    $('#panel-theme').innerHTML = `
      <div class="theme-card">
        <div class="theme-name">${esc(t.name)}</div>
        <div class="theme-preview" style="background:${esc(t.background)};color:${esc(t.text)};font-family:${esc(t.fontFamily)};font-size:${t.fontSize}px">
          <div style="font-family:${esc(t.titleFontFamily)};font-size:${t.titleFontSize}px">Title font</div>
          <div>Body font 0123456789</div>
          <div class="swatches">${sw}</div>
          <div class="ramp" style="background:linear-gradient(90deg, ${t.sequential.map(esc).join(',')})"></div>
        </div>
      </div>
      ${S.themeWarnings.length ? `<ul class="theme-warn">${S.themeWarnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      <button class="btn block" data-action="open-theme">Load theme CSS…</button>
      <div class="preset-row">${Object.keys(T.Theme.PRESETS).map((k) => `<button class="mini" data-preset="${k}">${esc(k)}</button>`).join('')}</div>
      <button class="btn block ghost" data-action="theme-template">Download as CSS template</button>
      <details class="theme-doc"><summary>Theme CSS variables</summary>
<pre>:root {
  --valor42-font-family: "Inter", sans-serif;
  --valor42-title-font-family: ...;
  --valor42-font-size: 13px;
  --valor42-title-font-size: 15px;
  --valor42-text-color: #111;
  --valor42-muted-color: #555;
  --valor42-background: #fff;
  --valor42-plot-background: #fff;
  --valor42-grid-color: #eee;
  --valor42-palette: #2a78d6, #eb6834, ...;
  --valor42-sequential: #cde2fb, #104281;
  --valor42-table-header-background: #f0f0f0;
  --valor42-table-header-color: #111;
  --valor42-table-border-color: #e5e5e5;
  --valor42-table-total-background: #f7f7f7;
}</pre>
<p>All optional. Plain <code>font-family</code>, <code>color</code> and <code>background</code> on <code>:root</code> or <code>body</code> also work. Use <code>@import</code> (web fonts) or <code>@font-face</code> with a data: URL for custom fonts.</p>
      </details>`;
  }

  /* =============================================================== sheets */

  function renderSheets() {
    const el = $('#sheetTabs');
    if (!S.ds) { el.innerHTML = ''; return; }
    el.innerHTML = S.sheets.map((s, j) => `<div class="sheet-tab${j === S.active ? ' is-active' : ''}" data-sheet="${j}" title="Double-click to rename">
        <span class="sheet-name">${esc(s.name)}</span>${S.sheets.length > 1 ? '<button class="sheet-x" data-close title="Delete sheet">×</button>' : ''}</div>`).join('') +
      '<button class="sheet-add" data-add-sheet title="New sheet">+ Sheet</button><button class="sheet-add" data-dup-sheet title="Duplicate this sheet">Duplicate</button>';
  }

  function bindSheets() {
    const el = $('#sheetTabs');
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-add-sheet]')) {
        S.sheets.push(newSheet('Sheet ' + (S.sheets.length + 1))); S.active = S.sheets.length - 1;
        refilter(); SFX.play('start'); invalidate(); return;
      }
      if (e.target.closest('[data-dup-sheet]')) {
        const copy = JSON.parse(JSON.stringify(sheet()));
        copy.id = uid('s'); copy.name = sheet().name + ' copy';
        SHELVES.forEach((k) => copy.shelves[k].forEach((p) => (p.id = uid('p'))));
        // The copy gets its own copies of this sheet's filters (and its drill history points at them).
        const ids = {};
        S.filters.filter((f) => f.sheet === sheet().id).forEach((f) => {
          const c = JSON.parse(JSON.stringify(f)); c.id = uid('f'); c.sheet = copy.id; ids[f.id] = c.id; S.filters.push(c);
        });
        (copy.drill || []).forEach((d) => {
          if (ids[d.filter.id]) d.filter.id = ids[d.filter.id];
          if (d.filter.prev) Object.assign(d.filter.prev, { id: d.filter.id, sheet: d.filter.prev.sheet ? copy.id : d.filter.prev.sheet });
        });
        S.sheets.splice(S.active + 1, 0, copy); S.active++;
        refilter(); SFX.play('drop'); invalidate(); return;
      }
      const tab = e.target.closest('.sheet-tab');
      if (!tab) return;
      const j = +tab.dataset.sheet;
      if (e.target.closest('[data-close]')) {
        const gone = S.sheets[j].id;
        S.sheets.splice(j, 1);
        S.filters = S.filters.filter((f) => f.sheet !== gone);
        if (S.active >= S.sheets.length) S.active = S.sheets.length - 1;
        else if (j < S.active) S.active--;
        refilter(); SFX.play('remove'); invalidate(); return;
      }
      if (j !== S.active) { S.active = j; refilter(); SFX.play('click'); invalidate(); }
    });
    el.addEventListener('dblclick', (e) => {
      const name = e.target.closest('.sheet-name');
      if (!name) return;
      const j = +name.closest('.sheet-tab').dataset.sheet;
      const input = document.createElement('input');
      input.className = 'sheet-rename'; input.value = S.sheets[j].name; input.maxLength = 32;
      name.replaceWith(input); input.focus(); input.select();
      const done = (ok) => { if (ok && input.value.trim()) S.sheets[j].name = input.value.trim(); invalidate('sheets'); };
      input.addEventListener('keydown', (k) => { if (k.key === 'Enter') input.blur(); if (k.key === 'Escape') { input.value = ''; input.blur(); } });
      input.addEventListener('blur', () => done(true), { once: true });
    });
  }

  /* =============================================================== status */

  function renderStatus() {
    const el = $('#status');
    if (!S.ds) { el.innerHTML = '<span class="hot">Ready for a CSV</span><span class="right">VALOR42 v' + VERSION + ' · VALOR Defence Innovation Center · Your data never leaves this computer</span>'; return; }
    const pct = S.ds.n ? Math.round((S.idx.length / S.ds.n) * 100) : 0;
    el.innerHTML = `<span class="ds-file">${esc(S.ds.name)}</span><span>${S.ds.n.toLocaleString()} rows</span>
      <span class="${S.idx.length < S.ds.n ? 'hot' : ''}">${S.idx.length.toLocaleString()} in view (${pct}%)</span>
      <span>Theme: ${esc(S.theme ? S.theme.name : '')}</span><span class="right">VALOR42 v${VERSION} · VALOR Defence Innovation Center</span>`;
  }

  /* ================================================================== viz */

  const PLOT_CONFIG = {
    responsive: true, displaylogo: false,
    modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines'],
    toImageButtonOptions: { filename: 'valor42-chart', scale: 2 },
  };

  function purgePlot() {
    const p = $('#viz .plot');
    if (p && window.Plotly) Plotly.purge(p);
  }

  function setVizHTML(html) { purgePlot(); $('#viz').innerHTML = html; }

  function renderViz() {
    const el = $('#viz');
    el.classList.toggle('is-splash', !S.ds);
    selMarks = []; hoverSel = null;
    if (!S.ds) return setVizHTML(splashHTML());
    const sh = sheet();
    const mark = T.Charts.resolveMark(S.ds, sh);
    S.lastView = mark;
    if (mark === 'empty') return setVizHTML(readyHTML());
    try {
      if (mark === 'table') {
        const out = T.Pivot.render(T.Pivot.compute(S.ds, S.idx, sh), sh, S.theme);
        S.lastPivot = out;
        setVizHTML(`<div class="pivot-wrap">${out.html}</div>`);
        return applyPivotWidths();
      }
      const res = T.Charts.build({ ds: S.ds, idx: S.idx, sheet: sh, theme: S.theme }, mark);
      const notes = (res.notes || []).map((n) => `<span>${esc(n)}</span>`).join('');
      if (res.kind === 'message') return setVizHTML(messageHTML(res.text, res.sub));
      if (res.kind === 'html') return setVizHTML(res.html + (notes ? `<div class="viz-notes">${notes}</div>` : ''));
      let plot = $('.plot', el);
      if (!plot) { setVizHTML('<div class="plot-scroll"><div class="plot"></div></div><div class="viz-notes"></div>'); plot = $('.plot', el); }
      const h = res.minHeight ? res.minHeight + 'px' : '100%';
      // Plotly.react keeps the size it measured last time, so when the panel count changes the
      // container height, start a fresh plot or small multiples get squeezed into the old height.
      if (plot.style.height !== h) { Plotly.purge(plot); plot.style.height = h; }
      $('.viz-notes', el).innerHTML = notes;
      $('.viz-notes', el).hidden = !notes;
      Plotly.react(plot, res.data, res.layout, PLOT_CONFIG);
      bindPlotMarks(plot);
    } catch (err) {
      console.error(err);
      setVizHTML(messageHTML('Something went wrong', 'Something broke while drawing: ' + err.message));
    }
  }

  function splashHTML() {
    const bars = [34, 48, 41, 62, 70, 66, 84, 100].map((h, j) => `<span style="height:${h}%;animation-delay:${j * 60}ms"></span>`).join('');
    return `<div class="splash">
      <div class="splash-bars" aria-hidden="true">${bars}</div>
      <div class="splash-card">
        <div class="splash-tile" aria-hidden="true">${T.Brand.emblem}<span>VALOR<b>42</b></span></div>
        <div class="splash-text">
          <div class="splash-kicker">VALOR Defence Innovation Center · Business intelligence</div>
          <h1 class="logo">VALOR<span>42</span></h1>
          <div class="splash-sub">The answer to all known questions.</div>
          <p class="splash-lead">Drop a CSV, drag fields onto shelves, and turn applications, selection,
            TRL, funds raised and contracts into charts and pivot tables. Everything runs on this computer, Windows or Mac.</p>
          <div class="splash-actions">
            <button class="btn btn-primary btn-cta big" data-action="open-csv">Load CSV</button>
            <button class="btn big" data-action="demo">Try the VALOR programmes demo</button>
          </div>
          <div class="splash-hint">…or drop a .csv file anywhere on this screen</div>
          <div class="splash-note">Demo data is synthetic: real VALOR programme structure, invented startups and values, inflated volume.</div>
        </div>
      </div>
      <div class="splash-foot">Why 42? In Douglas Adams' <i>Hitchhiker's Guide to the Galaxy</i>, 42 is the answer to the ultimate question.
        VALOR42 answers yours, as long as you ask them of a CSV. © ${new Date().getFullYear()}</div>
    </div>`;
  }
  function readyHTML() {
    return `<div class="message ready">
      <div class="msg-title">Ready when you are</div>
      <div class="msg-sub">Drag fields from the left onto <b>Columns</b>, <b>Rows</b> and <b>Values</b></div>
      <div class="ready-arrow" aria-hidden="true">←</div>
      <div class="msg-sub small">Tip: double-click a field to add it · click a pill to change it</div>
    </div>`;
  }
  function messageHTML(title, sub) {
    return `<div class="message"><div class="msg-title">${esc(title)}</div><div class="msg-sub">${esc(sub || '')}</div></div>`;
  }

  /* Pivot column widths. A table starts in auto layout (each column as wide as its
     content). Once a column has been resized, the table switches to fixed layout:
     every column keeps its measured width, resized ones use the saved width, and
     text that no longer fits ends with an ellipsis. Widths live in sheet.colWidths. */
  const MIN_COL = 28;
  function pivotCols() {
    const table = $('#viz table.pivot');
    if (!table) return null;
    const cols = [...table.querySelectorAll('colgroup col')];
    const last = table.tHead && table.tHead.rows[table.tHead.rows.length - 1];
    if (!last || last.cells.length !== cols.length) return null;
    return { table, cols, cells: [...last.cells] };
  }
  function freezePivot(pc, widths) {
    const measured = pc.cells.map((c) => c.getBoundingClientRect().width);
    let total = 0;
    pc.cols.forEach((col, j) => {
      const w = Math.round(widths[col.dataset.cid] || measured[j]);
      col.style.width = w + 'px'; total += w;
    });
    pc.table.classList.add('fixed');
    pc.table.style.width = total + 'px';
  }
  function applyPivotWidths() {
    const w = sheet().colWidths || {};
    const pc = pivotCols();
    if (!pc || !pc.cols.some((c) => w[c.dataset.cid])) return;
    freezePivot(pc, w);
  }
  let justResized = false;
  function bindPivotResize(el) {
    el.addEventListener('pointerdown', (e) => {
      const grip = e.target.closest('.col-resizer');
      if (!grip || e.button !== 0) return;
      const pc = pivotCols();
      if (!pc) return;
      e.preventDefault(); e.stopPropagation();
      const sh = sheet();
      const cid = grip.dataset.cid;
      const j = pc.cols.findIndex((c) => c.dataset.cid === cid);
      if (j < 0) return;
      if (!pc.table.classList.contains('fixed')) freezePivot(pc, sh.colWidths || {});
      const col = pc.cols[j];
      const startX = e.clientX, startW = parseFloat(col.style.width), startT = parseFloat(pc.table.style.width);
      document.body.classList.add('col-resizing');
      grip.setPointerCapture(e.pointerId);
      let moved = false;
      const move = (ev) => {
        const w = Math.max(MIN_COL, Math.round(startW + ev.clientX - startX));
        moved = moved || Math.abs(ev.clientX - startX) > 2;
        col.style.width = w + 'px';
        pc.table.style.width = startT - startW + w + 'px';
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        document.body.classList.remove('col-resizing');
        justResized = true; setTimeout(() => (justResized = false), 0);
        if (!moved) return;
        sh.colWidths = Object.assign({}, sh.colWidths, { [cid]: parseFloat(col.style.width) });
        autosave();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    // Double-click a column edge: forget its width and fit it to its content again.
    el.addEventListener('dblclick', (e) => {
      const grip = e.target.closest('.col-resizer');
      if (!grip) return;
      e.preventDefault(); e.stopPropagation();
      const sh = sheet();
      if (!sh.colWidths) return;
      delete sh.colWidths[grip.dataset.cid];
      if (!Object.keys(sh.colWidths).length) delete sh.colWidths;
      invalidate('viz');
    });
  }

  function bindViz() {
    const el = $('#viz');
    bindPivotResize(el);
    // Marks: click selects, Ctrl/Cmd+click adds or removes, right-click opens Keep only / Filter out / Drill.
    el.addEventListener('click', (e) => {
      if (!S.ds || justResized || e.target.closest('.col-resizer') || e.target.closest('.plot')) return;
      const c = e.target.closest('[data-mk]');
      if (c && S.lastPivot) clickMark(S.lastPivot.marks[+c.dataset.mk], e.ctrlKey || e.metaKey);
      else if (!e.target.closest('th.sortable')) clearSel();
    });
    el.addEventListener('contextmenu', (e) => {
      if (!S.ds) return;
      const c = e.target.closest('[data-mk]');
      let conds = c && S.lastPivot ? S.lastPivot.marks[+c.dataset.mk] : null;
      if (!conds && e.target.closest('.plot')) conds = hoverSel || (Date.now() - lastHoverT < 300 ? lastHover : null);
      if (conds) { e.preventDefault(); return contextMark(conds, e); }
      if (selMarks.length || drillUpPlan()) { e.preventDefault(); markMenu({ x: e.clientX, y: e.clientY }); }
    });
    el.addEventListener('click', (e) => {
      if (justResized || e.target.closest('.col-resizer')) return;
      const th = e.target.closest('th.sortable');
      if (!th || !S.ds) return;
      const sh = sheet();
      const ps = sh.pivotSort;
      if (th.dataset.sortLabel !== undefined) {
        const level = +th.dataset.sortLabel;
        const same = ps && ps.by === 'label' && ps.level === level;
        sh.pivotSort = same && ps.dir === -1 ? null : { by: 'label', level, dir: same ? -1 : 1 };
      } else {
        const lf = S.lastPivot.leaves[+th.dataset.sortLeaf];
        const same = ps && ps.by === 'value' && ps.col === lf.ck && ps.m === lf.m;
        sh.pivotSort = same && ps.dir === 1 ? null : { by: 'value', col: lf.ck, m: lf.m, dir: same ? 1 : -1 };
      }
      SFX.play('click');
      invalidate('viz');
    });
    let rt = 0;
    new ResizeObserver(() => {
      clearTimeout(rt);
      rt = setTimeout(() => { const p = $('#viz .plot'); if (p && p.data) Plotly.Plots.resize(p); }, 80);
    }).observe(el);
  }

  /* ========================================================== drag & drop */

  const D = { s: null, justDragged: false };

  function payloadField(p) {
    if (p.kind === 'field') return S.ds.byName[p.field];
    const pill = sheet().shelves[p.shelf].find((x) => x.id === p.id);
    return pill && S.ds.byName[pill.field];
  }

  function canDrop(p, zone) {
    const f = payloadField(p);
    if (!f) return false;
    if (zone === 'trash') return p.kind === 'pill';
    if (isCalc(f)) return zone === 'values' || zone === 'color'; // a formula over aggregates: never a row filter or a dimension
    if (zone === 'filters') return f.type !== 'records';
    if (f.type === 'records') return zone === 'values';
    return true;
  }

  function onPointerDown(e) {
    if (e.button !== 0 || !S.ds) return;
    const src = e.target.closest('[data-drag]');
    if (!src || e.target.closest('[data-remove]')) return;
    const payload = src.dataset.drag === 'field'
      ? { kind: 'field', field: src.dataset.field }
      : { kind: 'pill', shelf: src.dataset.shelf, id: src.dataset.pill };
    D.s = { src, payload, x0: e.clientX, y0: e.clientY, started: false };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, { once: true });
    window.addEventListener('pointercancel', endDrag, { once: true });
  }

  function startDrag(d) {
    d.started = true;
    closeMenu();
    const f = payloadField(d.payload);
    const asMeasure = d.payload.kind === 'pill' ? d.src.classList.contains('mea') : isMeasureField(f);
    const ghost = document.createElement('div');
    ghost.className = 'pill drag-ghost ' + (asMeasure ? 'mea' : 'dim');
    ghost.innerHTML = `<span class="pill-text">${esc(d.payload.kind === 'pill' ? d.src.querySelector('.pill-text').textContent : f.name)}</span>`;
    document.body.appendChild(ghost);
    d.ghost = ghost;
    if (d.payload.kind === 'pill') d.src.classList.add('drag-src');
    document.body.classList.add('is-dragging');
    $$('[data-drop]').forEach((z) => z.classList.toggle('can-drop', canDrop(d.payload, z.dataset.drop)));
    SFX.play('pick');
  }

  function onPointerMove(e) {
    const d = D.s;
    if (!d) return;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
      startDrag(d);
    }
    e.preventDefault();
    d.ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    let tgt = under && under.closest('[data-drop]');
    if (tgt && !tgt.classList.contains('can-drop')) tgt = null;
    if (tgt !== d.target) {
      if (d.target) d.target.classList.remove('drop-hover');
      if (tgt) tgt.classList.add('drop-hover');
      d.target = tgt;
    }
    d.ghost.classList.toggle('will-remove', !tgt && d.payload.kind === 'pill');
    // insertion caret for shelves
    let caret = $('.drop-caret');
    if (tgt && tgt.classList.contains('shelf-drop') && SHELVES.includes(tgt.dataset.drop)) {
      const pills = $$(':scope > .pill:not(.drag-src)', tgt);
      let j = pills.length;
      for (let k = 0; k < pills.length; k++) {
        const r = pills[k].getBoundingClientRect();
        if (e.clientY < r.top || (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2)) { j = k; break; }
      }
      d.index = j;
      if (!caret) { caret = document.createElement('span'); caret.className = 'drop-caret'; }
      if (tgt.dataset.drop === 'color') caret.remove();
      else if (pills[j]) tgt.insertBefore(caret, pills[j]);
      else tgt.appendChild(caret);
    } else if (caret) caret.remove();
  }

  function onPointerUp(e) {
    const d = D.s;
    window.removeEventListener('pointermove', onPointerMove);
    if (!d || !d.started) { D.s = null; return; }
    D.justDragged = true;
    setTimeout(() => (D.justDragged = false), 0);
    try { performDrop(d, e); } finally { endDrag(); }
  }

  function endDrag() {
    const d = D.s;
    window.removeEventListener('pointermove', onPointerMove);
    if (d) {
      if (d.ghost) d.ghost.remove();
      if (d.src) d.src.classList.remove('drag-src');
    }
    const caret = $('.drop-caret');
    if (caret) caret.remove();
    $$('.can-drop, .drop-hover').forEach((z) => z.classList.remove('can-drop', 'drop-hover'));
    document.body.classList.remove('is-dragging');
    D.s = null;
  }

  function poof(x, y) {
    const p = document.createElement('div');
    p.className = 'poof';
    p.style.left = x + 'px'; p.style.top = y + 'px';
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 500);
  }

  function removePill(shelf, id) {
    const arr = sheet().shelves[shelf];
    const k = arr.findIndex((x) => x.id === id);
    if (k >= 0) arr.splice(k, 1);
  }

  function performDrop(d, e) {
    const p = d.payload, t = d.target, sh = sheet();
    if (!t || t.dataset.drop === 'trash') {
      if (p.kind === 'pill') { removePill(p.shelf, p.id); poof(e.clientX, e.clientY); SFX.play('remove'); invalidate('shelves', 'viz'); }
      return;
    }
    const zone = t.dataset.drop;
    if (zone === 'filters') { addFilter(payloadField(p).name); SFX.play('filter'); return; }
    let pill;
    if (p.kind === 'pill') {
      const arr = sh.shelves[p.shelf];
      const k = arr.findIndex((x) => x.id === p.id);
      pill = arr.splice(k, 1)[0];
      if (zone !== p.shelf) {
        const f = S.ds.byName[pill.field];
        if (zone === 'values' || p.shelf === 'values') pill.agg = aggFor(f, zone);
      }
    } else pill = newPill(p.field, zone);
    if (zone === 'color') sh.shelves.color = [pill];
    else sh.shelves[zone].splice(d.index == null ? sh.shelves[zone].length : d.index, 0, pill);
    justDropped = pill.id;
    SFX.play('drop');
    invalidate('shelves', 'viz');
  }

  /* ======================================================== quick actions */

  function quickAdd(fieldName, shelf) {
    const f = S.ds.byName[fieldName];
    const sh = sheet();
    if (!shelf) {
      if (isMeasureField(f)) shelf = 'values';
      else if (f.type === 'date') shelf = 'columns';
      else shelf = sh.shelves.rows.length && !sh.shelves.columns.length ? 'columns' : 'rows';
    }
    if (shelf === 'filters') { addFilter(fieldName); SFX.play('filter'); return; }
    const pill = newPill(fieldName, shelf);
    if (shelf === 'color') sh.shelves.color = [pill]; else sh.shelves[shelf].push(pill);
    justDropped = pill.id;
    SFX.play('drop');
    invalidate('shelves', 'viz');
  }

  function swapAxes() {
    const sh = sheet();
    [sh.shelves.rows, sh.shelves.columns] = [sh.shelves.columns, sh.shelves.rows];
    sh.pivotSort = null;
    SFX.play('drop');
    invalidate('shelves', 'viz');
  }

  /* ================================================================ menus */

  function showMenu(anchor, items) {
    const m = $('#menu');
    m.innerHTML = items.map((it, j) => it.sep ? '<div class="menu-sep"></div>'
      : it.head ? `<div class="menu-head">${esc(it.head)}</div>`
      : `<button class="menu-item${it.checked ? ' checked' : ''}" data-mi="${j}"${it.disabled ? ' disabled' : ''}>${it.checked ? '▶ ' : ''}${esc(it.label)}</button>`).join('');
    m.hidden = false;
    const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, top: anchor.y };
    const mw = m.offsetWidth, mh = m.offsetHeight;
    let x = Math.min(r.left, window.innerWidth - mw - 8), y = r.bottom + 4;
    if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 4);
    m.style.left = Math.max(8, x) + 'px'; m.style.top = y + 'px';
    m.onclick = (e) => {
      const b = e.target.closest('[data-mi]');
      if (!b) return;
      const it = items[+b.dataset.mi];
      closeMenu();
      SFX.play('click');
      it.action && it.action();
    };
    const first = m.querySelector('.menu-item:not([disabled])');
    if (first) first.focus({ preventScroll: true });
  }
  function closeMenu() { const m = $('#menu'); if (!m.hidden) { m.hidden = true; m.innerHTML = ''; } }

  function pillMenu(el) {
    const shelf = el.dataset.shelf, sh = sheet();
    const pill = sh.shelves[shelf].find((x) => x.id === el.dataset.pill);
    if (!pill) return;
    const f = S.ds.byName[pill.field];
    const items = [];
    const asMeasure = shelf === 'values' || (shelf === 'color' && isMeasureField(f));
    if (isCalc(f)) {
      items.push({ head: 'Calculation' });
      items.push({ label: 'Edit calculation…', action: () => openCalcEditor(f.name) });
      items.push({ head: 'Format' });
      T.Calc.FORMATS.forEach(([k, label]) => items.push({ label, checked: (f.calc.format || 'number') === k, action: () => updateCalc(f.name, { format: k }) }));
    } else if (asMeasure) {
      items.push({ head: 'Aggregation' });
      T.AGGS.filter(([k]) => T.allowedAggs(f).includes(k)).forEach(([k, label]) =>
        items.push({ label, checked: T.measureSpec(S.ds, pill).agg === k, action: () => { pill.agg = k; invalidate('shelves', 'viz'); } }));
    } else if (f.type === 'date') {
      items.push({ head: 'Date level' });
      T.GRAINS.forEach(([k, label]) => items.push({ label, checked: pill.grain === k, action: () => { pill.grain = k; invalidate('shelves', 'viz'); } }));
    }
    if (items.length) items.push({ sep: true });
    SHELVES.filter((s) => s !== shelf && canDrop({ kind: 'pill', shelf, id: pill.id }, s)).forEach((s) =>
      items.push({ label: 'Move to ' + s, action: () => { removePill(shelf, pill.id); if (s === 'values' || shelf === 'values') pill.agg = aggFor(f, s); if (s === 'color') sh.shelves.color = [pill]; else sh.shelves[s].push(pill); invalidate('shelves', 'viz'); } }));
    if (f.type !== 'records' && !isCalc(f)) items.push({ label: 'Filter on ' + f.name, action: () => addFilter(f.name) });
    items.push({ label: 'Remove', action: () => { removePill(shelf, pill.id); SFX.play('remove'); invalidate('shelves', 'viz'); } });
    showMenu(el, items);
  }

  function fieldMenu(el, at) {
    const f = S.ds.byName[el.dataset.field];
    const items = [{ head: f.name }];
    if (isCalc(f)) {
      ['values', 'color'].forEach((s) => items.push({ label: 'Add to ' + s, action: () => quickAdd(f.name, s) }));
      items.push({ sep: true });
      items.push({ label: 'Edit calculation…', action: () => openCalcEditor(f.name) });
      items.push({ label: 'Duplicate', action: () => openCalcEditor(null, { from: f.calc }) });
      items.push({ label: 'Delete', action: () => deleteCalc(f.name) });
      return showMenu(at || el, items);
    }
    if (isGroup(f)) {
      ['columns', 'rows', 'color'].forEach((s) => items.push({ label: 'Add to ' + s, action: () => quickAdd(f.name, s) }));
      items.push({ label: 'Add as filter', action: () => { addFilter(f.name); SFX.play('filter'); } });
      items.push({ sep: true });
      items.push({ label: 'Edit group…', action: () => openGroupEditor(f.name) });
      items.push({ label: 'Duplicate', action: () => openGroupEditor(null, { from: f.group }) });
      items.push({ label: 'Delete', action: () => deleteGroup(f.name) });
      return showMenu(at || el, items);
    }
    ['columns', 'rows', 'values', 'color'].forEach((s) => {
      if (canDrop({ kind: 'field', field: f.name }, s)) items.push({ label: 'Add to ' + s, action: () => quickAdd(f.name, s) });
    });
    if (f.type !== 'records') items.push({ label: 'Add as filter', action: () => { addFilter(f.name); SFX.play('filter'); } });
    if (f.type !== 'records') {
      items.push({ sep: true });
      items.push(isMeasureField(f)
        ? { label: 'Convert to dimension', action: () => { f.role = 'dimension'; invalidate(); } }
        : { label: 'Convert to measure', disabled: f.type !== 'number', action: () => { f.role = 'measure'; invalidate(); } });
    }
    if (canGroup(f)) items.push({ label: 'Group values…', action: () => openGroupEditor(null, { source: f.name }) });
    showMenu(at || el, items);
  }

  /* ======================================================== marks & drill */

  // A mark is a pivot header or cell, or a chart point, given as conditions { shelf, level, key }:
  // the pill at that position on the active sheet, and the key it shows there.
  let selMarks = []; // [{ id, conds }]
  let hoverSel = null, lastHover = null, lastHoverT = 0, lastToggle = { id: '', t: 0 };
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const FINER = { year: 'quarter', quarter: 'month', month: 'day', week: 'day' };
  const COARSER = { day: 'month', week: 'month', month: 'quarter', quarter: 'year' };
  const markId = (conds) => JSON.stringify(conds.map((c) => [c.shelf, c.level, c.key]));
  const pillGrain = (p) => (S.ds.byName[p.field].type === 'date' ? p.grain || 'month' : null);

  /** Conditions → [{ field, grain, key, shelf, level, pill }], skipping pills that moved away. */
  function resolveMark(conds) {
    const sh = sheet();
    return conds.map((c) => {
      const p = (sh.shelves[c.shelf] || [])[c.level];
      if (!p || !S.ds.byName[p.field]) return null;
      const grain = pillGrain(p);
      return { field: p.field, grain: grain === 'exact' ? null : grain, key: c.key, shelf: c.shelf, level: c.level, pill: p };
    }).filter(Boolean);
  }
  const keyLabel = (d, k) => T.dimSpec(S.ds, { field: d.field, grain: d.grain || 'exact' }).fmt(k);
  const dimLabel = (d) => (d.grain ? T.GRAIN_LABEL[d.grain] + '(' + d.field + ')' : d.field);
  const markLabel = (conds) => resolveMark(conds).map((d) => keyLabel(d, d.key)).join(' · ');

  function paintSel() {
    const ids = new Set(selMarks.map((m) => m.id));
    const el = $('#viz');
    if (S.lastPivot && $('.pivot', el)) {
      $$('[data-mk]', el).forEach((c) => c.classList.toggle('sel', ids.has(markId(S.lastPivot.marks[+c.dataset.mk]))));
      return;
    }
    const plot = $('.plot', el);
    if (!plot || !plot.data) return;
    plot.data.forEach((tr, ti) => {
      if (!Array.isArray(tr.dwaSel) || Array.isArray((tr.dwaSel[0] || [])[0])) return; // heatmap rows: no highlight
      const on = tr.dwaSel.map((c, j) => (c && ids.has(markId(c)) ? j : -1)).filter((j) => j >= 0);
      if (tr.type === 'pie') Plotly.restyle(plot, { pull: [tr.dwaSel.map((c, j) => (on.includes(j) ? 0.08 : 0))] }, [ti]);
      else Plotly.restyle(plot, { selectedpoints: [ids.size ? on : null] }, [ti]);
    });
  }
  function clearSel() { if (selMarks.length) { selMarks = []; paintSel(); } }
  /** Click on a mark: alone, it becomes the selection; with Ctrl/Cmd, it toggles in or out. */
  function clickMark(conds, multi) {
    const id = markId(conds), now = Date.now();
    if (lastToggle.id === id && now - lastToggle.t < 350) return; // one gesture can raise both click and contextmenu
    lastToggle = { id, t: now };
    const had = selMarks.some((m) => m.id === id);
    if (multi) selMarks = had ? selMarks.filter((m) => m.id !== id) : selMarks.concat([{ id, conds }]);
    else selMarks = had && selMarks.length === 1 ? [] : [{ id, conds }];
    SFX.play('click');
    paintSel();
  }
  /** Right-click on a mark. Ctrl/Cmd adds it to the selection first; plain right-click on an unselected mark selects it alone. */
  function contextMark(conds, e) {
    const id = markId(conds);
    if (e.ctrlKey || e.metaKey) {
      if (!(lastToggle.id === id && Date.now() - lastToggle.t < 350) && !selMarks.some((m) => m.id === id)) selMarks = selMarks.concat([{ id, conds }]);
      lastToggle = { id, t: Date.now() };
    } else if (!selMarks.some((m) => m.id === id)) selMarks = [{ id, conds }];
    paintSel();
    markMenu({ x: e.clientX, y: e.clientY });
  }

  /** The dimensions every selected mark shares, and one key tuple per mark. */
  function pickOf(marks) {
    const res = marks.map((m) => resolveMark(m.conds));
    if (!res.length || res.some((r) => !r.length)) return null;
    const sig = (d) => d.field + '|' + (d.grain || '');
    const dims = [];
    res[0].forEach((d) => { if (!dims.some((x) => sig(x) === sig(d)) && res.every((r) => r.some((x) => sig(x) === sig(d)))) dims.push({ field: d.field, grain: d.grain }); });
    if (!dims.length) return null;
    const seen = new Set(), tuples = [];
    res.forEach((r) => {
      const t = dims.map((d) => r.find((x) => sig(x) === sig(d)).key);
      const k = T.joinKeys(t);
      if (!seen.has(k)) { seen.add(k); tuples.push(t); }
    });
    return { dims, tuples };
  }

  /** Keep only, or filter out, the selected marks. Returns how to undo it ({ id, prev }), or null. */
  function applyPick(mode) {
    const pk = pickOf(selMarks);
    if (!pk) { toast('These marks share no dimension: pick marks along the same row or column', 'error'); SFX.play('error'); return null; }
    const { dims, tuples } = pk;
    const f = S.ds.byName[dims[0].field];
    if (dims.length === 1 && !dims[0].grain && T.filterKind(f) === 'set') {
      // One plain dimension: update its ordinary checkbox filter, so it stays easy to adjust.
      let flt = viewFilters().find((x) => x.field === f.name && x.kind === 'set');
      const prev = flt ? JSON.parse(JSON.stringify(flt)) : null;
      if (!flt) { flt = { id: uid('f'), sheet: sheet().id, field: f.name, kind: 'set', excluded: [], min: null, max: null, keepNull: true, search: '' }; S.filters.push(flt); }
      const picked = new Set(tuples.map((t) => t[0]));
      const ex = new Set(flt.excluded);
      if (mode === 'keep') T.domain(S.ds, f).forEach((d) => { if (!picked.has(d.value)) ex.add(d.value); });
      else picked.forEach((v) => ex.add(v));
      flt.excluded = Array.from(ex);
      return { id: flt.id, prev };
    }
    // Several dimensions, or a date level: an exact filter on the picked combinations.
    const flt = { id: uid('f'), sheet: sheet().id, field: dims[0].field, kind: 'pick', mode, dims, tuples, excluded: [], search: '' };
    S.filters.push(flt);
    return { id: flt.id, prev: null };
  }
  function undoPick(u) {
    const i = S.filters.findIndex((x) => x.id === u.id);
    if (u.prev) { if (i >= 0) S.filters[i] = u.prev; else S.filters.push(u.prev); } else if (i >= 0) S.filters.splice(i, 1);
  }
  function pickDone(text) {
    selMarks = [];
    refilter();
    SFX.play('filter');
    toast(text);
    invalidate();
  }
  function keepOrExclude(mode) {
    const n = selMarks.length, label = n === 1 ? markLabel(selMarks[0].conds) : n + ' marks';
    if (!applyPick(mode)) return;
    pickDone((mode === 'keep' ? 'Kept only ' : 'Filtered out ') + label + ' · see the Filters tab');
  }

  /** The shelf and level a drill works on: the deepest row (else column) pill the selection uses. */
  function drillAxis() {
    const all = selMarks.flatMap((m) => resolveMark(m.conds));
    const sh = sheet();
    const shelf = all.some((d) => d.shelf === 'rows') ? 'rows' : all.some((d) => d.shelf === 'columns') ? 'columns'
      : sh.shelves.rows.length ? 'rows' : 'columns';
    const levels = all.filter((d) => d.shelf === shelf).map((d) => d.level);
    return { shelf, level: levels.length ? Math.max(...levels) : sh.shelves[shelf].length - 1 };
  }
  function drillDownChoices() {
    const sh = sheet(), ax = drillAxis();
    const out = [];
    const p = sh.shelves[ax.shelf][ax.level];
    if (p && FINER[pillGrain(p)]) out.push({ label: T.GRAIN_LABEL[FINER[pillGrain(p)]] + '(' + p.field + ')', grain: FINER[pillGrain(p)], pill: p });
    const used = new Set(sh.shelves.rows.concat(sh.shelves.columns).map((x) => x.field));
    S.ds.fields.forEach((f) => { if (!isMeasureField(f) && !isCalc(f) && f.type !== 'records' && !used.has(f.name)) out.push({ label: f.name, field: f.name }); });
    return { ax, out };
  }
  function drillDown(choice, ax) {
    const sh = sheet();
    const before = sh.shelves[ax.shelf].map((p) => Object.assign({}, p));
    const n = selMarks.length, what = n === 1 ? markLabel(selMarks[0].conds) : n + ' marks';
    const u = applyPick('keep');
    if (!u) return;
    let added = null;
    if (choice.grain) choice.pill.grain = choice.grain;
    else { added = newPill(choice.field, ax.shelf); sh.shelves[ax.shelf].splice(ax.level + 1, 0, added); justDropped = added.id; }
    sh.drill = (sh.drill || []).concat([{ shelf: ax.shelf, before, filter: u, added: added && added.id, pill: choice.pill && choice.pill.id, grain: choice.grain || null }]).slice(-20);
    sh.pivotSort = null;
    pickDone('Drilled down to ' + choice.label + ' in ' + what);
  }
  /** Undo the last drill down if it is still in place; else remove the innermost dimension, or show a coarser date level. */
  function drillUpPlan() {
    const sh = sheet();
    const stack = sh.drill || [];
    while (stack.length) {
      const d = stack[stack.length - 1], pills = sh.shelves[d.shelf] || [];
      const live = d.added ? pills.some((p) => p.id === d.added) : pills.some((p) => p.id === d.pill && p.grain === d.grain);
      if (live) return { label: 'Drill up (undo the last drill down)', run: () => { stack.pop(); sh.shelves[d.shelf] = d.before; undoPick(d.filter); } };
      stack.pop();
    }
    const ax = drillAxis(), pills = sh.shelves[ax.shelf];
    const last = pills[pills.length - 1];
    if (!last) return null;
    const g = pillGrain(last);
    if (COARSER[g]) return { label: 'Drill up to ' + T.GRAIN_LABEL[COARSER[g]] + '(' + last.field + ')', run: () => { last.grain = COARSER[g]; } };
    if (pills.length > 1) return { label: 'Drill up: remove ' + last.field, run: () => { pills.pop(); } };
    return null;
  }
  function drillUp() {
    const plan = drillUpPlan();
    if (!plan) return;
    plan.run();
    sheet().pivotSort = null;
    pickDone('Drilled up');
  }

  function markMenu(at) {
    const n = selMarks.length;
    const items = [];
    if (n) {
      items.push({ head: n === 1 ? markLabel(selMarks[0].conds) || '1 mark' : n + ' marks selected' });
      items.push({ label: 'Keep only', action: () => keepOrExclude('keep') });
      items.push({ label: 'Filter out', action: () => keepOrExclude('exclude') });
      items.push({ sep: true });
      const { ax, out } = drillDownChoices();
      items.push({ label: 'Drill down to…', disabled: !out.length, action: () => setTimeout(() => showMenu(at, [{ head: 'Drill down to' }].concat(out.map((c) => ({ label: c.label, action: () => drillDown(c, ax) })))), 0) }); // after this click has bubbled, or it closes the submenu
    }
    const up = drillUpPlan();
    items.push({ label: up ? up.label : 'Drill up', disabled: !up, action: drillUp });
    if (n) items.push({ sep: true }, { label: 'Clear selection', action: clearSel });
    showMenu(at, items);
  }

  /** Wire a Plotly chart's points to the selection (called after each draw). */
  function bindPlotMarks(plot) {
    const selOf = (pt) => {
      const tr = plot.data[pt.curveNumber];
      if (!tr) return null;
      if (tr.dwaSelById) return tr.dwaSelById[pt.id] || null;
      if (!tr.dwaSel) return null;
      const n = pt.pointNumber;
      const c = Array.isArray(n) ? (tr.dwaSel[n[0]] || [])[n[1]] : tr.dwaSel[n];
      return c && c.length ? c : null;
    };
    ['plotly_hover', 'plotly_unhover', 'plotly_click', 'plotly_treemapclick'].forEach((ev) => plot.removeAllListeners && plot.removeAllListeners(ev));
    plot.on('plotly_hover', (d) => { hoverSel = selOf(d.points[0]); if (hoverSel) { lastHover = hoverSel; lastHoverT = Date.now(); } });
    plot.on('plotly_unhover', () => { if (hoverSel) lastHoverT = Date.now(); hoverSel = null; });
    plot.on('plotly_click', (d) => {
      const c = selOf(d.points[0]), e = d.event || {};
      // Plotly reports right-clicks (and Ctrl+click on a Mac) as clicks too, after the menu opened: leave those to contextmenu.
      if (e.button === 2 || (e.ctrlKey && IS_MAC)) return;
      if (c) clickMark(c, e.ctrlKey || e.metaKey);
    });
    plot.on('plotly_treemapclick', (d) => !((d.event || {}).ctrlKey || (d.event || {}).metaKey));
  }

  /* ================================================================ files */

  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    // Keep the data alive for a while: the Mac app reads it only after its Save dialog closes.
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const baseName = () => (S.ds ? S.ds.name.replace(/\.[^.]+$/, '') : 'valor42');

  function showLoading(text) {
    const o = $('#loading');
    $('.loading-text', o).textContent = text;
    o.hidden = false;
  }
  function hideLoading() { $('#loading').hidden = true; }
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));

  // A browser tab holds about 4 GB; a parsed CSV takes roughly ten times its size on disk
  // (2 million rows / 324 MB used 3.2 GB in Chrome). Text over ~512 MB cannot even be decoded.
  const MAX_CSV_MB = 400;
  const megabytes = (bytes) => (bytes / 1e6 >= 10 ? Math.round(bytes / 1e6).toLocaleString() : (bytes / 1e6).toFixed(1)) + ' MB';
  const tooBigMessage = (file) => `${file.name} is ${megabytes(file.size)}; VALOR42 handles up to about ${MAX_CSV_MB} MB (around 2 million rows). ` +
    'Filter or aggregate it first (one year, one region, or monthly totals), or split it into smaller files.';

  async function loadCSVFile(file) {
    if (file.size > MAX_CSV_MB * 1e6) { toast(tooBigMessage(file), 'error'); SFX.play('error'); return; }
    showLoading('Loading ' + file.name);
    await nextFrame();
    try {
      const buffer = await file.arrayBuffer();
      const text = T.decode(buffer);
      // Backstop: past the browser's string limit, decoding returns '' instead of failing.
      if (!text && buffer.byteLength > 1e6) throw new Error(tooBigMessage(file));
      await nextFrame();
      setDataset(T.fromCSV(text, file.name));
    } catch (e) {
      console.error(e);
      toast('Could not load: ' + e.message, 'error'); SFX.play('error');
    } finally { hideLoading(); }
  }

  const DEMO_NAME = 'valor-programmes.csv';
  async function loadDemo(preset, instant) {
    if (instant) return setDataset(T.fromCSV(window.VALOR42_DEMO_CSV, DEMO_NAME), preset); // deep link: no overlay
    showLoading('Loading the VALOR programmes demo');
    await nextFrame();
    try {
      setDataset(T.fromCSV(window.VALOR42_DEMO_CSV, DEMO_NAME), preset);
    } finally { hideLoading(); }
  }

  const signature = (ds) => ds.fields.filter((f) => !isDerived(f)).map((f) => f.name + ':' + f.type).join('|');

  function sanitizeSheets(sheets) {
    const ok = (p) => p && S.ds.byName[p.field];
    return (sheets || []).map((s) => {
      const sh = Object.assign(newSheet(s.name || 'Sheet'), s);
      sh.opts = Object.assign(newSheet('').opts, s.opts || {});
      sh.shelves = {};
      SHELVES.forEach((k) => (sh.shelves[k] = ((s.shelves || {})[k] || []).filter(ok).map((p) => Object.assign({}, p, { id: uid('p') }))));
      if (!T.Charts.MARKS.some((m) => m.id === sh.mark)) sh.mark = 'auto';
      return sh;
    });
  }
  function sanitizeFilters(filters) {
    const sheetIds = new Set(S.sheets.map((sh) => sh.id));
    return (filters || []).filter((f) => f && (!f.sheet || sheetIds.has(f.sheet)) && S.ds.byName[f.field] && S.ds.byName[f.field].values
      && (f.kind !== 'pick' || (Array.isArray(f.dims) && Array.isArray(f.tuples) && f.dims.every((d) => S.ds.byName[d.field])))).map((f) => Object.assign({ excluded: [], search: '' }, f));
  }
  function applyRoles(roles) {
    if (!roles) return;
    Object.entries(roles).forEach(([name, role]) => { const f = S.ds.byName[name]; if (f && f.type !== 'records' && !isDerived(f)) f.role = role; });
  }

  function setDataset(ds, preset) {
    S.ds = ds;
    S.filters = [];
    S.sheets = [newSheet('Sheet 1')];
    S.active = 0;
    const saved = store.get('session.' + signature(ds), null);
    setGroups(saved && saved.groups ? saved.groups : []);
    setCalcs(saved && saved.calcs ? saved.calcs : ds.name === DEMO_NAME ? DEMO_CALCS : []);
    if (preset) applyPreset(preset);
    else if (S.pendingGame) { applyGame(S.pendingGame); S.pendingGame = null; toast('Saved workbook resumed'); }
    else if (saved && saved.sheets) {
      applyRoles(saved.roles);
      const sheets = sanitizeSheets(saved.sheets);
      if (sheets.length) { S.sheets = sheets; S.active = Math.min(saved.active || 0, sheets.length - 1); }
      S.filters = sanitizeFilters(saved.filters);
      toast('Welcome back! Last layout for this file restored');
    } else toast(ds.n.toLocaleString() + ' rows loaded · ' + dataFieldCount(ds) + ' fields');
    refilter();
    S.leftTab = 'fields';
    SFX.play('start');
    invalidate();
  }

  let saveTimer = 0;
  function autosave() {
    if (!S.ds) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.set('session.' + signature(S.ds), gameState()), 400);
  }

  function gameState() {
    const roles = {};
    S.ds.fields.forEach((f) => { if (f.type !== 'records' && !isDerived(f)) roles[f.name] = f.role; });
    return { sheets: S.sheets, active: S.active, filters: S.filters, roles, calcs: S.calcs, groups: S.groups };
  }

  function saveGame() {
    if (!S.ds) { toast('Load a CSV first', 'error'); SFX.play('error'); return; }
    const game = Object.assign({ valor42: VERSION, savedAt: new Date().toISOString(), dataset: { name: S.ds.name, fields: S.ds.fields.filter((f) => f.type !== 'records' && !isDerived(f)).map((f) => ({ name: f.name, type: f.type })) }, themeCss: S.themeCss }, gameState());
    download(baseName() + '.valor42.json', JSON.stringify(game, null, 2), 'application/json');
    toast('Workbook saved (layout, filters & theme - not the data)');
    SFX.play('drop');
  }

  function applyGame(game) {
    if (game.themeCss) setTheme(game.themeCss, { silent: true });
    if (!S.ds) return;
    applyRoles(game.roles);
    if (game.groups) setGroups(game.groups);
    if (game.calcs) setCalcs(game.calcs);
    const sheets = sanitizeSheets(game.sheets);
    S.sheets = sheets.length ? sheets : [newSheet('Sheet 1')];
    S.active = Math.min(game.active || 0, S.sheets.length - 1);
    S.filters = sanitizeFilters(game.filters);
  }

  async function loadGameFile(file) {
    try {
      const game = JSON.parse(await file.text());
      if (!game || !game.sheets) throw new Error('Not a VALOR42 save file');
      if (!S.ds) {
        S.pendingGame = game;
        if (game.themeCss) setTheme(game.themeCss, { silent: true });
        toast('Workbook loaded · Now load ' + ((game.dataset && game.dataset.name) || 'the matching CSV'));
        SFX.play('drop');
        return;
      }
      const before = JSON.stringify(game.sheets).length;
      applyGame(game);
      refilter();
      toast(JSON.stringify(S.sheets).length < before * 0.7 ? 'Workbook loaded · Some fields were missing from this CSV' : 'Workbook loaded');
      SFX.play('start');
      invalidate();
    } catch (e) { toast('Could not load: ' + e.message, 'error'); SFX.play('error'); }
  }

  async function loadThemeFile(file) { setTheme(await file.text()); }

  function exportMenu(anchor) {
    if (!S.ds) { toast('Load a CSV first', 'error'); SFX.play('error'); return; }
    const plot = $('#viz .plot');
    const view = S.lastView;
    const isPlot = !!(plot && plot.data);
    const pngLabel = isPlot ? 'Chart as PNG' : view === 'table' ? 'Table as PNG' : view === 'kpi' ? 'Tiles as PNG' : 'Image as PNG';
    showMenu(anchor, [
      { head: 'Export' },
      { label: pngLabel, disabled: !isPlot && !imageSource(), action: () => runExport('png') },
      { label: 'Chart as SVG', disabled: !isPlot, action: () => runExport('svg') },
      { label: view === 'table' ? 'Pivot table as CSV' : 'View data as CSV', disabled: view === 'empty', action: () => {
        const csv = view === 'table' && S.lastPivot ? S.lastPivot.csv() : T.toCSV(T.Charts.exportRows(S.ds, S.idx, sheet()));
        download(baseName() + '-view.csv', csv, 'text/csv');
      } },
      { label: 'Filtered rows as CSV', action: () => {
        const fs = S.ds.fields.filter((f) => f.values);
        const rows = [fs.map((f) => f.name)];
        for (const i of S.idx) rows.push(fs.map((f) => { const v = f.values[i]; return v === null ? '' : f.type === 'date' ? T.fmtExact(v) : v; }));
        download(baseName() + '-filtered.csv', T.toCSV(rows), 'text/csv');
      } },
    ]);
  }

  /** Element whose full content is painted for table / score exports. */
  function imageSource() { return $('#viz .pivot-wrap') || $('#viz .kpi-grid'); }

  /** Build the current view as an image, in the theme's fonts and colours. */
  async function viewImage(kind) {
    const plot = $('#viz .plot');
    if (plot && plot.data) {
      if (kind === 'svg') return { blob: new Blob([(await T.Export.chartSVG(plot, S.theme)).svg], { type: 'image/svg+xml' }) };
      return { blob: await T.Export.chartPNG(plot, S.theme) };
    }
    const src = imageSource();
    if (!src) throw new Error('Nothing to export in this view');
    return T.Export.domPNG(src, S.theme);
  }

  async function runExport(kind) {
    toast('Rendering ' + kind.toUpperCase() + '…');
    try {
      const { blob, truncated } = await viewImage(kind);
      download(baseName() + '-' + sheet().name.toLowerCase().replace(/\s+/g, '-') + '-' + S.lastView + '.' + kind, blob);
      toast(truncated ? 'Table too tall for one image: exported the top part' : kind.toUpperCase() + ' exported');
      SFX.play('drop');
    } catch (e) {
      console.error(e);
      toast('Export failed: ' + e.message, 'error'); SFX.play('error');
    }
  }

  /* ================================================================ toast */

  let toastTimer = 0;
  function toast(msg, kind) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (kind === 'error' ? ' error' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    // Long enough to read: about 60 ms per character, at least 2.8 s (5 s for errors), at most 14 s. A click closes it.
    toastTimer = setTimeout(() => (t.hidden = true), Math.min(14000, Math.max(kind === 'error' ? 5000 : 2800, msg.length * 60)));
  }

  /* ========================================================= calculations */

  // Examples that ship with the demo data (any CSV starts with none).
  const DEMO_CALCS = [
    { name: 'Selection Rate %', formula: 'SUM([Participants]) / COUNT(*)', format: 'percent', decimals: 1 },
    { name: 'Funds Raised per Participant', formula: 'SUM([Funds Raised ($)]) / SUM([Participants])', format: 'usd', decimals: 0 },
    { name: 'Contract Value per Participant', formula: 'SUM([Contract Value ($)]) / SUM([Participants])', format: 'usd', decimals: 0 },
    { name: 'Share of Contract Value', formula: 'SUM([Contract Value ($)]) / TOTAL(SUM([Contract Value ($)]))', format: 'percent', decimals: 1 },
  ];

  function cleanCalc(c) {
    return { id: c.id || uid('c'), name: String(c.name || '').trim(), formula: String(c.formula || ''), format: c.format || 'number', decimals: c.decimals === undefined || c.decimals === '' ? null : c.decimals };
  }
  /** Register S.calcs as fields of type 'calc' (rebuilt each time, so compiled formulas never go stale). */
  function syncCalcs() {
    const ds = S.ds;
    if (!ds) return;
    ds.fields = ds.fields.filter((f) => f.type !== 'calc');
    Object.keys(ds.byName).forEach((k) => { if (ds.byName[k].type === 'calc') delete ds.byName[k]; });
    S.calcs.forEach((def) => {
      if (!def.name || ds.byName[def.name]) return; // a real column wins over a clashing calculation name
      const f = T.Calc.field(def);
      ds.fields.push(f); ds.byName[def.name] = f;
    });
  }
  function setCalcs(list) { S.calcs = (list || []).filter((c) => c && c.name).map(cleanCalc); syncCalcs(); }

  const forEachPill = (fn) => S.sheets.forEach((sh) => SHELVES.forEach((k) => sh.shelves[k].forEach((p) => fn(p, sh, k))));

  function updateCalc(name, patch) {
    const def = S.calcs.find((c) => c.name === name);
    if (!def) return;
    Object.assign(def, patch);
    syncCalcs();
    invalidate();
  }
  function deleteCalc(name) {
    S.calcs = S.calcs.filter((c) => c.name !== name);
    S.sheets.forEach((sh) => SHELVES.forEach((k) => (sh.shelves[k] = sh.shelves[k].filter((p) => p.field !== name))));
    syncCalcs();
    SFX.play('remove');
    toast('Calculation deleted · ' + name);
    invalidate();
  }

  const FIELD_PICK = () => S.ds.fields.filter((f) => f.type !== 'calc');
  const uniqueCalcName = (base, self) => {
    let name = base, n = 2;
    const taken = (x) => (S.ds.byName[x] && x !== self);
    while (taken(name)) name = base + ' ' + n++;
    return name;
  };
  const shortName = (f) => f.replace(/\s*\((\$|€|%|k\s*\w+)\)\s*$/i, '');

  // Guided operators: the symbol on the disc, the formula operator, the sentence verb.
  const OPS = [
    { k: '/', sym: '÷', word: 'divided by' },
    { k: '*', sym: '×', word: 'multiplied by' },
    { k: '+', sym: '+', word: 'plus' },
    { k: '-', sym: '−', word: 'minus' },
    { k: 'share', sym: '%', word: 'as a share of its total' },
  ];
  const TEMPLATES = [
    { id: 'ratio', label: 'Ratio', sym: 'A ÷ B', op: '/', format: 'number', tip: 'One measure per unit of another: funds raised per participant, contract value per pilot' },
    { id: 'rate', label: 'Rate %', sym: 'A ÷ B %', op: '/', format: 'percent', tip: 'A percentage of another measure: selection rate, completion rate, win rate' },
    { id: 'diff', label: 'Difference', sym: 'A − B', op: '-', format: 'number', tip: 'A gap between two measures: revenue minus incentives' },
    { id: 'product', label: 'Product', sym: 'A × B', op: '*', format: 'number', tip: 'Two measures multiplied' },
    { id: 'share', label: 'Share of total', sym: 'A ÷ Σ', op: 'share', format: 'percent', tip: 'Each bar or cell as a % of the grand total in view' },
    { id: 'per-row', label: 'Per record', sym: 'A ÷ rows', op: '/', format: 'number', b: { agg: 'count', field: T.RECORDS }, tip: 'A measure divided by the number of rows' },
  ];

  /** The calculation editor. name: edit that calculation; opts.from: duplicate a definition. */
  function openCalcEditor(name, opts = {}) {
    if (!S.ds) return;
    closeMenu();
    const editing = name ? S.calcs.find((c) => c.name === name) : null;
    const base = editing || opts.from || null;
    const nums = FIELD_PICK().filter((f) => f.type === 'number' && f.role === 'measure');
    const pickDefault = (j) => (nums[j] || nums[0] || S.ds.byName[T.RECORDS]).name;
    const operand = (field, agg) => { const f = S.ds.byName[field]; return { field, agg: agg && T.allowedAggs(f).includes(agg) ? agg : T.defaultAgg(f) === 'avg' ? 'sum' : T.defaultAgg(f) }; };
    const st = {
      name: base ? (editing ? base.name : uniqueCalcName(base.name + ' copy')) : '',
      nameTouched: !!base,
      mode: 'guided',
      a: operand(pickDefault(0)), op: '/', b: operand(pickDefault(1)),
      formula: base ? base.formula : '',
      format: base ? base.format || 'number' : 'number',
      decimals: base ? base.decimals : null,
      by: null,
    };
    if (base) {
      const g = T.Calc.guided(base.formula);
      if (g && S.ds.byName[g.a.field] && (!g.b || S.ds.byName[g.b.field])) {
        st.a = operand(g.a.field, g.a.agg); st.op = g.op;
        if (g.b) st.b = operand(g.b.field, g.b.agg);
      } else st.mode = 'formula';
    }
    // Break the preview down by the sheet's first dimension, else a small text field.
    const sh = sheet();
    const sheetDim = sh.shelves.rows.concat(sh.shelves.columns).find((p) => !isMeasureField(S.ds.byName[p.field]));
    const smallDim = FIELD_PICK().find((f) => f.type === 'string' && !isMeasureField(f) && T.domain(S.ds, f).length <= 30);
    st.by = sheetDim ? sheetDim.field : smallDim ? smallDim.name : '';

    const guidedFormula = () => (st.op === 'share'
      ? T.Calc.aggText(st.a.agg, st.a.field) + ' / TOTAL(' + T.Calc.aggText(st.a.agg, st.a.field) + ')'
      : T.Calc.aggText(st.a.agg, st.a.field) + ' ' + st.op + ' ' + T.Calc.aggText(st.b.agg, st.b.field));
    const currentFormula = () => (st.mode === 'guided' ? guidedFormula() : st.formula);
    const suggestName = () => {
      const A = shortName(st.a.field), B = st.b.field === T.RECORDS ? 'Record' : shortName(st.b.field);
      if (st.op === 'share') return A + ' Share of Total';
      if (st.op === '/') return st.format === 'percent' ? A + ' / ' + B + ' %' : A + ' per ' + B;
      return A + ' ' + OPS.find((o) => o.k === st.op).sym + ' ' + B;
    };

    const fieldOptions = (sel) => {
      const group = (label, list) => list.length ? `<optgroup label="${label}">${list.map((f) => `<option value="${esc(f.name)}"${f.name === sel ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</optgroup>` : '';
      const all = FIELD_PICK();
      return group('Measures', all.filter(isMeasureField)) + group('Dimensions (counted)', all.filter((f) => !isMeasureField(f)));
    };
    const aggOptions = (o) => T.AGGS.filter(([k]) => T.allowedAggs(S.ds.byName[o.field]).includes(k))
      .map(([k, label]) => `<option value="${k}"${k === o.agg ? ' selected' : ''}>${label}</option>`).join('');
    const operandHTML = (key, o) => `<div class="operand" data-operand="${key}">
        <span class="operand-tag">${key.toUpperCase()}</span>
        <label><span>Aggregate</span><select data-calc-agg="${key}">${aggOptions(o)}</select></label>
        <label><span>of</span><select data-calc-field="${key}">${fieldOptions(o.field)}</select></label>
      </div>`;
    const chips = FIELD_PICK().map((f) => {
      const agg = isMeasureField(f) ? (T.defaultAgg(f) === 'avg' ? 'sum' : T.defaultAgg(f)) : 'countd';
      return `<button type="button" class="calc-chip ${isMeasureField(f) ? 'mea' : 'dim'}" data-calc-insert="${esc(T.Calc.aggText(agg, f.name))}" data-name="${esc(f.name.toLowerCase())}" title="Insert ${esc(T.Calc.aggText(agg, f.name))}">${esc(f.name)}</button>`;
    }).join('') + S.calcs.filter((c) => !editing || c.name !== editing.name).map((c) =>
      `<button type="button" class="calc-chip calc" data-calc-insert="${esc(T.Calc.quote(c.name))}" data-name="${esc(c.name.toLowerCase())}" title="Insert the calculation ${esc(c.name)}">f(x) ${esc(c.name)}</button>`).join('');
    const KEYS = [['+', ' + '], ['−', ' - '], ['×', ' * '], ['÷', ' / '], ['(', '('], [')', ')'], ['^', '^']];
    const FNS = [['TOTAL( )', 'TOTAL()', 'The same expression over every row in view: use it for % of total'], ['ROUND( , 1)', 'ROUND(, 1)', 'Round to n decimals'], ['ABS( )', 'ABS()', 'Absolute value'], ['SQRT( )', 'SQRT()', 'Square root']];
    const AGGF = ['SUM', 'AVG', 'MEDIAN', 'MIN', 'MAX', 'COUNT', 'COUNTD'];
    const byOptions = '<option value="">Total only</option>' + FIELD_PICK().filter((f) => !isMeasureField(f) && f.type !== 'date')
      .map((f) => `<option value="${esc(f.name)}"${f.name === st.by ? ' selected' : ''}>${esc(f.name)}</option>`).join('');

    const m = $('#modal');
    m.innerHTML = `<div class="modal-box calc-box" role="dialog" aria-modal="true" aria-labelledby="calcTitle">
      <div class="calc-head">
        <div><div class="calc-kicker">OLAP formula · computed for every cell, bar and total</div>
        <h2 id="calcTitle">${editing ? 'Edit calculation' : 'New calculation'}</h2></div>
        <button class="calc-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="calc-grid">
        <div class="calc-main">
          <label class="calc-name"><span>Name</span><input id="calcName" autocomplete="off" spellcheck="false" placeholder="e.g. Selection Rate %" value="${esc(st.name)}"></label>
          <div class="calc-modes" role="tablist" aria-label="Editor">
            <button type="button" role="tab" data-calc-mode="guided">Guided</button>
            <button type="button" role="tab" data-calc-mode="formula">Formula</button>
          </div>
          <section class="calc-pane" data-pane="guided">
            <div class="calc-templates" aria-label="Start from">${TEMPLATES.map((t) => `<button type="button" class="calc-tpl" data-calc-tpl="${t.id}" title="${esc(t.tip)}"><b>${esc(t.sym)}</b>${esc(t.label)}</button>`).join('')}</div>
            <div class="calc-eq">
              ${operandHTML('a', st.a)}
              <div class="calc-ops" role="radiogroup" aria-label="Operator">${OPS.map((o) => `<button type="button" role="radio" class="calc-op" data-calc-op="${o.k}" title="${esc(o.word)}">${o.sym}</button>`).join('')}</div>
              <div class="operand-b">${operandHTML('b', st.b)}<div class="operand total-card"><span class="operand-tag">Σ</span><b>TOTAL of A</b><span>over every row in view, after filters</span></div></div>
            </div>
            <p class="calc-sentence" id="calcSentence"></p>
          </section>
          <section class="calc-pane" data-pane="formula">
            <textarea id="calcFormula" class="calc-formula" spellcheck="false" autocomplete="off" rows="3" placeholder="SUM([Funds Raised ($)]) / SUM([Participants])"></textarea>
            <div class="calc-status" id="calcStatus" role="status" aria-live="polite"></div>
            <div class="calc-keys">
              ${KEYS.map(([l, ins]) => `<button type="button" class="calc-key" data-calc-insert="${esc(ins)}">${esc(l)}</button>`).join('')}
              <span class="calc-keys-sep"></span>
              ${AGGF.map((f) => `<button type="button" class="calc-key fn" data-calc-wrap="${f}" title="${f}( ) around the selection, or insert ${f}([ ])">${f}</button>`).join('')}
              ${FNS.map(([l, ins, tip]) => `<button type="button" class="calc-key fn" data-calc-insert="${esc(ins)}" data-calc-back="${ins.endsWith(', 1)') ? 4 : 1}" title="${esc(tip)}">${esc(l)}</button>`).join('')}
            </div>
            <div class="calc-fieldbox">
              <input class="search small" id="calcFieldSearch" placeholder="Fields: click to insert" autocomplete="off" spellcheck="false">
              <div class="calc-chips" id="calcChips">${chips}</div>
            </div>
          </section>
          <div class="calc-format">
            <div><span class="calc-label">Format</span><div class="seg" id="calcFormats">${T.Calc.FORMATS.map(([k, l]) => `<button type="button" data-calc-format="${k}">${esc(l)}</button>`).join('')}</div></div>
            <div><span class="calc-label">Decimals</span><div class="seg" id="calcDecimals">${[['', 'Auto'], ['0', '0'], ['1', '1'], ['2', '2']].map(([k, l]) => `<button type="button" data-calc-dec="${k}">${l}</button>`).join('')}</div></div>
          </div>
        </div>
        <aside class="calc-preview" aria-label="Preview">
          <div class="pv-head"><span>Preview</span><label>by <select id="calcBy">${byOptions}</select></label></div>
          <div class="pv-body" id="calcPreview"></div>
          <p class="pv-note">${S.idx.length.toLocaleString()} rows in view, after filters. Each line is computed from its own aggregates, like a cell of the pivot.</p>
        </aside>
      </div>
      <div class="calc-foot">
        ${editing ? '<button type="button" class="btn ghost danger" data-calc-delete>Delete</button>' : ''}
        <span class="calc-foot-gap"></span>
        <button type="button" class="btn" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-primary" data-calc-save>${editing ? 'Save changes' : 'Create and add to Values'}</button>
      </div>
    </div>`;
    m.hidden = false;
    const box = $('.calc-box', m);
    const ta = $('#calcFormula', m), nameIn = $('#calcName', m);
    ta.value = st.formula || guidedFormula();
    let draft = null; // { def, spec, ok }

    function validateName() {
      const n = nameIn.value.trim();
      if (!n) return 'Give the calculation a name';
      if (/[[\]]/.test(n)) return 'Names cannot contain [ or ]';
      const clash = S.ds.byName[n];
      if (clash && !(editing && n === editing.name)) return clash.type === 'calc' ? 'Another calculation already has this name' : 'A column of the CSV already has this name';
      return null;
    }

    function refresh() {
      // Modes
      $$('[data-calc-mode]', box).forEach((b) => { const on = b.dataset.calcMode === st.mode; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on); });
      $$('[data-pane]', box).forEach((p) => (p.hidden = p.dataset.pane !== st.mode));
      // Guided controls
      $$('[data-calc-op]', box).forEach((b) => { const on = b.dataset.calcOp === st.op; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });
      box.querySelector('.operand-b').classList.toggle('is-share', st.op === 'share');
      const opw = OPS.find((o) => o.k === st.op);
      const aggW = (o) => (T.AGGS.find(([k]) => k === o.agg) || [, o.agg])[1].toLowerCase();
      const nm = nameIn.value.trim() || 'The result';
      $('#calcSentence', box).innerHTML = st.op === 'share'
        ? `<b>${esc(nm)}</b> = ${esc(aggW(st.a))} of <b>${esc(st.a.field)}</b> in each group, divided by the same ${esc(aggW(st.a))} over all rows in view.`
        : `<b>${esc(nm)}</b> = ${esc(aggW(st.a))} of <b>${esc(st.a.field)}</b> ${opw.word} ${esc(aggW(st.b))} of <b>${esc(st.b.field)}</b>, for each group.`;
      // Format
      $$('[data-calc-format]', box).forEach((b) => b.classList.toggle('is-on', b.dataset.calcFormat === st.format));
      $$('[data-calc-dec]', box).forEach((b) => b.classList.toggle('is-on', String(st.decimals == null ? '' : st.decimals) === b.dataset.calcDec));
      // Compile and preview
      const def = { name: nameIn.value.trim() || 'Untitled', formula: currentFormula(), format: st.format, decimals: st.decimals };
      const spec = T.Calc.spec(S.ds, T.Calc.field(def));
      draft = { def, spec, ok: !spec.error };
      const status = $('#calcStatus', box);
      const nameErr = validateName();
      if (spec.error) {
        const c = T.Calc.compile(S.ds, def);
        const f = def.formula, p = Math.min(c.pos, f.length);
        status.className = 'calc-status err';
        status.innerHTML = `<span class="st-icon" aria-hidden="true">!</span><div><b>${esc(spec.error)}</b>` +
          (st.mode === 'formula' ? `<code class="st-echo">${esc(f.slice(0, p))}<mark>${esc(f.slice(p, p + 1) || ' ')}</mark>${esc(f.slice(p + 1))}</code>` : '') + '</div>';
      } else {
        status.className = 'calc-status ok';
        status.innerHTML = `<span class="st-icon" aria-hidden="true">✓</span><div><b>Valid formula</b><code class="st-echo">${esc(def.formula)}</code></div>`;
      }
      $('[data-calc-save]', box).disabled = !!spec.error || !!nameErr;
      $('[data-calc-save]', box).title = spec.error ? 'Fix the formula first' : nameErr || '';
      nameIn.classList.toggle('invalid', !!nameErr && nameIn.value.trim() !== '');
      nameIn.title = nameErr || '';
      // Preview: total plus one line per member of the "by" dimension.
      const pv = $('#calcPreview', box);
      if (spec.error) { pv.innerHTML = '<div class="pv-empty">The preview appears when the formula is valid.</div>'; return; }
      const total = T.groupBy(S.idx, [], [spec])[0];
      let rows = '';
      if (st.by && S.ds.byName[st.by]) {
        const dim = T.dimSpec(S.ds, { field: st.by, grain: null });
        const groups = T.groupBy(S.idx, [dim], [spec]).sort((x, y) => T.cmpKeys(x.keys, y.keys));
        const vals = groups.map((g) => g.vals[0]).filter((v) => v !== null);
        const mx = Math.max(...vals.map(Math.abs), 0) || 1;
        rows = groups.slice(0, 12).map((g) => {
          const v = g.vals[0], w = v === null ? 0 : Math.abs(v) / mx * 100;
          return `<tr><th title="${esc(dim.fmt(g.keys[0]))}">${esc(dim.fmt(g.keys[0]))}</th><td class="pv-bar"><span style="width:${w.toFixed(1)}%"${v < 0 ? ' class="neg"' : ''}></span></td><td>${esc(v === null ? '–' : spec.fmt(v))}</td></tr>`;
        }).join('') + (groups.length > 12 ? `<tr class="more"><th colspan="3">+ ${groups.length - 12} more</th></tr>` : '');
      }
      const tv = total ? total.vals[0] : null;
      pv.innerHTML = `<div class="pv-total"><span>Total</span><b>${esc(tv === null ? '–' : spec.fmt(tv))}</b></div>` + (rows ? `<table class="pv-table">${rows}</table>` : '');
    }

    function setGuided(patch) {
      Object.assign(st, patch);
      ['a', 'b'].forEach((k) => {
        const sel = $(`[data-calc-agg="${k}"]`, box);
        sel.innerHTML = aggOptions(st[k]);
        $(`[data-calc-field="${k}"]`, box).value = st[k].field;
      });
      if (!st.nameTouched) nameIn.value = uniqueCalcName(suggestName(), editing && editing.name);
      ta.value = guidedFormula();
      refresh();
    }
    function insertAtCursor(text, back) {
      const s0 = ta.selectionStart, s1 = ta.selectionEnd;
      ta.setRangeText(text, s0, s1, 'end');
      if (back) ta.selectionStart = ta.selectionEnd = ta.selectionEnd - back;
      ta.focus();
      st.formula = ta.value; refresh();
    }

    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !box.contains(b)) return;
      if (b.dataset.calcMode) {
        if (b.dataset.calcMode === st.mode) return;
        if (b.dataset.calcMode === 'formula') { st.formula = guidedFormula(); ta.value = st.formula; st.mode = 'formula'; refresh(); ta.focus(); return; }
        const g = T.Calc.guided(ta.value);
        if (!g || !S.ds.byName[g.a.field] || (g.b && !S.ds.byName[g.b.field])) { toast('This formula is too custom for the guided view: keep editing it as a formula', 'error'); return; }
        st.mode = 'guided';
        return setGuided({ a: operand(g.a.field, g.a.agg), op: g.op, b: g.b ? operand(g.b.field, g.b.agg) : st.b });
      }
      if (b.dataset.calcOp) return setGuided({ op: b.dataset.calcOp });
      if (b.dataset.calcTpl) {
        const t = TEMPLATES.find((x) => x.id === b.dataset.calcTpl);
        st.format = t.format; st.decimals = t.format === 'percent' ? 1 : null;
        st.mode = 'guided';
        return setGuided({ op: t.op, b: t.b ? Object.assign({}, t.b) : st.b.field === T.RECORDS ? operand(pickDefault(1)) : st.b });
      }
      if (b.dataset.calcFormat) { st.format = b.dataset.calcFormat; if (!st.nameTouched) nameIn.value = uniqueCalcName(suggestName(), editing && editing.name); return refresh(); }
      if (b.dataset.calcDec !== undefined) { st.decimals = b.dataset.calcDec === '' ? null : +b.dataset.calcDec; return refresh(); }
      if (b.dataset.calcInsert !== undefined) return insertAtCursor(b.dataset.calcInsert, +(b.dataset.calcBack || 0));
      if (b.dataset.calcWrap) {
        const fn = b.dataset.calcWrap, s0 = ta.selectionStart, s1 = ta.selectionEnd, sel = ta.value.slice(s0, s1);
        return sel ? insertAtCursor(fn + '(' + (sel.trim().startsWith('[') ? sel : '[' + sel + ']') + ')') : insertAtCursor(fn + '([])', 2);
      }
      if ('calcDelete' in b.dataset) { closeModal(); return deleteCalc(editing.name); }
      if ('calcSave' in b.dataset) return save();
    });
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.calcAgg) { st[t.dataset.calcAgg].agg = t.value; return setGuided({}); }
      if (t.dataset.calcField) { const k = t.dataset.calcField; st[k] = operand(t.value, st[k].agg); return setGuided({}); }
      if (t.id === 'calcBy') { st.by = t.value; refresh(); }
    });
    let timer = 0;
    ta.addEventListener('input', () => { st.formula = ta.value; clearTimeout(timer); timer = setTimeout(refresh, 120); });
    nameIn.addEventListener('input', () => { st.nameTouched = true; refresh(); });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target === nameIn || ((e.metaKey || e.ctrlKey) && e.target === ta))) { e.preventDefault(); save(); }
    });
    $('#calcFieldSearch', box).addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      $$('.calc-chip', box).forEach((c) => (c.hidden = !!q && !c.dataset.name.includes(q)));
    });

    function save() {
      refresh();
      if (!draft || !draft.ok || validateName()) { SFX.play('error'); return; }
      const def = cleanCalc(Object.assign({}, editing || {}, draft.def, { name: nameIn.value.trim() }));
      if (editing) {
        const old = editing.name;
        Object.assign(editing, def);
        if (old !== def.name) {
          forEachPill((p) => { if (p.field === old) p.field = def.name; });
          S.calcs.forEach((c) => { if (c !== editing) c.formula = T.Calc.renameRef(c.formula, old, def.name); });
        }
        syncCalcs();
        toast('Calculation saved · ' + def.name);
      } else {
        S.calcs.push(def);
        syncCalcs();
        const sh = sheet();
        const pill = newPill(def.name, 'values');
        sh.shelves.values.push(pill);
        justDropped = pill.id;
        toast('Calculation added to Values · ' + def.name);
      }
      SFX.play('drop');
      closeModal();
      invalidate();
    }

    refresh();
    if (!editing && !opts.from) nameIn.value = uniqueCalcName(suggestName()), refresh();
    (editing ? nameIn : $('.calc-tpl', box)).focus();
  }

  /* =============================================================== groups */

  // A grouping maps the values of one dimension (its source) onto named groups, and becomes
  // a new text dimension: shelves, filters, pivot, charts and exports use it like any column.
  const canGroup = (f) => !!f && !isDerived(f) && !isMeasureField(f) && (f.type === 'string' || f.type === 'number');

  function cleanGroup(g) {
    return {
      id: g.id || uid('g'), name: String(g.name || '').trim(), source: String(g.source || ''),
      groups: (g.groups || [])
        .map((x, k) => ({ name: String(x.name || '').trim() || 'Group ' + (k + 1), values: Array.isArray(x.values) ? x.values.slice() : [] }))
        .filter((x) => x.values.length),
      other: g.other === null ? null : String(g.other || '').trim() || 'Other',
    };
  }
  function groupField(def) {
    const src = S.ds.byName[def.source];
    if (!src || !src.values || isDerived(src)) return null;
    const map = new Map();
    def.groups.forEach((g) => g.values.forEach((v) => map.set(v, g.name)));
    const sv = src.values, n = S.ds.n, keep = def.other === null, out = new Array(n);
    for (let i = 0; i < n; i++) {
      const v = sv[i];
      out[i] = map.has(v) ? map.get(v) : v === null || v === undefined ? null : keep ? String(v) : def.other;
    }
    return { name: def.name, type: 'string', role: 'dimension', values: out, group: def };
  }
  /** Materialize S.groups as fields (rebuilt each time, so no cached domain goes stale). */
  function syncGroups() {
    const ds = S.ds;
    if (!ds) return;
    ds.fields = ds.fields.filter((f) => !isGroup(f));
    Object.keys(ds.byName).forEach((k) => { if (isGroup(ds.byName[k])) delete ds.byName[k]; });
    S.groups.forEach((def) => {
      if (!def.name || ds.byName[def.name]) return; // a real column wins over a clashing name
      const f = groupField(def);
      if (f) { ds.fields.push(f); ds.byName[def.name] = f; }
    });
  }
  function setGroups(list) { S.groups = (list || []).filter((g) => g && g.name && g.source).map(cleanGroup); syncGroups(); }

  function deleteGroup(name) {
    S.groups = S.groups.filter((g) => g.name !== name);
    S.sheets.forEach((sh) => SHELVES.forEach((k) => (sh.shelves[k] = sh.shelves[k].filter((p) => p.field !== name))));
    S.filters = S.filters.filter((f) => !filterUses(f, name));
    syncGroups();
    refilter();
    SFX.play('remove');
    toast('Group deleted · ' + name);
    invalidate();
  }

  /** The grouping editor. name: edit that grouping; opts.source: start from a dimension; opts.from: duplicate. */
  function openGroupEditor(name, opts = {}) {
    if (!S.ds) return;
    closeMenu();
    const sources = S.ds.fields.filter(canGroup);
    if (!sources.length) { toast('No dimension to group in this file', 'error'); SFX.play('error'); return; }
    const editing = name ? S.groups.find((g) => g.name === name) : null;
    const base = editing || opts.from || null;
    const okSource = (s) => s && canGroup(S.ds.byName[s]);
    const st = {
      source: base && okSource(base.source) ? base.source : okSource(opts.source) ? opts.source : sources[0].name,
      groups: base && okSource(base.source) ? base.groups.map((g) => ({ name: g.name, values: g.values.slice() })) : [],
      keep: base ? base.other === null : false,
      other: base && base.other !== null ? base.other : 'Other',
      checked: new Set(), q: '', nameTouched: !!base,
    };
    let dom, spec, countOf, indexOf;
    const loadSource = () => {
      dom = T.domain(S.ds, S.ds.byName[st.source]);
      spec = T.dimSpec(S.ds, { field: st.source });
      countOf = new Map(dom.map((d) => [d.value, d.count]));
      indexOf = new Map(dom.map((d, i) => [d, i]));
    };
    loadSource();
    const suggestName = () => st.source + ' (groups)';
    const LIMIT = 500;

    const m = $('#modal');
    m.innerHTML = `<div class="modal-box calc-box grp-box" role="dialog" aria-modal="true" aria-labelledby="grpTitle">
      <div class="calc-head">
        <div><div class="calc-kicker">Manual grouping · a new dimension built from your groups</div>
        <h2 id="grpTitle">${editing ? 'Edit group' : 'New group'}</h2></div>
        <button class="calc-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="calc-grid grp-grid">
        <div class="calc-main">
          <div class="grp-top">
            <label class="calc-name"><span>Name</span><input id="grpName" autocomplete="off" spellcheck="false" placeholder="e.g. Region (groups)"
              value="${esc(base ? (editing ? base.name : uniqueCalcName(base.name + ' copy')) : uniqueCalcName(suggestName()))}"></label>
            <label class="calc-name"><span>Group the values of</span><select id="grpSource" class="grp-select">${sources.map((f) => `<option value="${esc(f.name)}"${f.name === st.source ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
          </div>
          <div class="grp-vals-head">
            <input class="search small" id="grpSearch" placeholder="Search values" autocomplete="off" spellcheck="false">
            <button type="button" class="btn ghost" data-grp-all>Tick all shown</button>
            <button type="button" class="btn ghost" data-grp-none>Untick</button>
          </div>
          <ul class="grp-vals" id="grpVals" aria-label="Values"></ul>
          <div class="grp-make"><button type="button" class="btn btn-primary" data-grp-make></button><span class="grp-hint">Ticking a value that is already in a group moves it.</span></div>
        </div>
        <aside class="calc-preview grp-side" aria-label="Groups">
          <div class="pv-head"><span>Groups</span><span class="grp-total" id="grpTotal"></span></div>
          <div class="grp-list" id="grpList"></div>
          <div class="grp-rest">
            <span class="calc-label">Values in no group <em id="grpRestN"></em></span>
            <label class="grp-radio"><input type="radio" name="grpRest" value="other"${st.keep ? '' : ' checked'}> Put them in <input id="grpOther" class="search small" value="${esc(st.other)}" spellcheck="false" aria-label="Name of the rest"></label>
            <label class="grp-radio"><input type="radio" name="grpRest" value="keep"${st.keep ? ' checked' : ''}> Keep their own value</label>
          </div>
        </aside>
      </div>
      <div class="calc-foot">
        ${editing ? '<button type="button" class="btn ghost danger" data-grp-delete>Delete</button>' : ''}
        <span class="calc-status err grp-status" id="grpStatus" role="status" aria-live="polite" hidden></span>
        <span class="calc-foot-gap"></span>
        <button type="button" class="btn" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-primary" data-grp-save>${editing ? 'Save changes' : 'Create and add to Rows'}</button>
      </div>
    </div>`;
    m.hidden = false;
    const box = $('.grp-box', m), nameIn = $('#grpName', m), valsEl = $('#grpVals', m), listEl = $('#grpList', m), statusEl = $('#grpStatus', m);

    const ownerMap = () => { const o = new Map(); st.groups.forEach((g, k) => g.values.forEach((v) => o.set(v, k))); return o; };
    const label = (v) => spec.fmt(v);
    const groupName = (k) => st.groups[k].name.trim() || 'Group ' + (k + 1);
    const shown = () => { const q = st.q.trim().toLowerCase(); return dom.filter((d) => !q || label(d.value).toLowerCase().includes(q)); };
    const rowsOf = (vals) => vals.reduce((s, v) => s + (countOf.get(v) || 0), 0);
    const nextName = () => { let k = st.groups.length + 1; const taken = new Set(st.groups.map((g) => g.name)); while (taken.has('Group ' + k)) k++; return 'Group ' + k; };

    function renderVals() {
      const own = ownerMap(), rows = shown();
      valsEl.innerHTML = rows.slice(0, LIMIT).map((d) => {
        const k = own.get(d.value), i = indexOf.get(d);
        return `<li class="gv${k !== undefined ? ' assigned' : ''}"><label><input type="checkbox" data-gv="${i}"${st.checked.has(d.value) ? ' checked' : ''}>
          <span class="gv-name">${esc(label(d.value))}</span>${k !== undefined ? `<span class="gv-tag">${esc(groupName(k))}</span>` : ''}<span class="gv-count">${d.count.toLocaleString()}</span></label></li>`;
      }).join('') + (rows.length > LIMIT ? `<li class="gv-none">${(rows.length - LIMIT).toLocaleString()} more values: search to narrow the list</li>` : '') || '<li class="gv-none">No value matches</li>';
      renderTicks();
    }
    function renderTicks() {
      const n = st.checked.size;
      const make = $('[data-grp-make]', box);
      make.textContent = n ? `Group ${n} ticked value${n === 1 ? '' : 's'}` : 'Tick values to group them';
      make.disabled = !n;
      $$('[data-grp-add]', box).forEach((b) => (b.disabled = !n));
    }
    function renderGroups() {
      listEl.innerHTML = st.groups.map((g, k) => `<div class="grp-card">
        <div class="grp-card-head"><input class="grp-gname" data-grp-name="${k}" value="${esc(g.name)}" spellcheck="false" aria-label="Name of group ${k + 1}">
          <button type="button" class="grp-del" data-grp-del="${k}" title="Ungroup these values" aria-label="Remove ${esc(groupName(k))}">×</button></div>
        <div class="grp-meta"><span>${g.values.length} value${g.values.length === 1 ? '' : 's'} · ${rowsOf(g.values).toLocaleString()} rows</span>
          <button type="button" class="grp-add" data-grp-add="${k}" title="Move the ticked values into this group">+ Add ticked</button></div>
        <div class="grp-chips">${g.values.map((v, j) => `<button type="button" class="grp-chip" data-grp-out="${k}:${j}" title="Take out of the group">${esc(label(v))}<span aria-hidden="true">×</span></button>`).join('')}</div>
      </div>`).join('') || '<p class="grp-empty">Tick values on the left, then click <b>Group</b>. Each group becomes one value of the new dimension.</p>';
      const inGroups = new Set(st.groups.flatMap((g) => g.values));
      const rest = dom.filter((d) => !inGroups.has(d.value));
      $('#grpRestN', box).textContent = `(${rest.length} value${rest.length === 1 ? '' : 's'}, ${rowsOf(rest.map((d) => d.value)).toLocaleString()} rows)`;
      $('#grpTotal', box).textContent = st.groups.length ? st.groups.length + (st.groups.length === 1 ? ' group' : ' groups') : '';
      renderTicks();
    }
    const renderAll = () => { renderVals(); renderGroups(); };
    const status = (msg) => { statusEl.textContent = msg || ''; statusEl.hidden = !msg; };

    /** Move values into group k (a new group when k is undefined), out of any other group. */
    function assign(values, k) {
      const set = new Set(values);
      st.groups.forEach((g) => (g.values = g.values.filter((v) => !set.has(v))));
      if (k === undefined) { st.groups.push({ name: nextName(), values: [] }); k = st.groups.length - 1; }
      const target = st.groups[k];
      target.values = target.values.concat(values);
      // Drop the groups the move emptied, and keep the target's index for the caller.
      const keepIdx = st.groups.indexOf(target);
      st.groups = st.groups.filter((g) => g.values.length);
      st.checked.clear();
      return st.groups.indexOf(target) >= 0 ? st.groups.indexOf(target) : keepIdx;
    }

    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      status('');
      if ('grpAll' in b.dataset) { shown().slice(0, LIMIT).forEach((d) => st.checked.add(d.value)); return renderVals(); }
      if ('grpNone' in b.dataset) { st.checked.clear(); return renderVals(); }
      if ('grpMake' in b.dataset) {
        const k = assign(Array.from(st.checked));
        renderAll(); SFX.play('drop');
        const inp = $(`[data-grp-name="${k}"]`, box);
        if (inp) { inp.focus(); inp.select(); }
        return;
      }
      if (b.dataset.grpAdd !== undefined) { assign(Array.from(st.checked), +b.dataset.grpAdd); SFX.play('drop'); return renderAll(); }
      if (b.dataset.grpDel !== undefined) { st.groups.splice(+b.dataset.grpDel, 1); SFX.play('remove'); return renderAll(); }
      if (b.dataset.grpOut) {
        const [k, j] = b.dataset.grpOut.split(':').map(Number);
        st.groups[k].values.splice(j, 1);
        st.groups = st.groups.filter((g) => g.values.length);
        return renderAll();
      }
      if ('grpDelete' in b.dataset) { closeModal(); return deleteGroup(editing.name); }
      if ('grpSave' in b.dataset) return save();
    });
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.gv !== undefined) {
        const v = dom[+t.dataset.gv].value;
        if (t.checked) st.checked.add(v); else st.checked.delete(v);
        return renderTicks();
      }
      if (t.id === 'grpSource') {
        st.source = t.value; st.groups = []; st.checked.clear(); st.q = ''; $('#grpSearch', box).value = '';
        loadSource();
        if (!st.nameTouched) nameIn.value = uniqueCalcName(suggestName());
        return renderAll();
      }
      if (t.name === 'grpRest') st.keep = t.value === 'keep';
    });
    box.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'grpSearch') { st.q = t.value; return renderVals(); }
      if (t.dataset.grpName !== undefined) { st.groups[+t.dataset.grpName].name = t.value; return renderVals(); }
      if (t.id === 'grpOther') { st.other = t.value; st.keep = false; $('input[name="grpRest"][value="other"]', box).checked = true; }
      if (t === nameIn) { st.nameTouched = true; nameIn.classList.remove('invalid'); }
    });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.target === nameIn) { e.preventDefault(); save(); }
      else if (e.target.dataset.grpName !== undefined || e.target.id === 'grpOther') { e.preventDefault(); e.target.blur(); }
      else if (e.target.id === 'grpSearch' && st.checked.size === 0) {
        // Enter in the search ticks what it found, so "search, Enter, Group" is quick.
        e.preventDefault(); shown().slice(0, LIMIT).forEach((d) => st.checked.add(d.value)); renderVals();
      }
    });

    function save() {
      const nm = nameIn.value.trim();
      const clash = nm && S.ds.byName[nm] && !(editing && nm === editing.name);
      const names = st.groups.map((g, k) => groupName(k));
      const err = !nm ? 'Give the new dimension a name.'
        : clash ? 'A field is already called ' + nm + '.'
        : !st.groups.length ? 'Make at least one group.'
        : !st.keep && names.includes(st.other.trim() || 'Other') ? 'The rest cannot share the name of a group: rename "' + (st.other.trim() || 'Other') + '".'
        : '';
      if (err) { status(err); if (!nm || clash) { nameIn.classList.add('invalid'); nameIn.focus(); } SFX.play('error'); return; }
      const def = cleanGroup({ id: editing && editing.id, name: nm, source: st.source, groups: st.groups.map((g, k) => ({ name: names[k], values: g.values })), other: st.keep ? null : st.other });
      if (editing) {
        const old = editing.name;
        Object.assign(editing, def);
        if (old !== nm) {
          forEachPill((p) => { if (p.field === old) p.field = nm; });
          S.filters.forEach((f) => { if (f.field === old) f.field = nm; (f.dims || []).forEach((d) => { if (d.field === old) d.field = nm; }); });
        }
        syncGroups();
        toast('Group saved · ' + nm);
      } else {
        S.groups.push(def);
        syncGroups();
        const pill = newPill(nm, 'rows');
        sheet().shelves.rows.push(pill);
        justDropped = pill.id;
        toast('Group added to Rows · ' + nm);
      }
      refilter();
      SFX.play('drop');
      closeModal();
      invalidate();
    }

    renderAll();
    (editing ? nameIn : $('#grpSearch', box)).focus();
  }

  /* ================================================================= help */

  function showHelp() {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-label="How to use VALOR42">
      <h2>How to use VALOR42</h2>
      <ol class="howto">
        <li><b>Load a CSV</b> - click Load CSV, or drop a file anywhere. Comma, semicolon, tab and pipe files are detected automatically.</li>
        <li><b>Drag fields</b> from the left onto <b>Columns</b>, <b>Rows</b>, <b>Values</b> and <b>Color</b>. Dark green pills are dimensions, mint pills are measures.</li>
        <li><b>Pick a chart</b> - or leave Auto and VALOR42 chooses.</li>
        <li><b>Pivot</b> - drag pills between shelves, reorder them, or hit ⇄ to swap rows and columns. Click table headers to sort.</li>
        <li><b>Tune</b> - click a pill to change its aggregation (Sum, Average…) or date level (Year, Month…). Prices, rates, shares, scores and days start as Average.</li>
        <li><b>Averages are unweighted</b> - an Average of a rate treats a three-person team like a 200-person company. For a true rate, build a calculation instead, such as SUM(Participants) ÷ COUNT(*).</li>
        <li><b>Calculate</b> - click <b>+ New calculation</b> (or <b>f(x)</b> next to Values) to build a formula over aggregates, such as SUM(Funds Raised) ÷ SUM(Participants). It is worked out for every cell, bar and total; TOTAL( ) gives shares of the total.</li>
        <li><b>Group</b> - click <b>+ New group</b> (or right-click a dimension, Group values…) to gather its values by hand: tick values, click Group, name the group. The rest goes to Other, or keeps its own value. The groups become a new dimension you can drag like any other.</li>
        <li><b>Pick marks</b> - click a cell, header, bar, point or slice to select it; <b>Ctrl</b>/<b>⌘</b>+click adds more. Right-click (<b>Ctrl</b>+right-click adds the mark first) to <b>Keep only</b>, <b>Filter out</b>, <b>Drill down to</b> another dimension or a finer date, or <b>Drill up</b>.</li>
        <li><b>Filter</b> - drop a field on Filters (shelf or tab). A new filter applies to the current sheet; its <b>This sheet</b> button switches it to <b>All sheets</b>.</li>
        <li><b>Remove</b> - drag a pill off its shelf, or hit its ×.</li>
        <li><b>Theme CSS</b> - load a .css file with your colors and fonts; charts and tables follow it.</li>
        <li><b>Save / Open</b> - store your layout, filters and theme in a .valor42.json file (DWA42, QX42 and Crossfoot workbooks open too). Data stays in the CSV.</li>
      </ol>
      <div class="keys"><span><kbd>Double-click</kbd> add field</span><span><kbd>Right-click</kbd> field or mark options</span><span><kbd>Ctrl</kbd>/<kbd>⌘</kbd>+click select several</span><span><kbd>Del</kbd> remove focused pill</span><span><kbd>Esc</kbd> close</span></div>
      <p class="privacy">Your data never leaves this computer. VALOR42 runs entirely in your browser.</p>
      <button class="btn btn-primary" data-close-modal>Got it</button>
    </div>`;
    m.hidden = false;
    $('[data-close-modal]', m).focus();
  }
  function closeModal() { $('#modal').hidden = true; }

  /* ============================================================== presets */

  function applyPreset(name) {
    const P = (field, extra) => Object.assign(newPill(field, extra && extra.shelf), extra || {});
    const sh = sheet();
    const set = (cfg) => { Object.assign(sh.shelves, cfg.shelves); if (cfg.mark) sh.mark = cfg.mark; if (cfg.opts) Object.assign(sh.opts, cfg.opts); };
    // One row per application: counts and outcomes add up across editions and months.
    const V = (field, extra) => P(field, Object.assign({ shelf: 'values' }, extra));
    const presets = {
      // Selection by programme and year: DTSA takes about 1 in 6, demo days half.
      table: () => set({ shelves: { rows: [P('Programme')], columns: [P('Application Date', { grain: 'year' })], values: [V('Selection Rate %')] }, mark: 'table', opts: { heat: true } }),
      // Who gets in: referral source, selected or not.
      bar: () => set({ shelves: { columns: [P('Referral Source')], values: [V(T.RECORDS)], color: [P('Selected')] }, mark: 'stacked', opts: { sort: 'desc' } }),
      // Applications per quarter by region: Asia-Pacific appears with the Tokyo (2025), Taipei and Manila (2026) exchanges.
      line: () => set({ shelves: { columns: [P('Application Date', { grain: 'quarter' })], values: [V(T.RECORDS)], color: [P('Region')] }, mark: 'line' }),
      // One dot per startup: investor meetings against funds raised, battle-tested or not.
      scatter: () => set({ shelves: { rows: [P('Startup')], values: [V('Investor Meetings'), V('Funds Raised ($)')], color: [P('Battle-tested')] }, mark: 'scatter' }),
      // Contract value is concentrated: a few startups hold most of it.
      treemap: () => set({ shelves: { rows: [P('Domain'), P('Startup')], values: [V('Contract Value ($)')] }, mark: 'treemap' }),
      calc: () => set({ shelves: { rows: [P('Battle-tested'), P('Stage')], values: [V('Participants'), V('Selection Rate %'), V('Funds Raised per Participant'), V('Contract Value per Participant'), V('Share of Contract Value')] }, mark: 'table' }),
      kpi: () => set({ shelves: { values: [V(T.RECORDS), V('Participants'), V('Selection Rate %'), V('Funds Raised per Participant')] }, mark: 'kpi' }),
    };
    try { (presets[name] || presets.table)(); } catch (e) { console.warn('preset failed', e); }
  }

  /* ============================================================= bindings */

  function bindGlobal() {
    document.addEventListener('pointerdown', onPointerDown);

    document.addEventListener('click', (e) => {
      if (D.justDragged) return;
      if (!e.target.closest('#menu') && !e.target.closest('.pill:not(.flt)') && !e.target.closest('[data-action="export"]')) closeMenu();
      const act = e.target.closest('[data-action]');
      if (act) return doAction(act.dataset.action, act);
      if (e.target.closest('[data-close-modal]') || e.target.id === 'modal') return closeModal();
      const tab = e.target.closest('.sidebar .tab');
      if (tab) { S.leftTab = tab.dataset.tab; SFX.play('click'); return invalidate('filters', 'theme'); }
      const preset = e.target.closest('[data-preset]');
      if (preset) return setTheme(T.Theme.PRESETS[preset.dataset.preset]);
      if (!S.ds) return;
      const ce = e.target.closest('[data-calc-edit]');
      if (ce) return openCalcEditor(ce.dataset.calcEdit);
      if (e.target.closest('[data-calc-new]')) return openCalcEditor();
      const ge = e.target.closest('[data-group-edit]');
      if (ge) return openGroupEditor(ge.dataset.groupEdit);
      if (e.target.closest('[data-group-new]')) return openGroupEditor();
      const x = e.target.closest('[data-remove]');
      if (x) { const pe = x.closest('.pill'); removePill(pe.dataset.shelf, pe.dataset.pill); SFX.play('remove'); return invalidate('shelves', 'viz'); }
      const gf = e.target.closest('[data-goto-filter]');
      if (gf) {
        S.leftTab = 'filters'; invalidate('filters');
        requestAnimationFrame(() => { const c = $(`.filter-card[data-fid="${gf.dataset.gotoFilter}"]`); if (c) { c.scrollIntoView({ block: 'nearest' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 900); } });
        return;
      }
      const pill = e.target.closest('.pill[data-pill]');
      if (pill) return pillMenu(pill);
      const mark = e.target.closest('[data-mark]');
      if (mark) { sheet().mark = mark.dataset.mark; SFX.play('click'); return invalidate('shelves', 'viz'); }
      const opt = e.target.closest('[data-opt]');
      if (opt) { const o = sheet().opts; o[opt.dataset.opt] = !o[opt.dataset.opt]; SFX.play('click'); return invalidate('shelves', 'viz'); }
      if (e.target.closest('[data-opt-sort]')) {
        const o = sheet().opts; o.sort = { label: 'desc', desc: 'asc', asc: 'label' }[o.sort || 'label'];
        SFX.play('click'); return invalidate('shelves', 'viz');
      }
      if (e.target.closest('[data-swap]')) return swapAxes();
    });

    document.addEventListener('dblclick', (e) => {
      const f = e.target.closest('.field[data-field]');
      if (f && S.ds) quickAdd(f.dataset.field);
    });
    document.addEventListener('contextmenu', (e) => {
      const f = e.target.closest('.field[data-field]');
      if (f && S.ds) { e.preventDefault(); fieldMenu(f, { x: e.clientX, y: e.clientY }); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeMenu(); closeModal(); if (D.s) endDrag(); clearSel(); return; }
      const a = document.activeElement;
      if (!a || !S.ds) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && a.matches('.pill[data-pill]')) {
        removePill(a.dataset.shelf, a.dataset.pill); SFX.play('remove'); invalidate('shelves', 'viz'); e.preventDefault();
      } else if (e.key === 'Enter' && a.matches('.field[data-field]')) { quickAdd(a.dataset.field); e.preventDefault(); }
      else if (e.key === 'Enter' && a.matches('.pill[data-pill]')) { pillMenu(a); e.preventDefault(); }
    });

    $('#toast').addEventListener('click', () => { clearTimeout(toastTimer); $('#toast').hidden = true; });
    $('#fieldSearch').addEventListener('input', (e) => { S.fieldSearch = e.target.value; renderFields(); });

    // Native file drop anywhere: .csv -> data, .css -> theme, .json -> saved game
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; document.body.classList.add('file-over'); } });
    window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('file-over'); } });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; document.body.classList.remove('file-over');
      const file = e.dataTransfer.files[0];
      if (file) routeFile(file);
    });

    $('#csvInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadCSVFile(f); });
    $('#themeInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadThemeFile(f); });
    $('#gameInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadGameFile(f); });
  }

  function routeFile(file) {
    const n = file.name.toLowerCase();
    if (n.endsWith('.css')) return loadThemeFile(file);
    if (n.endsWith('.json')) return loadGameFile(file);
    return loadCSVFile(file);
  }

  function doAction(action, el) {
    SFX.play('click');
    switch (action) {
      case 'open-csv': return $('#csvInput').click();
      case 'demo': return loadDemo();
      case 'open-theme': return $('#themeInput').click();
      case 'save-game': return saveGame();
      case 'load-game': return $('#gameInput').click();
      case 'export': return exportMenu(el);
      case 'help': return showHelp();
      case 'theme-template': return download('valor42-theme.css', T.Theme.toCSS(S.theme), 'text/css');
      case 'toggle-sfx':
        SFX.on = !SFX.on; store.set('sfx', SFX.on); syncToggles(); if (SFX.on) SFX.play('drop'); return;
      case 'toggle-dark': return setDark(!document.body.classList.contains('dark'));
    }
  }

  function syncToggles() {
    const sfx = $('[data-action="toggle-sfx"]'), dark = $('[data-action="toggle-dark"]');
    sfx.setAttribute('aria-pressed', SFX.on); sfx.textContent = SFX.on ? 'Sound on' : 'Sound off';
    const d = document.body.classList.contains('dark');
    dark.setAttribute('aria-pressed', d); dark.textContent = d ? 'Light mode' : 'Dark mode';
  }

  /** Dark UI. The built-in VALOR chart theme follows (VALOR <-> VALOR Night); custom themes are left alone. */
  function setDark(on, opts = {}) {
    document.body.classList.toggle('dark', on);
    store.set('dark', on);
    syncToggles();
    const name = S.theme && S.theme.name;
    if (on && name === 'VALOR') setTheme(T.Theme.VALOR_NIGHT, { silent: true });
    else if (!on && name === 'VALOR Night') setTheme(T.Theme.VALOR, { silent: true });
    if (!opts.silent) invalidate('viz');
  }

  /* ================================================================= boot */

  function boot() {
    if (!window.Plotly) console.warn('Plotly failed to load - charts disabled');
    if (store.get('dark', false)) document.body.classList.add('dark');
    syncToggles();
    bindGlobal(); bindFilterPanel(); bindSheets(); bindViz();
    setTheme(store.get('themeCss', null) || (document.body.classList.contains('dark') ? T.Theme.VALOR_NIGHT : T.Theme.VALOR), { silent: true });
    const params = new URLSearchParams(location.hash.slice(1));
    const want = (params.get('theme') || '').toLowerCase().replace(/[-_]/g, ' ');
    const preset = Object.keys(T.Theme.PRESETS).find((k) => k.toLowerCase() === want);
    if (preset) setTheme(T.Theme.PRESETS[preset], { silent: true });
    if (params.has('dark')) setDark(true, { silent: true });
    if (params.has('light')) setDark(false, { silent: true });
    if (params.has('mute')) { SFX.on = false; syncToggles(); }
    invalidate();
    if (params.has('demo')) loadDemo(params.get('preset') || null, true);
  }

  // refresh(): re-apply filters and redraw everything (used by tests and the console).
  T.App = {
    state: S, setTheme, loadDemo, setDataset,
    refresh: () => { refilter(); invalidate(); },
    // For tests: the current view as a PNG data: URL.
    exportPNGDataURL: async () => { const { blob } = await viewImage('png'); return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); }); },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
