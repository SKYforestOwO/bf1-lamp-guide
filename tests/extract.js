const fs = require('fs');
const h = fs.readFileSync(process.argv[2] || 'selftest_dom.html', 'utf8');
const m = h.match(/<(pre|div) id="selftestOut"[^>]*>([\s\S]*?)<\/\1>/);
if (!m) { console.log('NOT FOUND; title=', (h.match(/<title>([^<]*)<\/title>/) || [])[1]); process.exit(0); }
console.log(m[2].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
console.log('title=', (h.match(/<title>([^<]*)<\/title>/) || [])[1]);