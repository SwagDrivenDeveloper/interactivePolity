/* ==========================================================================
   2. APPLICATION STATE, HELPERS & PERSISTENCE
   ========================================================================== */
const state = {
  view: 'graph',            // 'graph' | 'matrix' | 'mirror'
  groupBy: 'part',          // 'part' | 'pillar' | 'organ' | 'tier' | 'majority' | 'justiciability' | 'schedule' | 'borrowedFrom' | 'yield'
  selectedId: 'a32',
  hoveredId: null,
  expandedGroups: new Set(['Part III', 'Part V']),
  recallMode: 'study',      // 'study' | 'hide-title' | 'hide-num'
  highYieldOnly: false,
  reviseOnly: false,
  unseenOnly: false,
  activeRelations: new Set(['parallel', 'checks', 'conflict', 'schedule', 'amendment']),
  mastery: (() => {
    try { return JSON.parse(localStorage.getItem('samvidhan_mastery_v1') || '{}'); }
    catch (e) { return {}; }
  })(),
  transform: { x: 80, y: 40, k: 0.92 },
  isDragging: false,
  dragStart: { x: 0, y: 0 },
  currentGroups: [],
  quizMode: 'art-to-prov',  // 'art-to-prov' | 'prov-to-art' | 'trap'
  quizScope: 'branch',      // 'branch' | 'mirror'
  quizStreak: 0,
  searchActiveIdx: -1
};

const GROUP_PALETTE = ['#60a5fa', '#22d3ee', '#34d399', '#fbbf24', '#fb923c', '#f472b6', '#a78bfa', '#fb7185', '#38bdf8'];

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getGroupColor(g, idx = 0) {
  if (state.groupBy === 'part') return getPillarColor(g.id);
  if (state.groupBy === 'pillar') return PILLAR_META[g.id]?.color || GROUP_PALETTE[idx % GROUP_PALETTE.length];
  if (state.groupBy === 'yield') {
    return g.id === 'High' ? '#f59e0b' : g.id === 'Medium' ? '#60a5fa' : '#94a3b8';
  }
  return GROUP_PALETTE[idx % GROUP_PALETTE.length];
}

function getMarkerId(prefix, relType) {
  const map = { parallel: 'cyan', checks: 'amber', conflict: 'rose', schedule: 'violet', amendment: 'emerald' };
  return `${prefix}-${map[relType] || 'cyan'}`;
}

function saveMastery() {
  try { localStorage.setItem('samvidhan_mastery_v1', JSON.stringify(state.mastery)); } catch (e) {}
  updateMasteryMeter();
}

function getMastery(id) {
  return state.mastery[id] || 'unseen';
}

function cycleMastery(id) {
  const order = ['unseen', 'revise', 'mastered'];
  const next = order[(order.indexOf(getMastery(id)) + 1) % order.length];
  state.mastery[id] = next;
  saveMastery();
  renderAll();
}

function updateMasteryMeter() {
  const total = ARTICLES.length;
  const mastered = ARTICLES.filter(a => getMastery(a.id) === 'mastered').length;
  const pct = Math.round((mastered / total) * 100);
  document.getElementById('mastery-pct').textContent = `${pct}% (${mastered}/${total})`;
  document.getElementById('mastery-fill').style.width = `${pct}%`;
}

function updateRelationCounts() {
  const counts = { parallel: 0, checks: 0, conflict: 0, schedule: 0, amendment: 0 };
  ARTICLES.forEach(a => {
    (a.relations || []).forEach(r => {
      if (counts[r.type] !== undefined) counts[r.type]++;
    });
  });
  Object.entries(counts).forEach(([k, v]) => {
    const el = document.querySelector(`[data-cnt="${k}"]`);
    if (el) el.textContent = v;
  });
  const activeEl = document.getElementById('rel-active-count');
  if (activeEl) activeEl.textContent = `${state.activeRelations.size}/5`;
}

/* ==========================================================================
   3. GROUPING & FILTERING ENGINE (9 PARENT PARAMETERS)
   ========================================================================== */
