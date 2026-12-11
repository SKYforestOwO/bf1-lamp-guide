/*
 * 界面层：只负责把引擎状态画出来、把玩家的反馈喂回去。
 * 不依赖任何库，双击 index.html 即可运行。
 */
(function () {
  'use strict';

  var S = Engine.createState([]);
  var current = null;          // 当前指令
  // 图片的 base64 兜底（js/refs.js，700 KB 左右）不进首屏关键路径：
  // 只有某张图真的加载失败时才去拉它，否则两个 8x8 表格要等它下完才出来。
  var refsPromise = null;
  function ensureRefs() {
    if (window.REF_IMG) return Promise.resolve(window.REF_IMG);
    if (refsPromise) return refsPromise;
    refsPromise = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'js/refs.js';
      s.onload = function () { resolve(window.REF_IMG || {}); };
      s.onerror = function () { refsPromise = null; resolve({}); };
      document.head.appendChild(s);
    });
    return refsPromise;
  }
  var planSig = '';            // 当前执行清单的签名，用来判断勾选要不要清空
  var checked = new Set();     // 执行清单里已勾掉的序号
  var lastTile = null;         // 上一次上报的格子，用于高亮
  var logs = [];
  // 两步确认：内嵌浏览器会屏蔽 window.confirm，点了像没反应
  var armBtn = null;
  var armLabel = '';
  var armTimer = null;
  function armed(btn, label) {
    if (armBtn !== btn) {
      if (armBtn) armBtn.textContent = armLabel;
      armBtn = btn; armLabel = label;
      btn.textContent = '再点一次确认';
      clearTimeout(armTimer);
      armTimer = setTimeout(function () { if (armBtn) armBtn.textContent = armLabel; armBtn = null; }, 3000);
      return false;
    }
    clearTimeout(armTimer);
    armBtn = null;
    btn.textContent = label;
    return true;
  }
  var KEY = 'bf1-lamp-v1';

  /* ---------------- 存档 ---------------- */

  function save() {
    try {
      var data = {
        target: Array.from(S.target),
        lit: Array.from(S.lit),
        pending: S.pending,
        pressed: Array.from(S.pressed),
        observations: S.observations,
        phase: S.phase,
        sweepPointer: S.sweepPointer,
        lastPressed: S.lastPressed,
        sigma: S.sigma,
        plan: S.plan,
        checked: Array.from(checked),
        logs: logs.slice(-30)
      };
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || !d.target) return;
      S.target = new Set(d.target);
      S.lit = new Set(d.lit || []);
      S.pending = d.pending == null ? null : d.pending;
      S.pressed = new Set(d.pressed || []);
      S.observations = d.observations || [];
      S.phase = d.phase || 'sweep';
      S.sweepPointer = d.sweepPointer || 0;
      S.lastPressed = d.lastPressed == null ? null : d.lastPressed;
      S.sigma = d.sigma == null ? null : d.sigma;
      S.plan = d.plan || null;
      checked = new Set(d.checked || []);
      logs = d.logs || [];
    } catch (e) { /* 损坏就当新局 */ }
  }

  /* ---------------- DOM ---------------- */

  var el = {
    badge: document.getElementById('phaseBadge'),
    kicker: document.getElementById('stepKicker'),
    text: document.getElementById('instructionText'),
    expect: document.getElementById('expectText'),
    pending: document.getElementById('pendingText'),
    targetGrid: document.getElementById('targetGrid'),
    litGrid: document.getElementById('litGrid'),
    targetFoot: document.getElementById('targetFoot'),
    planCard: document.getElementById('planCard'),
    planList: document.getElementById('planList'),
    pillarChips: document.getElementById('pillarChips'),
    pillarTag: document.getElementById('pillarTag'),
    logList: document.getElementById('logList'),
    btnNoChange: document.getElementById('btnNoChange'),
    btnUndo: document.getElementById('btnUndo'),
    btnReset: document.getElementById('btnReset'),
    btnClearLit: document.getElementById('btnClearLit'),
    btnPlanDone: document.getElementById('btnPlanDone')
  };

  // 坐标系：第 1 行在最下面（离玩家最近），第 1 列在最左边，和平面直角坐标系一致。
  function makeGrid(host, kind) {
    host.innerHTML = '';
    var frag = document.createDocumentFragment();
    var d, c, r;
    // 表头：列号 1..8
    for (c = 0; c <= 8; c++) {
      d = document.createElement('div');
      d.className = 'gcell lbl';
      d.textContent = c === 0 ? '' : c;
      frag.appendChild(d);
    }
    // 数据行：从上到下是第 8 行 … 第 1 行
    for (var disp = 1; disp <= 8; disp++) {
      r = 9 - disp;
      d = document.createElement('div');
      d.className = 'gcell lbl';
      d.textContent = r;
      frag.appendChild(d);
      for (c = 1; c <= 8; c++) {
        d = document.createElement('div');
        d.className = 'gcell';
        d.dataset.cell = String(Engine.cellId(r - 1, c - 1));
        d.dataset.kind = kind;
        frag.appendChild(d);
      }
    }
    host.appendChild(frag);
  }

  function paintGrid(host, isTarget) {
    var cells = host.querySelectorAll('.gcell[data-cell]');
    for (var i = 0; i < cells.length; i++) {
      var cell = Number(cells[i].dataset.cell);
      var on = isTarget ? S.target.has(cell) : S.lit.has(cell);
      cells[i].classList.toggle(isTarget ? 'on' : 'lit', on);
      cells[i].classList.toggle('changed', !isTarget && cell === lastTile);
    }
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    var targetReady = S.target.size === 12;

    if (!targetReady && S.phase === 'sweep' && S.observations.length === 0) {
      el.kicker.textContent = '第一步';
      el.text.innerHTML = '先在左边的沙包表点出 <b>12 格</b>';
      el.expect.textContent = '对照台阶图，把 12 个沙包的位置标进 8×8 表格（已标 ' + S.target.size + ' 格）。';
      el.badge.textContent = '待填写';
      el.badge.className = 'badge';
      el.planCard.hidden = true;
      el.pending.textContent = S.pending === null ? '无' : S.pending + ' 号';
      paintGrid(el.targetGrid, true);
      paintGrid(el.litGrid, false);
      el.targetFoot.textContent = S.target.size + ' / 12';
      renderPillars();
      renderLog();
      save();
      return;
    }

    current = Engine.nextInstruction(S);
    if (current.kind === 'done') {
      el.kicker.textContent = '完成';
      el.badge.textContent = '通关';
      el.badge.className = 'badge done';
    } else if (current.kind === 'plan') {
      el.kicker.textContent = '执行';
      el.badge.textContent = '待执行';
      el.badge.className = 'badge on';
    } else {
      el.kicker.textContent = S.phase === 'sweep' ? '摸底' : '推断中';
      el.badge.textContent = '推演中';
      el.badge.className = 'badge';
    }

    el.text.innerHTML = current.text || '';
    el.expect.innerHTML = current.expect || '';
    if (S.error) {
      el.expect.innerHTML = '<span class="error">' + S.error + '</span>';
    }
    el.pending.textContent = S.pending === null ? '无' : S.pending + ' 号';

    /* 执行清单 */
    if (current.kind === 'plan' && current.steps && current.steps.length) {
      var sig = JSON.stringify(current.steps);
      if (sig !== planSig) { planSig = sig; checked = new Set(); }
      elfPlan();
      el.planCard.hidden = false;
    } else {
      el.planCard.hidden = true;
    }

    paintGrid(el.targetGrid, true);
    paintGrid(el.litGrid, false);
    el.targetFoot.textContent = S.target.size + ' / 12';
    if (S.target.size !== 12) {
      el.targetFoot.textContent = S.target.size + ' / 12（应为 12，先补齐）';
    }

    renderPillars();
    renderLog();
    el.btnNoChange.disabled = !(current.kind === 'sweep' || current.kind === 'solve');
    save();
  }

  function elfPlan() {
    el.planList.innerHTML = '';
    current.steps.forEach(function (st, i) {
      var li = document.createElement('li');
      var box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = checked.has(i);
      box.addEventListener('change', function () {
        if (box.checked) checked.add(i); else checked.delete(i);
        li.classList.toggle('done', box.checked);
        save();
      });
      var label = document.createElement('span');
      label.innerHTML = '按 <b>' + st.a + ' 号</b> → 按 <b>' + st.b + ' 号</b>　<span class="tag">翻 ' + Engine.cellLabel(st.cell) + '</span>';
      li.appendChild(box);
      li.appendChild(label);
      li.classList.toggle('done', checked.has(i));
      el.planList.appendChild(li);
    });
  }

  function renderPillars() {
    var res = Engine.solveMapping(S.observations);
    var map = res.ambiguous ? null : (res.m0 || res.m1);
    var rows = [], cols = [];
    if (map) {
      for (var r = 0; r < 8; r++) if (map.row[r] !== null) rows[map.row[r]] = r + 1;
      for (var c = 0; c < 8; c++) if (map.col[c] !== null) cols[map.col[c]] = c + 1;
    }
    var html = '';
    var known = 0;
    for (var p = 1; p <= 16; p++) {
      var txt = '<span class="chip">' + p + ' 号 ?</span>';
      if (rows[p]) { txt = '<span class="chip known"><b>' + p + '</b> 号 · 行 ' + rows[p] + '</span>'; known++; }
      else if (cols[p]) { txt = '<span class="chip known"><b>' + p + '</b> 号 · 列 ' + cols[p] + '</span>'; known++; }
      html += txt;
    }
    el.pillarChips.innerHTML = html;
    el.pillarTag.textContent = known ? known + ' / 16 已定' : '待推断';
  }

  function renderLog() {
    el.logList.innerHTML = '';
    logs.slice(-8).reverse().forEach(function (t) {
      var li = document.createElement('li');
      li.innerHTML = t;
      el.logList.appendChild(li);
    });
  }

  function addLog(html) {
    logs.push(html);
    if (logs.length > 200) logs.shift();
  }

  /* ---------------- 交互 ---------------- */

  function afterSync() {
    lastTile = null;
    checked = new Set();
    render();
  }

  function reportTile(cell) {
    if (!current) return;
    if (current.kind !== 'sweep' && current.kind !== 'solve') return;
    var presses = current.presses;
    Engine.applySync(S, presses, cell);
    lastTile = cell;
    addLog('按 <b>' + presses.join('、') + '</b> → 亮/灭 <b>' + Engine.cellLabel(cell) + '</b>');
    afterSync();
  }

  function reportNoChange() {
    if (!current) return;
    if (current.kind !== 'sweep' && current.kind !== 'solve') return;
    var presses = current.presses;
    Engine.applySync(S, presses, null);
    addLog('按 <b>' + presses.join('、') + '</b> → 没变化');
    afterSync();
  }

  el.targetGrid.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.classList.contains('gcell') || t.classList.contains('lbl')) return;
    var cell = Number(t.dataset.cell);
    Engine.toggleTargetCell(S, cell);
    render();
  });

  el.litGrid.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.classList.contains('gcell') || t.classList.contains('lbl')) return;
    if (!current || (current.kind !== 'sweep' && current.kind !== 'solve')) return;
    if (S.target.size !== 12) return;
    reportTile(Number(t.dataset.cell));
  });

  el.btnNoChange.addEventListener('click', function () {
    if (S.target.size !== 12) return;
    reportNoChange();
  });

  el.btnUndo.addEventListener('click', function () {
    if (Engine.undo(S)) {
      lastTile = null;
      checked = new Set();
      addLog('撤回上一步');
      render();
    }
  });

  // "重来"只清推断：地灯表必须始终等于玩家在游戏里看到的样子，
  // 按错/漏按后接着试，不用把亮格重新勾一遍。
  el.btnReset.addEventListener('click', function () {
    if (!armed(el.btnReset, '重来')) return;
    Engine.resetInference(S);
    lastTile = null;
    checked = new Set();
    addLog('已重来：推断清空，地灯表保持不动');
    render();
  });

  // 真要连地灯表一起归零时才用它
  el.btnClearLit.addEventListener('click', function () {
    if (!armed(el.btnClearLit, '清空地灯')) return;
    Engine.reset(S);
    lastTile = null;
    checked = new Set();
    addLog('已清空：地灯表与推断全部归零（沙包表保留）');
    render();
  });

  el.btnPlanDone.addEventListener('click', function () {
    if (!current || !current.steps) return;
    var lit = new Set(S.lit);
    current.steps.forEach(function (st, i) {
      if (!checked.has(i)) return;
      if (lit.has(st.cell)) lit.delete(st.cell); else lit.add(st.cell);
    });
    Engine.applyBatch(S, Array.from(lit));
    addLog('执行了 ' + checked.size + ' / ' + current.steps.length + ' 个对子');
    afterSync();
  });

  /* ---------------- 对照图放大 ---------------- */

  (function initLightbox() {
    var box = document.getElementById('lightbox');
    if (!box) return;
    Array.prototype.forEach.call(document.querySelectorAll('.refs img'), function (img) {
      // 有些预览环境不放行 img/ 下的文件（只给 html/css/js），那就换成 base64 兜底。
      // 兜底脚本是按需加载的，所以这里要等 Promise，不能同步判断。
      var fallback = function () {
        var key = img.getAttribute('data-ref');
        if (!key) return;
        ensureRefs().then(function (map) {
          var data = map && map[key];
          if (!data) return;
          if (img.getAttribute('src') === data) return;
          img.setAttribute('src', data);
        });
      };
      img.addEventListener('error', fallback);
      if (img.complete && !img.naturalWidth) fallback();

      img.addEventListener('click', function () {
        var big = document.createElement('img');
        big.src = img.getAttribute('src');
        big.alt = img.alt;
        box.innerHTML = '';
        box.appendChild(big);
        box.hidden = false;
      });
    });
    box.addEventListener('click', function () { box.hidden = true; box.innerHTML = ''; });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { box.hidden = true; box.innerHTML = ''; }
    });
  })();

  /* ---------------- 启动 ---------------- */

  makeGrid(el.targetGrid, 'target');
  makeGrid(el.litGrid, 'lit');
  load();
  render();

  // 调试/自测钩子：tests/selftest.js 靠它读状态
  window.__app = {
    state: function () { return S; },
    current: function () { return current; },
    ensureRefs: ensureRefs,
    render: render
  };
})();