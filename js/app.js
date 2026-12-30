/* ==========================================================================
   2. APPLICATION STATE & PERSISTENCE
   ========================================================================== */
const state = {
  view: 'graph',            // 'graph' | 'matrix' | 'mirror'
  groupBy: 'part',          // 'part' | 'pillar' | 'organ' | 'tier' | 'majority' | 'justiciability' | 'schedule' | 'borrowedFrom' | 'yield'
  selectedId: 'a32',
  expandedGroups: new Set(['Part III', 'Part V']),
  recallMode: 'study',      // 'study' | 'hide-title' | 'hide-num'
  highYieldOnly: false,
  reviseOnly: false,
  activeRelations: new Set(['parallel', 'checks', 'conflict', 'schedule', 'amendment']),
  mastery: JSON.parse(localStorage.getItem('samvidhan_mastery_v1') || '{}'),
  transform: { x: 80, y: 40, k: 0.92 },
  isDragging: false,
  dragStart: { x: 0, y: 0 },
  currentGroups: []
};

function saveMastery() {
  try { localStorage.setItem('samvidhan_mastery_v1', JSON.stringify(state.mastery)); } catch (e) {}
  updateMasteryMeter();
}

function getMastery(id) {
  return state.mastery[id] || 'unseen';
}

function updateMasteryMeter() {
  const total = ARTICLES.length;
  const mastered = ARTICLES.filter(a => getMastery(a.id) === 'mastered').length;
  const pct = Math.round((mastered / total) * 100);
  document.getElementById('mastery-pct').textContent = `${pct}% (${mastered}/${total})`;
  document.getElementById('mastery-fill').style.width = `${pct}%`;
}

/* ==========================================================================
   3. GROUPING & FILTERING ENGINE (9 PARENT PARAMETERS)
   ========================================================================== */
function getFilteredArticles() {
  return ARTICLES.filter(a => {
    if (state.highYieldOnly && a.yield !== 'High') return false;
    if (state.reviseOnly && getMastery(a.id) !== 'revise') return false;
    return true;
  });
}

function computeGroups() {
  const list = getFilteredArticles();
  const map = new Map();

  if (state.groupBy === 'schedule') {
    Object.entries(SCHEDULES_META).forEach(([sid, meta]) => {
      map.set(sid, { id: sid, name: `${meta.name}: ${meta.title}`, subtitle: meta.articles, items: [] });
    });
    list.forEach(a => {
      if (a.schedules && a.schedules.length) {
        a.schedules.forEach(sid => {
          if (map.has(sid)) map.get(sid).items.push(a);
        });
      }
    });
    return Array.from(map.values()).filter(g => g.items.length > 0);
  }

  if (state.groupBy === 'part') {
    PARTS_META.forEach(p => {
      map.set(p.id, { id: p.id, name: p.name, subtitle: p.range, items: [] });
    });
    list.forEach(a => {
      if (map.has(a.part)) map.get(a.part).items.push(a);
    });
    return Array.from(map.values()).filter(g => g.items.length > 0);
  }

  list.forEach(a => {
    const key = a[state.groupBy] || 'Other';
    if (!map.has(key)) {
      map.set(key, { id: key, name: key, subtitle: '', items: [] });
    }
    map.get(key).items.push(a);
  });

  const groups = Array.from(map.values());
  if (state.groupBy === 'yield') {
    const order = { 'High': 1, 'Medium': 2, 'Reference': 3 };
    groups.sort((x, y) => (order[x.id] || 9) - (order[y.id] || 9));
  }
  return groups;
}

/* ==========================================================================
   4. LEFT TREE NAVIGATOR & SEARCH
   ========================================================================== */
function renderTree() {
  const container = document.getElementById('tree-container');
  const groups = state.currentGroups;
  container.innerHTML = '';

  if (!groups.length) {
    container.innerHTML = '<div style="padding:16px;color:var(--text-muted);text-align:center;">No articles match current filters.</div>';
    return;
  }

  groups.forEach(g => {
    const isExpanded = state.expandedGroups.has(g.id);
    const masteredCnt = g.items.filter(i => getMastery(i.id) === 'mastered').length;

    const div = document.createElement('div');
    div.className = `tree-group ${isExpanded ? 'expanded' : ''}`;

    const head = document.createElement('div');
    head.className = 'tree-group-header';
    head.innerHTML = `
      <div class="tree-group-title">
        <span style="font-size:10px;color:var(--text-muted);">${isExpanded ? '▾' : '▸'}</span>
        <span class="tree-group-name" title="${g.name}">${g.name}</span>
      </div>
      <span class="tree-count" title="${masteredCnt} mastered">${g.items.length}</span>
    `;
    head.onclick = () => {
      if (state.expandedGroups.has(g.id)) state.expandedGroups.delete(g.id);
      else state.expandedGroups.add(g.id);
      renderAll();
    };

    const children = document.createElement('div');
    children.className = 'tree-children';
    g.items.forEach(a => {
      const node = document.createElement('div');
      node.className = `tree-node ${state.selectedId === a.id ? 'selected' : ''}`;
      const st = getMastery(a.id);
      const artText = state.recallMode === 'hide-num' ? 'Art. ???' : a.article;
      const lblText = state.recallMode === 'hide-title' ? '••••••••••' : a.title;
      node.innerHTML = `
        <span class="tree-node-art">${artText}</span>
        <span class="tree-node-lbl">${lblText}</span>
        <span class="status-dot status-${st}"></span>
      `;
      node.onclick = () => selectArticle(a.id, true);
      children.appendChild(node);
    });

    div.appendChild(head);
    div.appendChild(children);
    container.appendChild(div);
  });
}

