// Gallery of the ready-made elements, grouped by outline section (a self-contained HTML page).
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '../public');
function html(assets, order = [], titles = []) {
  const A = assets.map(a => ({ id: a.id, sec: String(a.sec ?? 'general'), desc: a.desc || '', w: a.w ?? a.bbox[2], h: a.h ?? a.bbox[3], strokes: a.strokes.map(s => typeof s === 'string' ? { d: s } : s) }));
  const name = {}; order.forEach((s, i) => name[s] = `${i + 1}. ${titles[i] || s}`);
  const secs = [...new Set([...order.filter(s => A.some(a => a.sec === s)), ...A.map(a => a.sec)])];
  const js = f => fs.readFileSync(path.join(PUB, f), 'utf8');
  return `<!doctype html><meta charset=utf-8><title>drawalong: ready-made elements</title><style>body{background:#faf5ea;font:13px system-ui;margin:16px;color:#333}h2{margin:18px 0 6px;font-size:16px}.g{display:flex;flex-wrap:wrap;gap:10px}figure{margin:0;background:#fff8;border:1px solid #e6dcc8;border-radius:6px;padding:4px}figcaption{font:12px ui-monospace;text-align:center;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}canvas{display:block}</style><body><script>${js('ink.js')}</script><script>
const A=${JSON.stringify(A)},S=${JSON.stringify(secs)},N=${JSON.stringify(name)};document.body.insertAdjacentHTML('beforeend','<h1>Ready-made elements: '+A.length+'</h1>');
for(const s of S){const h=document.createElement('h2');h.textContent=(N[s]||s)+' ('+A.filter(a=>a.sec===s).length+')';document.body.append(h);const g=document.createElement('div');g.className='g';document.body.append(g);
for(const a of A.filter(a=>a.sec===s)){const f=document.createElement('figure'),c=document.createElement('canvas'),k=Math.min(240/a.w,180/a.h);c.width=a.w*k;c.height=a.h*k;f.append(c);const cap=document.createElement('figcaption');cap.textContent=a.id;cap.title=a.desc;f.append(cap);g.append(f);
const x=c.getContext('2d');x.fillStyle=Ink.PAPER;x.fillRect(0,0,c.width,c.height);x.scale(k,k);x.lineCap=x.lineJoin='round';let sid=1;for(const st of a.strokes){try{const b=Ink.build({d:st.d,sid:sid++,hatch:st.hatch},{x:0,y:0}),P=q=>{x.beginPath();for(const s of q)s.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.stroke()};x.strokeStyle=st.c==='a'?Ink.ACC:Ink.INK;x.lineWidth=Ink.LW;P(b.main);x.lineWidth=Ink.LW*.72;P(b.second);if(b.hatch.length){x.lineWidth=Ink.LW*.62;P(b.hatch)}}catch(e){f.style.outline='3px solid red'}}}}
</script>`;
}
module.exports = { html };