function getFilteredArticles() {
  return ARTICLES.filter(a => {
    const st = getMastery(a.id);
    if (state.highYieldOnly && a.yield !== 'High') return false;
    if (state.reviseOnly && st !== 'revise') return false;
    if (state.unseenOnly && st !== 'unseen') return false;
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
      (a.schedules || []).forEach(sid => {
        if (map.has(sid)) map.get(sid).items.push(a);
      });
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
    const order = { High: 1, Medium: 2, Reference: 3 };
    groups.sort((x, y) => (order[x.id] || 9) - (order[y.id] || 9));
  }
  return groups;
}

/* ==========================================================================
   4. LEFT TREE NAVIGATOR & SEARCH (WITH HOT JUMPS & HIGHLIGHTING)
   ========================================================================== */
function renderTree() {
  const container = document.getElementById('tree-container');
  const groups = state.currentGroups;
  container.innerHTML = '';

  if (!groups.length) {
    container.innerHTML = '<div style="padding:18px;color:var(--text-muted);text-align:center;font-size:12px;">No articles match active filters.<br><button class="try-btn" id="clear-filters-btn" style="margin-top:8px;">Clear Filters</button></div>';
    const btn = document.getElementById('clear-filters-btn');
    if (btn) {
      btn.onclick = () => {
        state.highYieldOnly = false;
        state.reviseOnly = false;
        state.unseenOnly = false;
        document.getElementById('filter-high-yield').classList.remove('active');
        document.getElementById('filter-revise').classList.remove('active');
        document.getElementById('filter-unseen').classList.remove('active');
        renderAll();
      };
    }
    return;
  }

  groups.forEach((g, idx) => {
    const isExpanded = state.expandedGroups.has(g.id);
    const masteredCnt = g.items.filter(i => getMastery(i.id) === 'mastered').length;
    const pct = g.items.length ? Math.round((masteredCnt / g.items.length) * 100) : 0;
    const grpColor = getGroupColor(g, idx);

    const div = document.createElement('div');
    div.className = `tree-group ${isExpanded ? 'expanded' : ''}`;
    div.style.setProperty('--grp-color', grpColor);

    const head = document.createElement('div');
    head.className = 'tree-group-header';
    head.innerHTML = `
      <div class="tree-group-top">
        <div class="tree-group-title">
          <span style="font-size:10px;color:${grpColor};">${isExpanded ? '▾' : '▸'}</span>
          <span class="tree-group-name" title="${escHtml(g.name)}">${escHtml(g.name)}</span>
        </div>
        <span class="tree-count" title="${masteredCnt}/${g.items.length} mastered">${masteredCnt ? `${masteredCnt}/` : ''}${g.items.length}</span>
      </div>
      <div class="tree-mini-bar"><div class="tree-mini-fill" style="width:${pct}%"></div></div>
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
      node.dataset.id = a.id;
      node.title = state.recallMode === 'study' ? `${a.article}: ${a.title}` : '';
      const st = getMastery(a.id);
      const artText = state.recallMode === 'hide-num' ? 'Art. ???' : a.article;
      const lblText = state.recallMode === 'hide-title' ? '••••••••••' : a.title;
      node.innerHTML = `
        <span class="tree-node-art">${escHtml(artText)}</span>
        <span class="tree-node-lbl">${escHtml(lblText)}</span>
        <span class="status-dot status-${st}"></span>
      `;
      node.onclick = () => selectArticle(a.id, true, true);
      children.appendChild(node);
    });

    div.appendChild(head);
    div.appendChild(children);
    container.appendChild(div);
  });
}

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
    const hookLow = (MEMORY_HOOKS[a.id] || '').toLowerCase();
    const amendsLow = a.amendments.join(' ').toLowerCase();
    const schedsLow = a.schedules.map(s => SCHEDULES_META[s] ? `${SCHEDULES_META[s].name} ${SCHEDULES_META[s].title}` : '').join(' ').toLowerCase();

    if (artLow.includes(q)) score += 100;
    if (qNum !== null && qNum >= a.numStart && qNum <= a.numEnd && a.numStart > 0) score += 90;
    if (titleLow.includes(q)) score += 60;
    if (schedsLow.includes(q)) score += 45;
    if (amendsLow.includes(q)) score += 40;
    if (partLow.includes(q)) score += 30;
    if (hookLow.includes(q)) score += 25;
    if (essLow.includes(q)) score += 20;
    return { article: a, score };
  })
  .filter(x => x.score > 0)
  .sort((a, b) => b.score - a.score)
  .slice(0, 12);
}

function highlightMatch(text, query) {
  const safe = escHtml(text);
  const q = query.trim();
  if (!q) return safe;
  const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(`(${escapedQ})`, 'ig'), '<mark>$1</mark>');
}

function renderSearchDropdown(query) {
  const resultsEl = document.getElementById('search-results');
  const clearBtn = document.getElementById('search-clear-btn');
  const kbdHint = document.getElementById('search-kbd');
  const hasQ = query.trim().length > 0;
  clearBtn.classList.toggle('visible', hasQ);
  kbdHint.style.display = hasQ ? 'none' : '';
  state.searchActiveIdx = -1;

  if (!hasQ) {
    const chips = HOT_ARTICLES.map(id => {
      const a = ARTICLE_MAP[id];
      return a ? `<button type="button" class="hot-chip" data-hot="${a.id}" title="${escHtml(a.title)}">${escHtml(a.article)}</button>` : '';
    }).join('');
    resultsEl.innerHTML = `<div class="search-section-hdr">⚡ Hot Exam Articles — Quick Jump</div><div class="hot-grid">${chips}</div>`;
    resultsEl.classList.add('open');
    resultsEl.querySelectorAll('.hot-chip').forEach(btn => {
      btn.onclick = () => {
        selectArticle(btn.dataset.hot, true, true);
        resultsEl.classList.remove('open');
      };
    });
    return;
  }

  const hits = searchArticles(query);
  if (!hits.length) {
    resultsEl.innerHTML = `<div style="padding:12px;color:var(--text-muted);text-align:center;font-size:11.5px;">No match for “${escHtml(query)}”</div>`;
    resultsEl.classList.add('open');
    return;
  }

  resultsEl.innerHTML = hits.map((h, i) => `
    <div class="search-item" role="option" data-id="${h.article.id}" data-idx="${i}">
      <div class="search-item-top">
        <span style="color:var(--accent-gold);font-family:var(--font-mono);">${highlightMatch(h.article.article, query)}</span>
        <span style="font-size:10px;color:var(--text-muted);">${escHtml(h.article.part)}</span>
      </div>
      <div class="search-item-sub">${highlightMatch(h.article.title, query)}</div>
    </div>
  `).join('');
  resultsEl.classList.add('open');
  resultsEl.querySelectorAll('.search-item').forEach(el => {
    el.onclick = () => {
      selectArticle(el.dataset.id, true, true);
      resultsEl.classList.remove('open');
      document.getElementById('search-input').value = '';
      clearBtn.classList.remove('visible');
      kbdHint.style.display = '';
    };
  });
}

/* ==========================================================================
   5. VIEW 1: INTERACTIVE SVG SEMANTIC GRAPH ENGINE (SPOTLIGHT & LABELS)
   ========================================================================== */
function renderGraph() {
  const vp = document.getElementById('graph-viewport');
  vp.innerHTML = '';

  const groups = state.currentGroups;
  const rootPos = { x: 36, y: 0 };
  const groupX = 296;
  const articleX = 616;

  let curY = 58;
  const groupNodes = [];
  const articleNodes = [];
  const articlePosMap = {};

  groups.forEach((g, idx) => {
    const isExp = state.expandedGroups.has(g.id);
    const color = getGroupColor(g, idx);
    const startY = curY;
    if (isExp && g.items.length) {
      g.items.forEach(a => {
        articleNodes.push({ data: a, x: articleX, y: curY, groupId: g.id, color });
        articlePosMap[a.id] = { x: articleX, y: curY };
        curY += 48;
      });
      const midY = (startY + (curY - 48)) / 2;
      groupNodes.push({ data: g, x: groupX, y: midY, expanded: true, color });
      curY += 20;
    } else {
      groupNodes.push({ data: g, x: groupX, y: curY, expanded: false, color });
      curY += 48;
    }
  });

  rootPos.y = groupNodes.length ? (groupNodes[0].y + groupNodes[groupNodes.length - 1].y) / 2 : 140;

  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  const hasHover = Boolean(state.hoveredId && articlePosMap[state.hoveredId]);

  // Layer 1: Structural Hierarchy Edges
  const edgeLayer = mk('g', { id: 'edge-layer' });
  groupNodes.forEach(gn => {
    const path = mk('path', {
      class: 'graph-edge graph-hier-edge',
      d: `M ${rootPos.x + 174} ${rootPos.y} C ${rootPos.x + 235} ${rootPos.y}, ${gn.x - 65} ${gn.y}, ${gn.x} ${gn.y}`,
      fill: 'none',
      stroke: gn.expanded ? gn.color : 'var(--border-strong)',
      'stroke-width': gn.expanded ? 1.9 : 1.1,
      opacity: gn.expanded ? 0.72 : 0.42
    });
    edgeLayer.appendChild(path);
  });

  articleNodes.forEach(an => {
    const parent = groupNodes.find(g => g.data.id === an.groupId);
    if (!parent) return;
    const isSel = an.data.id === state.selectedId;
    const path = mk('path', {
      class: 'graph-edge graph-art-edge',
      'data-art-id': an.data.id,
      d: `M ${parent.x + 216} ${parent.y} C ${parent.x + 270} ${parent.y}, ${an.x - 55} ${an.y}, ${an.x} ${an.y}`,
      fill: 'none',
      stroke: isSel ? 'var(--accent-gold)' : 'var(--border-strong)',
      'stroke-width': isSel ? 2.4 : 1.15,
      opacity: isSel ? 0.95 : 0.5
    });
    edgeLayer.appendChild(path);
  });
  vp.appendChild(edgeLayer);

  // Layer 2: Cross-Relation Semantic Arcs + Focused Edge Labels
  const relLayer = mk('g', { id: 'rel-layer' });
  const labelLayer = mk('g', { id: 'rel-label-layer' });
  const drawnPairs = new Set();
  const renderedArcs = [];

  articleNodes.forEach(an => {
    const a = an.data;
    (a.relations || []).forEach(rel => {
      if (!state.activeRelations.has(rel.type)) return;
      const targetPos = articlePosMap[rel.to];
      if (!targetPos) return;
      const pairKey = [a.id, rel.to, rel.type].sort().join('|');
      if (drawnPairs.has(pairKey)) return;
      drawnPairs.add(pairKey);

      const x1 = an.x + 252;
      const y1 = an.y;
      const x2 = targetPos.x + 252;
      const y2 = targetPos.y;
      const dist = Math.abs(y2 - y1);
      const curve = Math.min(275, 58 + dist * 0.36);
      const color = RELATION_COLORS[rel.type] || '#94a3b8';

      const arc = mk('path', {
        class: 'graph-edge graph-rel-edge',
        'data-from': a.id,
        'data-to': rel.to,
        'data-type': rel.type,
        d: `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 + curve} ${y2}, ${x2} ${y2}`,
        fill: 'none',
        stroke: color,
        'stroke-width': 1.25,
        'stroke-dasharray': '4 3',
        opacity: 0.25
      });
      relLayer.appendChild(arc);
      renderedArcs.push({ from: a.id, to: rel.to, type: rel.type, label: rel.label, x1, y1, x2, y2, curve, color, el: arc });
    });
  });
  vp.appendChild(relLayer);

  // Layer 3: Root Node
  const rootG = mk('g', {
    class: 'graph-node graph-root-node',
    transform: `translate(${rootPos.x}, ${rootPos.y - 28})`,
    style: 'cursor:pointer;'
  });
  rootG.appendChild(mk('rect', {
    width: 174, height: 56, rx: 11,
    fill: 'var(--bg-panel)', stroke: 'var(--accent-gold)', 'stroke-width': 2.2,
    filter: 'url(#glow-gold)'
  }));
  const rt1 = mk('text', { x: 87, y: 23, 'text-anchor': 'middle', fill: 'var(--accent-gold)', 'font-family': 'var(--font-serif)', 'font-weight': 700, 'font-size': 13.5 });
  rt1.textContent = 'Constitution of India';
  const rt2 = mk('text', { x: 87, y: 40, 'text-anchor': 'middle', fill: 'var(--text-secondary)', 'font-size': 10 });
  rt2.textContent = `${ARTICLES.length} Nodes · 12 Schedules`;
  rootG.appendChild(rt1); rootG.appendChild(rt2);
  rootG.onclick = () => selectArticle('preamble', true, true);
  vp.appendChild(rootG);

  // Layer 4: Parent Group Nodes (with Pillar Accent & Mastery Mini-Bar)
  groupNodes.forEach(gn => {
    const g = gn.data;
    const masteredCnt = g.items.filter(i => getMastery(i.id) === 'mastered').length;
    const barW = 196 * (g.items.length ? masteredCnt / g.items.length : 0);
    const gg = mk('g', {
      class: 'graph-node graph-group-node',
      transform: `translate(${gn.x}, ${gn.y - 19})`,
      style: 'cursor:pointer;'
    });
    gg.appendChild(mk('rect', {
      width: 216, height: 38, rx: 8,
      fill: gn.expanded ? 'var(--bg-panel-elev)' : 'var(--bg-panel)',
      stroke: gn.expanded ? gn.color : 'var(--border-strong)',
      'stroke-width': gn.expanded ? 1.8 : 1
    }));
    gg.appendChild(mk('rect', { x: 0, y: 0, width: 4.5, height: 38, rx: 2, fill: gn.color }));
    gg.appendChild(mk('rect', { x: 10, y: 31, width: 196, height: 2.5, rx: 1.2, fill: 'var(--border-subtle)' }));
    if (barW > 0) {
      gg.appendChild(mk('rect', { x: 10, y: 31, width: barW, height: 2.5, rx: 1.2, fill: 'var(--accent-emerald)' }));
    }

    const t = mk('text', { x: 11, y: 21, fill: 'var(--text-primary)', 'font-weight': 600, 'font-size': 11.4 });
    const label = g.name.length > 25 ? `${g.name.slice(0, 24)}…` : g.name;
    t.textContent = `${gn.expanded ? '▾' : '▸'} ${label}`;
    const c = mk('text', { x: 206, y: 21, 'text-anchor': 'end', fill: masteredCnt ? 'var(--accent-emerald)' : 'var(--text-muted)', 'font-family': 'var(--font-mono)', 'font-size': 10 });
    c.textContent = masteredCnt ? `${masteredCnt}/${g.items.length}` : g.items.length;
    gg.appendChild(t); gg.appendChild(c);
    gg.onclick = () => {
      if (state.expandedGroups.has(g.id)) state.expandedGroups.delete(g.id);
      else state.expandedGroups.add(g.id);
      renderAll();
    };
    vp.appendChild(gg);
  });

  // Layer 5: Article Nodes (with Mastery Stripe, Memory Hook Cue & Hidden-Link Badge)
  articleNodes.forEach(an => {
    const a = an.data;
    const isSel = a.id === state.selectedId;
    const st = getMastery(a.id);
    const stColor = st === 'mastered' ? '#34d399' : st === 'revise' ? '#fb7185' : '#64748b';
    const hiddenLinks = (a.relations || []).filter(r => state.activeRelations.has(r.type) && !articlePosMap[r.to]).length;

    const ag = mk('g', {
      class: 'graph-node graph-art-node',
      'data-art-id': a.id,
      transform: `translate(${an.x}, ${an.y - 18})`,
      style: 'cursor:pointer;'
    });
    ag.appendChild(mk('rect', {
      width: 252, height: 36, rx: 7,
      fill: isSel ? 'var(--bg-hover)' : 'var(--bg-card)',
      stroke: isSel ? 'var(--accent-gold)' : 'var(--border-strong)',
      'stroke-width': isSel ? 2.4 : 1.1,
      filter: isSel ? 'url(#glow-gold)' : ''
    }));
    ag.appendChild(mk('rect', { x: 0, y: 0, width: 4.5, height: 36, rx: 2, fill: stColor }));

    const artLbl = (state.recallMode === 'hide-num' && !isSel) ? 'Art. ???' : a.article;
    const titleStr = (state.recallMode === 'hide-title' && !isSel)
      ? 'Click to reveal provision'
      : (a.title.length > 28 ? `${a.title.slice(0, 27)}…` : a.title);

    const t1 = mk('text', { x: 11, y: 14, fill: 'var(--accent-gold)', 'font-family': 'var(--font-mono)', 'font-weight': 700, 'font-size': 10.4 });
    t1.textContent = artLbl + (MEMORY_HOOKS[a.id] ? ' · 🧠' : '');
    const t2 = mk('text', { x: 11, y: 28, fill: 'var(--text-primary)', 'font-size': 10.4 });
    t2.textContent = titleStr;
    ag.appendChild(t1); ag.appendChild(t2);

    if (hiddenLinks > 0) {
      const badgeG = mk('g', { transform: 'translate(216, 6)' });
      badgeG.appendChild(mk('rect', { width: 30, height: 15, rx: 7.5, fill: 'var(--bg-panel-elev)', stroke: 'var(--border-strong)', 'stroke-width': 0.8 }));
      const bt = mk('text', { x: 15, y: 11, 'text-anchor': 'middle', fill: 'var(--accent-cyan)', 'font-family': 'var(--font-mono)', 'font-size': 8.8, 'font-weight': 700 });
      bt.textContent = `${hiddenLinks}↗`;
      badgeG.appendChild(bt);
      ag.appendChild(badgeG);
    }

    ag.onclick = () => selectArticle(a.id, true, true);
    ag.onmouseenter = () => {
      state.hoveredId = a.id;
      applySpotlight(a.id, true);
    };
    ag.onmouseleave = () => {
      state.hoveredId = null;
      applySpotlight(state.selectedId, false);
    };
    vp.appendChild(ag);
  });

  // Render labels on top of all nodes so they never get occluded
  vp.appendChild(labelLayer);

  // In-place spotlight update (no DOM teardown on hover, so clicks never drop!)
  function applySpotlight(activeId, dimOthers) {
    const conn = new Set();
    if (activeId && articlePosMap[activeId]) {
      conn.add(activeId);
      renderedArcs.forEach(arc => {
        if (arc.from === activeId) conn.add(arc.to);
        if (arc.to === activeId) conn.add(arc.from);
      });
    }
    const doDim = Boolean(dimOthers && activeId && articlePosMap[activeId]);

    vp.querySelectorAll('.graph-root-node, .graph-group-node, .graph-hier-edge').forEach(el => {
      el.classList.toggle('graph-dim', doDim);
    });
    vp.querySelectorAll('.graph-art-node, .graph-art-edge').forEach(el => {
      el.classList.toggle('graph-dim', doDim && !conn.has(el.dataset.artId));
    });

    labelLayer.innerHTML = '';
    renderedArcs.forEach(arc => {
      const isFocus = (arc.from === activeId || arc.to === activeId);
      arc.el.classList.toggle('graph-dim', doDim && !isFocus);
      arc.el.setAttribute('stroke-width', isFocus ? '2.6' : '1.25');
      arc.el.setAttribute('opacity', isFocus ? '0.95' : '0.25');
      if (isFocus) {
        arc.el.removeAttribute('stroke-dasharray');
        arc.el.setAttribute('marker-end', `url(#${getMarkerId('arrow', arc.type)})`);
        if (arc.label) {
          const mx = 0.125 * arc.x1 + 0.375 * (arc.x1 + arc.curve) + 0.375 * (arc.x2 + arc.curve) + 0.125 * arc.x2;
          const my = 0.5 * arc.y1 + 0.5 * arc.y2;
          const txt = arc.label.length > 26 ? `${arc.label.slice(0, 25)}…` : arc.label;
          const w = Math.max(66, txt.length * 5.9 + 14);
          const lg = mk('g', { transform: `translate(${mx - w / 2}, ${my - 9})`, style: 'pointer-events:none;' });
          lg.appendChild(mk('rect', { width: w, height: 18, rx: 9, fill: 'var(--bg-panel)', stroke: arc.color, 'stroke-width': 1.2, opacity: 0.96 }));
          const lt = mk('text', { x: w / 2, y: 12.5, 'text-anchor': 'middle', fill: arc.color, 'font-size': 9.4, 'font-weight': 700 });
          lt.textContent = txt;
          lg.appendChild(lt);
          labelLayer.appendChild(lg);
        }
      } else {
        arc.el.setAttribute('stroke-dasharray', '4 3');
        arc.el.removeAttribute('marker-end');
      }
    });
  }

  applySpotlight(hasHover ? state.hoveredId : state.selectedId, hasHover);
  applyTransform();
}