// Fuzzy Search (Supports exact numbers 1–395, sub-articles like 243D, 334A, Schedules, Amendments)
function searchArticles(query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const numMatch = q.match(/^(\d{1,3})([a-z]{0,2})$/);
  const qNum = numMatch ? parseInt(numMatch[1], 10) : null;

  return ARTICLES.map(a => {
    let score = 0;
    const artLow = a.article.toLowerCase();
    const titleLow = a.title.toLowerCase();
    const essLow = a.essence.toLowerCase();
    const partLow = a.part.toLowerCase();
    const amendsLow = a.amendments.join(' ').toLowerCase();
    const schedsLow = a.schedules.map(s => SCHEDULES_META[s] ? SCHEDULES_META[s].name + ' ' + SCHEDULES_META[s].title : '').join(' ').toLowerCase();

    if (artLow.includes(q)) score += 100;
    if (qNum !== null && qNum >= a.numStart && qNum <= a.numEnd && a.numStart > 0) score += 90;
    if (titleLow.includes(q)) score += 60;
    if (partLow.includes(q)) score += 30;
    if (schedsLow.includes(q)) score += 45;
    if (amendsLow.includes(q)) score += 40;
    if (essLow.includes(q)) score += 20;
    return { article: a, score };
  })
  .filter(x => x.score > 0)
  .sort((a, b) => b.score - a.score)
  .slice(0, 12);
}

/* ==========================================================================
   5. VIEW 1: INTERACTIVE SVG SEMANTIC GRAPH ENGINE
   ========================================================================== */
