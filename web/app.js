const $ = id => document.getElementById(id);
// 저장을 막아 둔 브라우저에서도 이 화면을 보는 동안은 기억한다
const kept = {}, store = {
  get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return kept[k] ?? null } },
  set: (k, v) => { kept[k] = v; try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }
};
const V = document.currentScript.dataset.v;
let D, sky = null, here = null, skip = 0, alt = 0, shown = null, turn = 0, cur = null, live = false, ret = 0, late = '', coffee = store.get('coffee') || false;

const today = (d = new Date()) => { return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` };
const dist = (a, b) => { const r = Math.PI / 180, x = (a[0] - b[0]) * r * Math.cos((a[1] + b[1]) / 2 * r), y = (a[1] - b[1]) * r; return 6371000 * Math.hypot(x, y) };
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = Math.imul(h ^ h >>> 15, 2246822507); return (h ^ h >>> 13) >>> 0 };
const seat = top => top || innerWidth >= 860 ? $('f').after($('msg')) : $('act').firstElementChild.after($('msg')); // 폰에서는 안내를 동네와 등불 단추 아래에 둔다
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : '' };

// 지하철 시간(분). 타고 내리는 데 4분, 갈아탈 때는 환승 시간에 기다리는 3분을 더한다
let reached = {}, lit = '';
function subway(o) {
  const key = o.p.join(); if (reached.key === key) return reached.min;
  const N = D.net, K = N.lines.length, next = {}, at = {}, best = {}, min = {}, todo = [], done = new Set();
  const join = (a, b, t) => { (next[a] ||= []).push([b, t]); (next[b] ||= []).push([a, t]) };
  for (const [l, x, y, t] of N.edges) { join(x * K + l, y * K + l, t); (at[x] ||= new Set()).add(l); (at[y] ||= new Set()).add(l) }
  const change = Object.fromEntries(N.change.map(([x, p, q, t]) => [[x, p, q], t]));
  for (const x in at) { const L = [...at[x]].sort((a, b) => a - b); L.forEach((p, i) => L.slice(i + 1).forEach(q => join(x * K + p, x * K + q, (change[[x, p, q]] ?? 180) + 180))) }
  // 역이 아닌 곳에서 나서면 가까운 역 세 곳까지 걸어가 본다
  const from = N.names.includes(o.name) ? [[o.name, 0]] : Object.entries(D.stations).filter(([n]) => N.names.includes(n)).map(([n, p]) => [n, dist(p, o.p) * 1.3 / 67 * 60]).sort((a, b) => a[1] - b[1]).slice(0, 3).filter(([, t]) => t < 2400);
  for (const [n, t] of from) { const x = N.names.indexOf(n); for (const l of at[x]) { best[x * K + l] = t; todo.push(x * K + l) } }
  while (todo.length) {
    const u = todo.splice(todo.reduce((m, v, i) => best[v] < best[todo[m]] ? i : m, 0), 1)[0]; if (done.has(u)) continue; done.add(u);
    for (const [v, t] of next[u]) if (!(best[v] <= best[u] + t)) { best[v] = best[u] + t; todo.push(v) }
  }
  for (const k in best) { const n = N.names[Math.floor(k / K)]; min[n] = Math.min(min[n] ?? Infinity, Math.ceil(best[k] / 60 + 4)) }
  reached = { key, min }; return min;
}
// 연결망에 없는 역은 직선거리로 어림한다: 타고 내리는 12분에 분당 500m
function ride(o, name, p) {
  const m = dist(o.p, p) * 1.3, walk = Math.round(m / 67), train = subway(o)[name] ?? Math.round(12 + m / 500);
  return walk <= 20 ? Math.min(walk, train) : train;
}

// 시간 안에 되는 코스들. 모두 넘치면 limit 없이 부를 때만 돌려준다
function plans(c, from, limit = Infinity) {
  return c.v.map((v, i) => {
    const back = ride(from, v.s[1], v.b), go = coffee ? back : ride(from, v.s[0], v.a);
    // 커피만: 카페에서 가까운 역에 내려 같은 길로 돌아온다
    return { c, i, go, back, coffee, walk: coffee ? 2 * v.r : v.w, ai: coffee ? v.k : v.n, late: coffee ? 0 : v.late, total: go + (coffee ? 2 * v.r + 40 : v.m) + back };
  }).filter(p => p.total <= limit && (!coffee || c.v[p.i].u === p.i));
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
  const fit = D.courses.filter(c => !been.includes(c.k) && c.k !== (went() || {}).k).map(c => { return prefer(plans(c, from, budget), bad, start).sort((x, y) => y.ai - x.ai || x.walk - y.walk)[0] }).filter(Boolean);
  const fresh = fit.filter(p => !recent.includes(p.c.k)), open = fresh.length ? fresh : fit, pool = prefer(open, bad, start);
  // 출발지에서 가까운 동네(시간이 길수록 넓게) 중 함께 고른 AI 가 많은 절반에서, 날짜와 조건으로 정해지는 순서대로 하나
  const near = pool.sort((x, y) => x.go + x.back - y.go - y.back).slice(0, Math.ceil(budget / 10)), key = p => hash([day, name, ret, p.c.k].join());
  const top = near.sort((x, y) => y.ai - x.ai || x.total - y.total).slice(0, Math.max(6, Math.ceil(near.length / 2))).sort((x, y) => key(x) - key(y));
  return { p: top[skip % (top.length || 1)] };
}

// 서울 지도: 돌아올 시각까지 다녀올 수 있는 동네만 켠다. '지금 나서기'이면 시간이 흐르며 하나씩 꺼진다
const mins = id => { const [h, m] = ($(id).value || '11:30').split(':').map(Number); return h * 60 + m };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() };
// 12시간이 넘으면 돌아올 시각이 이미 지났거나 나서는 시각보다 이른 것으로 본다
const left = () => { const m = (ret - mins('d') + 1440) % 1440; return m > 720 ? 0 : m };
const hours = m => m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
const dong = c => c.k.split('-').pop(), josa = (w, a, b) => w + ((w.charCodeAt(w.length - 1) - 44032) % 28 ? a : b);
const ALIAS = { 홍대: '홍대입구역', 건대: '건대입구역', 이대: '이대역', 숙대: '숙대입구역', 교대: '교대역', 어대: '어린이대공원역', 이수: '총신대입구역', 디엠씨: '디지털미디어시티역', DMC: '디지털미디어시티역', 고터: '고속터미널역', 가디단: '가산디지털단지역', 구디단: '구로디지털단지역' };
const station = s => {
  const n = s.replace(/\s/g, '').toUpperCase();
  const full = [n, n + '역', ALIAS[n.replace(/역$/, '')], n.replace(/동$/, '역')].find(x => x && D.stations[x]); if (full || !n) return full;
  const some = Object.keys(D.stations).filter(x => x.startsWith(n.replace(/역$/, ''))); return some.length === 1 ? some[0] : '';
};
const TRAIN = /^(서울|용산|청량리|수서|영등포|광명|수원)역$/;
const origin = () => { const n = $('o').value.trim(), name = station(n), p = here || D.stations[name]; return p && { p, name: here ? '' : name } };
function setReturn(m) { ret = (m + 1440) % 1440; $('r').value = clock(ret); }
function lights() {
  const from = origin(), budget = left(), been = store.get('been') || [];
  [...$('meal').children].forEach((b, i) => b.setAttribute('aria-pressed', coffee === !!i));
  $('b').value = budget; $('b').style.setProperty('--p', ($('b').value - 60) / 300); $('b').setAttribute('aria-valuetext', `${clock(ret)}까지 ${hours(budget)}`); $('now').hidden = live || !!trip();
  if (!from) { $('count').textContent = $('next').textContent = $('name').textContent = ''; $('names').hidden = true; $('pin').setAttribute('class', ''); [...$('lamps').children].forEach(e => e.setAttribute('class', '')); return }
  const need = D.courses.map(c => been.includes(c.k) ? Infinity : Math.min(...plans(c, from).map(p => p.total))), on = need.map(n => n <= budget), count = on.filter(Boolean).length;
  const last = need.reduce((a, n, i) => on[i] && (a < 0 || n > need[a]) ? i : a, -1);
  if (!$('lamps').childElementCount) $('lamps').innerHTML = D.courses.map(c => `<circle cx="${c.g[0]}" cy="${c.g[1]}" r="6"/>`).join('');
  [...$('lamps').children].forEach((e, i) => e.setAttribute('class', (been.includes(D.courses[i].k) ? 'been' : on[i] ? 'on' : '') + (shown && shown.c === D.courses[i] ? ' pick' : '')));
  const [x0, y0, x1, y1, w, h] = D.box, x = (from.p[0] - x0) / (x1 - x0) * w, y = (y1 - from.p[1]) / (y1 - y0) * h;
  $('home').setAttribute('transform', `translate(${x} ${y})`);
  $('pin').setAttribute('class', shown ? 'on' : ''); if (shown) { $('pin').setAttribute('cx', shown.c.g[0]); $('pin').setAttribute('cy', shown.c.g[1]) }
  $('name').textContent = shown ? dong(shown.c) : '';
  if (shown) { $('name').setAttribute('x', Math.min(w - 40, Math.max(40, shown.c.g[0]))); $('name').setAttribute('y', shown.c.g[1] < 40 ? shown.c.g[1] + 27 : shown.c.g[1] - 14) }
  $('count').innerHTML = `<b>${hours(budget)}</b>이면 ${count}곳`;
  // 지도를 누르기 어려운 사람을 위해 켜진 동네를 이름으로도 고르게 한다. 시간이 넉넉한 곳부터
  const names = D.courses.map((c, i) => [need[i], c]).filter((_, i) => on[i]).sort((a, b) => a[0] - b[0]).map(([t, c]) => `<a href="#${c.k}">${dong(c)} <span>${hours(t)}</span></a>`).join(' ');
  $('names').hidden = !count || !!trip(); if (lit !== names) { lit = names; $('names').firstElementChild.textContent = `켜진 동네 ${count}곳을 이름으로 고르기`; $('names').lastElementChild.innerHTML = names }
  const soon = need.filter(n => n <= budget - 30).length;
  const wait = last < 0 ? 0 : budget - need[last], who = last < 0 ? '' : dong(D.courses[last]);
  $('next').textContent = (last < 0 ? '켜진 동네가 없습니다. 돌아올 시각을 늦춰 보세요.' : live ? `${hours(wait + 1)} 뒤 ${josa(who, '이', '가')} 꺼집니다.${soon < count ? soon ? ` 30분 뒤에는 ${soon}곳만 남습니다.` : ' 30분 뒤에는 모두 꺼집니다.' : ''}` : `시간을 줄이면 ${who}부터 꺼집니다.`) + (been.length ? ` 파란 점은 다녀온 ${been.length}곳.` : '');
}

// 마실 중: 나선 코스를 붙들어 둔다. 이때는 돌아올 시각만 바꿀 수 있고, 다른 것을 고르면 그 마실을 끝낸다
const trip = () => { const t = store.get('trip'); return t && t.k && Date.now() < t.end + 36e5 ? t : null };
function resume(t) {
  const c = D.courses.find(c => c.k === t.k); if (!c || !c.v[t.i]) return quit();
  if (location.hash) history.replaceState(null, '', location.pathname);
  live = false; coffee = t.coffee; here = t.here; $('o').value = t.o; $('d').value = clock(t.d); ret = t.home; $('r').value = clock(ret); cur = { c, i: t.i }; skip = alt = 0;
}
// 마실이 끝났는데 아직 '다녀왔어요'를 누르지 않은 동네. 하루까지만 묻는다
const went = () => { const t = store.get('went'); return t && !trip() && Date.now() < t.end + 864e5 ? t : null };
let ended = false; // 등불이 끝나 돌아가는 중
function quit(force) {
  if (!force && !store.get('trip') && !ended) return; ended = false; store.set('trip', null); going();
  live = true; $('d').value = clock(nowMin()); if (left() < 60) setReturn(Math.ceil((nowMin() + 180) / 10) * 10);
}
// 보고 있는 코스로 나선다. 정해 둔 시각이 지났으면 지금부터 다시 재고, 모자라면 나서지 않는다
function depart() {
  if (trip()) return true; if (!shown || shown.tomorrow) return false; seek++;
  const { c, i } = shown; if (mins('d') < nowMin()) $('d').value = clock(nowMin());
  const p = plans(c, origin()).find(x => x.i === i);
  if (p.total > left()) { late = `${josa(dong(c), '은', '는')} 이제 늦었습니다. `; live = true; redo(); return false }
  p.leave = ret - p.back - c.v[i].r;
  store.set('trip', { k: c.k, i, d: mins('d'), o: $('o').value.trim(), here, coffee, name: dong(c), st: c.v[i].s[1], at: c.v[i].b, home: ret, go: new Date().setHours(0, mins('d'), 0, 0), end: leaveAt(p) }); store.set('went', { k: c.k, name: dong(c), end: leaveAt(p) });
  resume(trip()); going(); show(); return true;
}
// 마실 중에 돌아올 시각을 바꾸면 일어날 시각도 같이 옮긴다
function delay() {
  if (ended) { const m = ret; quit(); return setReturn(m) }
  const t = trip(); if (!t) return; const by = (ret - t.home + 2160) % 1440 - 720, last = new Date(t.end), home = t.end + (t.home - last.getHours() * 60 - last.getMinutes() + 1440) % 1440 * 6e4;
  if (home + by * 6e4 < Math.max(Date.now(), t.go || 0)) { setReturn(t.home); late = Date.now() < t.go ? '나서는 시각보다 이른 시각으로는 바꿀 수 없습니다. ' : '지금보다 이른 시각으로는 바꿀 수 없습니다. '; return }
  store.set('trip', { ...t, home: ret, end: t.end + by * 6e4 }); going();
}
const unhash = () => { try { return decodeURIComponent(location.hash.slice(1)) } catch { return '' } };

// 첫 동네가 정해지기 전에는 예시 동네를 가려 둔다
const ready = () => document.documentElement.classList.remove('wait');
async function show() {
  const held = document.activeElement, act = $('act'); $('pick').after(act);
  const mine = ++turn, on = trip(), name = $('o').value.trim(), from = origin(), budget = left(), start = mins('d');
  store.set('ret', { day: today(), ret, live }); act.hidden = true; shown = null; lights();
  const fail = t => { ready(); seat(true); cur = null; $('pick').hidden = true; say(late + t, true); late = '' };
  if (!from) return fail(`‘${name}’${josa(name || '역', '은', '는').slice(-1)} 역 목록에 없습니다. 수도권 전철역 이름으로 넣어 주세요. 경의중앙선에만 있는 역은 아직 없습니다.`);
  if (!budget && !on) return fail(live ? `${clock(ret)}이 됐습니다. 다음에 돌아올 시각을 정해 주세요.` : '돌아올 시각이 나서는 시각보다 이릅니다. 시각을 다시 정해 주세요.');
  const [wanted, no] = unhash().split('/'), forced = D.courses.find(c => c.k === wanted);
  const tomorrow = !live && start < nowMin() - 5 && !on, air = weather(start, budget, tomorrow);
  // 고른 동네는 시간 안에 되는 동안 그대로 둔다
  if (!on && !forced && !(cur && plans(cur.c, from, budget).length)) cur = choose(from, budget, name.replace(/역$/, ''), air && air.bad, start).p;
  const c = forced || cur && cur.c;
  let ways = c ? plans(c, from, budget) : [];
  // 번호까지 정해 들어왔거나 마실 중이면 시간이 모자라도 그 코스를 보여 준다
  if (on || forced && (!ways.length || no && !alt && !ways.some(w => w.i === no - 1))) ways = plans(c, from);
  const first = Math.max(0, ways.findIndex(w => w.i === (forced ? no - 1 : cur && cur.i))), p = ways[(first + alt) % ways.length];
  if (!p) {
    // 밥까지는 빠듯해도 커피만 마시면 되는 때가 많다
    let n = 0; if (!coffee) { coffee = true; n = D.courses.filter(c => plans(c, from, budget).length).length; coffee = false }
    return fail(n ? `밥까지 먹고 오기에는 모자랍니다. ‘커피만’을 누르면 ${n}곳이 켜집니다.` : '그때까지 다녀올 새 동네가 없습니다. 돌아올 시각을 늦추거나 다른 역으로 바꿔 보세요.');
  }
  const slow = setTimeout(() => { seat(true); say('동네를 불러오는 중입니다. 조금 걸리고 있어요.') }, 1500);
  try {
    const r = await fetch(p.c.p + (p.i ? `${p.i + 1}.html` : '') + `?${V}`); if (!r.ok) throw 0;
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    if (mine !== turn) return;
    const art = document.adoptNode(doc.querySelector('article'));
    art.querySelectorAll('a[href^="../../"]').forEach(a => a.setAttribute('href', a.getAttribute('href').slice(6)));
    if (p.coffee) only(art, p);
    const last = art.querySelector('li:nth-last-child(3) .ad'); last.insertAdjacentHTML('afterend', '<p class="leave" hidden><span></span> <button type="button" id="bell">캘린더에 알림 넣기</button></p>');
    $('pick').replaceChildren(art); $('pick').hidden = false; ready();
  } catch { if (mine === turn) { ready(); seat(true); $('pick').hidden = true; say('동네 정보를 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.', true) } return } finally { clearTimeout(slow) }
  $('pick').querySelector('.plate').after(act);
  shown = Object.assign(p, { forced, tomorrow, air, chosen: p === ways[first] }); seat(); act.hidden = false; lights(); paint();
  $('done').hidden = on ? Date.now() < on.go : !(store.get('been') || []).includes(p.c.k); $('done').textContent = !on && (store.get('been') || []).includes(p.c.k) ? '다녀온 표시 지우기' : '다녀왔어요';
  $('alt').hidden = !!on || ways.length < 2; $('alt').textContent = `이 동네 다른 가게 ${alt % ways.length + 1}/${ways.length}`;
  $('bell').onclick = () => remind(p); $('quick').hidden = p.tomorrow; $('leave').hidden = !!on || p.tomorrow; $('light').hidden = !on && !p.tomorrow; $('skip').hidden = !!on; $('meal').hidden = !!on;
  // 단추 묶음을 옮기면 초점이 풀리므로 누르던 단추로 돌려놓는다
  if (act.contains(held)) (held.offsetParent ? held : on || p.tomorrow ? $('light') : $('leave')).focus({ preventScroll: true });
  if (!forced) { const seen = store.get('seen') || {}; seen[today()] = p.c.k; store.set('seen', Object.fromEntries(Object.entries(seen).slice(-14))) }
}

// 커피만: 일정과 그림에서 식당을 빼고 카페와 가까운 역만 남긴다
function only(art, p) {
  const v = p.c.v[p.i], li = [...art.querySelectorAll('ol > li')], dots = art.querySelectorAll('g[data-p]'), road = art.querySelector('.rt'), pts = road.getAttribute('d').slice(1).split('L');
  li[1].remove(); li[2].remove(); li[3].querySelector('.no').textContent = 1;
  li[0].querySelector('div').innerHTML = `<strong>${v.s[1]}</strong>에서 내려 ${v.r}분 걷기`;
  li[3].querySelector('time').dataset.off = v.r; li[5].querySelector('time').dataset.off = 2 * v.r + 40;
  road.setAttribute('d', `M${pts[2]}L${pts[3]}`); dots.forEach(g => { if (g.dataset.p === '1' || dots.length > 3 && g.dataset.p === '0') g.remove(); if (g.dataset.p === '2') g.querySelector('.no').textContent = 1 });
  art.querySelector('.side svg, figure svg').setAttribute('aria-label', `${v.s[1]} → ${li[3].querySelector('h3').textContent} 위치 그림`);
  art.querySelector('figcaption').textContent = '점 하나가 음식점 하나입니다. AI가 추천한 카페와 가장 가까운 역을 이었습니다.';
  const way = art.querySelector('.side .btn'), at = way.getAttribute('href').split('/'); way.setAttribute('href', [...at.slice(0, -4), at.at(-1), at.at(-2), at.at(-1)].join('/'));
}

// 시각이 들어가는 글을 다시 쓴다. 시간이 흐르면 이것만 부른다
function paint() {
  const p = shown, start = mins('d'), budget = left(), arrive = start + p.go, on = trip(), over = on ? 0 : p.total - budget, times = [...$('pick').querySelectorAll('time')], { air } = p;
  times.forEach(t => t.textContent = clock(arrive + +t.dataset.off));
  $('pick').querySelector('.trip').replaceChildren((p.tomorrow ? '내일 ' : '') + clock(start), Object.assign(document.createElement('i'), { textContent: ' → ' }), Object.assign(document.createElement('strong'), { textContent: `빠르면 ${clock(start + p.total)} 귀가` }));
  // 마지막 걷기와 돌아오는 시간을 거꾸로 빼면 카페에서 일어나야 하는 시각
  const [cafe, off] = times.slice(-2).map(t => +t.dataset.off); p.leave = ret - p.back - (off - cafe - 40);
  const box = $('pick').querySelector('.leave'); box.hidden = over > 0; $('act').firstElementChild.hidden = over > 0; $('quick').textContent = `${clock(p.leave + 1440)}에 꺼지는 탁자 등불, 10초로 보기`; $('light').textContent = p.tomorrow ? $('quick').textContent : `탁자 등불 켜기 · ${clock(p.leave + 1440)}에 일어나기`; box.firstElementChild.innerHTML = `늦어도 <b>${clock(p.leave + 1440)}</b>에는 일어나야 ${clock(ret)}까지 돌아옵니다. 지하철 시간은 어림이고 줄 서는 시간은 뺐습니다.${TRAIN.test((origin() || {}).name) ? ' 기차를 탄다면 타는 곳까지 갈 시간을 더 빼 두세요.' : ''}`;
  const stale = (Date.now() - new Date(D.week + 'T00:00+09:00')) / 864e5 > 14 ? ` 추천은 ${D.week} 주 측정이라 오래됐을 수 있습니다.` : '';
  const walk = air ? `${air.text}. ${air.bad && !on && !p.forced && p.chosen && p.walk <= 15 ? `그래서 밖에서 ${p.walk}분만 걷는 곳으로 골랐습니다.` : `밖에서 걷는 시간은 ${p.walk}분입니다.`}` : `밖에서 걷는 시간은 ${p.walk}분입니다.`;
  const go = on ? `${clock(start)}에 ${Date.now() < on.go ? '나설' : '나선'} 마실입니다. ${p.total > budget ? `${clock(ret)}까지 이 코스를 다 마치기에는 ${p.total - budget}분 모자랍니다. 들를 곳을 줄이세요.` : '이 코스를 그대로 둡니다.'}` : over > 0 ? `${clock(ret)}까지 돌아오기에는 ${over}분 모자랍니다.` : `${p.tomorrow ? '내일 ' : ''}늦어도 ${clock(start + budget - p.total)}에 나서면 됩니다.`;
  const shut = p.coffee ? (arrive % 1440 < 600 || arrive % 1440 > 1260 ? ` ${clock(arrive)}에 도착하면 카페가 닫았을 수 있으니 먼저 확인하세요.` : '') : arrive % 1440 < 630 || arrive % 1440 > 1200 ? ` ${clock(arrive)}에 도착하면 식당이 닫았을 수 있으니 먼저 확인하세요.` : p.late && arrive < 1020 ? ' 고깃집은 오후 늦게 여는 곳이 많으니 먼저 확인하세요.' : '';
  // 노선마다 막차가 달라 시각은 단정하지 않는다
  const owl = [start, p.leave + 1440].some(t => t % 1440 < 330 || t % 1440 >= 1410) ? ' 지하철이 끊겼을 수 있는 시각입니다. 막차와 첫차를 먼저 확인하세요.' : '';
  say(`${late}${go}${owl} ${walk}${shut}${stale}`, over > 0); late = '';
}

// 1분마다: 불을 다시 켜고, 고른 동네가 꺼졌으면 다른 곳을 고른다
function tick() {
  if (!D || !live || nowMin() === mins('d')) return;
  $('d').value = clock(nowMin()); lights(); if (!picked) { const at = [...$('picks').children].indexOf(document.activeElement); dawn(); if (at >= 0 && $('picks').children[at]) $('picks').children[at].focus({ preventScroll: true }) }
  if (!shown) return show();
  if (shown.forced || shown.total <= left()) return paint();
  late = `${josa(dong(shown.c), '은', '는')} 이제 늦었습니다. `; cur = null; alt = 0; show();
}

// 일어날 시각의 실제 날짜. 자정을 넘기는 마실과 내일 나서는 마실은 하루씩 더한다
const leaveAt = p => new Date().setHours(0, p.leave + (p.leave < mins('d') ? 1440 : 0) + (p.tomorrow ? 1440 : 0), 0, 0);
// 마실 중이면 나설 때 정해 둔 시각을 쓴다. 자정이 지나 다시 계산하면 하루가 밀린다
const wake = p => (trip() || { end: leaveAt(p) }).end;
// 일어날 시각을 휴대폰 캘린더에 넣는 파일. 5분 전과 제때 두 번 알린다
function remind(p) {
  const d = new Date(wake(p)), stamp = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
  const bell = t => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:마실', `TRIGGER:${t}`, 'END:VALARM'];
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//masil//KO', 'BEGIN:VEVENT', `UID:${+d}-masil`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(d)}`, `DTEND:${stamp(+d + 6e5)}`, `SUMMARY:이제 일어날 시간 (${clock(ret)}까지 돌아가기)`, `DESCRIPTION:${dong(p.c)} 마실`, ...bell('-PT5M'), ...bell('PT0M'), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/calendar' })), download: 'masil.ics' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}

// 탁자 등불: 켜진 동네의 노란 점이 화면을 채웠다가 일어날 시각까지 줄어들고, 꺼지면 열 걸음 걸을 때까지 소리를 낸다
let lamp = null;
async function light(t, quick) {
  if (lamp) dark();
  if (!t) return;
  let sound = null; try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; sound = new AudioContext() } catch {}
  const box = $('lamp'), real = t.end - Date.now();
  // 처음 켠 때부터 줄어든다. 껐다 켜도 이어진다
  t = quick ? { ...t, begin: Date.now(), end: Date.now() + 1e4 } : { ...t, begin: t.begin || Date.now() }; if (!quick) store.set('trip', t);
  lamp = { t, quick, real, sound, was: document.documentElement.classList.contains('going') && !ended, steps: 0, out: false, seen: Date.now() + 5e3, mean: 9.8, last: 0, buzz: 0, ready: true, text: '' };
  box.className = 'held'; $('warn').textContent = ''; box.showModal(); box.focus(); draw();
  lamp.timer = setInterval(draw, 200);
  // 소리는 누른 순간에 켜 둔다. 아래에서 허락을 기다리고 나면 늦는다
  if (sound) sound.resume().catch(() => {});
  // 아이폰은 눌렀을 때 물어봐야 움직임을 알려 준다. 안 되면 화면을 눌러 걸음을 센다
  try { if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) await DeviceMotionEvent.requestPermission() } catch {}
  addEventListener('devicemotion', moved); awake();
}
async function awake() {
  if (!lamp || document.hidden) return;
  if (lamp.sound && lamp.sound.state !== 'running') lamp.sound.resume().catch(() => {});
  try {
    if (lamp.lock) return;
    const lock = await navigator.wakeLock.request('screen'); if (!lamp) return lock.release();
    lamp.lock = lock; lock.onrelease = () => { if (lamp) lamp.lock = null }; $('warn').textContent = '';
  } catch { if (lamp) $('warn').textContent = '이 기기는 화면이 저절로 꺼질 수 있습니다. 꺼지면 울리지 않으니 캘린더 알림도 넣어 두세요.' }
}
// 같은 글을 다시 쓰지 않아야 화면 낭독기가 되풀이해 읽지 않는다
function tell(html) { if (lamp.text !== html) $('lamp').querySelector('.lt').innerHTML = lamp.text = html }
function draw() {
  const { t, quick, real } = lamp, box = $('lamp'), now = Date.now(), r = Math.max(0, Math.min(1, (t.end - now) / (t.end - t.begin)));
  if (lamp.out) return;
  if (now >= t.end) return ring();
  box.style.setProperty('--r', r); box.classList.toggle('held', now < lamp.seen);
  tell(`<b>${hours(Math.ceil((quick ? Math.max(0, real) * r : t.end - now) / 6e4))}</b>${quick ? '10초 미리 보기' : `${clock(new Date(t.end).getHours() * 60 + new Date(t.end).getMinutes())}에 꺼집니다`}`);
}
function ring() {
  lamp.out = true; $('lamp').className = 'out'; step(0);
  const note = () => {
    // 진동이 걸음으로 세어지지 않게, 떠는 동안은 세지 않고 걷기 시작하면 떨지 않는다
    if (Math.abs(Date.now() - lamp.last) > 3000 && navigator.vibrate && navigator.vibrate([200, 100, 200])) lamp.buzz = Date.now() + 700;
    awake(); step(0); if (!lamp.sound) return;
    [[660, 0], [880, .22]].forEach(([f, at]) => { const o = lamp.sound.createOscillator(), g = lamp.sound.createGain(), s = lamp.sound.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(.001, s); g.gain.exponentialRampToValueAtTime(.25, s + .03); g.gain.exponentialRampToValueAtTime(.001, s + .5); o.connect(g).connect(lamp.sound.destination); o.start(s); o.stop(s + .5) });
  };
  note(); lamp.bell = setInterval(note, 1800);
}
function step(n) {
  const { t, quick } = lamp, box = $('lamp'); lamp.steps = Math.min(10, lamp.steps + n);
  box.querySelectorAll('.steps i').forEach((e, i) => e.className = i < lamp.steps ? 'on' : '');
  if (lamp.steps < 10) return tell(`<b>일어날 시각입니다</b>${lamp.felt ? `폰을 들고 ${10 - lamp.steps}걸음 걸으면` : `화면을 ${10 - lamp.steps}번 누르면`} 소리가 멈춥니다.`);
  clearInterval(lamp.bell); box.className = 'out done';
  const over = Math.floor((Date.now() - t.end) / 6e4);
  tell(`<b>${t.st}으로</b>${quick ? '미리 보기가 끝났습니다.' : over > 2 ? `${over}분 늦었습니다. 기다리는 사람에게 알려 주세요.` : `지금 걸으면 ${clock(t.home)}까지 돌아옵니다.`}`);
  $('walk').href = `https://map.kakao.com/link/to/${encodeURIComponent(t.st)},${t.at[1]},${t.at[0]}`;
  if (!quick) store.set('trip', null);
}
// 3초 넘게 끊기면 탁자가 부딪힌 것으로 보고 다시 센다.
// 놓여 있으면 빛만, 들면 남은 시간. 꺼진 뒤에는 걸음마다 몸이 오르내리는 것을 센다
function moved(e) {
  const a = e.accelerationIncludingGravity; if (!lamp || !a || a.x === null) return;
  // 센서가 알려 주는 간격이 폰마다 달라, 0.5초 평균과의 차이로 본다
  const g = Math.hypot(a.x, a.y, a.z), now = Date.now(), d = g - lamp.mean; lamp.mean += d * Math.min(.5, Math.abs(now - (lamp.felt || now)) / 500); lamp.felt = now;
  if (Math.abs(d) > .6) lamp.seen = now + 4e3;
  if (d < .3) lamp.ready = true;
  if (lamp.out && lamp.steps < 10 && lamp.ready && d > .8 && (now > lamp.buzz || lamp.buzz - now > 700) && Math.abs(now - lamp.last) > 300) { if (Math.abs(now - lamp.last) > 3000) lamp.steps = 0; lamp.last = now; lamp.ready = false; step(1) }
}
function dark() { if (!lamp) return; clearInterval(lamp.timer); clearInterval(lamp.bell); removeEventListener('devicemotion', moved); if (lamp.lock) lamp.lock.release(); if (lamp.sound) lamp.sound.close(); const end = lamp.steps > 9 && !lamp.quick, { was, stale, t } = lamp; lamp = null; if (end) ended = Date.now(); going();
  // 등불을 켜 둔 사이에 마실이 끝났거나 다른 탭에서 그만뒀다
  if (!end && was && !trip()) { quit(true); return redo() }
  if (!end && stale && trip()) { resume(trip()); return show() }
  // 다른 탭에서 다른 동네로 나섰으면 그 동네를 다녀왔는지 묻는다
  if (end && stale && shown && t.k !== shown.c.k) { ended = false; going(); return redo() }
  if (end) { if (stale) setReturn(t.home); $('done').hidden = false; $('act').firstElementChild.hidden = true; $('pick').querySelector('.leave').hidden = true; say(`${clock(ret)}까지 돌아가는 길입니다. ‘다녀왔어요’를 누르면 지도에 파란 점으로 남습니다.`) } }
