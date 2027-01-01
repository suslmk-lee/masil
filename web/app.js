const $ = id => document.getElementById(id), store = { get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };
let D, here = null, skip = 0, alt = 0, shown = null, turn = 0;

const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` };
const dist = (a, b) => { const r = Math.PI / 180, x = (a[0] - b[0]) * r * Math.cos((a[1] + b[1]) / 2 * r), y = (a[1] - b[1]) * r; return 6371000 * Math.hypot(x, y) };
// 어림: 가까우면 걷고, 멀면 타고 내리는 12분에 분당 500m(직선거리의 1.3배 기준)
const ride = m => m * 1.3 / 67 <= 20 ? Math.round(m * 1.3 / 67) : Math.round(12 + m * 1.3 / 500);
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = Math.imul(h ^ h >>> 15, 2246822507); return (h ^ h >>> 13) >>> 0 };
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : '' };

// 시간 안에 되는 코스들. 모두 넘치면 limit 없이 부를 때만 돌려준다
function plans(c, from, limit = Infinity) {
  return c.v.map((v, i) => { const go = ride(dist(from, v.a)), back = ride(dist(v.b, from)); return { c, i, go, back, total: go + v.m + back } }).filter(p => p.total <= limit);
}

function choose(from, budget, name) {
  const been = store.get('been') || [], seen = store.get('seen') || {}, day = today();
  const recent = Object.entries(seen).filter(([d]) => d !== day).map(([, k]) => k);
  const fit = D.courses.filter(c => !been.includes(c.k)).map(c => plans(c, from, budget)[0]).filter(Boolean);
  const fresh = fit.filter(p => !recent.includes(p.c.k)), pool = fresh.length ? fresh : fit;
  // 출발지에서 가까운 동네(시간이 길수록 넓게) 중 함께 고른 AI 가 많은 절반에서, 날짜와 조건으로 정해지는 순서대로 하나
  const near = pool.sort((x, y) => x.go + x.back - y.go - y.back).slice(0, budget / 10), key = p => hash([day, name, budget, p.c.k].join());
  const top = near.sort((x, y) => y.c.n - x.c.n || x.total - y.total).slice(0, Math.max(6, Math.ceil(near.length / 2))).sort((x, y) => key(x) - key(y));
  return { fit, p: top[skip % (top.length || 1)] };
}

async function show() {
  const act = $('act'); $('pick').after(act);
  const mine = ++turn, name = $('o').value.trim(), from = here || D.stations[name] || D.stations[name + '역'];
  act.hidden = true;
  if (!from) { $('pick').hidden = true; return say(`‘${name}’은 역 목록에 없습니다. 수도권 전철역 이름으로 넣어 주세요. 경의중앙선에만 있는 역은 아직 없습니다.`, true) }
  const [H, M] = ($('d').value || '11:00').split(':').map(Number), budget = +$('b').value, now = new Date(), start = H * 60 + M;
  const [wanted, no] = decodeURIComponent(location.hash.slice(1)).split('/'), forced = D.courses.find(c => c.k === wanted);
  const picked = forced ? { fit: [], p: { c: forced } } : choose(from, budget, name.replace(/역$/, '')), { fit } = picked;
  let ways = picked.p ? plans(picked.p.c, from, budget) : [];
  if (forced && !ways.length) ways = plans(forced, from);
  const first = Math.max(0, ways.findIndex(w => w.i === no - 1)), p = ways[(first + alt) % ways.length];
  if (!p) { $('pick').hidden = true; return say(budget < 300 ? '이 시간 안에 다녀올 새 동네가 없습니다. 시간을 늘려 보세요.' : '이 출발지에서 다녀올 새 동네가 없습니다. 다른 역으로 바꿔 보세요.', true) }
  const slow = setTimeout(() => say('동네를 불러오는 중입니다. 조금 걸리고 있어요.'), 1500);
  try {
    const r = await fetch(p.c.p + (p.i ? `${p.i + 1}.html` : '')); if (!r.ok) throw 0;
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    if (mine !== turn) return;
    $('pick').replaceChildren(document.adoptNode(doc.querySelector('article'))); $('pick').hidden = false;
  } catch { if (mine === turn) { $('pick').hidden = true; say('동네 정보를 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.', true) } return } finally { clearTimeout(slow) }
  const arrive = start + p.go;
  $('pick').querySelectorAll('time').forEach(t => t.textContent = clock(arrive + +t.dataset.off));
  $('pick').querySelector('.trip').replaceChildren(clock(start), Object.assign(document.createElement('i'), { textContent: ' → ' }), Object.assign(document.createElement('strong'), { textContent: `${clock(start + p.total)} 귀가` }));
  $('pick').querySelector('.plate').after(act);
  const day = start < now.getHours() * 60 + now.getMinutes() - 5 ? '내일 나서는 일정입니다. ' : '', over = p.total - budget;
  const stale = (Date.now() - new Date(D.week + 'T00:00+09:00')) / 864e5 > 14 ? ` 추천은 ${D.week} 주 측정이라 오래됐을 수 있습니다.` : '';
  say(`${day}가는 데 ${p.go}분, 오는 데 ${p.back}분쯤.` + (forced ? (over > 0 ? ` 정한 시간보다 ${over}분 깁니다.` : '') : ` 다녀올 수 있는 ${fit.length}곳 중 오늘의 한 곳입니다.`) + stale);
  if (arrive % 1440 < 630 || arrive % 1440 > 1200) $('msg').textContent += ` ${clock(arrive)}에 도착하면 식당이 닫았을 수 있으니 먼저 확인하세요.`;
  shown = p; act.hidden = false;
  $('alt').hidden = ways.length < 2; $('alt').textContent = `이 동네 다른 가게 ${ways.indexOf(p) + 1}/${ways.length}`;
  if (!forced) { const seen = store.get('seen') || {}; seen[today()] = p.c.k; store.set('seen', Object.fromEntries(Object.entries(seen).slice(-14))) }
}

const redo = () => { if (location.hash) history.replaceState(null, '', location.pathname); skip = alt = 0; show() };
$('o').onchange = () => { here = null; store.set('from', $('o').value.trim()); location.hash ? show() : redo() };
$('o').onfocus = () => $('o').select();
$('d').onchange = show;
$('b').onchange = () => { store.set('budget', $('b').value); location.hash ? show() : redo() };
$('f').onsubmit = e => { e.preventDefault(); $('o').blur() };
$('alt').onclick = () => { alt++; show() };
$('skip').onclick = () => { alt = 0; if (location.hash) history.replaceState(null, '', location.pathname); skip++; show(); scrollTo({ top: 0 }) };
$('done').onclick = () => { alt = 0; const been = [...new Set([...(store.get('been') || []), shown.c.k])]; store.set('been', been); if (location.hash) history.replaceState(null, '', location.pathname); show(); $('been').textContent = `다녀온 동네 ${been.length}곳. 다시 권하지 않습니다.` };
$('share').onclick = async () => {
  const url = new URL(shown.c.p + (shown.i ? `${shown.i + 1}.html` : ''), location.href).href, title = `오늘 마실은 ${shown.c.k.split('-').pop()}`;
  try { if (navigator.share) await navigator.share({ title, url }); else { await navigator.clipboard.writeText(url); $('share').textContent = '주소를 복사했습니다' } } catch (e) { if (e.name !== 'AbortError') prompt('이 주소를 복사하세요', url) }
};
$('loc').onclick = () => {
  if (!navigator.geolocation) return say('이 브라우저는 위치를 알려 주지 않습니다. 역 이름을 넣어 주세요.', true);
  say('위치를 확인하고 있습니다.');
  navigator.geolocation.getCurrentPosition(p => { here = [p.coords.longitude, p.coords.latitude]; $('o').value = '지금 있는 곳'; redo() }, () => say('위치를 받지 못했습니다. 역 이름을 넣어 주세요.', true), { timeout: 10000 });
};
addEventListener('hashchange', show);

(async () => {
  const now = new Date(), h = now.getHours();
  $('d').value = h >= 10 && h < 19 ? clock(h * 60 + now.getMinutes()) : '11:00';
  if (store.get('from')) $('o').value = store.get('from');
  if (store.get('budget')) $('b').value = store.get('budget');
  const slow = setTimeout(() => say('동네 목록을 불러오는 중입니다.'), 1500);
  try { const r = await fetch('data.json'); if (!r.ok) throw 0; D = await r.json() } catch { return say('동네 목록을 불러오지 못해 예시 동네를 보여 드립니다. 새로 고쳐 주세요.', true) } finally { clearTimeout(slow) }
  show();
})();