function renderGraph() {
  const vp = document.getElementById('graph-viewport');
  vp.innerHTML = '';

  const groups = state.currentGroups;
  const rootPos = { x: 40, y: 0 };
  const groupX = 300;
  const articleX = 620;

  let curY = 40;
  const groupNodes = [];
  const articleNodes = [];
  const articlePosMap = {};

  groups.forEach(g => {
    const isExp = state.expandedGroups.has(g.id);
    const startY = curY;
    if (isExp && g.items.length) {
      g.items.forEach(a => {
        const ay = curY;
        articleNodes.push({ data: a, x: articleX, y: ay, groupId: g.id });
        articlePosMap[a.id] = { x: articleX, y: ay };
        curY += 46;
      });
      const midY = (startY + (curY - 46)) / 2;
      groupNodes.push({ data: g, x: groupX, y: midY, expanded: true });
      curY += 18;
    } else {
      groupNodes.push({ data: g, x: groupX, y: curY, expanded: false });
      curY += 48;
    }
  });

  rootPos.y = groupNodes.length ? (groupNodes[0].y + groupNodes[groupNodes.length - 1].y) / 2 : 120;

  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  // Layer 1: Structural Hierarchy Edges
  const edgeLayer = mk('g', { id: 'edge-layer' });
  groupNodes.forEach(gn => {
    const path = mk('path', {
      d: `M ${rootPos.x + 170} ${rootPos.y} C ${rootPos.x + 235} ${rootPos.y}, ${gn.x - 65} ${gn.y}, ${gn.x} ${gn.y}`,
      fill: 'none',
      stroke: gn.expanded ? 'var(--accent-gold)' : 'var(--border-strong)',
      'stroke-width': gn.expanded ? 1.8 : 1.1,
      opacity: gn.expanded ? 0.75 : 0.45
    });
    edgeLayer.appendChild(path);
  });

  articleNodes.forEach(an => {
    const parent = groupNodes.find(g => g.data.id === an.groupId);
    if (!parent) return;
    const isSel = an.data.id === state.selectedId;
    const path = mk('path', {
      d: `M ${parent.x + 210} ${parent.y} C ${parent.x + 265} ${parent.y}, ${an.x - 55} ${an.y}, ${an.x} ${an.y}`,
      fill: 'none',
      stroke: isSel ? 'var(--accent-gold)' : 'var(--border-strong)',
      'stroke-width': isSel ? 2.2 : 1.1,
      opacity: isSel ? 0.95 : 0.5
    });
    edgeLayer.appendChild(path);
  });
  vp.appendChild(edgeLayer);

  // Layer 2: Cross-Relation Semantic Arcs (between visible articles)
  const relLayer = mk('g', { id: 'rel-layer' });
  const drawnPairs = new Set();
  articleNodes.forEach(an => {
    const a = an.data;
    (a.relations || []).forEach(rel => {
      if (!state.activeRelations.has(rel.type)) return;
      const targetPos = articlePosMap[rel.to];
      if (!targetPos) return;
      const pairKey = [a.id, rel.to, rel.type].sort().join('|');
      if (drawnPairs.has(pairKey)) return;
      drawnPairs.add(pairKey);

      const isFocus = (a.id === state.selectedId || rel.to === state.selectedId);
      const x1 = an.x + 240;
      const y1 = an.y;
      const x2 = targetPos.x + 240;
      const y2 = targetPos.y;
      const dist = Math.abs(y2 - y1);
      const curve = Math.min(260, 50 + dist * 0.35);
      const color = RELATION_COLORS[rel.type] || '#94a3b8';

      const arc = mk('path', {
        d: `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 + curve} ${y2}, ${x2} ${y2}`,
        fill: 'none',
        stroke: color,
        'stroke-width': isFocus ? 2.6 : 1.2,
        'stroke-dasharray': isFocus ? 'none' : '4 3',
        opacity: isFocus ? 0.95 : 0.28,
        'marker-end': isFocus ? `url(#arrow-${rel.type === 'parallel' ? 'cyan' : rel.type === 'checks' ? 'amber' : rel.type === 'conflict' ? 'rose' : rel.type === 'schedule' ? 'violet' : 'emerald'})` : ''
      });
      relLayer.appendChild(arc);
    });
  });
  vp.appendChild(relLayer);

  // Layer 3: Root Node
  const rootG = mk('g', { transform: `translate(${rootPos.x}, ${rootPos.y - 24})`, style: 'cursor:pointer;' });
  rootG.appendChild(mk('rect', { width: 170, height: 48, rx: 10, fill: 'var(--bg-panel)', stroke: 'var(--accent-gold)', 'stroke-width': 2 }));
  const rt1 = mk('text', { x: 85, y: 21, 'text-anchor': 'middle', fill: 'var(--accent-gold)', 'font-family': 'var(--font-serif)', 'font-weight': 700, 'font-size': 13 });
  rt1.textContent = 'Constitution of India';
  const rt2 = mk('text', { x: 85, y: 37, 'text-anchor': 'middle', fill: 'var(--text-secondary)', 'font-size': 10 });
  rt2.textContent = `${ARTICLES.length} Bare Act Nodes · 12 Sch.`;
  rootG.appendChild(rt1); rootG.appendChild(rt2);
  rootG.onclick = () => selectArticle('preamble', false);
  vp.appendChild(rootG);

  // Layer 4: Parent Group Nodes
  groupNodes.forEach(gn => {
    const g = gn.data;
    const gg = mk('g', { transform: `translate(${gn.x}, ${gn.y - 18})`, style: 'cursor:pointer;' });
    gg.appendChild(mk('rect', {
      width: 210, height: 36, rx: 8,
      fill: gn.expanded ? 'var(--bg-panel-elev)' : 'var(--bg-panel)',
      stroke: gn.expanded ? 'var(--accent-gold)' : 'var(--border-strong)',
      'stroke-width': gn.expanded ? 1.6 : 1
    }));
    const t = mk('text', { x: 10, y: 22, fill: 'var(--text-primary)', 'font-weight': 600, 'font-size': 11.5 });
    const label = g.name.length > 26 ? g.name.slice(0, 25) + '…' : g.name;
    t.textContent = `${gn.expanded ? '▾' : '▸'} ${label}`;
    const c = mk('text', { x: 198, y: 22, 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-family': 'var(--font-mono)', 'font-size': 10 });
    c.textContent = g.items.length;
    gg.appendChild(t); gg.appendChild(c);
    gg.onclick = () => {
      if (state.expandedGroups.has(g.id)) state.expandedGroups.delete(g.id);
      else state.expandedGroups.add(g.id);
      renderAll();
    };
    vp.appendChild(gg);
  });

  // Layer 5: Article Nodes
  articleNodes.forEach(an => {
    const a = an.data;
    const isSel = a.id === state.selectedId;
    const st = getMastery(a.id);
    const stColor = st === 'mastered' ? '#34d399' : st === 'revise' ? '#fb7185' : '#64748b';

    const ag = mk('g', { transform: `translate(${an.x}, ${an.y - 17})`, style: 'cursor:pointer;' });
    ag.appendChild(mk('rect', {
      width: 240, height: 34, rx: 7,
      fill: isSel ? 'var(--bg-hover)' : 'var(--bg-card)',
      stroke: isSel ? 'var(--accent-gold)' : 'var(--border-strong)',
      'stroke-width': isSel ? 2.2 : 1
    }));
    // Left status stripe
    ag.appendChild(mk('rect', { x: 0, y: 0, width: 4, height: 34, rx: 2, fill: stColor }));

    const artLbl = (state.recallMode === 'hide-num' && !isSel) ? 'Art. ???' : a.article;
    const titleStr = (state.recallMode === 'hide-title' && !isSel) ? 'Click to reveal provision' : (a.title.length > 26 ? a.title.slice(0, 25) + '…' : a.title);

    const t1 = mk('text', { x: 11, y: 14, fill: 'var(--accent-gold)', 'font-family': 'var(--font-mono)', 'font-weight': 700, 'font-size': 10.5 });
    t1.textContent = artLbl;
    const t2 = mk('text', { x: 11, y: 27, fill: 'var(--text-primary)', 'font-size': 10.5 });
    t2.textContent = titleStr;

    ag.appendChild(t1); ag.appendChild(t2);
    ag.onclick = () => selectArticle(a.id, false);
    vp.appendChild(ag);
  });

  applyTransform();
}

function applyTransform() {
  const vp = document.getElementById('graph-viewport');
  vp.setAttribute('transform', `translate(${state.transform.x}, ${state.transform.y}) scale(${state.transform.k})`);
}

function fitGraphView() {
  const svg = document.getElementById('graph-svg');
  const vp = document.getElementById('graph-viewport');
  try {
    const bbox = vp.getBBox();
    if (!bbox.width || !bbox.height) return;
    const rect = svg.getBoundingClientRect();
    const pad = 40;
    const k = Math.min(1.15, Math.max(0.35, Math.min((rect.width - pad * 2) / bbox.width, (rect.height - pad * 2) / bbox.height)));
    state.transform.k = k;
    state.transform.x = (rect.width - bbox.width * k) / 2 - bbox.x * k;
    state.transform.y = (rect.height - bbox.height * k) / 2 - bbox.y * k;
    applyTransform();
  } catch (e) {}
}

/* ==========================================================================
   6. VIEW 2: CONSTITUTIONAL ARCHITECTURE MATRIX (WITH LIVE SVG ARCS)
   ========================================================================== */
function renderMatrix() {
  const grid = document.getElementById('matrix-grid');
  grid.innerHTML = '';
  const groups = state.currentGroups;

  const selArt = ARTICLE_MAP[state.selectedId];
  const relatedIds = new Set((selArt?.relations || []).filter(r => state.activeRelations.has(r.type)).map(r => r.to));

  groups.forEach(g => {
    const card = document.createElement('div');
    card.className = 'matrix-group-card';
    card.innerHTML = `
      <div class="matrix-group-head">
        <div class="matrix-group-name">${g.name}</div>
        <span class="tree-count">${g.items.length}</span>
      </div>
    `;
    const tiles = document.createElement('div');
    tiles.className = 'matrix-tiles';

    g.items.forEach(a => {
      const tile = document.createElement('div');
      const isSel = a.id === state.selectedId;
      const isRel = relatedIds.has(a.id);
      tile.className = `matrix-tile ${isSel ? 'selected' : ''} ${isRel ? 'related-highlight' : ''}`;
      tile.dataset.id = a.id;

      const blurNum = state.recallMode === 'hide-num' && !isSel ? 'recall-blur' : '';
      const blurTitle = state.recallMode === 'hide-title' && !isSel ? 'recall-blur' : '';
      const st = getMastery(a.id);

      tile.innerHTML = `
        <div class="tile-top">
          <span class="tile-art ${blurNum}">${a.article}</span>
          <span class="status-dot status-${st}"></span>
        </div>
        <div class="tile-title ${blurTitle}">${a.title}</div>
      `;
      tile.onclick = () => selectArticle(a.id, false);
      tiles.appendChild(tile);
    });

    card.appendChild(tiles);
    grid.appendChild(card);
  });

  requestAnimationFrame(drawMatrixArcs);
}

function drawMatrixArcs() {
  const svg = document.getElementById('matrix-arc-svg');
  const wrap = document.getElementById('matrix-wrap');
  if (!svg || !wrap || state.view !== 'matrix') return;
  svg.innerHTML = '';

  const selArt = ARTICLE_MAP[state.selectedId];
  if (!selArt) return;
  const wrapRect = wrap.getBoundingClientRect();
  const srcEl = wrap.querySelector(`.matrix-tile[data-id="${selArt.id}"]`);
  if (!srcEl) return;
  const sr = srcEl.getBoundingClientRect();
  const x1 = sr.left - wrapRect.left + sr.width / 2;
  const y1 = sr.top - wrapRect.top + sr.height / 2;

  const ns = 'http://www.w3.org/2000/svg';
  (selArt.relations || []).forEach(rel => {
    if (!state.activeRelations.has(rel.type)) return;
    const dstEl = wrap.querySelector(`.matrix-tile[data-id="${rel.to}"]`);
    if (!dstEl) return;
    const dr = dstEl.getBoundingClientRect();
    const x2 = dr.left - wrapRect.left + dr.width / 2;
    const y2 = dr.top - wrapRect.top + dr.height / 2;
    const mx = (x1 + x2) / 2;
    const my = Math.min(y1, y2) - 45;

    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', RELATION_COLORS[rel.type] || '#22d3ee');
    p.setAttribute('stroke-width', '2.4');
    p.setAttribute('opacity', '0.85');
    svg.appendChild(p);
  });
}

/* ==========================================================================
   7. VIEW 3: UNION <-> STATE PARALLEL MIRROR
   ========================================================================== */
function renderMirror() {
  const container = document.getElementById('mirror-container');
  container.innerHTML = `
    <div class="mirror-header">
      <div class="mirror-col-title" style="color:var(--accent-gold);">Part V · Union Government</div>
      <div style="display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--text-muted);font-weight:700;">PARALLEL</div>
      <div class="mirror-col-title" style="color:var(--accent-cyan);">Part VI · State Government</div>
    </div>
  `;

  MIRROR_PAIRS.forEach(pair => {
    const u = ARTICLE_MAP[pair.union];
    const s = ARTICLE_MAP[pair.state];
    if (!u || !s) return;

    const row = document.createElement('div');
    row.className = 'mirror-row';

    const mkCard = (a) => {
      const isSel = a.id === state.selectedId;
      const blurNum = state.recallMode === 'hide-num' && !isSel ? 'recall-blur' : '';
      const blurTitle = state.recallMode === 'hide-title' && !isSel ? 'recall-blur' : '';
      return `
        <div class="mirror-card ${isSel ? 'selected' : ''}" data-id="${a.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
            <span class="tile-art ${blurNum}">${a.article}</span>
            <span class="status-dot status-${getMastery(a.id)}"></span>
          </div>
          <div style="font-weight:600;font-size:12.5px;" class="${blurTitle}">${a.title}</div>
          <div style="font-size:11px;color:var(--text-secondary);margin-top:3px;" class="${blurTitle}">${a.essence}</div>
        </div>
      `;
    };

    row.innerHTML = `
      ${mkCard(u)}
      <div class="mirror-bridge">
        <div class="mirror-bridge-label">${pair.label}</div>
        <div class="mirror-bridge-line"></div>
        <div style="font-size:10px;color:var(--text-secondary);line-height:1.25;">${pair.diff}</div>
      </div>
      ${mkCard(s)}
    `;

    row.querySelectorAll('.mirror-card').forEach(el => {
      el.onclick = () => selectArticle(el.dataset.id, false);
    });
    container.appendChild(row);
  });
}

/* ==========================================================================
   8. RIGHT INSPECTOR & BOTTOM POSITION BAR
   ========================================================================== */
function renderInspector() {
  const body = document.getElementById('inspector-body');
  const a = ARTICLE_MAP[state.selectedId] || ARTICLES[0];
  const st = getMastery(a.id);

  const schedHtml = a.schedules.length
    ? a.schedules.map(sid => `<span class="chip" style="border-color:var(--accent-violet);color:var(--accent-violet);">${SCHEDULES_META[sid]?.name}: ${SCHEDULES_META[sid]?.title}</span>`).join('')
    : '<span style="font-size:11px;color:var(--text-muted);">No direct Schedule link</span>';

  const amendHtml = a.amendments.length
    ? a.amendments.map(am => `<span class="chip" style="border-color:var(--accent-emerald);color:var(--accent-emerald);">${am}</span>`).join('')
    : '<span style="font-size:11px;color:var(--text-muted);">Original text / No major amendment</span>';

  const relHtml = (a.relations && a.relations.length)
    ? a.relations.map(r => {
        const target = ARTICLE_MAP[r.to];
        if (!target) return '';
        const col = RELATION_COLORS[r.type] || '#94a3b8';
        return `<button class="rel-chip" data-jump="${r.to}" style="border-left:3px solid ${col};">
          <strong>${target.article}</strong> · ${r.label}
        </button>`;
      }).join('')
    : '<span style="font-size:11px;color:var(--text-muted);">No cross-article links mapped</span>';

  body.innerHTML = `
    <div class="insp-badge-row">
      <span class="insp-art-badge">${a.article}</span>
      <span class="chip" style="font-weight:600;">${a.yield} Yield</span>
    </div>

    <div class="insp-title">${a.title}</div>

    <div class="mastery-controls">
      <button class="m-btn ${st === 'unseen' ? 'active-unseen' : ''}" data-st="unseen">○ Unseen</button>
      <button class="m-btn ${st === 'revise' ? 'active-revise' : ''}" data-st="revise">↻ Revise</button>
      <button class="m-btn ${st === 'mastered' ? 'active-mastered' : ''}" data-st="mastered">✓ Mastered</button>
    </div>

    <div class="insp-meta-grid">
      <div class="meta-box"><div class="meta-k">Part</div><div class="meta-v">${a.part}</div></div>
      <div class="meta-box"><div class="meta-k">Semantic Pillar</div><div class="meta-v">${a.pillar}</div></div>
      <div class="meta-box"><div class="meta-k">Organ of State</div><div class="meta-v">${a.organ}</div></div>
      <div class="meta-box"><div class="meta-k">Governance Tier</div><div class="meta-v">${a.tier}</div></div>
      <div class="meta-box"><div class="meta-k">Amendment Majority</div><div class="meta-v">${a.majority}</div></div>
      <div class="meta-box"><div class="meta-k">Borrowed Source</div><div class="meta-v">${a.borrowedFrom}</div></div>
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Bare Act Essence</div>
      <div style="font-size:12.5px;color:var(--text-primary);">${a.essence}</div>
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Key Provisions & Clauses</div>
      <ul class="insp-list">${a.keyPoints.map(k => `<li>${k}</li>`).join('')}</ul>
    </div>

    <div class="trap-box">
      <strong>⚠ Critical Exam Trap / Exception</strong>
      ${a.upscTrap}
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Interactive Semantic Relations (Click to Jump)</div>
      <div class="rel-chip-list">${relHtml}</div>
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Amendments & Linked Schedules</div>
      <div class="filter-row" style="margin-top:0;">${amendHtml} ${schedHtml}</div>
    </div>
  `;

  body.querySelectorAll('.m-btn').forEach(btn => {
    btn.onclick = () => {
      state.mastery[a.id] = btn.dataset.st;
      saveMastery();
      renderAll();
    };
  });

  body.querySelectorAll('[data-jump]').forEach(btn => {
    btn.onclick = () => selectArticle(btn.dataset.jump, true);
  });

  // Update Bottom Position Ribbon
  const dimLabel = document.getElementById('group-by-select').selectedOptions[0].textContent.replace(/^\d+\.\s*/, '');
  document.getElementById('breadcrumb').innerHTML = `
    <span>Constitution</span> › <span>${dimLabel}</span> › <span>${a.part}</span> › <strong>${a.article}: ${a.title}</strong>
  `;
  const pct = a.numStart > 0 ? Math.min(100, Math.max(1, (a.numStart / 395) * 100)) : 0.5;
  document.getElementById('linear-marker').style.left = `${pct}%`;
}

function selectArticle(id, autoExpand) {
  if (!ARTICLE_MAP[id]) return;
  state.selectedId = id;
  if (autoExpand) {
    const a = ARTICLE_MAP[id];
    const grp = state.currentGroups.find(g => g.items.some(i => i.id === id));
    if (grp) state.expandedGroups.add(grp.id);
  }
  renderAll();
}

/* ==========================================================================
   9. QUICK BRANCH FLASH-QUIZ MODAL (5 QUESTIONS AUTO-GENERATED)
   ========================================================================== */
function launchBranchQuiz() {
  const modal = document.getElementById('quiz-modal');
  const titleEl = document.getElementById('quiz-branch-title');
  const contentEl = document.getElementById('quiz-content');

  // Pool: articles from currently expanded groups, or all filtered articles if < 5
  let pool = [];
  state.currentGroups.forEach(g => {
    if (state.expandedGroups.has(g.id)) pool.push(...g.items);
  });
  if (pool.length < 5) pool = [...ARTICLES];

  // Shuffle & pick 5
  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 5);
  titleEl.textContent = `Active Recall Drill (${shuffled.length} Questions)`;

  let idx = 0;
  let score = 0;

  function showQ() {
    if (idx >= shuffled.length) {
      contentEl.innerHTML = `
        <div style="text-align:center;padding:18px 0;">
          <div style="font-size:32px;font-weight:700;color:var(--accent-gold);">${score} / ${shuffled.length}</div>
          <div style="color:var(--text-secondary);margin:6px 0 14px;">Drill Complete! Weak articles can be marked "Revise" in the Inspector.</div>
          <button class="ctrl-btn primary" id="quiz-retry-btn">Run Another 5-Q Drill</button>
        </div>
      `;
      document.getElementById('quiz-retry-btn').onclick = launchBranchQuiz;
      return;
    }

    const qArt = shuffled[idx];
    const distractors = ARTICLES.filter(x => x.id !== qArt.id).sort(() => Math.random() - 0.5).slice(0, 3);
    const options = [qArt, ...distractors].sort(() => Math.random() - 0.5);

    contentEl.innerHTML = `
      <div style="font-size:11px;color:var(--text-muted);font-weight:600;">Question ${idx + 1} of ${shuffled.length} · ${qArt.part}</div>
      <div style="font-size:14px;font-weight:600;margin:6px 0 10px;">Which provision corresponds to <span style="color:var(--accent-gold);">${qArt.article}</span>?</div>
      <div style="display:flex;flex-direction:column;gap:7px;" id="quiz-opts"></div>
      <div id="quiz-feedback" style="margin-top:10px;font-size:12px;"></div>
    `;

    const optsEl = document.getElementById('quiz-opts');
    options.forEach(opt => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt';
      btn.textContent = `${opt.title} (${opt.part})`;
      btn.onclick = () => {
        optsEl.querySelectorAll('button').forEach(b => b.disabled = true);
        if (opt.id === qArt.id) {
          btn.classList.add('correct');
          score++;
        } else {
          btn.classList.add('wrong');
          optsEl.querySelectorAll('button').forEach(b => {
            if (b.textContent.startsWith(qArt.title)) b.classList.add('correct');
          });
        }
        document.getElementById('quiz-feedback').innerHTML = `
          <div class="trap-box" style="margin-bottom:10px;"><strong>Exam Note:</strong> ${qArt.upscTrap}</div>
          <button class="ctrl-btn primary" id="quiz-next-btn">${idx + 1 < shuffled.length ? 'Next Question →' : 'View Score'}</button>
        `;
        document.getElementById('quiz-next-btn').onclick = () => { idx++; showQ(); };
      };
      optsEl.appendChild(btn);
    });
  }

  modal.classList.add('open');
  showQ();
}

