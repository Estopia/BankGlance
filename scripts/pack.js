// Makes the zip for the Chrome Web Store: node scripts/pack.js
// It's the extension folder without the address used for development, so a program on someone's computer can't pose as the website.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const from = path.join(__dirname, '../extension'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bgpack-')), at = (f) => path.join(tmp, f);
fs.cpSync(from, tmp, { recursive: true, filter: (f) => !path.basename(f).startsWith('.') });
const m = JSON.parse(fs.readFileSync(at('manifest.json'), 'utf8')), isLocal = (u) => u.includes('localhost');
// The store refuses anything longer.
for (const [k, most] of [['name', 75], ['description', 132]]) if (m[k].length > most) throw new Error(`The ${k} is ${m[k].length} characters, and the store allows ${most}`);
for (const c of m.content_scripts) c.matches = c.matches.filter((u) => !isLocal(u));
fs.writeFileSync(at('manifest.json'), JSON.stringify(m, null, 2));
fs.writeFileSync(at('site.js'), fs.readFileSync(at('site.js'), 'utf8').replace(", 'http://localhost:5187'", ''));
for (const f of fs.readdirSync(tmp)) if (/\.(js|json|html)$/.test(f) && isLocal(fs.readFileSync(at(f), 'utf8'))) throw new Error(`${f} still mentions localhost`);
const out = path.join(__dirname, '../store'), zip = path.join(out, `bankglance-${m.version}.zip`); fs.mkdirSync(out, { recursive: true }); fs.rmSync(zip, { force: true });
execFileSync('zip', ['-q', '-X', '-r', zip, '.'], { cwd: tmp }); fs.rmSync(tmp, { recursive: true });
console.log(`Made ${path.relative(process.cwd(), zip)}, ${Math.round(fs.statSync(zip).size / 1024)} KB`);
