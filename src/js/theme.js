/* VALOR42 - visualization themes loaded from a plain CSS file.
 *
 * A theme is ordinary CSS. VALOR42 reads custom properties named --valor42-*
 * (from any rule), plus plain font-family / color / background on :root,
 * html, body or .valor42 as fallbacks. Theme files that use the older
 * --dwa42-*, --qx42-* and --crossfoot-* names load too (they are read as --valor42-*). @import and @font-face rules are
 * injected into the page so web fonts load.
 */
(function () {
  'use strict';
  const T = (window.VALOR42 = window.VALOR42 || {});

  // Default: the VALOR theme, from the VALOR Defence Innovation Center brand kit: ink #0F1713
  // on white, green-950 #0A2A24 table headers, mist #EDF3EF totals, Fixel Text for labels and
  // Fixel Display for titles (both embedded in VALOR42.html, so they show on every computer).
  // The categorical palette leads with a VALOR green (green-800's hue, lifted to #1C8455 so it keeps
  // 4.6:1 on white, enough for the accent titles drawn in it; mint #6FD383 itself is only 1.9:1 on white and never carries text there),
  // then blue, red, violet, olive, magenta, gold and teal. The heat ramp is one green hue, mist to
  // green-900. VALOR Night is its twin on green-950: same hue per slot, led by a mint green
  // (#4CB866, mint brought into the dark-mode lightness band), heat ramp green-900 to mint.
  // Both palettes pass the dataviz validator (lightness band, chroma floor, adjacent CVD
  // separation >= 11, normal-vision floor, 3:1 contrast against their own background).
  const VALOR = `/* VALOR42 theme: VALOR (default, light) */
:root {
  --valor42-theme-name: "VALOR";
  --valor42-font-family: "Fixel Text", Arial, sans-serif;
  --valor42-title-font-family: "Fixel Display", "Fixel Text", Arial, sans-serif;
  --valor42-font-size: 13px;
  --valor42-title-font-size: 16px;
  --valor42-text-color: #0f1713;
  --valor42-muted-color: #4a5a53;
  --valor42-background: #ffffff;
  --valor42-plot-background: #ffffff;
  --valor42-grid-color: #e3ebe6;
  --valor42-palette: #1c8455, #3a6fc4, #c4453a, #8e5ab8, #6b8a00, #c2477f, #a87a00, #00897a;
  --valor42-sequential: #edf3ef, #0e3a32;
  --valor42-table-header-background: #0a2a24;
  --valor42-table-header-color: #ffffff;
  --valor42-table-border-color: #d5e0da;
  --valor42-table-total-background: #edf3ef;
}
`;

  const VALOR_NIGHT = `/* VALOR42 theme: VALOR NIGHT (dark) */
:root {
  --valor42-theme-name: "VALOR Night";
  --valor42-font-family: "Fixel Text", Arial, sans-serif;
  --valor42-title-font-family: "Fixel Display", "Fixel Text", Arial, sans-serif;
  --valor42-font-size: 13px;
  --valor42-title-font-size: 16px;
  --valor42-text-color: #edf3ef;
  --valor42-muted-color: #9db0a7;
  --valor42-background: #0a2a24;
  --valor42-plot-background: #0a2a24;
  --valor42-grid-color: #1b4a40;
  --valor42-palette: #4cb866, #5b8fe0, #e0684f, #a07fd6, #8fa526, #d9679b, #c08f20, #1fa89d;
  --valor42-sequential: #123f36, #8be39b;
  --valor42-table-header-background: #6fd383;
  --valor42-table-header-color: #0a2a24;
  --valor42-table-border-color: #1f4d43;
  --valor42-table-total-background: #0e3a32;
}
`;

  const ARCADE = `/* VALOR42 theme: ARCADE (retro) */
:root {
  --valor42-theme-name: "Arcade";
  --valor42-font-family: "VT323", "Courier New", monospace;
  --valor42-title-font-family: "Press Start 2P", "VT323", monospace;
  --valor42-font-size: 19px;
  --valor42-title-font-size: 12px;
  --valor42-text-color: #f0efec;
  --valor42-muted-color: #b9b2dd;
  --valor42-background: #120b2e;
  --valor42-plot-background: #120b2e;
  --valor42-grid-color: #2f2660;
  --valor42-palette: #3987e5, #d95926, #199e70, #c98500, #d55181, #008300, #9085e9, #e66767;
  --valor42-sequential: #1d3a6e, #b7d3f6;
  --valor42-table-header-background: #1f1550;
  --valor42-table-header-color: #ffd400;
  --valor42-table-border-color: #33296b;
  --valor42-table-total-background: #1a1145;
}
`;

  const CORPORATE = `/* VALOR42 theme: CORPORATE (light) */
:root {
  --valor42-theme-name: "Corporate";
  --valor42-font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  --valor42-title-font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  --valor42-font-size: 13px;
  --valor42-text-color: #0b0b0b;
  --valor42-muted-color: #52514e;
  --valor42-background: #fcfcfb;
  --valor42-plot-background: #fcfcfb;
  --valor42-grid-color: #e6e5e0;
  --valor42-palette: #2a78d6, #eb6834, #1baf7a, #eda100, #e87ba4, #008300, #6250d6, #e34948;
  --valor42-sequential: #cde2fb, #104281;
  --valor42-table-header-background: #f0efec;
  --valor42-table-header-color: #0b0b0b;
  --valor42-table-border-color: #e6e5e0;
  --valor42-table-total-background: #f5f4f1;
}
`;

  const PRESETS = { VALOR, 'VALOR Night': VALOR_NIGHT, Corporate: CORPORATE, Arcade: ARCADE };

  /* ----------------------------------------------------------- color utils */

  const probe = document.createElement('canvas').getContext('2d');
  function toRGB(c) {
    if (!c || !CSS.supports('color', c)) return null;
    probe.fillStyle = '#000';
    probe.fillStyle = c;
    const s = probe.fillStyle; // "#rrggbb" or "rgba(r, g, b, a)"
    if (s[0] === '#') return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
    const m = s.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : null;
  }
  const hex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  function mix(a, b, t) {
    const A = toRGB(a), B = toRGB(b);
    if (!A || !B) return a;
    return hex(A.map((v, i) => v + (B[i] - v) * t));
  }
  function luminance(c) {
    const rgb = toRGB(c);
    if (!rgb) return 0;
    const l = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  }
  /** Readable ink for text drawn on `bg` (used for heat-shaded table cells). */
  function inkOn(bg, dark, light) { return luminance(bg) > 0.38 ? dark : light; }

  /** Split "a, rgb(1,2,3), b" on top-level commas only. */
  function splitList(v) {
    const out = []; let depth = 0, cur = '';
    for (const ch of v) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  const unquote = (s) => (s || '').trim().replace(/^["']|["']$/g, '');

  /* --------------------------------------------------------------- parsing */

  const BASE_SELECTORS = /^(:root|html|body|\.valor42|\.valor42-theme|\.dwa42|\.qx42|\*)$/;

  function parse(cssText) {
    const warnings = [];
    const imports = [];
    // Strip comments first, then pull out @import rules. URLs may contain ';'
    // (Google Fonts: "wght@400;600"), so match the quoted/url() part as a unit.
    const body = cssText
      .replace(/--(?:crossfoot|qx42|dwa42)-/g, '--valor42-')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@import\s+(?:url\(\s*(['"]?)([^'")]*)\1\s*\)|(['"])(.*?)\3)[^;]*;/gi, (m, q1, u1, q2, u2) => {
        imports.push(u1 || u2); return '';
      });
    const vars = {};
    const fontFaces = [];
    let sheet;
    try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(body);
    } catch (e) {
      throw new Error('This CSS could not be read: ' + e.message);
    }
    for (const rule of sheet.cssRules) {
      if (rule instanceof CSSFontFaceRule) { fontFaces.push(rule.cssText); continue; }
      if (!(rule instanceof CSSStyleRule)) continue;
      const base = rule.selectorText.split(',').some((s) => BASE_SELECTORS.test(s.trim()));
      for (let k = 0; k < rule.style.length; k++) {
        const p = rule.style[k];
        if (p.startsWith('--valor42-') || base) vars[p] = rule.style.getPropertyValue(p).trim();
      }
    }
    const d = resolve({}); // defaults (from VALOR) for anything not given
    const get = (...names) => { for (const n of names) if (vars[n]) return vars[n]; return null; };
    const color = (v, fallback, label) => {
      if (!v) return fallback;
      if (toRGB(v)) return v;
      warnings.push('Ignored ' + label.toLowerCase() + ': "' + v + '" is not a color');
      return fallback;
    };

    const t = {};
    t.name = unquote(get('--valor42-theme-name')) || 'Custom';
    t.fontFamily = get('--valor42-font-family', 'font-family') || d.fontFamily;
    t.titleFontFamily = get('--valor42-title-font-family') || t.fontFamily;
    t.fontSize = parseFloat(get('--valor42-font-size', 'font-size')) || (vars['--valor42-font-family'] || vars['font-family'] ? 13 : d.fontSize);
    t.titleFontSize = parseFloat(get('--valor42-title-font-size')) || Math.round(t.fontSize * 1.15);
    t.background = color(get('--valor42-background', 'background-color', 'background'), d.background, 'BACKGROUND');
    t.text = color(get('--valor42-text-color', 'color'), luminance(t.background) > 0.4 ? '#0b0b0b' : '#f0efec', 'Text color');
    t.muted = color(get('--valor42-muted-color'), mix(t.text, t.background, 0.35), 'Muted color');
    t.plotBackground = color(get('--valor42-plot-background'), t.background, 'Plot background');
    t.grid = color(get('--valor42-grid-color'), mix(t.background, t.text, 0.14), 'Grid color');

    let palette = [];
    const list = get('--valor42-palette');
    if (list) palette = splitList(list);
    for (let k = 1; k <= 12; k++) { const c = vars['--valor42-color-' + k]; if (c) palette[k - 1] = c; }
    palette = palette.filter((c) => {
      if (toRGB(c)) return true;
      warnings.push('Ignored palette color "' + c + '"'); return false;
    });
    if (!palette.length) palette = d.palette;
    if (palette.length > 8) warnings.push('Palette has ' + palette.length + ' colors: only the first 8 are used, the rest fold into "other"');
    t.palette = palette.slice(0, 8);
    t.other = mix(t.background, t.text, 0.45);

    const seq = get('--valor42-sequential');
    const seqList = seq ? splitList(seq).filter((c) => toRGB(c)) : [];
    t.sequential = seqList.length >= 2 ? seqList : [mix(t.background, t.palette[0], 0.15), t.palette[0]];

    t.tableHeaderBackground = color(get('--valor42-table-header-background'), mix(t.background, t.text, 0.07), 'Table header background');
    t.tableHeaderText = color(get('--valor42-table-header-color'), t.text, 'Table header color');
    t.tableBorder = color(get('--valor42-table-border-color'), t.grid, 'Table border color');
    t.tableTotalBackground = color(get('--valor42-table-total-background'), mix(t.background, t.text, 0.04), 'Table total background');

    const fontCss = imports.map((u) => '@import url("' + u + '");').join('\n') + '\n' + fontFaces.join('\n');
    return { theme: t, fontCss, warnings };
  }

  // Defaults for anything a custom theme leaves out: the VALOR theme's values.
  let DEFAULTS = null;
  function resolve() {
    if (DEFAULTS) return DEFAULTS;
    DEFAULTS = {
      fontFamily: '"Fixel Text", Arial, sans-serif', fontSize: 13, background: '#ffffff',
      palette: ['#1c8455', '#3a6fc4', '#c4453a', '#8e5ab8', '#6b8a00', '#c2477f', '#a87a00', '#00897a'],
    };
    return DEFAULTS;
  }

  /** Inject the theme's web fonts and expose its values as CSS variables on `el`. */
  function apply(parsed, el) {
    let style = document.getElementById('valor42-theme-fonts');
    if (!style) { style = document.createElement('style'); style.id = 'valor42-theme-fonts'; document.head.appendChild(style); }
    style.textContent = parsed.fontCss;
    const t = parsed.theme;
    const s = el.style;
    s.setProperty('--viz-font', t.fontFamily);
    s.setProperty('--viz-title-font', t.titleFontFamily);
    s.setProperty('--viz-font-size', t.fontSize + 'px');
    s.setProperty('--viz-title-size', t.titleFontSize + 'px');
    s.setProperty('--viz-bg', t.background);
    s.setProperty('--viz-text', t.text);
    s.setProperty('--viz-muted', t.muted);
    s.setProperty('--viz-grid', t.grid);
    s.setProperty('--viz-accent', t.palette[0]);
    s.setProperty('--viz-th-bg', t.tableHeaderBackground);
    s.setProperty('--viz-th-text', t.tableHeaderText);
    s.setProperty('--viz-border', t.tableBorder);
    s.setProperty('--viz-total-bg', t.tableTotalBackground);
    // Resolve once fonts are actually usable, so charts measure text correctly.
    const fams = [t.fontFamily, t.titleFontFamily].map((f) => splitList(f)[0]).filter(Boolean);
    return Promise.all(fams.map((f) => document.fonts.load(t.fontSize + 'px ' + f).catch(() => null))).then(() => document.fonts.ready);
  }

  /** Serialize a resolved theme back to a CSS file (used for "download template"). */
  function toCSS(t) {
    return `/* VALOR42 visualization theme.
 * Load it with THEME CSS in VALOR42. Every variable is optional.
 * Web fonts: add @import url("https://fonts.googleapis.com/...") or @font-face rules at the top.
 */
:root {
  --valor42-theme-name: "${t.name}";
  --valor42-font-family: ${t.fontFamily};
  --valor42-title-font-family: ${t.titleFontFamily};
  --valor42-font-size: ${t.fontSize}px;
  --valor42-title-font-size: ${t.titleFontSize}px;
  --valor42-text-color: ${t.text};
  --valor42-muted-color: ${t.muted};
  --valor42-background: ${t.background};
  --valor42-plot-background: ${t.plotBackground};
  --valor42-grid-color: ${t.grid};
  /* Categorical colors, in order. Up to 8; more series fold into "Other". */
  --valor42-palette: ${t.palette.join(', ')};
  /* Low and high ends of the single-hue ramp used by heatmaps and heat cells. */
  --valor42-sequential: ${t.sequential.join(', ')};
  --valor42-table-header-background: ${t.tableHeaderBackground};
  --valor42-table-header-color: ${t.tableHeaderText};
  --valor42-table-border-color: ${t.tableBorder};
  --valor42-table-total-background: ${t.tableTotalBackground};
}
`;
  }

  T.Theme = { VALOR, VALOR_NIGHT, ARCADE, CORPORATE, PRESETS, parse, apply, toCSS, mix, toRGB, luminance, inkOn };
})();