/* ==========================================================================
   10. MASTER RENDER & EVENT WIRING
   ========================================================================== */
function renderAll() {
  state.currentGroups = computeGroups();
  renderTree();
  renderInspector();
  if (state.view === 'graph') renderGraph();
  else if (state.view === 'matrix') renderMatrix();
  else if (state.view === 'mirror') renderMirror();
}

window.addEventListener('DOMContentLoaded', () => {
  updateMasteryMeter();
  renderAll();
  setTimeout(fitGraphView, 80);

  // View Switcher
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.view = btn.dataset.view;
      document.querySelectorAll('.stage-view').forEach(v => v.classList.remove('active'));
      document.getElementById(`${state.view}-view`).classList.add('active');
      renderAll();
      if (state.view === 'graph') setTimeout(fitGraphView, 50);
    };
  });

  // Group By Selector
  document.getElementById('group-by-select').onchange = (e) => {
    state.groupBy = e.target.value;
    const groups = computeGroups();
    state.expandedGroups = new Set(groups.slice(0, 2).map(g => g.id));
    renderAll();
    if (state.view === 'graph') setTimeout(fitGraphView, 50);
  };

  // Recall Mode
  document.getElementById('recall-mode-select').onchange = (e) => {
    state.recallMode = e.target.value;
    renderAll();
  };

  // Filters
  document.getElementById('filter-high-yield').onclick = (e) => {
    state.highYieldOnly = !state.highYieldOnly;
    e.target.classList.toggle('active', state.highYieldOnly);
    renderAll();
  };
  document.getElementById('filter-revise').onclick = (e) => {
    state.reviseOnly = !state.reviseOnly;
    e.target.classList.toggle('active', state.reviseOnly);
    renderAll();
  };

  // Relation Overlays
  document.querySelectorAll('.rel-toggle').forEach(el => {
    el.onclick = () => {
      const r = el.dataset.rel;
      if (state.activeRelations.has(r)) state.activeRelations.delete(r);
      else state.activeRelations.add(r);
      el.classList.toggle('active');
      renderAll();
    };
  });

  // Panel Toggles
  document.getElementById('toggle-left-btn').onclick = () => {
    document.getElementById('left-panel').classList.toggle('collapsed');
    setTimeout(drawMatrixArcs, 240);
  };
  document.getElementById('toggle-right-btn').onclick = () => {
    document.getElementById('right-panel').classList.toggle('collapsed');
    setTimeout(drawMatrixArcs, 240);
  };

  // Theme Toggle
  document.getElementById('theme-toggle-btn').onclick = (e) => {
    const html = document.documentElement;
    const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    e.target.textContent = next === 'dark' ? '☀' : '☾';
  };

  // Search
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  searchInput.oninput = () => {
    const hits = searchArticles(searchInput.value);
    if (!hits.length) { searchResults.classList.remove('open'); return; }
    searchResults.innerHTML = hits.map(h => `
      <div class="search-item" data-id="${h.article.id}">
        <div class="search-item-top">
          <span style="color:var(--accent-gold);font-family:var(--font-mono);">${h.article.article}</span>
          <span style="font-size:10px;color:var(--text-muted);">${h.article.part}</span>
        </div>
        <div class="search-item-sub">${h.article.title}</div>
      </div>
    `).join('');
    searchResults.classList.add('open');
    searchResults.querySelectorAll('.search-item').forEach(el => {
      el.onclick = () => {
        selectArticle(el.dataset.id, true);
        searchResults.classList.remove('open');
        searchInput.value = '';
      };
    });
  };
  searchInput.onkeydown = (e) => {
    if (e.key === 'Enter') {
      const first = searchResults.querySelector('.search-item');
      if (first) first.click();
    } else if (e.key === 'Escape') {
      searchResults.classList.remove('open');
      searchInput.blur();
    }
  };
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) searchResults.classList.remove('open');
  });

  // Graph Pan & Zoom
  const svg = document.getElementById('graph-svg');
  svg.addEventListener('mousedown', (e) => {
    if (e.target.closest('g[style*="cursor:pointer"]')) return;
    state.isDragging = true;
    state.dragStart = { x: e.clientX - state.transform.x, y: e.clientY - state.transform.y };
  });
  window.addEventListener('mousemove', (e) => {
    if (!state.isDragging) return;
    state.transform.x = e.clientX - state.dragStart.x;
    state.transform.y = e.clientY - state.dragStart.y;
    applyTransform();
  });
  window.addEventListener('mouseup', () => { state.isDragging = false; });

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const rect = svg.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const newK = Math.min(2.2, Math.max(0.28, state.transform.k * factor));
    state.transform.x = mx - (mx - state.transform.x) * (newK / state.transform.k);
    state.transform.y = my - (my - state.transform.y) * (newK / state.transform.k);
    state.transform.k = newK;
    applyTransform();
  }, { passive: false });

  // Toolbar Buttons
  document.getElementById('zoom-in-btn').onclick = () => { state.transform.k = Math.min(2.2, state.transform.k * 1.18); applyTransform(); };
  document.getElementById('zoom-out-btn').onclick = () => { state.transform.k = Math.max(0.28, state.transform.k * 0.85); applyTransform(); };
  document.getElementById('fit-view-btn').onclick = fitGraphView;
  document.getElementById('expand-all-btn').onclick = () => {
    state.currentGroups.forEach(g => state.expandedGroups.add(g.id));
    renderAll();
    setTimeout(fitGraphView, 50);
  };
  document.getElementById('collapse-all-btn').onclick = () => {
    state.expandedGroups.clear();
    renderAll();
    setTimeout(fitGraphView, 50);
  };
  document.getElementById('reset-view-btn').onclick = () => {
    state.expandedGroups = new Set(state.currentGroups.slice(0, 2).map(g => g.id));
    renderAll();
    setTimeout(fitGraphView, 50);
  };

  // Quiz Modal
  document.getElementById('quiz-branch-btn').onclick = launchBranchQuiz;
  document.getElementById('close-quiz-btn').onclick = () => document.getElementById('quiz-modal').classList.remove('open');

  // Expandable User Guide Modal
  const guideModal = document.getElementById('guide-modal');
  const guideCard = document.getElementById('guide-modal-card');
  const guideExpandBtn = document.getElementById('guide-expand-btn');
  const guidePulse = document.getElementById('guide-pulse-dot');

  if (localStorage.getItem('samvidhan_guide_seen') === '1' && guidePulse) {
    guidePulse.style.display = 'none';
  }

  function openGuide() {
    guideModal.classList.add('open');
    if (guidePulse) guidePulse.style.display = 'none';
    try { localStorage.setItem('samvidhan_guide_seen', '1'); } catch (e) {}
  }
  function closeGuide() {
    guideModal.classList.remove('open');
  }

  document.getElementById('open-guide-btn').onclick = openGuide;
  document.getElementById('close-guide-btn').onclick = closeGuide;
  guideModal.onclick = (e) => { if (e.target === guideModal) closeGuide(); };

  guideExpandBtn.onclick = () => {
    const isExp = guideCard.classList.toggle('expanded');
    guideExpandBtn.textContent = isExp ? '⤡ Compact View' : '⤢ Expand Fullscreen';
  };

  document.querySelectorAll('.guide-acc-head').forEach(head => {
    head.onclick = () => head.parentElement.classList.toggle('open');
  });
  document.getElementById('guide-expand-all').onclick = () => {
    document.querySelectorAll('[data-guide-sec]').forEach(el => el.classList.add('open'));
  };
  document.getElementById('guide-collapse-all').onclick = () => {
    document.querySelectorAll('[data-guide-sec]').forEach(el => el.classList.remove('open'));
  };
  document.getElementById('guide-filter-input').oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('[data-guide-sec]').forEach(sec => {
      const match = !q || sec.textContent.toLowerCase().includes(q);
      sec.style.display = match ? '' : 'none';
      if (q && match) sec.classList.add('open');
    });
  };

  // Interactive "Try It" Actions inside Guide
  function switchView(v) {
    state.view = v;
    document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    document.querySelectorAll('.stage-view').forEach(el => el.classList.remove('active'));
    document.getElementById(`${v}-view`).classList.add('active');
    renderAll();
    if (v === 'graph') setTimeout(fitGraphView, 50);
  }

  document.querySelectorAll('[data-try]').forEach(btn => {
    btn.onclick = () => {
      const act = btn.dataset.try;
      closeGuide();
      if (act === 'focus-32') {
        selectArticle('a32', true);
      } else if (act === 'group-majority' || act === 'group-borrowed') {
        const val = act === 'group-majority' ? 'majority' : 'borrowedFrom';
        state.groupBy = val;
        document.getElementById('group-by-select').value = val;
        const groups = computeGroups();
        state.expandedGroups = new Set(groups.slice(0, 2).map(g => g.id));
        renderAll();
        if (state.view === 'graph') setTimeout(fitGraphView, 50);
      } else if (act === 'view-matrix') {
        switchView('matrix');
      } else if (act === 'view-mirror') {
        switchView('mirror');
      } else if (act === 'recall-num') {
        state.recallMode = 'hide-num';
        document.getElementById('recall-mode-select').value = 'hide-num';
        renderAll();
      } else if (act === 'launch-quiz') {
        launchBranchQuiz();
      }
    };
  });

  // Linear Track Click to Jump by Article Number
  document.getElementById('linear-track').onclick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetNum = Math.round(ratio * 395);
    const closest = ARTICLES.reduce((best, cur) =>
      Math.abs(cur.numStart - targetNum) < Math.abs(best.numStart - targetNum) ? cur : best
    , ARTICLES[0]);
    selectArticle(closest.id, true);
  };

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
    else if (e.key === '?') {
      e.preventDefault();
      if (guideModal.classList.contains('open')) closeGuide();
      else openGuide();
    }
    else if (e.key === '1') { switchView('graph'); }
    else if (e.key === '2') { switchView('matrix'); }
    else if (e.key === '3') { switchView('mirror'); }
    else if (e.key === '+' || e.key === '=') { state.transform.k = Math.min(2.2, state.transform.k * 1.18); applyTransform(); }
    else if (e.key === '-') { state.transform.k = Math.max(0.28, state.transform.k * 0.85); applyTransform(); }
    else if (e.key === '0' || e.key === 'f' || e.key === 'F') { fitGraphView(); }
    else if (e.key === 'r' || e.key === 'R') {
      const modes = ['study', 'hide-title', 'hide-num'];
      const next = modes[(modes.indexOf(state.recallMode) + 1) % modes.length];
      state.recallMode = next;
      document.getElementById('recall-mode-select').value = next;
      renderAll();
    } else if (e.key === 'Escape') {
      document.getElementById('quiz-modal').classList.remove('open');
      closeGuide();
    }
  });

  window.addEventListener('resize', () => {
    if (state.view === 'matrix') drawMatrixArcs();
  });
});