function applyTransform() {
  const vp = document.getElementById('graph-viewport');
  vp.setAttribute('transform', `translate(${state.transform.x}, ${state.transform.y}) scale(${state.transform.k})`);
  const zEl = document.getElementById('zoom-pct');
  if (zEl) zEl.textContent = `${Math.round(state.transform.k * 100)}%`;
}

function fitGraphView() {
  const svg = document.getElementById('graph-svg');
  const vp = document.getElementById('graph-viewport');
  try {
    const bbox = vp.getBBox();
    if (!bbox.width || !bbox.height) return;
    const rect = svg.getBoundingClientRect();
    const pad = 44;
    const k = Math.min(1.12, Math.max(0.32, Math.min((rect.width - pad * 2) / bbox.width, (rect.height - pad * 2) / bbox.height)));
    state.transform.k = k;
    state.transform.x = (rect.width - bbox.width * k) / 2 - bbox.x * k;
    state.transform.y = (rect.height - bbox.height * k) / 2 - bbox.y * k + 12;
    applyTransform();
  } catch (e) {}
}

/* ==========================================================================
   6. VIEW 2: CONSTITUTIONAL ARCHITECTURE MATRIX (HEATMAP + LABELLED ARCS)
   ========================================================================== */
function renderMatrix() {
  const statsEl = document.getElementById('matrix-stats');
  const grid = document.getElementById('matrix-grid');
  grid.innerHTML = '';

  const total = ARTICLES.length;
  const mastered = ARTICLES.filter(a => getMastery(a.id) === 'mastered').length;
  const revise = ARTICLES.filter(a => getMastery(a.id) === 'revise').length;
  const unseen = total - mastered - revise;
  const highY = ARTICLES.filter(a => a.yield === 'High').length;
  const mPct = Math.round((mastered / total) * 100);
  const rPct = Math.round((revise / total) * 100);

  statsEl.innerHTML = `
    <div class="stat-group">
      <span class="stat-badge"><span class="status-dot status-mastered"></span>${mastered} Mastered</span>
      <span class="stat-badge"><span class="status-dot status-revise"></span>${revise} Revise</span>
      <span class="stat-badge"><span class="status-dot status-unseen"></span>${unseen} Unseen</span>
      <span class="stat-badge" style="color:var(--accent-gold);">★ ${highY} High-Yield</span>
    </div>
    <div class="matrix-progress-bar" title="${mPct}% mastered · ${rPct}% flagged for revision">
      <div class="mp-mastered" style="width:${mPct}%"></div>
      <div class="mp-revise" style="width:${rPct}%"></div>
    </div>
    <div style="font-size:10.8px;color:var(--text-muted);">Click any tile to draw live relation arcs · 🧠 = Memory Hook</div>
  `;

  const groups = state.currentGroups;
  const selArt = ARTICLE_MAP[state.selectedId];
  const relMap = new Map();
  (selArt?.relations || []).forEach(r => {
    if (state.activeRelations.has(r.type)) relMap.set(r.to, r.type);
  });

  groups.forEach((g, idx) => {
    const color = getGroupColor(g, idx);
    const masteredCnt = g.items.filter(i => getMastery(i.id) === 'mastered').length;
    const card = document.createElement('div');
    card.className = 'matrix-group-card';
    card.style.setProperty('--grp-color', color);
    card.innerHTML = `
      <div class="matrix-group-head">
        <div class="matrix-group-name">${escHtml(g.name)}</div>
        <span class="tree-count" style="color:${masteredCnt ? 'var(--accent-emerald)' : 'var(--text-muted)'}">${masteredCnt}/${g.items.length}</span>
      </div>
      <div class="tree-mini-bar"><div class="tree-mini-fill" style="width:${g.items.length ? Math.round((masteredCnt / g.items.length) * 100) : 0}%"></div></div>
    `;
    const tiles = document.createElement('div');
    tiles.className = 'matrix-tiles';

    g.items.forEach(a => {
      const tile = document.createElement('div');
      const isSel = a.id === state.selectedId;
      const relType = relMap.get(a.id);
      const st = getMastery(a.id);
      tile.className = `matrix-tile ${isSel ? 'selected' : ''} ${relType ? 'related-highlight' : ''} ${st === 'mastered' ? 'mastered-tile' : st === 'revise' ? 'revise-tile' : ''}`;
      if (relType) tile.style.setProperty('--rel-color', RELATION_COLORS[relType]);
      tile.dataset.id = a.id;

      const blurNum = state.recallMode === 'hide-num' && !isSel ? 'recall-blur' : '';
      const blurTitle = state.recallMode === 'hide-title' && !isSel ? 'recall-blur' : '';

      tile.innerHTML = `
        <div class="tile-top">
          <span class="tile-art ${blurNum}">${escHtml(a.article)}</span>
          <span style="display:inline-flex;align-items:center;gap:3px;">
            ${MEMORY_HOOKS[a.id] ? '<span class="tile-hook-dot" title="Includes Memory Hook">🧠</span>' : ''}
            <span class="status-dot status-${st}"></span>
          </span>
        </div>
        <div class="tile-title ${blurTitle}">${escHtml(a.title)}</div>
      `;
      tile.onclick = () => selectArticle(a.id, false, false);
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

  // Keep <defs> intact while clearing previous paths
  svg.querySelectorAll('path, circle, g.m-label').forEach(el => el.remove());

  const selArt = ARTICLE_MAP[state.selectedId];
  if (!selArt) return;
  const wrapRect = wrap.getBoundingClientRect();
  const srcEl = wrap.querySelector(`.matrix-tile[data-id="${selArt.id}"]`);
  if (!srcEl) return;
  const sr = srcEl.getBoundingClientRect();
  const x1 = sr.left - wrapRect.left + sr.width / 2;
  const y1 = sr.top - wrapRect.top + sr.height / 2;

  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  (selArt.relations || []).forEach((rel, i) => {
    if (!state.activeRelations.has(rel.type)) return;
    const dstEl = wrap.querySelector(`.matrix-tile[data-id="${rel.to}"]`);
    if (!dstEl) return;
    const dr = dstEl.getBoundingClientRect();
    const x2 = dr.left - wrapRect.left + dr.width / 2;
    const y2 = dr.top - wrapRect.top + dr.height / 2;
    const color = RELATION_COLORS[rel.type] || '#22d3ee';
    const mx = (x1 + x2) / 2;
    const archLift = 48 + (i % 3) * 18;
    const my = Math.min(y1, y2) - archLift;

    svg.appendChild(mk('path', {
      d: `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`,
      fill: 'none',
      stroke: color,
      'stroke-width': '2.2',
      opacity: '0.88',
      'marker-end': `url(#${getMarkerId('m-arrow', rel.type)})`
    }));
    svg.appendChild(mk('circle', { cx: x1, cy: y1, r: 4, fill: 'var(--accent-gold)', stroke: 'var(--bg-panel)', 'stroke-width': 1.4 }));
    svg.appendChild(mk('circle', { cx: x2, cy: y2, r: 4, fill: color, stroke: 'var(--bg-panel)', 'stroke-width': 1.4 }));

    if (rel.label) {
      const lx = 0.25 * x1 + 0.5 * mx + 0.25 * x2;
      const ly = 0.25 * y1 + 0.5 * my + 0.25 * y2;
      const txt = rel.label.length > 22 ? `${rel.label.slice(0, 21)}…` : rel.label;
      const w = Math.max(58, txt.length * 5.6 + 12);
      const lg = mk('g', { class: 'm-label', transform: `translate(${lx - w / 2}, ${ly - 8})` });
      lg.appendChild(mk('rect', { width: w, height: 16, rx: 8, fill: 'var(--bg-panel)', stroke: color, 'stroke-width': 1, opacity: 0.96 }));
      const lt = mk('text', { x: w / 2, y: 11.2, 'text-anchor': 'middle', fill: color, 'font-size': 8.8, 'font-weight': 700 });
      lt.textContent = txt;
      lg.appendChild(lt);
      svg.appendChild(lg);
    }
  });
}

/* ==========================================================================
   7. VIEW 3: UNION <-> STATE PARALLEL MIRROR (CHEAT-SHEET + QUIZ)
   ========================================================================== */
function renderMirror() {
  const container = document.getElementById('mirror-container');
  container.innerHTML = `
    <div class="mirror-cheatsheet">
      <div class="cheat-pills">
        <span class="cheat-pill"><strong>+89 Rule:</strong> Art. 72→161, 74→163, 75→164, 76→165</span>
        <span class="cheat-pill"><strong>Death Pardon:</strong> President Only</span>
        <span class="cheat-pill"><strong>Const. Discretion:</strong> Governor Only (163)</span>
        <span class="cheat-pill"><strong>Joint Sitting:</strong> Union Only (108)</span>
        <span class="cheat-pill"><strong>Writs:</strong> HC (226) &gt; SC (32)</span>
      </div>
      <button class="ctrl-btn primary" id="quiz-mirror-btn">⚡ Quiz Mirror Pairs</button>
    </div>

    <div class="mirror-header">
      <div class="mirror-col-title" style="color:var(--accent-blue);">🏛 Part V · Union Government</div>
      <div style="display:flex;align-items:center;justify-content:center;font-size:10.5px;color:var(--text-muted);font-weight:700;letter-spacing:0.06em;">EXAM DIFF</div>
      <div class="mirror-col-title" style="color:var(--accent-cyan);">◈ Part VI · State Government</div>
    </div>
  `;

  document.getElementById('quiz-mirror-btn').onclick = () => launchBranchQuiz('mirror');

  MIRROR_PAIRS.forEach(pair => {
    const u = ARTICLE_MAP[pair.union];
    const s = ARTICLE_MAP[pair.state];
    if (!u || !s) return;

    const row = document.createElement('div');
    row.className = 'mirror-row';

    const mkCard = (a, cls) => {
      const isSel = a.id === state.selectedId;
      const blurNum = state.recallMode === 'hide-num' && !isSel ? 'recall-blur' : '';
      const blurTitle = state.recallMode === 'hide-title' && !isSel ? 'recall-blur' : '';
      return `
        <div class="mirror-card ${cls} ${isSel ? 'selected' : ''}" data-id="${a.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="tile-art ${blurNum}">${escHtml(a.article)} ${MEMORY_HOOKS[a.id] ? '🧠' : ''}</span>
            <span class="status-dot status-${getMastery(a.id)}"></span>
          </div>
          <div style="font-weight:600;font-size:12.4px;" class="${blurTitle}">${escHtml(a.title)}</div>
          <div style="font-size:10.9px;color:var(--text-secondary);line-height:1.35;" class="${blurTitle}">${escHtml(a.essence)}</div>
        </div>
      `;
    };

    row.innerHTML = `
      ${mkCard(u, 'union-card')}
      <div class="mirror-bridge">
        <div class="mirror-bridge-label">${escHtml(pair.label)}</div>
        <div class="mirror-bridge-line"></div>
        <div class="mirror-diff">${escHtml(pair.diff)}</div>
      </div>
      ${mkCard(s, 'state-card')}
    `;

    row.querySelectorAll('.mirror-card').forEach(el => {
      el.onclick = () => selectArticle(el.dataset.id, false, false);
    });
    container.appendChild(row);
  });
}

/* ==========================================================================
   8. RIGHT INSPECTOR & PROPORTIONAL COLOR CONSTITUTION MAP BAR
   ========================================================================== */
function renderPositionRibbon() {
  const segWrap = document.getElementById('linear-segments');
  const tickWrap = document.getElementById('linear-ticks');
  const marker = document.getElementById('linear-marker');
  if (!segWrap || !tickWrap || !marker) return;

  const selArt = ARTICLE_MAP[state.selectedId] || ARTICLES[0];
  const totalSpan = 395;

  segWrap.innerHTML = PART_RIBBON_SEGMENTS.map(seg => {
    const widthPct = Math.max(1.2, ((Math.max(seg.end, seg.start) - seg.start + 1) / totalSpan) * 100);
    const masteredCnt = seg.items.filter(i => getMastery(i.id) === 'mastered').length;
    const isActive = selArt.part === seg.part;
    return `<div class="linear-seg ${isActive ? 'active-seg' : ''}" data-jump="${seg.items[0].id}" style="width:${widthPct}%;background:${seg.color};" title="${escHtml(seg.label)} (Art. ${seg.start}${seg.end > seg.start ? `–${seg.end}` : ''}) · ${masteredCnt}/${seg.items.length} mastered"></div>`;
  }).join('');

  tickWrap.innerHTML = LANDMARK_TICKS.map(num =>
    `<div class="linear-tick" style="left:${(num / totalSpan) * 100}%;" title="Art. ${num}"></div>`
  ).join('');

  const pct = selArt.numStart > 0 ? Math.min(100, Math.max(1, (selArt.numStart / totalSpan) * 100)) : 0.6;
  marker.style.left = `${pct}%`;
  marker.style.background = getPillarColor(selArt.pillar);
}

function renderInspector() {
  const body = document.getElementById('inspector-body');
  const a = ARTICLE_MAP[state.selectedId] || ARTICLES[0];
  const idx = ARTICLES.findIndex(x => x.id === a.id);
  const prevArt = idx > 0 ? ARTICLES[idx - 1] : null;
  const nextArt = idx < ARTICLES.length - 1 ? ARTICLES[idx + 1] : null;
  const st = getMastery(a.id);
  const pillarCol = getPillarColor(a.pillar);
  const srcInfo = SOURCE_BADGES[a.borrowedFrom] || { flag: '📘', label: a.borrowedFrom };
  const hook = MEMORY_HOOKS[a.id];

  const schedHtml = a.schedules.length
    ? a.schedules.map(sid => `<span class="chip" style="border-color:var(--accent-violet);color:var(--accent-violet);cursor:default;">${escHtml(SCHEDULES_META[sid]?.name)}: ${escHtml(SCHEDULES_META[sid]?.title)}</span>`).join('')
    : '<span style="font-size:11px;color:var(--text-muted);">No direct Schedule link</span>';

  const amendHtml = a.amendments.length
    ? a.amendments.map(am => `<span class="chip" style="border-color:var(--accent-emerald);color:var(--accent-emerald);cursor:default;">${escHtml(am)}</span>`).join('')
    : '<span style="font-size:11px;color:var(--text-muted);">Original text / No major amendment</span>';

  const relHtml = (a.relations && a.relations.length)
    ? a.relations.map(r => {
        const target = ARTICLE_MAP[r.to];
        if (!target) return '';
        const col = RELATION_COLORS[r.type] || '#94a3b8';
        return `<button class="rel-chip" data-jump="${target.id}" style="border-left:3px solid ${col};" title="${escHtml(RELATION_LABELS[r.type] || r.type)}">
          <strong style="color:${col};">${escHtml(target.article)}</strong> · ${escHtml(r.label)}
        </button>`;
      }).join('')
    : '<span style="font-size:11px;color:var(--text-muted);">No cross-article links mapped</span>';

  const compareIds = QUICK_COMPARE[a.id] || [];
  const compareHtml = compareIds.length
    ? `<div class="insp-card">
         <div class="insp-card-title"><span>⚖ Quick Exam Compare</span><span style="font-size:9px;color:var(--accent-cyan);">Click to switch</span></div>
         <div class="compare-grid">
           ${compareIds.map(cid => {
             const ca = ARTICLE_MAP[cid];
             if (!ca) return '';
             return `<div class="compare-item" data-jump="${ca.id}">
               <div class="compare-top"><span>${escHtml(a.article)} vs ${escHtml(ca.article)}</span><span>→</span></div>
               <div class="compare-body"><strong>${escHtml(ca.title)}:</strong> ${escHtml(ca.upscTrap)}</div>
             </div>`;
           }).join('')}
         </div>
       </div>`
    : '';

  body.innerHTML = `
    <div class="insp-nav-row">
      <button class="insp-nav-btn" ${prevArt ? `data-jump="${prevArt.id}"` : 'disabled style="opacity:0.4;cursor:default;"'}>← ${prevArt ? escHtml(prevArt.article) : 'Start'}</button>
      <button class="insp-nav-btn" ${nextArt ? `data-jump="${nextArt.id}"` : 'disabled style="opacity:0.4;cursor:default;"'}>${nextArt ? escHtml(nextArt.article) : 'End'} →</button>
    </div>

    <div class="insp-badge-row">
      <div class="insp-badges-left">
        <span class="insp-art-badge" style="border-color:${pillarCol};color:${pillarCol};background:${pillarCol}1f;">${escHtml(a.article)}</span>
        <span class="yield-badge yield-${escHtml(a.yield)}">${escHtml(a.yield)} Yield</span>
      </div>
      <span class="src-badge" title="Borrowed Constitutional Source">${srcInfo.flag} ${escHtml(srcInfo.label)}</span>
    </div>

    <div>
      <div class="insp-title">${escHtml(a.title)}</div>
      <div class="insp-sub-line">
        <span class="pillar-dot" style="background:${pillarCol};"></span>
        <span>${escHtml(a.part)} · ${escHtml(a.chapter)}</span>
      </div>
    </div>

    <div class="mastery-controls" title="Keyboard shortcut: M to cycle mastery">
      <button class="m-btn ${st === 'unseen' ? 'active-unseen' : ''}" data-st="unseen">○ Unseen</button>
      <button class="m-btn ${st === 'revise' ? 'active-revise' : ''}" data-st="revise">↻ Revise</button>
      <button class="m-btn ${st === 'mastered' ? 'active-mastered' : ''}" data-st="mastered">✓ Mastered</button>
    </div>

    ${hook ? `<div class="hook-box"><strong>🧠 Memory Hook / Mnemonic</strong>${escHtml(hook)}</div>` : ''}

    <div class="trap-box">
      <strong>⚠ Critical Exam Trap / Exception</strong>
      ${escHtml(a.upscTrap)}
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Bare Act Essence</div>
      <div style="font-size:12.2px;color:var(--text-primary);line-height:1.5;">${escHtml(a.essence)}</div>
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Key Provisions &amp; Clauses</div>
      <ul class="insp-list">${a.keyPoints.map(k => `<li>${escHtml(k)}</li>`).join('')}</ul>
    </div>

    ${compareHtml}

    <div class="insp-meta-grid">
      <div class="meta-box"><div class="meta-k">Semantic Pillar</div><div class="meta-v" style="color:${pillarCol};">${escHtml(a.pillar)}</div></div>
      <div class="meta-box"><div class="meta-k">Organ of State</div><div class="meta-v">${escHtml(a.organ)}</div></div>
      <div class="meta-box"><div class="meta-k">Governance Tier</div><div class="meta-v">${escHtml(a.tier)}</div></div>
      <div class="meta-box"><div class="meta-k">Amendment Rule</div><div class="meta-v">${escHtml(a.majority)}</div></div>
      <div class="meta-box"><div class="meta-k">Justiciability</div><div class="meta-v">${escHtml(a.justiciability)}</div></div>
      <div class="meta-box"><div class="meta-k">Source</div><div class="meta-v">${srcInfo.flag} ${escHtml(srcInfo.label)}</div></div>
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Semantic Relations (${a.relations.length}) — Click to Jump</div>
      <div class="rel-chip-list">${relHtml}</div>
    </div>

    <div class="insp-card">
      <div class="insp-card-title">Amendments &amp; Linked Schedules</div>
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
    btn.onclick = () => selectArticle(btn.dataset.jump, true, true);
  });

  // Update Bottom Position Ribbon & Breadcrumb
  const dimLabel = document.getElementById('group-by-select').selectedOptions[0].textContent.replace(/^\d+\.\s*/, '');
  document.getElementById('breadcrumb').innerHTML = `
    <span>Constitution</span> › <span>${escHtml(dimLabel)}</span> › <span>${escHtml(a.part)}</span> › <strong>${escHtml(a.article)}: ${escHtml(a.title)}</strong>
  `;
  renderPositionRibbon();
}

function selectArticle(id, autoExpand, scrollIntoView) {
  if (!ARTICLE_MAP[id]) return;
  state.selectedId = id;
  if (autoExpand) {
    const grp = state.currentGroups.find(g => g.items.some(i => i.id === id));
    if (grp) state.expandedGroups.add(grp.id);
  }
  renderAll();
  if (scrollIntoView) {
    requestAnimationFrame(() => {
      const treeNode = document.querySelector(`.tree-node[data-id="${id}"]`);
      if (treeNode) treeNode.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const tile = document.querySelector(`.matrix-tile[data-id="${id}"]`);
      if (state.view === 'matrix' && tile) tile.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const mCard = document.querySelector(`.mirror-card[data-id="${id}"]`);
      if (state.view === 'mirror' && mCard) mCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
}

/* ==========================================================================
   9. 3-MODE EXAM DRILL QUIZ MODAL (STREAK + KEYBOARD 1–4 / ENTER)
   ========================================================================== */
function maskArticleMention(text, art) {
  const num = art.article.replace(/Art\.\s*/i, '').split(/[–,]/)[0].trim();
  let masked = text;
  if (num && num !== 'Preamble') {
    const re = new RegExp(`\\b(Art\\.?|Article)\\s*${num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[A-Z]?\\b`, 'gi');
    masked = masked.replace(re, 'this Article');
  }
  return masked;
}

let activeQuizNextFn = null;

function launchBranchQuiz(scope) {
  if (scope) state.quizScope = scope;
  const modal = document.getElementById('quiz-modal');
  const titleEl = document.getElementById('quiz-branch-title');
  const contentEl = document.getElementById('quiz-content');
  const progEl = document.getElementById('quiz-progress-fill');
  const streakEl = document.getElementById('quiz-streak-pill');
  activeQuizNextFn = null;

  document.querySelectorAll('.qmode-btn').forEach(b => b.classList.toggle('active', b.dataset.qmode === state.quizMode));

  let pool = [];
  if (state.quizScope === 'mirror') {
    const ids = new Set();
    MIRROR_PAIRS.forEach(p => { ids.add(p.union); ids.add(p.state); });
    pool = Array.from(ids).map(id => ARTICLE_MAP[id]).filter(Boolean);
    titleEl.textContent = 'Union ↔ State Mirror Drill';
  } else {
    state.currentGroups.forEach(g => {
      if (state.expandedGroups.has(g.id)) pool.push(...g.items);
    });
    const dedup = Array.from(new Map(pool.map(x => [x.id, x])).values());
    pool = dedup.length >= 5 ? dedup : [...ARTICLES];
    titleEl.textContent = dedup.length >= 5 ? `Active Branch Drill (${pool.length} in pool)` : 'Full Constitution Drill';
  }

  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 5);
  let idx = 0;
  let score = 0;

  function showQ() {
    activeQuizNextFn = null;
    streakEl.textContent = `🔥 ${state.quizStreak}`;
    progEl.style.width = `${Math.round((idx / shuffled.length) * 100)}%`;

    if (idx >= shuffled.length) {
      progEl.style.width = '100%';
      const verdict = score === 5 ? 'Flawless Prelims Mastery!' : score >= 4 ? 'Strong Retention!' : score >= 3 ? 'Solid — review the traps below.' : 'Needs another round in Recall mode.';
      contentEl.innerHTML = `
        <div style="text-align:center;padding:18px 0;">
          <div style="font-size:36px;font-weight:700;color:var(--accent-gold);">${score} / ${shuffled.length}</div>
          <div style="color:var(--text-primary);font-weight:600;margin:4px 0;">${verdict}</div>
          <div style="color:var(--text-secondary);font-size:12px;margin-bottom:14px;">Best streak stays live across rounds. Missed articles were not overwritten automatically.</div>
          <button class="ctrl-btn primary" id="quiz-retry-btn">Run Another 5-Q Drill (Enter)</button>
        </div>
      `;
      const retryBtn = document.getElementById('quiz-retry-btn');
      retryBtn.onclick = () => launchBranchQuiz(state.quizScope);
      activeQuizNextFn = () => retryBtn.click();
      return;
    }

    const qArt = shuffled[idx];
    const distractors = ARTICLES.filter(x => x.id !== qArt.id).sort(() => Math.random() - 0.5).slice(0, 3);
    const options = [qArt, ...distractors].sort(() => Math.random() - 0.5);

    let promptHtml = '';
    if (state.quizMode === 'prov-to-art') {
      promptHtml = `Which Article corresponds to: <span style="color:var(--accent-gold);">${escHtml(qArt.title)}</span>?`;
    } else if (state.quizMode === 'trap') {
      promptHtml = `Which Article is tested by this exam clue?<div style="margin-top:6px;padding:8px 10px;border-radius:6px;background:var(--bg-canvas);border:1px solid var(--border-subtle);font-weight:500;font-size:12.4px;color:var(--text-secondary);">“${escHtml(maskArticleMention(qArt.upscTrap, qArt))}”</div>`;
    } else {
      promptHtml = `Which provision corresponds to <span style="color:var(--accent-gold);">${escHtml(qArt.article)}</span>?`;
    }

    contentEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);font-weight:600;">
        <span>Question ${idx + 1} of ${shuffled.length}</span>
        <span>${state.quizMode === 'trap' ? 'Clue Mode' : escHtml(qArt.part)} · Keys 1–4</span>
      </div>
      <div style="font-size:13.8px;font-weight:600;margin:8px 0 11px;">${promptHtml}</div>
      <div style="display:flex;flex-direction:column;gap:7px;" id="quiz-opts"></div>
      <div id="quiz-feedback" style="margin-top:10px;font-size:12px;"></div>
    `;

    const optsEl = document.getElementById('quiz-opts');
    options.forEach((opt, oi) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt';
      btn.dataset.optId = opt.id;
      const optLabel = state.quizMode === 'art-to-prov'
        ? `${opt.title} (${opt.part})`
        : `${opt.article} — ${state.quizMode === 'trap' ? opt.title : opt.part}`;
      btn.innerHTML = `<span class="quiz-opt-key">${oi + 1}</span><span>${escHtml(optLabel)}</span>`;
      btn.onclick = () => {
        if (btn.disabled) return;
        optsEl.querySelectorAll('button').forEach(b => { b.disabled = true; });
        if (opt.id === qArt.id) {
          btn.classList.add('correct');
          score++;
          state.quizStreak++;
        } else {
          btn.classList.add('wrong');
          state.quizStreak = 0;
          optsEl.querySelectorAll('button').forEach(b => {
            if (b.dataset.optId === qArt.id) b.classList.add('correct');
          });
        }
        streakEl.textContent = `🔥 ${state.quizStreak}`;
        const hookNote = MEMORY_HOOKS[qArt.id] ? `<div class="hook-box" style="margin-bottom:8px;"><strong>🧠 Memory Hook</strong>${escHtml(MEMORY_HOOKS[qArt.id])}</div>` : '';
        document.getElementById('quiz-feedback').innerHTML = `
          ${hookNote}
          <div class="trap-box" style="margin-bottom:10px;"><strong>Exam Note (${escHtml(qArt.article)}):</strong> ${escHtml(qArt.upscTrap)}</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="ctrl-btn primary" id="quiz-next-btn">${idx + 1 < shuffled.length ? 'Next Question → (Enter)' : 'View Score (Enter)'}</button>
            <button class="ctrl-btn" id="quiz-mark-revise-btn">${getMastery(qArt.id) === 'revise' ? '↻ Marked Revise' : '↻ Flag to Revise'}</button>
          </div>
        `;
        const nextBtn = document.getElementById('quiz-next-btn');
        nextBtn.onclick = () => { idx++; showQ(); };
        activeQuizNextFn = () => nextBtn.click();
        const revBtn = document.getElementById('quiz-mark-revise-btn');
        revBtn.onclick = () => {
          state.mastery[qArt.id] = 'revise';
          saveMastery();
          revBtn.textContent = '↻ Marked Revise';
          renderTree();
          renderInspector();
        };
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
  updateRelationCounts();
  renderTree();
  renderInspector();
  if (state.view === 'graph') renderGraph();
  else if (state.view === 'matrix') renderMatrix();
  else if (state.view === 'mirror') renderMirror();
}

window.addEventListener('DOMContentLoaded', () => {
  updateMasteryMeter();
  renderAll();
  setTimeout(fitGraphView, 90);

  function switchView(v) {
    state.view = v;
    document.querySelectorAll('.view-btn').forEach(b => {
      const act = b.dataset.view === v;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    document.querySelectorAll('.stage-view').forEach(el => el.classList.remove('active'));
    document.getElementById(`${v}-view`).classList.add('active');
    renderAll();
    if (v === 'graph') setTimeout(fitGraphView, 50);
  }

  // View Switcher
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.onclick = () => switchView(btn.dataset.view);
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

  // Quick Filter Chips
  function wireFilter(elId, prop) {
    const el = document.getElementById(elId);
    const toggle = () => {
      state[prop] = !state[prop];
      el.classList.toggle('active', state[prop]);
      renderAll();
    };
    el.onclick = toggle;
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
  }
  wireFilter('filter-high-yield', 'highYieldOnly');
  wireFilter('filter-revise', 'reviseOnly');
  wireFilter('filter-unseen', 'unseenOnly');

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

  // Resizable Left & Right Side Panels (Range Sliders + Split Handles + Full-Title Mode)
  const DEFAULT_LEFT_W = 292;
  const DEFAULT_RIGHT_W = 356;
  const WIDE_LEFT_W = 500;
  const WIDE_RIGHT_W = 540;
  const LEFT_MIN = 240, LEFT_MAX = 620;
  const RIGHT_MIN = 280, RIGHT_MAX = 680;

  const leftPanel = document.getElementById('left-panel');
  const rightPanel = document.getElementById('right-panel');
  const leftResizer = document.getElementById('left-resizer');
  const rightResizer = document.getElementById('right-resizer');
  const leftSlider = document.getElementById('left-width-slider');
  const rightSlider = document.getElementById('right-width-slider');
  const leftVal = document.getElementById('left-width-val');
  const rightVal = document.getElementById('right-width-val');
  const leftWideBtn = document.getElementById('left-wide-btn');
  const rightWideBtn = document.getElementById('right-wide-btn');

  let savedWidths = {};
  try { savedWidths = JSON.parse(localStorage.getItem('samvidhan_panel_widths_v1') || '{}'); } catch (e) {}
  let leftWidth = Number(savedWidths.left) || DEFAULT_LEFT_W;
  let rightWidth = Number(savedWidths.right) || DEFAULT_RIGHT_W;
  let arcRaf = null;

  function scheduleArcRedraw() {
    if (state.view !== 'matrix') return;
    if (arcRaf) cancelAnimationFrame(arcRaf);
    arcRaf = requestAnimationFrame(() => { arcRaf = null; drawMatrixArcs(); });
  }

  function savePanelWidths() {
    try { localStorage.setItem('samvidhan_panel_widths_v1', JSON.stringify({ left: leftWidth, right: rightWidth })); } catch (e) {}
  }

  function getMaxPanelWidth(side) {
    if (window.innerWidth <= 960) return Math.max(side === 'left' ? LEFT_MIN : RIGHT_MIN, window.innerWidth - 24);
    const otherW = side === 'left'
      ? (rightPanel.classList.contains('collapsed') ? 0 : rightWidth)
      : (leftPanel.classList.contains('collapsed') ? 0 : leftWidth);
    const hardMax = side === 'left' ? LEFT_MAX : RIGHT_MAX;
    const hardMin = side === 'left' ? LEFT_MIN : RIGHT_MIN;
    return Math.max(hardMin, Math.min(hardMax, window.innerWidth - otherW - 260));
  }

  function applyPanelWidths(persist) {
    leftWidth = Math.round(Math.max(LEFT_MIN, Math.min(getMaxPanelWidth('left'), leftWidth)));
    rightWidth = Math.round(Math.max(RIGHT_MIN, Math.min(getMaxPanelWidth('right'), rightWidth)));
    document.documentElement.style.setProperty('--left-panel-w', `${leftWidth}px`);
    document.documentElement.style.setProperty('--right-panel-w', `${rightWidth}px`);

    leftSlider.value = leftWidth;
    leftVal.textContent = `${leftWidth}px`;
    leftResizer.setAttribute('aria-valuenow', leftWidth);
    const isLeftWide = leftWidth >= 380;
    leftPanel.classList.toggle('wide-titles', isLeftWide);
    leftWideBtn.classList.toggle('active', leftWidth >= 460);
    leftWideBtn.textContent = leftWidth >= 460 ? '⤡ Default' : '⤢ Full';

    rightSlider.value = rightWidth;
    rightVal.textContent = `${rightWidth}px`;
    rightResizer.setAttribute('aria-valuenow', rightWidth);
    rightWideBtn.classList.toggle('active', rightWidth >= 500);
    rightWideBtn.textContent = rightWidth >= 500 ? '⤡ Default' : '⤢ Wide';

    rightResizer.classList.toggle('is-hidden', rightPanel.classList.contains('collapsed'));
    if (persist) savePanelWidths();
    scheduleArcRedraw();
  }

  applyPanelWidths(false);

  leftSlider.oninput = (e) => { leftWidth = Number(e.target.value); applyPanelWidths(false); };
  leftSlider.onchange = () => savePanelWidths();
  rightSlider.oninput = (e) => { rightWidth = Number(e.target.value); applyPanelWidths(false); };
  rightSlider.onchange = () => savePanelWidths();

  leftWideBtn.onclick = () => {
    leftWidth = leftWidth >= 460 ? DEFAULT_LEFT_W : WIDE_LEFT_W;
    applyPanelWidths(true);
  };
  rightWideBtn.onclick = () => {
    rightWidth = rightWidth >= 500 ? DEFAULT_RIGHT_W : WIDE_RIGHT_W;
    applyPanelWidths(true);
  };

  function bindResizer(handle, side, defaultW) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      document.body.classList.add('resizing');
      handle.classList.add('dragging');
      const startX = e.clientX;
      const startW = side === 'left' ? leftWidth : rightWidth;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        if (side === 'left') leftWidth = startW + dx;
        else rightWidth = startW - dx;
        applyPanelWidths(false);
      };
      const onUp = () => {
        document.body.classList.remove('resizing');
        handle.classList.remove('dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        savePanelWidths();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    handle.addEventListener('dblclick', () => {
      window.getSelection?.()?.removeAllRanges();
      if (side === 'left') leftWidth = defaultW;
      else rightWidth = defaultW;
      applyPanelWidths(true);
    });
  }
  bindResizer(leftResizer, 'left', DEFAULT_LEFT_W);
  bindResizer(rightResizer, 'right', DEFAULT_RIGHT_W);

  // Panel Toggles
  document.getElementById('toggle-left-btn').onclick = () => {
    leftPanel.classList.toggle('collapsed');
    setTimeout(() => applyPanelWidths(false), 240);
  };
  document.getElementById('toggle-right-btn').onclick = () => {
    rightPanel.classList.toggle('collapsed');
    rightResizer.classList.toggle('is-hidden', rightPanel.classList.contains('collapsed'));
    setTimeout(() => applyPanelWidths(false), 240);
  };

  // Theme Toggle
  document.getElementById('theme-toggle-btn').onclick = (e) => {
    const html = document.documentElement;
    const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    e.target.textContent = next === 'dark' ? '☀' : '☾';
  };

  // Search (with Hot Exam Articles, Clear Button & Arrow Keys)
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const searchClear = document.getElementById('search-clear-btn');

  searchInput.onfocus = () => renderSearchDropdown(searchInput.value);
  searchInput.oninput = () => renderSearchDropdown(searchInput.value);
  searchClear.onclick = () => {
    searchInput.value = '';
    renderSearchDropdown('');
    searchInput.focus();
  };
  searchInput.onkeydown = (e) => {
    const items = Array.from(searchResults.querySelectorAll('.search-item'));
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      state.searchActiveIdx = (state.searchActiveIdx + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === state.searchActiveIdx));
      items[state.searchActiveIdx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      state.searchActiveIdx = (state.searchActiveIdx - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === state.searchActiveIdx));
      items[state.searchActiveIdx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      const target = items[state.searchActiveIdx >= 0 ? state.searchActiveIdx : 0];
      if (target) target.click();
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
    if (e.target.closest('g.graph-node')) return;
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
  const quizModal = document.getElementById('quiz-modal');
  document.getElementById('quiz-branch-btn').onclick = () => launchBranchQuiz('branch');
  document.getElementById('close-quiz-btn').onclick = () => quizModal.classList.remove('open');
  quizModal.onclick = (e) => { if (e.target === quizModal) quizModal.classList.remove('open'); };
  document.querySelectorAll('.qmode-btn').forEach(btn => {
    btn.onclick = () => {
      state.quizMode = btn.dataset.qmode;
      launchBranchQuiz(state.quizScope);
    };
  });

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
  function closeGuide() { guideModal.classList.remove('open'); }

  document.getElementById('open-guide-btn').onclick = openGuide;
  document.getElementById('close-guide-btn').onclick = closeGuide;
  guideModal.onclick = (e) => { if (e.target === guideModal) closeGuide(); };

  guideExpandBtn.onclick = () => {
    const isExp = guideCard.classList.toggle('expanded');
    guideExpandBtn.textContent = isExp ? '⤡ Compact' : '⤢ Expand';
  };

  // Safe two-click Reset Mastery Progress button
  const resetBtn = document.getElementById('reset-mastery-btn');
  let resetArmed = false;
  let resetTimer = null;
  resetBtn.onclick = () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'Confirm Reset?';
      resetTimer = setTimeout(() => { resetArmed = false; resetBtn.textContent = '↺ Reset Progress'; }, 3200);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    state.mastery = {};
    state.quizStreak = 0;
    saveMastery();
    renderAll();
    resetBtn.textContent = '✓ Cleared';
    setTimeout(() => { resetBtn.textContent = '↺ Reset Progress'; }, 1600);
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
  function applyGroupBy(val, expandIds) {
    state.groupBy = val;
    document.getElementById('group-by-select').value = val;
    const groups = computeGroups();
    state.expandedGroups = new Set(expandIds && expandIds.length ? expandIds : groups.slice(0, 2).map(g => g.id));
    renderAll();
    if (state.view === 'graph') setTimeout(fitGraphView, 50);
  }

  document.querySelectorAll('[data-try]').forEach(btn => {
    btn.onclick = () => {
      const act = btn.dataset.try;
      closeGuide();
      if (act === 'focus-32') {
        selectArticle('a32', true, true);
      } else if (act === 'focus-123') {
        selectArticle('a123', true, true);
      } else if (act === 'group-pillar' || act === 'group-borrowed' || act === 'group-majority') {
        const val = act === 'group-pillar' ? 'pillar' : act === 'group-borrowed' ? 'borrowedFrom' : 'majority';
        applyGroupBy(val);
      } else if (act === 'view-matrix') {
        switchView('matrix');
      } else if (act === 'view-mirror') {
        switchView('mirror');
      } else if (act === 'recall-num') {
        state.recallMode = 'hide-num';
        document.getElementById('recall-mode-select').value = 'hide-num';
        renderAll();
      } else if (act === 'launch-quiz') {
        launchBranchQuiz('branch');
      } else if (act === 'phase-1') {
        applyGroupBy('pillar');
        switchView('matrix');
      } else if (act === 'phase-4') {
        state.highYieldOnly = true;
        state.reviseOnly = false;
        state.unseenOnly = false;
        state.recallMode = 'hide-num';
        document.getElementById('filter-high-yield').classList.add('active');
        document.getElementById('filter-revise').classList.remove('active');
        document.getElementById('filter-unseen').classList.remove('active');
        document.getElementById('recall-mode-select').value = 'hide-num';
        renderAll();
      } else if (act === 'flow-rights') {
        applyGroupBy('part', ['Part III', 'Part IV', 'Part IV-A']);
        switchView('graph');
        selectArticle('a21', true, true);
      } else if (act === 'flow-mirror') {
        switchView('mirror');
        selectArticle('a72', false, true);
      } else if (act === 'flow-federal') {
        applyGroupBy('schedule', ['S7']);
        state.activeRelations.add('schedule');
        document.querySelector('[data-rel="schedule"]')?.classList.add('active');
        switchView('graph');
        selectArticle('a245-246', true, true);
      } else if (act === 'flow-emergency') {
        applyGroupBy('part', ['Part XI', 'Part XVIII', 'Part XIX', 'Part XX']);
        switchView('graph');
        selectArticle('a352', true, true);
      } else if (act === 'flow-schedules') {
        applyGroupBy('schedule', ['S1', 'S7', 'S10', 'S11']);
        switchView('matrix');
      } else if (act === 'open-lab-maj') {
        openLab('majorities');
      } else if (act === 'day-7') {
        state.reviseOnly = true;
        state.unseenOnly = false;
        document.getElementById('filter-revise').classList.add('active');
        document.getElementById('filter-unseen').classList.remove('active');
        state.recallMode = 'hide-num';
        document.getElementById('recall-mode-select').value = 'hide-num';
        renderAll();
      }
    };
  });

  // =========================================================================
  // CONFUSING CONCEPTS CHEAT LAB MODAL (MAJORITIES, AMENDMENTS, WRITS, ETC.)
  // =========================================================================
  const labModal = document.getElementById('lab-modal');
  const labCard = document.getElementById('lab-modal-card');
  const labExpandBtn = document.getElementById('lab-expand-btn');
  const labBody = document.getElementById('lab-body');
  const labSubfilters = document.getElementById('lab-subfilters');
  const labFilterInput = document.getElementById('lab-filter-input');
  let labTab = 'majorities';
  let labEra = 'all';
  let labMotionCat = 'all';

  function artChipHtml(id, customText) {
    const a = ARTICLE_MAP[id];
    if (!a) return '';
    return `<button type="button" class="lab-chip" data-lab-jump="${a.id}" title="${escHtml(a.title)}">${escHtml(customText || a.article)}</button>`;
  }

  function matchesLabQuery(haystack, q) {
    if (!q) return true;
    return String(haystack).toLowerCase().includes(q);
  }

  function renderLab() {
    const q = labFilterInput.value.trim().toLowerCase();
    document.querySelectorAll('.lab-tab').forEach(btn => {
      const act = btn.dataset.labtab === labTab;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-selected', act ? 'true' : 'false');
    });

    if (labTab === 'majorities') {
      labSubfilters.innerHTML = `
        <span>Click any provision chip to inspect it directly</span>
        <button type="button" class="try-btn" id="lab-group-maj-btn">Group App by Majority →</button>
      `;
      const gBtn = document.getElementById('lab-group-maj-btn');
      if (gBtn) {
        gBtn.onclick = () => {
          closeLab();
          applyGroupBy('majority', ['Simple Majority', 'Special Majority', 'Special + 50% States', 'Basic Structure Shielded']);
          switchView('matrix');
        };
      }

      const cards = MAJORITY_TYPES.filter(m => matchesLabQuery(`${m.title} ${m.tag} ${m.formula} ${m.usedFor.join(' ')} ${m.trap}`, q));
      const dynamicBuckets = ['Simple Majority', 'Special Majority', 'Special + 50% States', 'Basic Structure Shielded'];

      labBody.innerHTML = `
        <div class="lab-section-title">
          <span>All Constitutional &amp; Parliamentary Majorities</span>
          <span style="font-size:11px;color:var(--text-muted);font-weight:500;">${cards.length} of ${MAJORITY_TYPES.length} shown · LS = 543, RS = 245</span>
        </div>
        <div class="lab-grid-2">
          ${cards.map(m => `
            <div class="lab-card" style="--lab-color:${m.color};">
              <div class="lab-card-head">
                <div class="lab-card-title">${escHtml(m.title)}</div>
                <span class="lab-tag">${escHtml(m.tag)}</span>
              </div>
              <div class="maj-formula">${escHtml(m.formula)}</div>
              <div class="maj-nums"><span>LS: ${escHtml(m.lsExample)}</span><span>RS: ${escHtml(m.rsExample)}</span></div>
              <ul class="lab-list">${m.usedFor.map(u => `<li>${escHtml(u)}</li>`).join('')}</ul>
              <div class="lab-trap"><strong>Trap:</strong> ${escHtml(m.trap)}</div>
              <div class="lab-chip-row">${m.articleIds.map(id => artChipHtml(id)).join('')}</div>
            </div>
          `).join('') || '<div style="color:var(--text-muted);padding:18px;">No majority types match your filter.</div>'}
        </div>

        <div class="lab-table-wrap">
          <table class="lab-table">
            <thead>
              <tr><th>Majority Type</th><th>Under Art. 368?</th><th>Joint Sitting?</th><th>President Assent</th></tr>
            </thead>
            <tbody>
              ${MAJORITY_TYPES.map(m => `
                <tr>
                  <td><strong style="color:${m.color};">${escHtml(m.title)}</strong></td>
                  <td>${escHtml(m.under368)}</td>
                  <td>${escHtml(m.jointSitting)}</td>
                  <td>${escHtml(m.presidentAssent)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="lab-section-title" style="margin-top:16px;">
          <span>Full Provision Index by Amendment Majority (${ARTICLES.length} Nodes)</span>
        </div>
        <div class="lab-grid-2">
          ${dynamicBuckets.map(key => {
            const list = ARTICLES.filter(a => a.majority === key && matchesLabQuery(`${a.article} ${a.title} ${a.part} ${key}`, q));
            const col = key === 'Simple Majority' ? '#34d399' : key === 'Special Majority' ? '#fb923c' : key === 'Special + 50% States' ? '#f472b6' : '#a78bfa';
            return `
              <div class="lab-card" style="--lab-color:${col};">
                <div class="lab-card-head">
                  <div class="lab-card-title">${escHtml(key)}</div>
                  <span class="lab-tag">${list.length} nodes</span>
                </div>
                <div class="lab-chip-row">${list.map(a => artChipHtml(a.id)).join('') || '<span style="font-size:11px;color:var(--text-muted);">No matching articles</span>'}</div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (labTab === 'amendments') {
      const eras = [
        { k: 'all', lbl: `All (${AMENDMENTS_TIMELINE.length})` },
        { k: 'starred', lbl: '★ Must-Know' },
        { k: '1950-1975', lbl: '1950–1975' },
        { k: '1976-1992', lbl: '1976–1992' },
        { k: '1993-2015', lbl: '1993–2015' },
        { k: '2016-2026', lbl: '2016–2026' }
      ];
      labSubfilters.innerHTML = eras.map(e =>
        `<span class="chip ${labEra === e.k ? 'active' : ''}" data-era="${e.k}">${escHtml(e.lbl)}</span>`
      ).join('');
      labSubfilters.querySelectorAll('[data-era]').forEach(el => {
        el.onclick = () => { labEra = el.dataset.era; renderLab(); };
      });

      const items = AMENDMENTS_TIMELINE.filter(am => {
        if (labEra === 'starred' && !am.highlight) return false;
        if (labEra !== 'all' && labEra !== 'starred' && am.era !== labEra) return false;
        return matchesLabQuery(`${am.num} ${am.year} ${am.title} ${am.hook} ${am.changes.join(' ')}`, q);
      });

      labBody.innerHTML = `
        <div class="lab-table-wrap" style="margin-top:0;margin-bottom:13px;">
          <table class="lab-table">
            <thead>
              <tr><th>Classic Trap Compare</th><th style="color:var(--accent-rose);">42nd Amendment (1976 · Mini-Const.)</th><th style="color:var(--accent-emerald);">44th Amendment (1978 · Safeguards)</th></tr>
            </thead>
            <tbody>
              <tr><td><strong>Preamble / Rights</strong></td><td>Added S-S-I; 10 Duties (51A); 4 DPSPs</td><td>Property → Art. 300A; added Art. 38(2)</td></tr>
              <tr><td><strong>Art. 352 Emergency</strong></td><td>Allowed partial India emergency</td><td>"Armed Rebellion" + Written "Cabinet" + 1-mo approval</td></tr>
              <tr><td><strong>FR Suspension</strong></td><td>Allowed broad suspension</td><td>Art. 20 &amp; 21 immune (359); Art. 358 external only</td></tr>
              <tr><td><strong>President (Art. 74)</strong></td><td>Made CoM advice binding</td><td>May return advice ONCE for reconsideration</td></tr>
            </tbody>
          </table>
        </div>

        <div class="lab-section-title">
          <span>Constitutional Amendments Timeline (1951 → 2026)</span>
          <span style="font-size:11px;color:var(--text-muted);font-weight:500;">${items.length} shown · Gold border = Highest-yield</span>
        </div>
        <div class="lab-grid-2">
          ${items.map(am => `
            <div class="amd-card ${am.highlight ? 'amd-highlight' : ''}">
              <div class="amd-head">
                <span class="amd-year">${escHtml(am.num)} · ${am.year}</span>
                <strong style="font-size:12.6px;color:var(--text-primary);">${escHtml(am.title)}</strong>
              </div>
              <div class="lab-hook"><strong>Hook:</strong> ${escHtml(am.hook)}</div>
              <ul class="lab-list">${am.changes.map(c => `<li>${escHtml(c)}</li>`).join('')}</ul>
              <div class="lab-chip-row">${am.articles.map(id => artChipHtml(id)).join('')}</div>
            </div>
          `).join('') || '<div style="color:var(--text-muted);padding:18px;">No amendments match your filter.</div>'}
        </div>
      `;
    } else if (labTab === 'motions') {
      const mCats = [
        { k: 'all', lbl: `All (${PARLIAMENT_MOTIONS.length})` },
        { k: 'starred', lbl: '★ Must-Know' },
        { k: 'primary', lbl: 'Substantive / Primary' },
        { k: 'debate', lbl: 'Debate & Control' },
        { k: 'subsidiary', lbl: 'Closure / Subsidiary' },
        { k: 'cut', lbl: 'Cut Motions (LS)' }
      ];
      labSubfilters.innerHTML = mCats.map(c =>
        `<span class="chip ${labMotionCat === c.k ? 'active' : ''}" data-mcat="${c.k}">${escHtml(c.lbl)}</span>`
      ).join('');
      labSubfilters.querySelectorAll('[data-mcat]').forEach(el => {
        el.onclick = () => { labMotionCat = el.dataset.mcat; renderLab(); };
      });

      const items = PARLIAMENT_MOTIONS.filter(m => {
        if (labMotionCat === 'starred' && !m.highlight) return false;
        if (labMotionCat !== 'all' && labMotionCat !== 'starred' && m.cat !== labMotionCat) return false;
        return matchesLabQuery(`${m.name} ${m.house} ${m.hook} ${m.points.join(' ')} ${m.trap}`, q);
      });

      const cRows = CENSURE_VS_NOCONF.filter(r => matchesLabQuery(`${r.field} ${r.censure} ${r.noconf}`, q));
      const clRows = CLOSURE_MOTIONS.filter(c => matchesLabQuery(`${c.name} ${c.rule}`, q));
      const cutRows = CUT_MOTIONS_DATA.filter(c => matchesLabQuery(`${c.name} ${c.amount} ${c.meaning}`, q));
      const qRows = QUESTION_HOUR_TYPES.filter(x => matchesLabQuery(`${x.name} ${x.paper} ${x.answer} ${x.notice}`, q));

      labBody.innerHTML = `
        <div class="lab-table-wrap" style="margin-top:0;margin-bottom:13px;">
          <table class="lab-table">
            <thead>
              <tr><th>Classic Trap Compare</th><th style="color:var(--accent-orange);">Censure Motion</th><th style="color:var(--accent-rose);">No-Confidence Motion (Rule 198)</th></tr>
            </thead>
            <tbody>
              ${cRows.map(r => `<tr><td><strong>${escHtml(r.field)}</strong></td><td>${escHtml(r.censure)}</td><td>${escHtml(r.noconf)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>

        <div class="lab-grid-3" style="margin-bottom:14px;">
          ${cutRows.map(c => `
            <div class="lab-card" style="--lab-color:${c.color};">
              <div class="lab-card-head">
                <div class="lab-card-title">${escHtml(c.name)}</div>
                <span class="lab-tag">${escHtml(c.amount)}</span>
              </div>
              <div style="font-size:11.3px;color:var(--text-secondary);line-height:1.42;">${escHtml(c.meaning)}</div>
            </div>
          `).join('')}
        </div>

        <div class="lab-section-title">
          <span>Parliamentary Motions &amp; Devices</span>
          <span style="font-size:11px;color:var(--text-muted);font-weight:500;">${items.length} shown · Click any Article chip to jump</span>
        </div>
        <div class="lab-grid-2">
          ${items.map(m => `
            <div class="lab-card" style="--lab-color:${m.color};">
              <div class="lab-card-head">
                <div class="lab-card-title">${escHtml(m.name)}</div>
                <span class="lab-tag">${escHtml(m.house)}</span>
              </div>
              <div class="lab-hook"><strong>Hook:</strong> ${escHtml(m.hook)}</div>
              <ul class="lab-list">${m.points.map(p => `<li>${escHtml(p)}</li>`).join('')}</ul>
              <div class="lab-trap"><strong>Trap:</strong> ${escHtml(m.trap)}</div>
              <div class="lab-chip-row">${m.articles.map(id => artChipHtml(id)).join('')}</div>
            </div>
          `).join('') || '<div style="color:var(--text-muted);padding:18px;">No motions match your filter.</div>'}
        </div>

        <div class="lab-section-title" style="margin-top:16px;"><span>4 Types of Closure Motions (Ending Debate)</span></div>
        <div class="lab-grid-2">
          ${clRows.map(c => `
            <div class="lab-card" style="--lab-color:#fbbf24;">
              <div class="lab-card-title">${escHtml(c.name)}</div>
              <div style="font-size:11.4px;color:var(--text-secondary);line-height:1.42;">${escHtml(c.rule)}</div>
            </div>
          `).join('')}
        </div>

        <div class="lab-section-title" style="margin-top:16px;"><span>Question Hour (11 AM) &amp; Zero Hour (12 PM) · Motion vs Resolution</span></div>
        <div class="lab-table-wrap" style="margin-top:4px;">
          <table class="lab-table">
            <thead><tr><th>Device</th><th>Paper Color</th><th>Rule / Answer Format</th><th>Notice</th></tr></thead>
            <tbody>
              ${qRows.map(x => `<tr><td><strong>${escHtml(x.name)}</strong></td><td>${escHtml(x.paper)}</td><td>${escHtml(x.answer)}</td><td style="font-family:var(--font-mono);font-size:10.6px;">${escHtml(x.notice)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="lab-hook" style="margin-top:10px;">
          <strong>Motion vs Resolution:</strong> <em>All Resolutions are substantive motions, but NOT all motions are resolutions.</em> Every Resolution must be voted upon, whereas not every motion (e.g., Calling Attention, Short Duration, Half-an-Hour) requires a vote.
        </div>
      `;
    } else if (labTab === 'writs-emg') {
      labSubfilters.innerHTML = '<span>Writs mnemonic: <strong>H-M-P-C-Q</strong> · HC (226) &gt; SC (32) in scope</span>';
      const writs = WRITS_DATA.filter(w => matchesLabQuery(`${w.name} ${w.meaning} ${w.purpose} ${w.against} ${w.notAgainst}`, q));
      const emgRows = EMERGENCY_COMPARE.filter(r => matchesLabQuery(`${r.field} ${r.nat} ${r.state} ${r.fin}`, q));

      labBody.innerHTML = `
        <div class="lab-section-title">
          <span>5 Constitutional Writs (${artChipHtml('a32')} &amp; ${artChipHtml('a226')})</span>
        </div>
        <div class="lab-grid-3">
          ${writs.map(w => `
            <div class="lab-card" style="--lab-color:${w.color};">
              <div class="lab-card-head">
                <div class="lab-card-title">${escHtml(w.name)}</div>
              </div>
              <div style="font-size:10.8px;color:${w.color};font-weight:600;margin-top:-4px;">${escHtml(w.meaning)}</div>
              <div style="font-size:11.4px;color:var(--text-primary);line-height:1.4;">${escHtml(w.purpose)}</div>
              <div style="font-size:11px;color:var(--text-secondary);"><strong>Against:</strong> ${escHtml(w.against)}</div>
              <div class="lab-trap"><strong>NOT Against:</strong> ${escHtml(w.notAgainst)}</div>
            </div>
          `).join('')}
        </div>

        <div class="lab-section-title" style="margin-top:16px;">
          <span>Emergency Trio Comparison (${artChipHtml('a352')} vs ${artChipHtml('a356')} vs ${artChipHtml('a360')})</span>
        </div>
        <div class="lab-table-wrap" style="margin-top:4px;">
          <table class="lab-table">
            <thead>
              <tr><th>Dimension</th><th style="color:var(--accent-rose);">National (352)</th><th style="color:var(--accent-amber);">President’s Rule (356)</th><th style="color:var(--accent-cyan);">Financial (360)</th></tr>
            </thead>
            <tbody>
              ${emgRows.map(r => `
                <tr><td><strong>${escHtml(r.field)}</strong></td><td>${escHtml(r.nat)}</td><td>${escHtml(r.state)}</td><td>${escHtml(r.fin)}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (labTab === 'schedules') {
      labSubfilters.innerHTML = '<span>Classic Mnemonic: <strong>T-E-A-R-S O-F O-L-D P-M</strong> (Territories, Emoluments, Affirmations, RS, Sch. Areas, Other Tribal, Federal, Official Lang, Land, Defection, Panchayats, Municipalities)</span>';
      const sEntries = Object.entries(SCHEDULES_META).filter(([sid, meta]) => {
        const extra = SCHEDULES_LAB_EXTRA[sid] || {};
        return matchesLabQuery(`${meta.name} ${meta.title} ${meta.articles} ${extra.amend || ''} ${extra.maj || ''}`, q);
      });

      labBody.innerHTML = `
        <div class="lab-hook" style="margin-bottom:12px;">
          <strong>8th Schedule Languages Chain (22 total — NO English!):</strong> 14 Original + 1 Sindhi (<strong>21st</strong>, 1967) + 3 K-M-N Konkani, Manipuri, Nepali (<strong>71st</strong>, 1992) + 4 B-D-M-S Bodo, Dogri, Maithili, Santhali (<strong>92nd</strong>, 2003)
        </div>
        <div class="lab-grid-3">
          ${sEntries.map(([sid, meta]) => {
            const extra = SCHEDULES_LAB_EXTRA[sid] || { amend: 'Original', maj: '—', ids: [] };
            return `
              <div class="lab-card" style="--lab-color:#a78bfa;">
                <div class="lab-card-head">
                  <div class="lab-card-title">${escHtml(meta.name)}</div>
                  <span class="lab-tag">${escHtml(extra.amend)}</span>
                </div>
                <div style="font-size:11.6px;color:var(--text-primary);font-weight:600;">${escHtml(meta.title)}</div>
                <div style="font-size:10.6px;color:var(--text-secondary);">Majority: <strong>${escHtml(extra.maj)}</strong></div>
                <div class="lab-chip-row">${extra.ids.map(id => artChipHtml(id)).join('')}</div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (labTab === 'bodies') {
      labSubfilters.innerHTML = '<span>Trap: <strong>NHRC, NCW, NCM &amp; Zonal Councils = Statutory</strong> · <strong>NITI Aayog = Executive</strong></span>';
      const cBodies = CONSTITUTIONAL_BODIES.filter(b => matchesLabQuery(`${b.name} ${b.ref} ${b.note}`, q));
      const sBodies = STATUTORY_BODIES.filter(b => matchesLabQuery(`${b.name} ${b.type} ${b.note}`, q));
      const offRows = OFFICIALS_TENURE.filter(o => matchesLabQuery(`${o.office} ${o.appt} ${o.rem} ${o.age} ${o.reappoint}`, q));

      labBody.innerHTML = `
        <div class="lab-grid-2">
          <div class="lab-card" style="--lab-color:#34d399;">
            <div class="lab-card-head">
              <div class="lab-card-title">Constitutional Bodies</div>
              <span class="lab-tag">${cBodies.length}</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${cBodies.map(b => `
                <div class="body-row">
                  <div>
                    <strong>${escHtml(b.name)}</strong>
                    <div style="font-size:10.6px;color:var(--text-secondary);">${escHtml(b.note)}</div>
                  </div>
                  ${artChipHtml(b.id, b.ref)}
                </div>
              `).join('')}
            </div>
          </div>

          <div class="lab-card" style="--lab-color:#fb7185;">
            <div class="lab-card-head">
              <div class="lab-card-title">Statutory &amp; Executive Bodies</div>
              <span class="lab-tag">${sBodies.length}</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${sBodies.map(b => `
                <div class="body-row">
                  <div>
                    <strong>${escHtml(b.name)}</strong>
                    <div style="font-size:10.6px;color:var(--text-secondary);">${escHtml(b.note)}</div>
                  </div>
                  <span class="lab-tag" style="--lab-color:${b.type === 'Executive' ? '#fbbf24' : '#fb7185'};">${escHtml(b.type)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="lab-section-title" style="margin-top:16px;"><span>Appointment · Removal · Retirement Traps</span></div>
        <div class="lab-table-wrap" style="margin-top:4px;">
          <table class="lab-table">
            <thead><tr><th>Office</th><th>Appointed By</th><th>Removed By</th><th>Term / Age</th><th>Post-Retirement</th></tr></thead>
            <tbody>
              ${offRows.map(o => `
                <tr>
                  <td><strong>${escHtml(o.office)}</strong></td>
                  <td>${escHtml(o.appt)}</td>
                  <td>${escHtml(o.rem)}</td>
                  <td style="font-family:var(--font-mono);font-size:10.8px;">${escHtml(o.age)}</td>
                  <td>${escHtml(o.reappoint)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (labTab === 'traps') {
      labSubfilters.innerHTML = '<span>Citizens ONLY FRs: <strong>15 · 16 · 19 · 29 · 30</strong></span>';
      labBody.innerHTML = `
        <div class="lab-grid-2">
          <div class="lab-card" style="--lab-color:#f59e0b;">
            <div class="lab-card-head">
              <div class="lab-card-title">FRs for Citizens ONLY</div>
              <span class="lab-tag">5 Articles</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${CITIZEN_FR_SPLIT.citizensOnly.filter(x => matchesLabQuery(`${x.art} ${x.label}`, q)).map(x => `
                <div class="fr-pill" data-lab-jump="${x.id}">
                  <strong style="font-family:var(--font-mono);color:var(--accent-gold);">${escHtml(x.art)}</strong>
                  <span style="color:var(--text-secondary);">${escHtml(x.label)}</span>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="lab-card" style="--lab-color:#22d3ee;">
            <div class="lab-card-head">
              <div class="lab-card-title">FRs for ALL Persons (Citizens + Foreigners)</div>
              <span class="lab-tag">Except Enemy Aliens</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${CITIZEN_FR_SPLIT.allPersons.filter(x => matchesLabQuery(`${x.art} ${x.label}`, q)).map(x => `
                <div class="fr-pill" data-lab-jump="${x.id}">
                  <strong style="font-family:var(--font-mono);color:var(--accent-cyan);">${escHtml(x.art)}</strong>
                  <span style="color:var(--text-secondary);">${escHtml(x.label)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="lab-section-title" style="margin-top:16px;"><span>Money Bill vs Financial Bill I vs Financial Bill II</span></div>
        <div class="lab-table-wrap" style="margin-top:4px;">
          <table class="lab-table">
            <thead><tr><th>Feature</th><th style="color:var(--accent-gold);">Money Bill (110)</th><th style="color:var(--accent-cyan);">Financial Bill I (117(1))</th><th style="color:var(--accent-emerald);">Financial Bill II (117(3))</th></tr></thead>
            <tbody>
              ${BILL_TYPES_COMPARE.filter(r => matchesLabQuery(`${r.field} ${r.money} ${r.fin1} ${r.fin2}`, q)).map(r => `
                <tr><td><strong>${escHtml(r.field)}</strong></td><td>${escHtml(r.money)}</td><td>${escHtml(r.fin1)}</td><td>${escHtml(r.fin2)}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="lab-card" style="--lab-color:#fb7185;margin-top:13px;">
          <div class="lab-card-head">
            <div class="lab-card-title">Disqualification Trap: Art. 102(1) vs 102(2) (10th Schedule)</div>
            ${artChipHtml('a99-106', 'Inspect Art. 102')}
          </div>
          <div class="lab-grid-2">
            <div style="font-size:11.4px;color:var(--text-secondary);"><strong>Art. 102(1) / 191(1)</strong> (Office of profit, unsound mind, insolvency, foreign citizenship):<br/>Decided by <strong>President / Governor</strong> acting on the <strong>binding opinion of ECI</strong> (never SEC!).</div>
            <div style="font-size:11.4px;color:var(--text-secondary);"><strong>Art. 102(2) / 191(2)</strong> (10th Schedule Anti-Defection):<br/>Decided by <strong>Speaker / Chairman</strong> (NOT President/ECI), subject to judicial review (<em>Kihoto Hollohan, 1992</em>).</div>
          </div>
        </div>
      `;
    }

    labBody.querySelectorAll('[data-lab-jump]').forEach(el => {
      el.onclick = () => {
        const id = el.dataset.labJump;
        closeLab();
        selectArticle(id, true, true);
      };
    });
  }

  function openLab(tab) {
    if (tab) labTab = tab;
    labModal.classList.add('open');
    renderLab();
  }
  function closeLab() { labModal.classList.remove('open'); }

  document.getElementById('open-lab-btn').onclick = () => openLab(labTab);
  document.getElementById('close-lab-btn').onclick = closeLab;
  labModal.onclick = (e) => { if (e.target === labModal) closeLab(); };
  labExpandBtn.onclick = () => {
    const isExp = labCard.classList.toggle('expanded');
    labExpandBtn.textContent = isExp ? '⤡ Compact' : '⤢ Expand';
  };
  document.querySelectorAll('.lab-tab').forEach(btn => {
    btn.onclick = () => { labTab = btn.dataset.labtab; renderLab(); };
  });
  labFilterInput.oninput = () => renderLab();

  // Linear Track Click to Jump by Article Number
  document.getElementById('linear-track').onclick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetNum = Math.round(ratio * 395);
    const closest = ARTICLES.reduce((best, cur) =>
      Math.abs(cur.numStart - targetNum) < Math.abs(best.numStart - targetNum) ? cur : best
    , ARTICLES[0]);
    selectArticle(closest.id, true, true);
  };

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

    // Quiz active shortcuts (1-4 pick option, Enter advances)
    if (quizModal.classList.contains('open')) {
      if (['1', '2', '3', '4'].includes(e.key)) {
        const optBtn = document.querySelectorAll('#quiz-opts .quiz-opt')[parseInt(e.key, 10) - 1];
        if (optBtn && !optBtn.disabled) optBtn.click();
        return;
      }
      if (e.key === 'Enter' && activeQuizNextFn) {
        e.preventDefault();
        activeQuizNextFn();
        return;
      }
      if (e.key === 'Escape') {
        quizModal.classList.remove('open');
        return;
      }
      return;
    }

    if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
    else if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      if (labModal.classList.contains('open')) closeLab();
      else openLab(labTab);
    }
    else if (e.key === '?') {
      e.preventDefault();
      if (guideModal.classList.contains('open')) closeGuide();
      else openGuide();
    }
    else if (e.key === '1') { switchView('graph'); }
    else if (e.key === '2') { switchView('matrix'); }
    else if (e.key === '3') { switchView('mirror'); }
    else if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown') {
      e.preventDefault();
      const idx = ARTICLES.findIndex(a => a.id === state.selectedId);
      if (idx >= 0 && idx < ARTICLES.length - 1) selectArticle(ARTICLES[idx + 1].id, true, true);
    } else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = ARTICLES.findIndex(a => a.id === state.selectedId);
      if (idx > 0) selectArticle(ARTICLES[idx - 1].id, true, true);
    } else if (e.key === 'm' || e.key === 'M') {
      cycleMastery(state.selectedId);
    } else if (e.key === '+' || e.key === '=') { state.transform.k = Math.min(2.2, state.transform.k * 1.18); applyTransform(); }
    else if (e.key === '-') { state.transform.k = Math.max(0.28, state.transform.k * 0.85); applyTransform(); }
    else if (e.key === '0' || e.key === 'f' || e.key === 'F') { fitGraphView(); }
    else if (e.key === 'r' || e.key === 'R') {
      const modes = ['study', 'hide-title', 'hide-num'];
      const next = modes[(modes.indexOf(state.recallMode) + 1) % modes.length];
      state.recallMode = next;
      document.getElementById('recall-mode-select').value = next;
      renderAll();
    } else if (e.key === 'Escape') {
      closeGuide();
      closeLab();
      searchResults.classList.remove('open');
    }
  });

  window.addEventListener('resize', () => {
    applyPanelWidths(false);
    if (state.view === 'matrix') drawMatrixArcs();
  });
});
