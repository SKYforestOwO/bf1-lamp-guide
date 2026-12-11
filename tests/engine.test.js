// 引擎自测：模拟真实对局，验证"推断 + 方案"能真正把灯点对。
const Engine = require('../js/engine.js');

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeTruth(rnd) {
  const pillars = shuffle([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16], rnd);
  const rows = pillars.slice(0, 8);   // rows[i] = 行号 i 的柱子
  const cols = pillars.slice(8);      // cols[i] = 列号 i 的柱子
  const rowOf = new Map(), colOf = new Map();
  rows.forEach((p, i) => rowOf.set(p, i));
  cols.forEach((p, i) => colOf.set(p, i));
  function touch(a, b) {
    if (rowOf.has(a) && colOf.has(b)) return Engine.cellId(rowOf.get(a), colOf.get(b));
    if (rowOf.has(b) && colOf.has(a)) return Engine.cellId(rowOf.get(b), colOf.get(a));
    return null; // 同轴
  }
  return { rows, cols, touch };
}

function randomTarget(rnd) {
  const set = new Set();
  while (set.size < 12) set.add(Math.floor(rnd() * 64));
  return [...set];
}

function runOne(seed) {
  let x = seed >>> 0;
  const rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  const truth = makeTruth(rnd);
  const target = randomTarget(rnd);
  const s = Engine.createState(target);

  let guard = 0;
  let instructions = 0;
  let planSteps = 0;
  while (guard++ < 500) {
    const ins = Engine.nextInstruction(s);
    instructions++;
    if (ins.kind === 'done') break;
    if (ins.kind === 'error') throw new Error('引擎报错：' + ins.text);
    if (ins.kind === 'plan') {
      const lit = new Set(s.lit);
      for (const st of ins.steps) {
        const cell = truth.touch(st.a, st.b);
        if (cell === null) throw new Error('方案给出同轴对子：' + st.a + ',' + st.b);
        if (lit.has(cell)) lit.delete(cell); else lit.add(cell);
        planSteps++;
      }
      Engine.applyBatch(s, [...lit]);
      continue;
    }
    if (ins.kind === 'done') break;
    let tile = null;
    if (ins.presses.length === 2) tile = truth.touch(ins.presses[0], ins.presses[1]);
    else tile = truth.touch(s.pending, ins.presses[0]);
    Engine.applySync(s, ins.presses, tile);
  }
  if (guard >= 500) throw new Error('死循环');
  if (!Engine.isWin(s)) throw new Error('没通关，差 ' + JSON.stringify(Engine.diffCells(s)));
  return { instructions, planSteps };
}

let maxInstr = 0, maxSteps = 0;
const N = 500;
for (let seed = 1; seed <= N; seed++) {
  const r = runOne(seed);
  maxInstr = Math.max(maxInstr, r.instructions);
  maxSteps = Math.max(maxSteps, r.planSteps);
}
console.log('OK  ' + N + ' 局全部通关');
console.log('最多指令数（含同步）: ' + maxInstr);
console.log('最多批量按键对子: ' + maxSteps);

// 定向断言：同轴判定 + 异轴翻转 + 撤销
(function () {
  const s = Engine.createState([0, 9, 18]);
  Engine.applySync(s, [1, 2], 0);      // 1,2 异轴翻 0 号格
  if (s.pending !== null) throw new Error('翻格后 pending 应为空');
  if (!s.lit.has(0)) throw new Error('lit 未记录');
  Engine.applySync(s, [3], null);      // 3 与空 pending -> 只建 pending
  if (s.pending !== 3) throw new Error('pending 应为 3');
  Engine.applySync(s, [4], null);      // (3,4) 无变化 -> pending=4
  if (s.pending !== 4) throw new Error('pending 应为 4');
  Engine.undo(s);
  if (s.pending !== 3) throw new Error('撤销后 pending 应为 3');
  const g = Engine.colorGroups(s.observations);
  if (g.color[1] === g.color[2]) throw new Error('1、2 应异色');
  console.log('OK  基础机制断言');
})();

// 重来语义：只清推断，地灯表不动；reset 才连地灯表一起清
(function () {
  const s = Engine.createState([0, 9, 18]);
  Engine.applySync(s, [1, 2], 0);
  Engine.applySync(s, [3], null);
  const lit = Array.from(s.lit).sort();
  Engine.resetInference(s);
  if (s.observations.length || s.pending !== null || s.phase !== 'sweep') throw new Error('resetInference 没清干净');
  if (Array.from(s.lit).sort().join() !== lit.join()) throw new Error('resetInference 动了地灯表');
  Engine.reset(s);
  if (s.lit.size !== 0) throw new Error('reset 没清地灯表');
  if (s.target.size !== 3) throw new Error('reset 动了沙包表');
  console.log('OK  重来只清推断');
})();