// 카페에서 다시 열었을 때 이어서 켤 수 있게 남겨 둔 마실
function going() {
  const t = store.get('trip'), now = Date.now(), on = t && now < t.end + 36e5, past = !on && !ended && went(), [yes, no] = $('trip').querySelectorAll('button'); $('trip').hidden = !on && !past; yes.textContent = past ? '다녀왔어요' : '등불 켜기'; no.textContent = past ? '아니요' : '그만두기';
  if (past) $('trip').firstElementChild.innerHTML = `<b>${past.name}</b> 다녀왔나요?`; document.documentElement.classList.toggle('going', !!trip() || !!ended); $('o').disabled = $('d').disabled = !!trip(); if (!on) return;
  const at = m => clock(new Date(m).getHours() * 60 + new Date(m).getMinutes()), html = `<b>${t.name}</b> ${now < t.go ? `${at(t.go)}에 나섭니다.` : `마실 중. ${now < t.end ? `${at(t.end)}에 일어나기` : '일어날 시각이 지났습니다. 지금 돌아가야 합니다.'}`}`;
  if ($('trip').firstElementChild.innerHTML !== html) $('trip').firstElementChild.innerHTML = html;
}

// 여는 장면: 지도 위 노란 등불이 돌아올 시각을 묻고, 처음 온 사람에게는 이어서 어디서 나서는지 묻는다.
// 다 고르면 줄어들어 지도 속 오늘의 동네 점이 된다
let picked = false, touched = false;
const ask = list => $('picks').innerHTML = list.map(([v, t]) => `<button type="button" value="${v}">${t}</button>`).join('');
const nextDay = () => !live && mins('d') < nowMin() - 5;
function dawn() {
  const from = mins('d'), times = [...new Set([120, 180, 240].map(m => Math.ceil((from + m) / 10) * 10 % 1440))]; if (!times.includes(ret) && left() >= 60) times[1] = ret;
  ask([...times.sort((a, b) => (a - from + 1440) % 1440 - (b - from + 1440) % 1440).map(m => [m, clock(m)]), ['own', '직접']]);
  $('askfrom').textContent = `${$('o').value}에서 ${nextDay() ? '내일 ' : ''}${clock(from)}에 나가 밥과 커피`;
}
const asked = () => document.documentElement.classList.remove('intro');
// 직접 고치거나 나서면 물음은 할 일을 마쳤다
$('f').addEventListener('change', asked); $('b').addEventListener('change', asked); for (const k of ['now', 'leave']) $(k).addEventListener('click', asked);
$('picks').onclick = async e => {
  const v = e.target.value, box = $('dawn').getBoundingClientRect(), glow = $('glow'); if (!v) return;
  if (v === 'here') return $('loc').onclick();
  if (v === 'other') { asked(); settle(); return $('o').focus() }
  if (v === 'own') { asked(); settle(); $('r').focus(); try { $('r').showPicker() } catch {} return }
  const more = v !== 'same' && !here && !store.get('from');
  if (v === 'same') { store.set('from', $('o').value.trim()); settle() } else { picked = true; late = ''; setReturn(+v) }
  if (more) { $('askt').textContent = '어디서 나서나요?'; $('askfrom').textContent = `${clock(ret)}까지 돌아올 때`; ask(nextDay() ? [['same', $('o').value], ['other', '다른 역'], ['here', '지금 여기']] : [['here', '지금 여기'], ['same', $('o').value], ['other', '다른 역']]); $('picks').firstElementChild.focus({ preventScroll: true }) } else asked();
  if (!D) return;
  if (v !== 'same') { keep(); cur = null; await show() }
  if (!shown || more) return;
  // 그사이 다른 칸을 쓰고 있으면 초점을 빼앗지 않는다
  if (document.activeElement === document.body) $('r').focus({ preventScroll: true });
  const to = $('pin').getBoundingClientRect(); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const at = r => `translate(${r.x + r.width / 2 - 12}px, ${r.y + r.height / 2 - 12}px) scale(${r.width / 24})`;
  glow.style.display = 'block'; glow.animate([{ transform: at(box) }, { transform: at(to) }], { duration: 900, easing: 'cubic-bezier(.6, 0, .2, 1)' }).onfinish = () => glow.style.display = '';
};

