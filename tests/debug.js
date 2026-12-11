const Engine = require('../js/engine.js');
function shuffle(a,r){for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
let x = 1>>>0; const rnd=()=>{x=(x*1664525+1013904223)>>>0;return x/4294967296;};
const pillars=shuffle([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16],rnd);
const rows=pillars.slice(0,8), cols=pillars.slice(8);
const rowOf=new Map(), colOf=new Map();
rows.forEach((p,i)=>rowOf.set(p,i)); cols.forEach((p,i)=>colOf.set(p,i));
function touch(a,b){ if(rowOf.has(a)&&colOf.has(b)) return Engine.cellId(rowOf.get(a),colOf.get(b)); if(rowOf.has(b)&&colOf.has(a)) return Engine.cellId(rowOf.get(b),colOf.get(a)); return null; }
console.log('rows', rows, 'cols', cols);
const set=new Set(); while(set.size<12) set.add(Math.floor(rnd()*64));
const s=Engine.createState([...set]);
for(let n=0;n<40;n++){
  const ins=Engine.nextInstruction(s);
  console.log(n, ins.kind, JSON.stringify(ins.presses), ins.text.replace(/<[^>]+>/g,''), 'sigma=',s.sigma, 'pending=',s.pending);
  if(ins.kind==='done') break;
  if(ins.kind==='error'){ console.log('ERR'); break; }
  if(ins.kind==='plan'){ console.log('steps', ins.steps.map(t=>[t.a,t.b,t.cell, touch(t.a,t.b)])); break; }
  const t = ins.presses.length===2 ? touch(ins.presses[0],ins.presses[1]) : touch(s.pending, ins.presses[0]);
  Engine.applySync(s, ins.presses, t);
}
const res=Engine.solveMapping(s.observations);
console.log('m0', res.m0 && res.m0.row, res.m0 && res.m0.col);
console.log('m1', res.m1 && res.m1.row, res.m1 && res.m1.col);
console.log('true row(by index)', Array.from({length:8},(_,i)=>rows[i]));
console.log('true col(by index)', Array.from({length:8},(_,i)=>cols[i]));