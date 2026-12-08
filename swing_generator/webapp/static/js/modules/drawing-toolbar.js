/* Drawing palette and properties; chart geometry and storage are injected. */
(function(root) {
  'use strict';
  function create(deps) {
    const { activeChannel, channelsFor, chKey, getTimeframe, zeroShown, drawCanStep, DRAW_FILLABLE, drawFillColor, drawFillA, DRAW_COLORS, FILL_MIN, FILL_MAX, ladderStack, chartTfs, drawShownTfs, posPropsHtml } = deps;
    const { TOOL_CHANNEL, TOOL_TREND, TOOL_HLINE, TOOL_VLINE, TOOL_LADDER, TOOL_CIRCLE, TOOL_TRIANGLE, TOOL_ENTRY, TOOL_BUY, TOOL_SELL, TOOL_POS, TOOL_POS_BUY, TOOL_POS_SELL, ICON_UNDO, ICON_REDO, ICON_COPY, ICON_LOCK, ICON_UNLOCK, ICON_TRASH } = root.SwingPulseModules.drawingIcons;
  // Toolbar visibility is independent of drawing mode and selection.
  // Tabs replace More (user, 2026-11-29: "Redesign this menu for better
  // functionality"). The tools show only while adding (`drawAddOpen`, or
  // nothing selected); each drawing kind remembers its last tab.
  // `drawAddOpen` maps a chart to the drawing selected when "+" was pressed, so
  // picking another drawing leaves add mode by itself.
  const drawToolsCollapsed = new Set(), drawAddOpen = new Map(), drawTabByKind = new Map();
  const DRAW_TOOL_INFO = {
    channel: ['Channel', TOOL_CHANNEL], trend: ['Trend line', TOOL_TREND],
    hline: ['Horizontal', TOOL_HLINE], vline: ['Vertical', TOOL_VLINE],
    ladder: ['Price ladder', TOOL_LADDER], entry: ['Entry', TOOL_ENTRY],
    circle: ['Circle', TOOL_CIRCLE], triangle: ['Triangle', TOOL_TRIANGLE],
    buy: ['Buy', TOOL_BUY], sell: ['Sell', TOOL_SELL], pos: ['Position', TOOL_POS],
  };
  const TOOL_SHORT = { channel: 'Channel', trend: 'Trend', hline: 'Horiz.', vline: 'Vertical', ladder: 'Ladder',
    entry: 'Entry', circle: 'Circle', triangle: 'Triangle', buy: 'Buy', sell: 'Sell', pos: 'Position' };
  // The add grid: every kind once, except Position, which comes as a buy and a
  // sell (user, 2026-12-08: "Add a Buy/Sell choice when placing a Position").
  // Both add `kind: 'pos'`; `dir` picks which side the target and stop start on.
  const DRAW_GRID = Object.keys(DRAW_TOOL_INFO).flatMap(kind => kind !== 'pos'
    ? [{ kind, label: DRAW_TOOL_INFO[kind][0], icon: DRAW_TOOL_INFO[kind][1], short: TOOL_SHORT[kind] }]
    : [{ kind, dir: 'buy', label: 'Buy position', icon: TOOL_POS_BUY, short: 'Buy pos.' },
       { kind, dir: 'sell', label: 'Sell position', icon: TOOL_POS_SELL, short: 'Sell pos.' }]);
  const CHEVRON = up => `<svg class="reel-draw-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="${up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg>`;
  const keyOf = name => chKey(name, getTimeframe());
  // The tool grid shows while adding: nothing selected, or "+" pressed.
  function drawAdding(name) { const d = activeChannel(name); return !d || drawAddOpen.get(keyOf(name)) === d; }
  function drawTabsFor(d) {
    // A Position opens on its own tab: its numbers are what it is edited for.
    if (d.kind === 'pos') return [['pos', 'Position'], ['show', 'Show on']];
    const t = [['style', 'Style']];
    if (DRAW_FILLABLE.has(d.kind)) t.push(['fill', 'Fill']);
    t.push(['show', 'Show on']);
    if (d.kind === 'ladder') t.push(['ladder', 'Ladder']);
    return t;
  }
  // A ladder opens on its own tab (its switches are what a ladder is edited
  // for); everything else on Style. Then the last tab used for that kind.
  function drawTab(d) {
    const want = drawTabByKind.get(d.kind) || (d.kind === 'ladder' ? 'ladder' : d.kind === 'pos' ? 'pos' : 'style');
    const tabs = drawTabsFor(d);
    return tabs.some(([k]) => k === want) ? want : tabs[0][0];
  }
  function drawSetTab(name, tab) {
    const d = activeChannel(name);
    if (d) drawTabByKind.set(d.kind, tab);
    drawAddOpen.delete(keyOf(name));
  }
  // Opening Draw starts on the tools (adding is what Draw is opened for most);
  // the selected drawing's tabs are one tap away.
  function drawStartAdding(name) {
    const d = activeChannel(name);
    if (d) drawAddOpen.set(keyOf(name), d); else drawAddOpen.delete(keyOf(name));
  }
  function drawToggleAdd(name) {
    const k = keyOf(name), d = activeChannel(name);
    if (!d || drawAddOpen.get(k) === d) drawAddOpen.delete(k); else drawAddOpen.set(k, d);
  }
  function drawSelectedKind(name) {
    const d = activeChannel(name);
    return d ? (d.side || d.kind) : '';
  }
  function reelDrawStripHtml(name) {
    const collapsed = drawToolsCollapsed.has(keyOf(name));
    const drawing = activeChannel(name), locked = !!(drawing && drawing.locked);
    // A Position's fold control reads "Adjust" (user, 2026-12-08: "The
    // adjustments for this tool are hard to find"): on a phone every other
    // drawing's name gives way to its icon.
    const isPos = !!(drawing && drawing.kind === 'pos');
    const [label, icon] = isPos ? ['Adjust', TOOL_POS] : DRAW_TOOL_INFO[drawSelectedKind(name)] || ['Drawing', TOOL_CHANNEL];
    const toggle = isPos ? (collapsed ? 'Adjust this position' : 'Fold the position settings') : collapsed ? 'Expand drawing tools' : 'Collapse drawing tools';
    const lockLabel = locked ? 'Unlock this drawing' : 'Lock this drawing';
    // The drawing's name doubles as the fold: one control instead of two.
    return `<button class="reel-tool reel-draw-current reel-draw-fold${isPos ? ' is-pos' : ''}" data-act="draw-tools-toggle" data-name="${name}" aria-label="${toggle}" title="${label}" aria-expanded="${!collapsed}">${icon}<span>${label}</span>${CHEVRON(collapsed)}</button>
      <button class="reel-tool reel-draw-lock${locked ? ' on' : ''}" data-act="draw-lock" data-name="${name}" aria-label="${lockLabel}" title="${lockLabel}" aria-pressed="${locked}"${drawing ? '' : ' disabled'}>${locked ? ICON_LOCK : ICON_UNLOCK}</button>
      <button class="reel-tool reel-draw-act" data-act="draw-dup" data-name="${name}" aria-label="Duplicate this drawing" title="Duplicate"${drawing ? '' : ' disabled'}>${ICON_COPY}</button>
      <button class="reel-tool reel-draw-act reel-tool-del" data-act="draw-delete" data-name="${name}" aria-label="Delete this drawing" title="Delete"${drawing ? '' : ' disabled'}>${ICON_TRASH}</button>
      <button class="reel-tool reel-hist" data-act="draw-undo" data-name="${name}" aria-label="Undo drawing" title="Undo"${drawCanStep(name, -1) ? '' : ' disabled'}>${ICON_UNDO}</button>
      <button class="reel-tool reel-hist" data-act="draw-redo" data-name="${name}" aria-label="Redo drawing" title="Redo"${drawCanStep(name, 1) ? '' : ' disabled'}>${ICON_REDO}</button>
      <button class="reel-tool reel-draw-done" data-act="draw-done" data-name="${name}">Done</button>`;
  }
  function reelToolbarHtml(name, edit) {
    const collapsed = drawToolsCollapsed.has(keyOf(name));
    return `<div class="reel-toolbar reel-draw-compact${collapsed ? ' is-collapsed' : ''}" data-tools${edit ? '' : ' hidden'}>
      <div class="reel-draw-strip" data-draw-strip>${reelDrawStripHtml(name)}</div>
      <div class="reel-draw-body" data-draw-body${collapsed ? ' hidden' : ''}>
        <div class="reel-props" data-props${edit && channelsFor(name).length ? '' : ' hidden'}>${reelPropsHtml(name)}</div>
        <div class="reel-tools-row reel-tools-grid" role="group" aria-label="Drawing tools" data-draw-tools${drawAdding(name) ? '' : ' hidden'}>${DRAW_GRID.map(({ kind, dir, label, icon, short }) =>
          `<button class="reel-tool" data-act="channel-add" data-kind="${kind}"${dir ? ` data-dir="${dir}"` : ''} data-name="${name}" title="${label}" aria-label="Add ${label.toLowerCase()}">${icon}<span>${short}</span></button>`).join('')}</div>
      </div>
    </div>`;
  }
  function reelSyncToolbar(root, name) {
    const toolbar = root && root.querySelector('[data-tools]');
    if (!toolbar) return;
    const collapsed = drawToolsCollapsed.has(keyOf(name));
    toolbar.classList.toggle('is-collapsed', collapsed);
    const body = toolbar.querySelector('[data-draw-body]');
    if (body) body.hidden = collapsed;
    const strip = toolbar.querySelector('[data-draw-strip]');
    const html = reelDrawStripHtml(name);
    if (strip && strip._html !== html) { strip.innerHTML = html; strip._html = html; }
    const tools = toolbar.querySelector('[data-draw-tools]');
    if (tools) tools.hidden = !drawAdding(name);
  }

  // Properties of the ONE selected drawing — colour, lock, delete. Every button
  // acts on that drawing only; tap another line to move the bar to it.
  function reelPropsHtml(name) {
    const d = activeChannel(name);
    if (!d) return '';
    // Fill, Show on and the ladder switches each have a tab of their own.
    const fillable = DRAW_FILLABLE.has(d.kind), fillOn = fillable && !!d.fillOn;
    const fc = drawFillColor(d), fa = drawFillA(d);
    const dots = (act, sel, anyAct) => DRAW_COLORS.map(c =>
        `<button class="reel-tool reel-swatch${c === sel ? ' on' : ''}" data-act="${act}" data-color="${c}" data-name="${name}" aria-label="Colour" style="--sw:${c}"><i></i></button>`).join('')
      + `<label class="reel-swatch reel-swatch-any${DRAW_COLORS.includes(sel) ? '' : ' on'}" title="Any colour" style="--sw:${sel}"><i></i>`
      + `<input type="color" value="${sel}" data-act="${anyAct}" data-name="${name}" aria-label="Pick any colour"></label>`;
    // Fill tab: a switch first; colour + strength only once it is on.
    let fill = '';
    if (fillable) {
      fill = `<button class="reel-tool reel-grid-switch reel-fill-switch${fillOn ? ' on' : ''}" data-act="draw-fill-toggle" data-name="${name}" role="switch" aria-checked="${fillOn}"><span>Background</span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
      if (fillOn) {
        fill += `<div class="reel-style-cols">${dots('draw-fill-color', fc, 'draw-any-fill')}</div>`
          + `<label class="reel-ov-row reel-fill-a"><span>Strength</span><input type="range" min="${FILL_MIN}" max="${FILL_MAX}" step="1" value="${fa}" data-act="draw-fill-a" data-name="${name}" aria-label="Background strength" style="accent-color:${fc};--sw:${fc}"><b>${Math.round(fa / FILL_MAX * 100)}%</b></label>`;
      }
    }
    // Line style: dotted or dashed — channels (user, 2026-09-27) and ladders
    // (user, 2026-11-06: dashed starts on Thin). New ones start dashed
    // (user, 2026-11-17).
    const dashSvg = dash => `<svg width="26" height="10" viewBox="0 0 26 10"><line x1="2" y1="5" x2="24" y2="5" stroke="currentColor" stroke-width="3" stroke-linecap="butt" stroke-dasharray="${dash ? '7 4' : '2 2.5'}"/></svg>`;
    const lineStyle = d.kind !== 'channel' && d.kind !== 'ladder' ? '' : `<span class="reel-dash-seg" role="group" aria-label="Line style">`
      + `<button class="reel-tool reel-dash-btn${d.dash ? '' : ' on'}" data-act="draw-dash" data-v="0" data-name="${name}" aria-pressed="${!d.dash}" aria-label="Dotted lines" title="Dotted">${dashSvg(false)}</button>`
      + `<button class="reel-tool reel-dash-btn${d.dash ? ' on' : ''}" data-act="draw-dash" data-v="1" data-name="${name}" aria-pressed="${!!d.dash}" aria-label="Dashed lines" title="Dashed">${dashSvg(true)}</button>`
      + `</span>`
      // Ten divisions on / off (user, 2026-10-21). Off is the default.
      + (d.kind !== 'channel' ? '' : `<button class="reel-tool reel-grid-switch reel-fill-switch reel-div-switch${d.div ? ' on' : ''}" data-act="draw-div" data-name="${name}" role="switch" aria-checked="${!!d.div}" aria-label="Ten divisions" title="10 divisions"><span>10 steps</span><i class="reel-ov-knob" aria-hidden="true"></i></button>`)
      // Direction arrow on / off (user, 2026-12-01). Off is the default.
      + (d.kind !== 'channel' ? '' : `<button class="reel-tool reel-grid-switch reel-fill-switch reel-div-switch reel-arrow-switch${d.arrow ? ' on' : ''}" data-act="draw-arrow" data-name="${name}" role="switch" aria-checked="${!!d.arrow}" aria-label="Direction arrow" title="Direction arrow"><span>Arrow</span><i class="reel-ov-knob" aria-hidden="true"></i></button>`);
    // The ladder alone gets a "%" switch: show or hide its 0%–100% labels
    // (user, 2026-09-15). Off is the default for a new ladder since 2026-11-01.
    const pct = d.kind === 'ladder'
      ? `<button class="reel-tool reel-tool-pct${d.hideLabels ? '' : ' on'}" data-act="draw-labels" data-name="${name}" aria-pressed="${!d.hideLabels}" aria-label="${d.hideLabels ? 'Show percentages' : 'Hide percentages'}" title="${d.hideLabels ? 'Show %' : 'Hide %'}">%</button>`
        // The actual price move of each gap, in its middle (user, 2026-11-06). Off by default.
        + `<button class="reel-tool reel-tool-pct reel-tool-moves${d.moves ? ' on' : ''}" data-act="draw-moves" data-name="${name}" aria-pressed="${!!d.moves}" aria-label="${d.moves ? 'Hide the actual % move of each gap' : 'Show the actual % move of each gap'}" title="Actual % move per gap">Move %</button>`
        // Phone alerts on this ladder's lines, Daily and 1H steps (2026-11-03).
        + `<button class="reel-tool reel-tool-pct reel-tool-alert${d.alert ? ' on' : ''}" data-act="draw-alert" data-name="${name}" aria-pressed="${!!d.alert}" aria-label="${d.alert ? 'Stop alerts on these lines' : 'Alert me when price reaches these lines'}" title="Alert">🔔 Alert</button>`
        // Blue glow while selected, off by default (user, 2026-11-01).
        + `<button class="reel-tool reel-tool-pct reel-tool-glow${d.glow ? ' on' : ''}" data-act="draw-glow" data-name="${name}" aria-pressed="${!!d.glow}" aria-label="${d.glow ? 'Turn the blue glow off' : 'Turn the blue glow on'}" title="Glow">Glow</button>`
        // Frame the price scale from zero, to set the ladder on 0 (user, 2026-11-01).
        + `<button class="reel-tool reel-tool-pct reel-tool-zero${zeroShown(name) ? ' on' : ''}" data-act="chart-zero" data-name="${name}" aria-pressed="${zeroShown(name)}" aria-label="${zeroShown(name) ? 'Back to the normal price scale' : 'Show the price scale down to zero'}" title="Show 0">0</button>`
        // Reverse the numbering: 0% at the top, 100% at the bottom (user, 2026-09-25).
        + `<button class="reel-tool reel-tool-pct${d.reverse ? ' on' : ''}" data-act="draw-reverse" data-name="${name}" aria-pressed="${!!d.reverse}" aria-label="${d.reverse ? 'Number the percentages from the bottom' : 'Number the percentages from the top'}" title="Reverse %">%⇅</button>`
        // Stack a copy of the ladder above / below, or take one away.
        + `<span class="reel-stack" role="group" aria-label="Stack ladder">`
        + `<button class="reel-tool reel-stack-btn" data-act="draw-stack" data-dir="up" data-d="1" data-name="${name}" title="Build another block above" aria-label="Build another block above">+▲</button>`
        + `<button class="reel-tool reel-stack-btn" data-act="draw-stack" data-dir="down" data-d="1" data-name="${name}" title="Build another block below" aria-label="Build another block below">+▼</button>`
        + `</span>`
      : '';
    const weight = `<span class="reel-dash-seg reel-weight-seg" role="group" aria-label="Line thickness">`
      + root.SwingPulseModules.chartReadability.levels.map(([v, label]) => {
        const on = root.SwingPulseModules.chartReadability.drawingLevel(d) === v;
        return `<button class="reel-tool reel-weight-btn${on ? ' on' : ''}" data-act="draw-weight" data-v="${v}" data-name="${name}" aria-pressed="${on}" aria-label="${label} lines">${label}</button>`;
      }).join('') + '</span>';
    // Buy/Sell markers: run the line to the chart's left / right edge.
    const ext = d.kind === 'entry' && d.side
      ? `<button class="reel-tool reel-tool-pct${d.extL ? ' on' : ''}" data-act="draw-ext" data-dir="L" data-name="${name}" aria-pressed="${!!d.extL}" aria-label="Extend the line left" title="Extend left">⟵</button>`
        + `<button class="reel-tool reel-tool-pct${d.extR ? ' on' : ''}" data-act="draw-ext" data-dir="R" data-name="${name}" aria-pressed="${!!d.extR}" aria-label="Extend the line right" title="Extend right">⟶</button>`
      : '';
    // Show on: the timeframes this drawing appears on (user, 2026-10-19).
    // Its own chart only is the default; at least one stays on.
    const own = getTimeframe(), shown = new Set(drawShownTfs(d, own));
    const showOn = `<div class="reel-draw-tfs" role="group" aria-label="Show on timeframes">`
      + chartTfs().map(tf => {
        const on = shown.has(tf), last = on && shown.size === 1;
        return `<button class="reel-tool reel-tool-pct${on ? ' on' : ''}" data-act="draw-tfs" data-tf="${tf}" data-name="${name}"${tf === own ? ' data-own="1"' : ''} aria-pressed="${on}" aria-label="${on ? 'Hide on' : 'Show on'} ${tf}"${last ? ' disabled' : ''}>${tf}</button>`;
      }).join('') + `</div>`;
    const less = d.kind !== 'ladder' ? '' : `<span class="reel-stack" role="group" aria-label="Remove ladder stacks">`
      + `<button class="reel-tool reel-stack-btn" data-act="draw-stack" data-dir="up" data-d="-1" data-name="${name}" aria-label="Remove a stack above"${ladderStack(d, 'up') ? '' : ' disabled'}>−▲</button>`
      + `<button class="reel-tool reel-stack-btn" data-act="draw-stack" data-dir="down" data-d="-1" data-name="${name}" aria-label="Remove a stack below"${ladderStack(d, 'down') ? '' : ' disabled'}>−▼</button></span>`;
    // Glow colour (user, 2026-11-01), shown while the ladder's glow is on.
    const gc = d.glowColor || '#2563eb';
    const glowRow = d.kind === 'ladder' && d.glow
      ? `<div class="reel-style-cols reel-glow-cols" aria-label="Glow colour">${dots('draw-glow-color', gc, 'draw-any-glow')}</div>` : '';
    const adding = drawAdding(name), tab = drawTab(d);
    const tabs = `<div class="reel-draw-tabs" role="tablist" aria-label="Drawing settings">`
      + drawTabsFor(d).map(([k, label]) => {
        const on = !adding && k === tab;
        return `<button class="reel-draw-tab${on ? ' on' : ''}" role="tab" data-act="draw-tab" data-tab="${k}" data-name="${name}" aria-selected="${on}">${label}</button>`;
      }).join('')
      + `<button class="reel-tool reel-draw-add${adding ? ' on' : ''}" data-act="draw-add" data-name="${name}" aria-pressed="${adding}" aria-label="Add a drawing" title="Add a drawing"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></div>`;
    if (adding) return tabs;
    // One tab's controls at a time, so the panel stays short and the drawing
    // being edited stays in view above it.
    const body = {
      style: weight + lineStyle + ext,
      fill,
      show: showOn,
      ladder: pct + less,
      pos: d.kind === 'pos' && posPropsHtml ? posPropsHtml(d, name) : '',
    }[tab];
    return `${tabs}<div class="reel-props-main reel-tab-${tab}" role="tabpanel">${body}</div>${tab === 'ladder' ? glowRow : ''}`;
  }


    return { collapsed: drawToolsCollapsed, addOpen: drawAddOpen, adding: drawAdding, setTab: drawSetTab, toggleAdd: drawToggleAdd, startAdding: drawStartAdding, stripHtml: reelDrawStripHtml, html: reelToolbarHtml, sync: reelSyncToolbar, propsHtml: reelPropsHtml };
  }
  const api = Object.freeze({create});
  (root.SwingPulseModules ||= {}).drawingToolbar = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
