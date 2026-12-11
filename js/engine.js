/*
 * 点地灯推断引擎（纯逻辑，不碰界面）。
 * 浏览器里挂到 window.Engine，Node 里 module.exports。
 *
 * 模型：16 根柱子，每根或是"行柱"（对应 8 行之一），或是"列柱"（8 列之一），
 * 行号/列号各占一次。按两根异轴柱子 → 交叉那一格翻转；同轴 → 什么都不发生。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SIZE = 8;
  var CELLS = 64;
  var PILLARS = 16;

  function cellId(r, c) { return r * SIZE + c; }
  function cellRC(id) { return [Math.floor(id / SIZE), id % SIZE]; }
  function cellLabel(id) {
    var rc = cellRC(id);
    return '第' + (rc[0] + 1) + '行第' + (rc[1] + 1) + '列';
  }

  /* ---------------- 状态 ---------------- */

  function createState(targetCells) {
    return {
      target: new Set(targetCells || []),
      lit: new Set(),
      pending: null,              // 已按下一根、等配对的柱子
      pressed: new Set(),
      observations: [],           // {a,b,tile|null}
      history: [],
      phase: 'sweep',             // sweep | solve | plan
      sweepOrder: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
      sweepPointer: 0,
      lastPressed: null,
      sigma: null,                // 0/1：哪一组颜色是行柱
      calibrating: null,
      plan: null,
      error: '',
      lastAction: ''
    };
  }

  function cloneState(s) {
    return {
      target: new Set(s.target),
      lit: new Set(s.lit),
      pending: s.pending,
      pressed: new Set(s.pressed),
      observations: s.observations.map(function (o) { return { a: o.a, b: o.b, tile: o.tile }; }),
      history: [],
      phase: s.phase,
      sweepOrder: s.sweepOrder.slice(),
      sweepPointer: s.sweepPointer,
      lastPressed: s.lastPressed,
      sigma: s.sigma,
      calibrating: s.calibrating ? Object.assign({}, s.calibrating) : null,
      plan: s.plan ? { steps: s.plan.steps.map(function (t) { return Object.assign({}, t); }) } : null,
      error: s.error,
      lastAction: s.lastAction
    };
  }

  function snapshot(s) {
    s.history.push(cloneState(s));
    if (s.history.length > 200) s.history.shift();
  }

  function undo(s) {
    if (!s.history.length) return false;
    var prev = s.history.pop();
    s.pending = prev.pending;
    s.pressed = prev.pressed;
    s.observations = prev.observations;
    s.phase = prev.phase;
    s.sweepPointer = prev.sweepPointer;
    s.lastPressed = prev.lastPressed;
    s.sigma = prev.sigma;
    s.calibrating = prev.calibrating;
    s.plan = prev.plan;
    s.error = '';
    s.lit = prev.lit;
    return true;
  }

  function diffCells(s) {
    var out = [];
    s.target.forEach(function (cell) { if (!s.lit.has(cell)) out.push(cell); });
    s.lit.forEach(function (cell) { if (!s.target.has(cell)) out.push(cell); });
    return out.sort(function (a, b) { return a - b; });
  }

  function isWin(s) {
    if (s.target.size !== s.lit.size) return false;
    var ok = true;
    s.target.forEach(function (cell) { if (!s.lit.has(cell)) ok = false; });
    return ok;
  }

  /* ---------------- 推断 ---------------- */

  // 同轴 = 同色，异轴 = 异色。带奇偶的并查集做二染色。
  function colorGroups(obs) {
    var parent = [], rank = [], par = [];
    for (var i = 0; i <= PILLARS; i++) { parent[i] = i; rank[i] = 0; par[i] = 0; }

    function find(x) {
      if (parent[x] === x) return x;
      var p = parent[x];
      var root = find(p);
      par[x] ^= par[p];
      parent[x] = root;
      return root;
    }
    function union(a, b, d) {
      var ra = find(a), rb = find(b);
      if (ra === rb) return (par[a] ^ par[b]) === d;
      var rel = par[a] ^ par[b] ^ d;
      if (rank[ra] < rank[rb]) { parent[ra] = rb; par[ra] = rel; }
      else {
        parent[rb] = ra; par[rb] = rel;
        if (rank[ra] === rank[rb]) rank[ra]++;
      }
      return true;
    }

    for (var k = 0; k < obs.length; k++) {
      var o = obs[k];
      if (!o || o.a === o.b) continue;
      var d = (o.tile === null || o.tile === undefined) ? 0 : 1; // 0=同轴 1=异轴
      if (!union(o.a, o.b, d)) {
        return { color: null, contradiction: true, components: 0 };
      }
    }

    var color = new Array(PILLARS + 1).fill(null);
    var roots = {};
    for (var p = 1; p <= PILLARS; p++) {
      find(p);
      color[p] = par[p];
      roots[parent[p]] = true;
    }
    return { color: color, contradiction: false, components: Object.keys(roots).length };
  }

  // 在"哪一组颜色当行柱"的假设下，把每次翻转翻译成 row/col 对应关系
  function buildMapping(obs, color, rowsColor) {
    var row = new Array(SIZE).fill(null);
    var col = new Array(SIZE).fill(null);
    for (var k = 0; k < obs.length; k++) {
      var o = obs[k];
      if (o.tile === null || o.tile === undefined || o.a === o.b) continue;
      var rc = cellRC(o.tile);
      var rowP, colP;
      if (color[o.a] === rowsColor) { rowP = o.a; colP = o.b; }
      else if (color[o.b] === rowsColor) { rowP = o.b; colP = o.a; }
      else return null;
      if (row[rc[0]] !== null && row[rc[0]] !== rowP) return null;
      if (col[rc[1]] !== null && col[rc[1]] !== colP) return null;
      row[rc[0]] = rowP;
      col[rc[1]] = colP;
    }
    var seen = {};
    for (var r = 0; r < SIZE; r++) {
      if (row[r] === null) continue;
      if (seen[row[r]]) return null;
      seen[row[r]] = 'r' + r;
    }
    for (var c = 0; c < SIZE; c++) {
      if (col[c] === null) continue;
      if (seen[col[c]]) return null;
      seen[col[c]] = 'c' + c;
    }
    return { row: row, col: col, rowsColor: rowsColor };
  }

  function predictCell(map, a, b) {
    if (!map) return null;
    var r = map.row.indexOf(a), c = map.col.indexOf(b);
    if (r >= 0 && c >= 0) return cellId(r, c);
    r = map.row.indexOf(b); c = map.col.indexOf(a);
    if (r >= 0 && c >= 0) return cellId(r, c);
    return null;
  }

  function solveMapping(obs) {
    var g = colorGroups(obs);
    if (g.contradiction) {
      return { error: '记录自相矛盾（同一对柱子既同轴又异轴），请撤销到出错前一步。' };
    }
    var m0 = buildMapping(obs, g.color, 0);
    var m1 = buildMapping(obs, g.color, 1);
    if (!m0 && !m1) {
      return { error: '记录与"一行一列翻转一格"对不上，检查是不是按错了柱子。' };
    }
    return { color: g.color, m0: m0, m1: m1, ambiguous: !!(m0 && m1), components: g.components };
  }

  /* ---------------- 指令 ---------------- */

  // 指令对象：kind 由阶段决定（sweep/solve 都是"按一下然后回报"）
  function instr(s, presses, text, expect, extra) {
    var kind = s.phase === 'solve' ? 'solve' : 'sweep';
    return Object.assign({ kind: kind, presses: presses, text: text, expect: expect || '', pair: presses }, extra || {});
  }

  // 找一根与 pending 异色的柱子，用来把 pending 清掉
  function clearPillar(s, color) {
    var out = [];
    for (var p = 1; p <= PILLARS; p++) {
      if (p === s.pending) continue;
      if (color[p] === null) continue;
      if (color[p] !== color[s.pending]) out.push(p);
    }
    return out.length ? out[0] : null;
  }

  // 挑一个"两套假设会给出不同落点"的格子做实物校准
  function pickCalibration(s, m0, m1) {
    for (var a = 1; a <= PILLARS; a++) {
      for (var b = a + 1; b <= PILLARS; b++) {
        if (a === s.pending || b === s.pending) continue;
        var seenPair = false;
        for (var k = 0; k < s.observations.length; k++) {
          var o = s.observations[k];
          if ((o.a === a && o.b === b) || (o.a === b && o.b === a)) { seenPair = true; break; }
        }
        if (seenPair) continue;
        var c0 = predictCell(m0, a, b);
        var c1 = predictCell(m1, a, b);
        if (c0 === null || c1 === null || c0 === c1) continue;
        return { a: a, b: b, cell: c0, alt: c1 };
      }
    }
    return null;
  }

  // 目标格需要的柱子还没定位 → 找一根未知柱，跟一根已知柱配一次
  // 关键：优先配"颜色已知且相反"的柱子，否则同轴配对只学到同色、拿不到行/列号，会死循环
  function pickProbe(s, map, color) {
    var known = {}, knownList = [];
    for (var r = 0; r < SIZE; r++) if (map.row[r] !== null) { known[map.row[r]] = 1; knownList.push(map.row[r]); }
    for (var c = 0; c < SIZE; c++) if (map.col[c] !== null) { known[map.col[c]] = 1; knownList.push(map.col[c]); }

    var unknown = [];
    for (var p = 1; p <= PILLARS; p++) if (!known[p]) unknown.push(p);
    if (!unknown.length) return null;

    function seenPair(a, b) {
      for (var k = 0; k < s.observations.length; k++) {
        var o = s.observations[k];
        if ((o.a === a && o.b === b) || (o.a === b && o.b === a)) return true;
      }
      return false;
    }

    var best = null;
    for (var i = 0; i < unknown.length; i++) {
      var P = unknown[i];
      if (P === s.pending) continue;
      for (var j = 0; j < knownList.length; j++) {
        var K = knownList[j];
        if (K === P || seenPair(P, K)) continue;
        // 颜色都已知且相反 → 最值钱（一定翻格，能直接定行/列号）
        var score = (color[P] !== null && color[K] !== null && color[P] !== color[K]) ? 3 : 2;
        if (!best || score > best.score) best = { a: P, b: K, score: score };
        if (score === 3) return best;
      }
    }
    if (best) return best;

    // 所有组合都试过了：退一步，允许用打过交道的柱子再配（但会重复观察，没有新信息）
    return null;
  }

  function buildPlan(s, map) {
    // 只补差集：目标亮而没亮 + 亮着却不在目标里
    var cells = diffCells(s);
    var steps = [];
    for (var i = 0; i < cells.length; i++) {
      var rc = cellRC(cells[i]);
      var a = map.row[rc[0]];
      var b = map.col[rc[1]];
      if (a === null || b === null) return { missing: cells[i] };
      steps.push({ a: a, b: b, cell: cells[i] });
    }
    return { steps: steps };
  }

  function nextInstruction(s) {
    s.error = '';
    if (isWin(s)) {
      return { kind: 'done', presses: [], text: '全部对齐，地灯通关。', expect: '' };
    }

    /* ---- 能提前收工就收工：目标格要用的柱子都定了，剩下的不用摸 ---- */
    if (s.phase === 'sweep' && s.observations.length >= 6) {
      var em = solveMapping(s.observations);
      if (em && em.color && (em.m0 || em.m1)) {
        var pm0 = em.m0 ? buildPlan(s, em.m0) : null;
        var pm1 = em.m1 ? buildPlan(s, em.m1) : null;
        if ((pm0 && pm0.steps) || (pm1 && pm1.steps)) {
          s.phase = 'solve';
          s.sigma = em.m0 && em.m1 ? null : (em.m0 ? 0 : 1);
        }
      }
    }

    /* ---- 阶段 1：摸底 ---- */
    if (s.phase === 'sweep') {
      if (s.sweepPointer >= PILLARS) {
        s.phase = 'solve';
      } else {
        var next = s.sweepOrder[s.sweepPointer];
        if (s.pending === null) {
          if (s.sweepPointer === 0) {
            return instr(s, [1, 2],
              '按 <b>1 号</b>，再按 <b>2 号</b>',
              '然后看一眼地灯：有格子亮/灭吗？');
          }
          // 补按上一根，把测试链接上（这一下不产生新结论）
          return instr(s, [s.lastPressed, next],
            '按 <b>' + s.lastPressed + ' 号</b>，再按 <b>' + next + ' 号</b>',
            '然后看一眼地灯：有格子亮/灭吗？');
        }
        return instr(s, [next],
          '按 <b>' + next + ' 号</b>',
          '然后看一眼地灯：有格子亮/灭吗？');
      }
    }

    /* ---- 阶段 2：推断 ---- */
    var res = solveMapping(s.observations);
    if (res.error) {
      s.error = res.error;
      return { kind: 'error', presses: [], text: res.error, expect: '' };
    }
    var color = res.color, m0 = res.m0, m1 = res.m1;

    // pending 没清掉的话，下一对会串味
    if (s.pending !== null) {
      var p = clearPillar(s, color);
      if (p !== null) {
        return instr(s, [p], '按 <b>' + p + ' 号</b>（先把上一根清掉）',
          '这一步只是复位，亮一格也正常，照实回报。');
      }
    }

    var map = null;
    if (s.sigma !== null) {
      map = s.sigma === 0 ? m0 : m1;
    } else if (m0 && !m1) {
      s.sigma = 0; map = m0;
    } else if (m1 && !m0) {
      s.sigma = 1; map = m1;
    } else if (m0 && m1) {
      var cal = pickCalibration(s, m0, m1);
      if (cal) {
        s.calibrating = cal;
        return instr(s, [cal.a, cal.b],
          '按 <b>' + cal.a + ' 号</b>，再按 <b>' + cal.b + ' 号</b>（校准方向）',
          '应该亮 ' + cellLabel(cal.cell) + '；如果亮的是别处，就点那个格子。');
      }
      map = m0;
      s.sigma = 0;
    }
    if (!map) {
      s.error = '推不出可用的柱子对应表';
      return { kind: 'error', presses: [], text: s.error, expect: '' };
    }

    var planTry = buildPlan(s, map);

    // 还缺目标格要用的柱子 → 定向补测
    if (planTry.missing !== undefined) {
      var probe = pickProbe(s, map, color);
      if (probe) {
        return instr(s, [probe.a, probe.b],
          '按 <b>' + probe.a + ' 号</b>，再按 <b>' + probe.b + ' 号</b>（补一根的身份）',
          '然后看地灯：亮在哪一格？');
      }
    }

    if (!planTry.steps) {
      s.error = '柱子身份还是不全，给不出完整方案';
      return { kind: 'error', presses: [], text: s.error, expect: '' };
    }

    s.plan = { steps: planTry.steps };
    s.phase = 'plan';
    var n = planTry.steps.length;
    return {
      kind: 'plan',
      presses: [],
      text: '柱子身份齐了，开始执行：<b>' + n + ' 对</b>',
      expect: '按清单一对一对地按，全部按完再回来点"同步"。',
      steps: planTry.steps
    };
  }

  /* ---------------- 玩家反馈 ---------------- */

  function applySync(s, presses, tile) {
    snapshot(s);
    var a, b;
    if (presses.length === 2) { a = presses[0]; b = presses[1]; }
    else { a = s.pending; b = presses[0]; }

    if (a === null || a === undefined || a === b) {
      s.pending = b;
      s.error = '这一条没形成有效的柱子配对，重来一下。';
      s.history.pop();
      return;
    }

    s.observations.push({ a: a, b: b, tile: (tile === undefined ? null : tile) });

    if (tile !== null && tile !== undefined) {
      if (s.lit.has(tile)) s.lit.delete(tile); else s.lit.add(tile);
      s.pending = null;
    } else {
      s.pending = b;
    }

    for (var i = 0; i < presses.length; i++) s.pressed.add(presses[i]);
    s.lastPressed = presses[presses.length - 1];

    if (s.phase === 'sweep') {
      if (s.sweepPointer === 0 && presses.length === 2) s.sweepPointer = 2;
      else s.sweepPointer += 1;
    }

    if (s.calibrating) {
      var cal = s.calibrating;
      if (tile !== null && tile !== undefined) {
        if (tile === cal.cell) s.sigma = 0;
        else if (tile === cal.alt) s.sigma = 1;
        else s.error = '校准落点对不上任何解释：可能按错柱子或点错格子。';
      }
      s.calibrating = null;
    }
    s.plan = null;
  }

  // 玩家按完方案、报回当前亮格集合
  function applyBatch(s, litCells) {
    snapshot(s);
    s.lit = new Set(litCells);
    s.pending = null;
    s.plan = null;
    s.phase = 'solve';
  }

  /* ---------------- 工具 ---------------- */

  function setTarget(s, cells) {
    snapshot(s);
    s.target = new Set(cells);
  }

  function toggleTargetCell(s, cell) {
    if (s.target.has(cell)) s.target.delete(cell); else s.target.add(cell);
  }

  // 只清"推断出来的一切"，不动地灯表：地灯表必须始终等于玩家在游戏里看到的样子。
  // 玩家按错/漏按（高延迟下很常见）时用它，重新开始试。
  function resetInference(s) {
    s.pending = null;
    s.pressed = new Set();
    s.observations = [];
    s.history = [];
    s.phase = 'sweep';
    s.sweepPointer = 0;
    s.lastPressed = null;
    s.sigma = null;
    s.calibrating = null;
    s.plan = null;
    s.error = '';
    s.lastAction = '';
  }

  // 连地灯表一起清：只在玩家打算从零开始时用
  function reset(s) {
    s.lit = new Set();
    resetInference(s);
  }

  return {
    SIZE: SIZE, CELLS: CELLS, PILLARS: PILLARS,
    cellId: cellId, cellRC: cellRC, cellLabel: cellLabel,
    createState: createState, cloneState: cloneState, undo: undo, reset: reset, resetInference: resetInference,
    diffCells: diffCells, isWin: isWin, setTarget: setTarget, toggleTargetCell: toggleTargetCell,
    nextInstruction: nextInstruction, applySync: applySync, applyBatch: applyBatch,
    solveMapping: solveMapping, colorGroups: colorGroups, predictCell: predictCell
  };
});