const redo = () => { if (location.hash) history.replaceState(null, '', location.pathname); skip = alt = 0; cur = null; show() };
// 밤에 정한 '내일' 시각은 내일 요일로 기억한다
const setOff = () => { const d = new Date(); if (!live && mins('d') < nowMin() - 5) d.setDate(d.getDate() + 1); return d };
const habit = () => { if (!D || !left() || !origin()) return; const h = store.get('habit') || {}; h[setOff().getDay()] = { day: today(), on: today(setOff()), from: here ? '' : $('o').value.trim(), ret }; store.set('habit', h) };
// 정한 시각을 다음 주 같은 요일에도 쓴다고 알려 준다
const keep = () => { habit(); if (left() && origin() && ret >= 750 && ret <= 1410) late = `다음 ${'일월화수목금토'[setOff().getDay()]}요일에도 ${clock(ret)}까지로 둡니다. ` };
$('o').onchange = () => { seek++; if (!D) { here = null; store.set('here', null); touched = true; return } quit(); here = null; store.set('here', null); if (origin()) store.set('from', $('o').value.trim()); habit(); location.hash ? show() : redo() };
$('o').onfocus = () => $('o').select();
// 글자로 고치는 도중에는 칸이 비거나 엉뚱한 시각이 된다. 빈 값은 무시하고, 약속한 시각은 저절로 바꾸지 않는다
let before = ''; for (const k of ['d', 'r']) { $(k).onfocus = () => before = $(k).value; $(k).onblur = () => { if (!$(k).value) $(k).value = before } }
$('d').onchange = () => { const at = $('d').value; if (!at) return; quit(); $('d').value = at; live = false; redo() };
$('r').onchange = () => { if (!$('r').value) return; setReturn(mins('r')); if (!D && !trip()) { picked = true; late = ''; return } trip() ? delay() : (delay(), keep()); if (D) show() };
$('now').onclick = () => { quit(); live = true; $('d').value = clock(nowMin()); if (left() < 60) setReturn(Math.ceil((nowMin() + 180) / 10) * 10); redo() };
$('b').oninput = () => { setReturn(Math.ceil((mins('d') + +$('b').value) / 5) * 5); if (D) lights() };
$('map').onclick = e => {
  // 손가락으로 점을 정확히 짚기 어려워 가장 가까운 켜진 동네를 고른다
  if (!D || trip()) return;
  const r = $('map').getBoundingClientRect(), k = Math.max(D.box[4] / r.width, 296 / r.height), x = (e.clientX - r.left - r.width / 2) * k + D.box[4] / 2, y = (e.clientY - r.top) * k + 12;
  const near = [...$('lamps').children].map((c, i) => [Math.hypot(D.courses[i].g[0] - x, D.courses[i].g[1] - y), i, c]).filter(([d, , c]) => d < 22 && /on|been/.test(c.getAttribute('class'))).sort((a, b) => a[0] - b[0])[0];
  if (near) { alt = 0; location.hash = D.courses[near[1]].k }
};
// 보던 동네는 켜져 있는 동안 그대로 두고, 꺼질 때만 다른 곳을 고른다
$('b').onchange = () => { $('b').oninput(); if (!D) { picked = true; late = ''; return } delay(); keep(); show() };
[...$('meal').children].forEach((b, i) => b.onclick = () => { if (!D) return; if (ended) quit(); coffee = !!i; store.set('coffee', coffee); cur = null; alt = 0; show() });
$('f').onsubmit = e => { e.preventDefault(); $('o').blur() };
$('alt').onclick = () => { alt++; show() };
$('skip').onclick = () => { if (!shown) return; quit(); alt = 0; if (location.hash) history.replaceState(null, '', location.pathname); skip++; cur = null; show(); scrollTo({ top: 0 }) };
$('done').onclick = () => {
  if (!shown) return; const back = !!trip() || !!ended; if ((store.get('went') || {}).k === shown.c.k) store.set('went', null); quit();
  alt = 0; const old = store.get('been') || [], undo = !back && old.includes(shown.c.k), been = undo ? old.filter(k => k !== shown.c.k) : [...new Set([...old, shown.c.k])]; store.set('been', been); if (location.hash) history.replaceState(null, '', location.pathname); cur = null; show(); $('been').textContent = undo ? '다녀온 표시를 지웠습니다.' : `다녀온 동네 ${been.length}곳. 지도에 파란 점으로 남고, 다시 권하지 않습니다.`;
};
$('share').onclick = async () => {
  const url = coffee ? $('pick').querySelector('.stop h3 a').href : new URL(shown.c.p + (shown.i ? `${shown.i + 1}.html` : ''), location.href).href, title = `오늘 마실은 ${shown.c.k.split('-').pop()}`;
  try { if (navigator.share) await navigator.share({ title, url }); else { await navigator.clipboard.writeText(url); $('share').textContent = '주소를 복사했습니다' } } catch (e) { if (e.name !== 'AbortError') prompt('이 주소를 복사하세요', url) }
};
// 위치는 늦게 올 수 있다. 그사이 역을 고르거나 나섰으면 버린다
let seek = 0;
const settle = () => { seek++; if (shown && /^(위치를|이 브라우저는)/.test($('msg').textContent)) { seat(); paint() } };
$('loc').onclick = () => {
  const mine = ++seek;
  if (!navigator.geolocation) return seat(true), say('이 브라우저는 위치를 알려 주지 않습니다. 역 이름을 넣어 주세요.', true);
  seat(true); say('위치를 확인하고 있습니다.');
  navigator.geolocation.getCurrentPosition(p => { if (mine !== seek) return; asked(); quit(); here = [p.coords.longitude, p.coords.latitude]; store.set('here', { day: today(), here }); $('o').value = '지금 있는 곳'; habit(); if (D) redo() }, () => mine === seek && say('위치를 받지 못했습니다. 역 이름을 넣어 주세요.', true), { timeout: 10000 });
};
$('light').onclick = () => shown.tomorrow ? $('quick').onclick() : depart() && light(trip());
$('leave').onclick = () => { if (depart()) { scrollTo({ top: 0 }); $('light').scrollIntoView({ block: 'nearest' }) } };
$('peek').onclick = () => shown && $('quick').onclick();
$('quick').onclick = () => { const p = shown, v = p.c.v[p.i]; light({ st: v.s[1], at: v.b, name: dong(p.c), home: ret, end: wake(p) }, true) };
$('trip').querySelector('.btn').onclick = () => {
  if (trip()) return light(trip());
  const t = went(); if (t) { store.set('been', [...new Set([...store.get('been') || [], t.k])]); store.set('went', null); $('been').textContent = `${josa(t.name, '을', '를')} 지도에 파란 점으로 남겼습니다.` } going(); redo();
};
$('trip').querySelector('.ln').onclick = () => { store.set('went', null); quit(); going(); redo() };
// 키보드로도 걸음을 대신할 수 있게 한다
$('lamp').onkeydown = e => { if (lamp && lamp.out && lamp.steps < 10 && e.target === $('lamp') && /^( |Enter)$/.test(e.key)) { e.preventDefault(); step(1) } };
$('lamp').onclick = e => { if (!lamp || e.target.closest('a, button')) return; if (!lamp.out) lamp.seen = Date.now() + 4e3; else if (lamp.steps < 10 && !lamp.felt) step(1) };
$('off').onclick = () => $('lamp').close(); $('lamp').onclose = () => { if (!$('lamp').open) dark() };
$('tell').onclick = async () => {
  const text = `${lamp.t.name}에서 이제 일어납니다. ${clock(lamp.t.home)}보다 조금 늦을 것 같아요.`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); $('tell').textContent = '글을 복사했습니다' } } catch (e) { if (e.name !== 'AbortError') prompt('이 글을 복사하세요', text) }
};
document.addEventListener('visibilitychange', awake);
addEventListener('hashchange', () => { if (!/^#(zero|fresh|lampday)$/.test(location.hash)) { if (trip() || ended) return history.replaceState(null, '', location.pathname); alt = 0; show() } });
$('names').onclick = e => { if (e.target.closest('a')) scrollTo({ top: 0 }) };

(async () => {
  // 점심 영업을 11시 반에 시작하는 식당이 많아 그 전이나 밤에 열면 11시 반에 나서는 것으로 둔다
  const now = nowMin(), old = store.get('ret'); live = now >= 690 && now < 1200 || !!old && old.day === today() && old.live && (old.ret - now + 1440) % 1440 >= 60 && (old.ret - now + 1440) % 1440 <= 720;
  $('d').value = live ? clock(now) : '11:30';
  setReturn(old && old.day === today() && (old.ret - mins('d') + 1440) % 1440 >= 60 && (old.ret - mins('d') + 1440) % 1440 <= 720 ? old.ret : Math.ceil((mins('d') + 180) / 10) * 10);
  if (store.get('from')) $('o').value = store.get('from');
  const spot = store.get('here'); if (spot && spot.day === today()) { here = spot.here; $('o').value = '지금 있는 곳' }
  // 매주 같은 요일의 약속(학원, 진료)은 지난번 그대로 둔다
  const h = (store.get('habit') || {})[setOff().getDay()], gap = h && (h.ret - mins('d') + 1440) % 1440;
  if (h && h.day !== today() && gap >= 60 && gap <= 720) { if (h.from) { $('o').value = h.from; here = null } setReturn(h.ret); late = `${h.on === today() ? '어제 정한 대로' : `지난 ${'일월화수목금토'[setOff().getDay()]}요일처럼`} ${h.from ? h.from + ', ' : ''}${clock(ret)}까지로 두었습니다. ` }
  // 역 페이지에서 오면 그 역에서 나선다
  const q = new URLSearchParams(location.search).get('from'); if (q) { $('o').value = q; here = null; late = '' }
  const opened = today(), beat = () => { const was = document.documentElement.classList.contains('going'); going(); if (was && !trip() && !lamp && (!ended || Date.now() > ended + 36e5)) { quit(true); return redo() }
    // '내일' 코스를 보다가 날이 바뀌면 오늘 것으로 다시 연다
    if (shown && shown.tomorrow && !lamp && opened !== today()) return location.reload();
    // 미리 나서기를 눌러 둔 마실은 나설 시각이 되면 ‘다녀왔어요’를 꺼낸다
    const t = trip(); if (t && shown && !lamp && $('done').hidden && Date.now() >= t.go) { $('done').hidden = false; paint() } tick() };
  // 다른 탭에서 나서거나 그만두면 이 탭도 맞춘다
  addEventListener('storage', e => { if (e.key !== 'trip') return; const t = JSON.parse(e.newValue);
    // 등불이 켜져 있으면 시각만 옮기고, 끌 때 화면을 맞춘다
    if (lamp) { if (!t || ['k', 'i', 'home', 'end'].some(k => t[k] !== lamp.t[k])) { lamp.stale = true; if (t && !lamp.quick && !lamp.out) lamp.t = { ...t, begin: lamp.t.begin } } return }
    if (!!t !== document.documentElement.classList.contains('going') || t && t.home !== ret) location.reload() });
  going(); setInterval(beat, 5000); document.addEventListener('visibilitychange', beat);
  $('trip').hidden ? dawn() : asked();
  // 날씨는 있으면 쓰고, 늦거나 안 오면 없이 고른다. 정해지기 전에는 예시 동네를 가려 둔다
  say('오늘 날씨를 보고 동네를 고르는 중입니다.');
  const get = (url, opt) => fetch(url, opt).then(r => r.ok ? r.json() : null).catch(() => null);
  const kept = store.get('sky'); // 한 시간 안에 받은 날씨는 다시 기다리지 않는다
  const [list, air] = await Promise.all([get(`data.json?${V}`), kept && kept.day === today() && Math.abs(Date.now() - kept.at) < 36e5 ? { kept, hourly: kept.hourly } : get('https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&hourly=apparent_temperature,precipitation_probability,precipitation,weather_code&timezone=Asia%2FSeoul&forecast_days=3', { signal: AbortSignal.timeout(2500) })]);
  D = list; sky = air && air.hourly; if (air && !air.kept) store.set('sky', { day: today(), at: Date.now(), hourly: sky });
  // 받은 주소로 열면 전에 고른 ‘커피만’보다 그 코스가 먼저다
  if (D && D.courses.some(c => c.k === unhash().split('/')[0]) && performance.getEntriesByType('navigation')[0]?.type === 'navigate') coffee = false;
  if (D && trip()) { late = q || D.courses.some(c => c.k === unhash().split('/')[0]) ? '마실 중이라 다른 동네는 열지 않았습니다. ' : ''; resume(trip()) }
  if (D && touched && origin()) store.set('from', $('o').value.trim());
  if (D && picked && !trip()) keep();
  if (D) await show(); else document.documentElement.classList.add('off'), asked(), store.set('dawn', null), ready(), say('동네 목록을 불러오지 못해 예시 동네를 보여 드립니다. 새로 고쳐 주세요.', true);
})();
