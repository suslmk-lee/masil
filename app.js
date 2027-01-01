const $ = id => document.getElementById(id), store = { get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };
const V = document.currentScript.dataset.v;
let D, sky = null, here = null, skip = 0, alt = 0, shown = null, turn = 0;

const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` };
const dist = (a, b) => { const r = Math.PI / 180, x = (a[0] - b[0]) * r * Math.cos((a[1] + b[1]) / 2 * r), y = (a[1] - b[1]) * r; return 6371000 * Math.hypot(x, y) };
// 어림: 가까우면 걷고, 멀면 타고 내리는 12분에 분당 500m(직선거리의 1.3배 기준)
const ride = m => m * 1.3 / 67 <= 20 ? Math.round(m * 1.3 / 67) : Math.round(12 + m * 1.3 / 500);
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = Math.imul(h ^ h >>> 15, 2246822507); return (h ^ h >>> 13) >>> 0 };
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : '' };

// 시간 안에 되는 코스들. 모두 넘치면 limit 없이 부를 때만 돌려준다
function plans(c, from, limit = Infinity) {
  return c.v.map((v, i) => { const go = ride(dist(from, v.a)), back = ride(dist(v.b, from)); return { c, i, go, back, walk: v.w, ai: v.n, late: v.late, total: go + v.m + back } }).filter(p => p.total <= limit);
}

// 나서서 돌아올 때까지의 예보. 가게 안은 실내이니, 궂으면 바깥에서 걷는 시간을 줄인다
function weather(start, budget, tomorrow) {
  if (!sky) return null;
  const a = Math.floor(start / 60) + (tomorrow ? 24 : 0), cut = k => sky[k].slice(a, a + Math.ceil(budget / 60) + 1).filter(v => v !== null);
  const feel = cut('apparent_temperature'), code = cut('weather_code'), rain = Math.max(...cut('precipitation_probability')), wet = Math.max(...cut('precipitation'));
  if (!feel.length || !code.length) return null;
  const low = Math.round(Math.min(...feel)), high = Math.round(Math.max(...feel)), day = tomorrow ? '내일' : '오늘';
  if ((rain >= 60 || wet >= .5) && code.some(c => c >= 71 && c <= 77 || c === 85 || c === 86)) return { bad: true, text: `${day} 이 시간엔 눈 예보` };
  if (rain >= 60 || wet >= .5) return { bad: true, text: `${day} 이 시간엔 비 예보` };
  if (low <= -10) return { bad: true, text: `${day} 체감 ${low}도` };
  if (high >= 33) return { bad: true, text: `${day} 체감 ${high}도` };
  return { bad: false, text: `${day} 체감 ${low === high ? low : `${low}~${high}`}도, 비 소식 없음` };
}

// 궂은 날엔 15분 이하로 걷는 곳, 17시 전에는 고깃집이 아닌 곳을 먼저 본다. 그런 곳이 없으면 조건을 푼다
const prefer = (list, bad, start) => [bad && (p => p.walk <= 15), p => !p.late || start + p.go >= 1020].filter(Boolean).reduce((l, ok) => l.some(ok) ? l.filter(ok) : l, list);

function choose(from, budget, name, bad, start) {
  const been = store.get('been') || [], seen = store.get('seen') || {}, day = today();
  const recent = Object.entries(seen).filter(([d]) => d !== day).map(([, k]) => k);
  const fit = D.courses.filter(c => !been.includes(c.k)).map(c => { return prefer(plans(c, from, budget), bad, start).sort((x, y) => y.ai - x.ai || x.walk - y.walk)[0] }).filter(Boolean);
  const fresh = fit.filter(p => !recent.includes(p.c.k)), open = fresh.length ? fresh : fit, pool = prefer(open, bad, start);
  // 출발지에서 가까운 동네(시간이 길수록 넓게) 중 함께 고른 AI 가 많은 절반에서, 날짜와 조건으로 정해지는 순서대로 하나
  const near = pool.sort((x, y) => x.go + x.back - y.go - y.back).slice(0, budget / 10), key = p => hash([day, name, budget, p.c.k].join());
  const top = near.sort((x, y) => y.ai - x.ai || x.total - y.total).slice(0, Math.max(6, Math.ceil(near.length / 2))).sort((x, y) => key(x) - key(y));
  return { p: top[skip % (top.length || 1)] };
}

// 서울 지도: 시간 안에 다녀올 동네만 켠다. 막대를 끄는 동안에는 지도만, 놓으면 동네도 다시 고른다
const hours = m => `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
const origin = () => here || D.stations[$('o').value.trim()] || D.stations[$('o').value.trim() + '역'];
function lights() {
  const from = origin(), budget = +$('b').value, been = store.get('been') || []; $('bt').textContent = hours(budget);
  if (!from) return;
  const need = D.courses.map(c => been.includes(c.k) ? Infinity : Math.min(...plans(c, from).map(p => p.total))), on = need.map(n => n <= budget), count = on.filter(Boolean).length;
  const last = need.reduce((a, n, i) => on[i] && (a < 0 || n > need[a]) ? i : a, -1), dong = c => c.k.split('-').pop();
  if (!$('lamps').childElementCount) $('lamps').innerHTML = D.courses.map(c => `<circle cx="${c.g[0]}" cy="${c.g[1]}" r="6"/>`).join('');
  [...$('lamps').children].forEach((e, i) => e.setAttribute('class', (been.includes(D.courses[i].k) ? 'been' : on[i] ? 'on' : '') + (shown && shown.c === D.courses[i] ? ' pick' : '')));
  const [x0, y0, x1, y1, w, h] = D.box, x = (from[0] - x0) / (x1 - x0) * w, y = (y1 - from[1]) / (y1 - y0) * h;
  $('home').setAttribute('transform', `translate(${x} ${y})`);
  $('name').textContent = shown ? dong(shown.c) : '';
  if (shown) { $('name').setAttribute('x', Math.min(w - 40, Math.max(40, shown.c.g[0]))); $('name').setAttribute('y', shown.c.g[1] < 40 ? shown.c.g[1] + 27 : shown.c.g[1] - 14) }
  $('count').innerHTML = `<b>${hours(budget)}</b>이면 ${count}곳`;
  $('next').textContent = (last < 0 ? '켜진 동네가 없습니다. 시간을 늘려 보세요.' : `시간을 줄이면 ${dong(D.courses[last])}부터 꺼집니다.`) + (been.length ? ` 파란 점은 다녀온 ${been.length}곳.` : '');
}

