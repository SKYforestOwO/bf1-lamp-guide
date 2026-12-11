const Engine = require('../js/engine.js');
function shuffle(arr, rnd){ for(let i=arr.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];} return arr; }
function makeTruth(rnd){
  const pillars = shuffle([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16], rnd);
  const rows = pillars.slice(0,8), cols = pillars.slice(8);
  const rowOf=new Map(), colOf=new Map();
  rows.forEach((p,i)=>rowOf.set(p,i)); cols.forEach((p,i)=>colOf.set(p,i));
  return (a,b)=> (rowOf.has(a)&&colOf.has(b)) ? Engine.cellId(rowOf.get(a),colOf.get(b))
              : (rowOf.has(b)&&colOf.has(a)) ? Engine.cellId(rowOf.get(b),colOf.get(a)) : null;
}
let x = 1;
const rnd = () => { x = (x*1664525+1013904223)>>>0; return x/4294967296; };
const touch = makeTruth(rnd);
const target = new Set(); while (target.size < 12) target.add(Math.floor(rnd()*64));
const s = Engine.createState([...target]);
for (let i = 1; i <= 60; i++) {
  const ins = Engine.nextInstruction(s);
  console.log(i, ins.kind, 'presses=' + JSON.stringify(ins.presses), 'phase=' + s.phase,
              'ptr=' + s.sweepPointer, 'obs=' + s.observations.length, 'pending=' + s.pending,
              'lit=' + s.lit.size, 'sigma=' + s.sigma, 'steps=' + (ins.steps ? ins.steps.length : '-'));
  if (ins.kind === 'done') break;
  if (ins.kind === 'error') { console.log('ERR', ins.text); break; }
  if (ins.kind === 'plan') { console.log('steps:', JSON.stringify(ins.steps)); break; }
  let tile = ins.presses.length === 2 ? touch(ins.presses[0], ins.presses[1]) : touch(s.pending, ins.presses[0]);
  Engine.applySync(s, ins.presses, tile);
}