/*
 * 界面自测：用真实的 DOM 点击走完一整局，验证"点地灯格 → 同步 → 下一步"这条链路。
 * 只有 index.html?selftest=1 时才会被加载。
 */
(function () {
  'use strict';

  var errors = [];
  window.addEventListener('error', function (e) {
    errors.push((e.message || 'error') + ' @ ' + (e.filename || '') + ':' + (e.lineno || 0));
  });

  var out = document.createElement('pre');
  out.id = 'selftestOut';
  out.style.cssText = 'position:fixed;left:0;bottom:0;max-height:40vh;overflow:auto;background:#000;color:#0f0;font-size:12px;z-index:9999;margin:0;padding:8px;width:100%';
  document.body.appendChild(out);

  function log(s) { out.textContent += s + '\n'; }

  function click(el) {
    if (!el) throw new Error('元素不存在');
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  function cellEl(gridId, cell) {
    return document.querySelector('#' + gridId + ' .gcell[data-cell="' + cell + '"]');
  }

  var app = window.__app;

  /* 随机生成一份"游戏真实身份"：row[i]=柱子号, col[j]=柱子号 */
  function makeTruth(seed) {
    var pool = [];
    for (var i = 1; i <= 16; i++) pool.push(i);
    var x = seed >>> 0 || 1;
    for (var k = pool.length - 1; k > 0; k--) {
      x = (x * 1664525 + 1013904223) >>> 0;
      var j = x % (k + 1);
      var t = pool[k]; pool[k] = pool[j]; pool[j] = t;
    }
    return { row: pool.slice(0, 8), col: pool.slice(8, 16) };
  }

  function predict(truth, a, b) {
    var r = truth.row.indexOf(a), c = truth.col.indexOf(b);
    if (r >= 0 && c >= 0) return r * 8 + c;
    r = truth.row.indexOf(b); c = truth.col.indexOf(a);
    if (r >= 0 && c >= 0) return r * 8 + c;
    return null;
  }

  function run(seed) {
    var truth = makeTruth(seed);
    // 上一局可能留着亮格（"重来"现在会保住地灯表），先清空
    if (app.state().lit.size) {
      click(document.getElementById('btnClearLit'));
      click(document.getElementById('btnClearLit'));
    }

    // 1. 填 12 格沙包（先清空，因为 reset 会保留上一局的沙包）
    var bags = [0, 13, 23, 30, 38, 46, 52, 58, 62, 49, 11, 41];
    app.state().target.clear();
    app.render();
    bags.forEach(function (cell) { click(cellEl('targetGrid', cell)); });

    if (app.state().target.size !== 12) throw new Error('沙包表没填满');

    var guard = 0;
    while (guard++ < 300) {
      var cur = app.current();
      if (!cur) throw new Error('没有指令');

      if (cur.kind === 'done') break;

      if (cur.kind === 'plan') {
        var boxes = document.querySelectorAll('#planList input[type=checkbox]');
        if (!boxes.length) throw new Error('执行清单是空的');
        for (var i = 0; i < boxes.length; i++) click(boxes[i]);
        click(document.getElementById('btnPlanDone'));
        continue;
      }

      if (cur.kind === 'error') throw new Error('引擎报错：' + cur.text);

      var presses = cur.presses || [];
      var a, b;
      if (presses.length === 2) { a = presses[0]; b = presses[1]; }
      else { a = app.state().pending; b = presses[0]; }

      var cell = predict(truth, a, b);
      if (guard <= 25) {
        log('#' + guard + ' [' + cur.kind + '] phase=' + app.state().phase +
            ' ptr=' + app.state().sweepPointer + ' obs=' + app.state().observations.length +
            ' pending=' + app.state().pending + ' presses=' + JSON.stringify(presses) +
            ' → ' + (cell === null ? '没变化' : '格' + cell));
      }
      if (cell === null) {
        click(document.getElementById('btnNoChange'));
      } else {
        click(cellEl('litGrid', cell));
      }
    }

    var badge = document.getElementById('phaseBadge').textContent;
    if (badge.indexOf('通关') < 0) throw new Error('没通关，徽章是：' + badge + '（用了 ' + guard + ' 步）');
    return guard;
  }

  setTimeout(function () {
    try {
      if (!app) throw new Error('__app 没挂上，app.js 可能没跑完');
      var seeds = [1, 7, 42, 99, 12345];
      for (var i = 0; i < seeds.length; i++) {
        var used = run(seeds[i]);
        log('seed ' + seeds[i] + ' OK，' + used + ' 步');
        // 用界面上的"重来"（两步确认）——只清推断，地灯表必须保住
        var litBefore = app.state().lit.size;
        click(document.getElementById('btnReset'));
        click(document.getElementById('btnReset'));
        if (app.state().observations.length !== 0) throw new Error('重来没清空观察记录');
        if (app.state().pending !== null) throw new Error('重来没清空 pending');
        if (app.state().lit.size !== litBefore) throw new Error('重来把地灯表清了：' + litBefore + ' -> ' + app.state().lit.size);
        if (app.state().target.size !== 12) throw new Error('重来把沙包表也清了');

        // "清空地灯"才连地灯表一起清
        click(document.getElementById('btnClearLit'));
        click(document.getElementById('btnClearLit'));
        if (app.state().lit.size !== 0) throw new Error('清空地灯没生效');
        if (app.state().target.size !== 12) throw new Error('清空地灯把沙包表也清了');
        app.render();
      }
      // 对照图：文件真能加载，点开能放大、能关掉
      var imgs = document.querySelectorAll('.refs img');
      if (imgs.length !== 6) throw new Error('对照图数量不对：' + imgs.length);
      Array.prototype.forEach.call(imgs, function (img) {
        if (!img.complete || !img.naturalWidth) throw new Error('对照图没加载：' + img.getAttribute('src'));
      });
      click(imgs[0]);
      var box = document.getElementById('lightbox');
      if (box.hidden || !box.querySelector('img')) throw new Error('点图没放大');
      click(box);
      if (!box.hidden) throw new Error('放大层关不掉');

      // 提示默认收起，点一下能展开
      var tipBox = document.querySelector('.tips');
      if (!tipBox) throw new Error('没有 Tips 区块');
      if (!tipBox.open) throw new Error('Tips 应该默认展开');
      if (document.querySelectorAll('.tips li').length !== 4) throw new Error('Tips 条数不对：' + document.querySelectorAll('.tips li').length);
      var tipText = tipBox.textContent.replace(/\s/g, '');
      if (tipText.indexOf('选德军摸你穷带磁吸地雷能炸墙，可以少跑腿') < 0) throw new Error('Tips 第一条文案不对');
      if (tipText.indexOf('不要长时间挂机，会被ea肘击') < 0) throw new Error('Tips 第三条文案不对');
      if (tipText.indexOf('最后没通关，先回去核对沙包') < 0) throw new Error('Tips 第四条文案不对');
      if (document.getElementById('mech').textContent.indexOf('常讲错') >= 0) throw new Error('机制详解里还留着“常讲错”那一栏');
      var tipSection = document.getElementById('tips');
      if (tipSection.previousElementSibling) throw new Error('Tips 不在最上面');
      click(tipBox.querySelector('summary'));
      if (tipBox.open) throw new Error('Tips 收不起来');
      if (tipBox.getBoundingClientRect().height > 40) throw new Error('收起后应该只剩一行 Tips，实际高 ' + tipBox.getBoundingClientRect().height);
      click(tipBox.querySelector('summary'));
      if (!tipBox.open) throw new Error('Tips 展不开');

      // 机制表存在且四行规则
      var rows = document.querySelectorAll('#mech .rules tbody tr');
      if (rows.length !== 4) throw new Error('机制表行数不对：' + rows.length);

      // 首屏不该包含 base64 兜底脚本（它 700 KB，会拖慢两个表格）
      if (document.querySelector('script[src="js/refs.js"]')) throw new Error('refs.js 又回到首屏了');

      // 图片兜底：故意指到不存在的文件，应该按需加载 refs.js 再换成 base64
      // （预览环境常常不让加载 img/）。因为是异步拉脚本，这里轮询最多 5 秒。
      var probe = imgs[0];
      var before = probe.getAttribute('src');
      var tries = 0;
      probe.setAttribute('src', 'img/__missing__.jpg');
      (function waitFallback() {
        try {
          if (String(probe.getAttribute('src')).indexOf('data:') !== 0) {
            if (++tries < 50) return setTimeout(waitFallback, 100);
            throw new Error('图片兜底没生效');
          }
          probe.setAttribute('src', before);
          if (errors.length) throw new Error('页面报错：' + errors.join(' | '));
          log('PASS');
          document.title = 'SELFTEST PASS';
        } catch (e2) {
          log('FAIL: ' + (e2 && e2.message ? e2.message : e2));
          document.title = 'SELFTEST FAIL';
        }
      })();
    } catch (e) {
      log('FAIL: ' + (e && e.message ? e.message : e));
      if (errors.length) log('捕获的错误：' + errors.join(' | '));
      document.title = 'SELFTEST FAIL';
    }
  }, 200);
})();