async function show() {
  const act = $('act'); $('pick').after(act);
  const mine = ++turn, name = $('o').value.trim(), from = origin();
  act.hidden = true; shown = null; lights();
  if (!from) { $('pick').hidden = true; return say(`‘${name}’은 역 목록에 없습니다. 수도권 전철역 이름으로 넣어 주세요. 경의중앙선에만 있는 역은 아직 없습니다.`, true) }
  const [H, M] = ($('d').value || '11:30').split(':').map(Number), budget = +$('b').value, now = new Date(), start = H * 60 + M;
  const [wanted, no] = decodeURIComponent(location.hash.slice(1)).split('/'), forced = D.courses.find(c => c.k === wanted);
  const tomorrow = start < now.getHours() * 60 + now.getMinutes() - 5, air = weather(start, budget, tomorrow);
  const picked = forced ? { p: { c: forced } } : choose(from, budget, name.replace(/역$/, ''), air && air.bad, start);
  let ways = picked.p ? plans(picked.p.c, from, budget) : [];
  if (forced && !ways.length) ways = plans(forced, from);
  const first = Math.max(0, ways.findIndex(w => w.i === (forced ? no - 1 : picked.p && picked.p.i))), p = ways[(first + alt) % ways.length];
  if (!p) { $('pick').hidden = true; return say(budget < 300 ? '이 시간 안에 다녀올 새 동네가 없습니다. 시간을 늘려 보세요.' : '이 출발지에서 다녀올 새 동네가 없습니다. 다른 역으로 바꿔 보세요.', true) }
  const slow = setTimeout(() => say('동네를 불러오는 중입니다. 조금 걸리고 있어요.'), 1500);
  try {
    const r = await fetch(p.c.p + (p.i ? `${p.i + 1}.html` : '') + `?${V}`); if (!r.ok) throw 0;
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    if (mine !== turn) return;
    const art = document.adoptNode(doc.querySelector('article'));
    art.querySelectorAll('a[href^="../../"]').forEach(a => a.setAttribute('href', a.getAttribute('href').slice(6)));
    $('pick').replaceChildren(art); $('pick').hidden = false;
  } catch { if (mine === turn) { $('pick').hidden = true; say('동네 정보를 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.', true) } return } finally { clearTimeout(slow) }
  const arrive = start + p.go;
  $('pick').querySelectorAll('time').forEach(t => t.textContent = clock(arrive + +t.dataset.off));
  $('pick').querySelector('.trip').replaceChildren(clock(start), Object.assign(document.createElement('i'), { textContent: ' → ' }), Object.assign(document.createElement('strong'), { textContent: `${clock(start + p.total)} 귀가` }));
  $('pick').querySelector('.plate').after(act);
  const day = tomorrow ? '내일 나서는 일정입니다. ' : '', over = p.total - budget;
  const stale = (Date.now() - new Date(D.week + 'T00:00+09:00')) / 864e5 > 14 ? ` 추천은 ${D.week} 주 측정이라 오래됐을 수 있습니다.` : '';
  const walk = air ? `${air.text}. ${air.bad && !forced && p === ways[first] && p.walk <= 15 ? `그래서 밖에서 ${p.walk}분만 걷는 곳으로 골랐습니다.` : `밖에서 걷는 시간은 ${p.walk}분입니다.`} ` : `밖에서 걷는 시간은 ${p.walk}분입니다. `;
  say(`${walk}${day}${p.go + p.back ? `가는 데 ${p.go}분, 오는 데 ${p.back}분쯤.` : '출발지에서 바로 걸어갑니다.'}` + (forced ? (over > 0 ? ` 정한 시간보다 ${over}분 깁니다.` : '') : '') + stale);
  if (arrive % 1440 < 630 || arrive % 1440 > 1200) $('msg').textContent += ` ${clock(arrive)}에 도착하면 식당이 닫았을 수 있으니 먼저 확인하세요.`;
  else if (p.late && arrive < 1020) $('msg').textContent += ' 고깃집은 오후 늦게 여는 곳이 많으니 먼저 확인하세요.';
  shown = p; act.hidden = false; lights();
  $('done').textContent = (store.get('been') || []).includes(p.c.k) ? '다녀온 표시 지우기' : '다녀왔어요';
  $('alt').hidden = ways.length < 2; $('alt').textContent = `이 동네 다른 가게 ${alt % ways.length + 1}/${ways.length}`;
  if (!forced) { const seen = store.get('seen') || {}; seen[today()] = p.c.k; store.set('seen', Object.fromEntries(Object.entries(seen).slice(-14))) }
}

const redo = () => { if (location.hash) history.replaceState(null, '', location.pathname); skip = alt = 0; show() };
$('o').onchange = () => { here = null; store.set('from', $('o').value.trim()); location.hash ? show() : redo() };
$('o').onfocus = () => $('o').select();
$('d').onchange = show;
$('b').oninput = () => { if (D) lights() };
$('map').onclick = e => {
  // 손가락으로 점을 정확히 짚기 어려워 가장 가까운 켜진 동네를 고른다
  if (!D) return;
  const r = $('map').getBoundingClientRect(), k = D.box[4] / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k + 12;
  const near = [...$('lamps').children].map((c, i) => [Math.hypot(D.courses[i].g[0] - x, D.courses[i].g[1] - y), i, c]).filter(([d, , c]) => d < 22 && /on|been/.test(c.getAttribute('class'))).sort((a, b) => a[0] - b[0])[0];
  if (near) { alt = 0; location.hash = D.courses[near[1]].k }
};
$('b').onchange = () => { store.set('budget', $('b').value); location.hash ? show() : redo() };
$('f').onsubmit = e => { e.preventDefault(); $('o').blur() };
$('alt').onclick = () => { alt++; show() };
$('skip').onclick = () => { alt = 0; if (location.hash) history.replaceState(null, '', location.pathname); skip++; show(); scrollTo({ top: 0 }) };
$('done').onclick = () => {
  alt = 0; const old = store.get('been') || [], undo = old.includes(shown.c.k), been = undo ? old.filter(k => k !== shown.c.k) : [...old, shown.c.k]; store.set('been', been); if (location.hash) history.replaceState(null, '', location.pathname); show(); $('been').textContent = undo ? '다녀온 표시를 지웠습니다.' : `다녀온 동네 ${been.length}곳. 지도에 파란 점으로 남고, 다시 권하지 않습니다.`;
};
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
  // 점심 영업을 11시 반에 시작하는 식당이 많아 그보다 일찍은 권하지 않는다
  const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
  $('d').value = m >= 690 && m < 1140 ? clock(m) : '11:30';
  if (store.get('from')) $('o').value = store.get('from');
  if (store.get('budget')) $('b').value = store.get('budget');
  // 날씨는 있으면 쓰고, 늦거나 안 오면 없이 고른다. 정해지기 전에는 예시 동네를 가려 둔다
  say('오늘 날씨를 보고 동네를 고르는 중입니다.');
  const get = (url, opt) => fetch(url, opt).then(r => r.ok ? r.json() : null).catch(() => null);
  const [list, air] = await Promise.all([get(`data.json?${V}`), get('https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&hourly=apparent_temperature,precipitation_probability,precipitation,weather_code&timezone=Asia%2FSeoul&forecast_days=3', { signal: AbortSignal.timeout(2500) })]);
  D = list; sky = air && air.hourly;
  if (D) await show(); else document.documentElement.classList.add('off'), say('동네 목록을 불러오지 못해 예시 동네를 보여 드립니다. 새로 고쳐 주세요.', true);
  document.documentElement.classList.remove('wait');
})();
