// 화면과 저장소를 모르는 순수 계산. 가중치를 바꾸면 test/logic.test.js 도 함께 확인한다.
(() => {
const D = globalThis.COS_DICT;
const BASE = new Set(D.base), ROLES = Object.keys(D.roles);
const REACT = ['좁쌀', '따가움', '붉어짐', '가려움', '당김'];

// 피부 타입과 고민이 각 역할을 얼마나 반기는지(+), 꺼리는지(-). 경험적으로 잡은 값이라 써보며 조정한다.
const SKIN = {
  건성: { 보습: 6, 장벽: 8, '자극 주의': -6 },
  지성: { '각질·트러블': 5, 보습: 2, 유분: -8 },
  복합성: { 보습: 4, 유분: -4 },
  중성: { 보습: 3 },
  민감성: { 진정: 7, 장벽: 6, '향 관련': -8, '자극 주의': -10, '각질·트러블': -4 },
  '수분부족 지성': { 보습: 8, 장벽: 4, 유분: -6 },
};
const WORRY = {
  건조함: { 보습: 7, 장벽: 7 },
  트러블: { '각질·트러블': 7, 진정: 4, 유분: -6 },
  붉은기: { 진정: 8, '자극 주의': -7, '향 관련': -4 },
  모공: { '각질·트러블': 6, 톤: 3 },
  잡티: { 톤: 9 },
  주름: { 탄력: 9 },
  각질: { 보습: 5, '각질·트러블': 5 },
};

// 피부타입 설문의 생활 환경. w는 적합도분석, c는 핵심 관리 항목 선정에 더한다
const ENV = {
  '냉난방·건조한 실내': { w: { 보습: 3, 장벽: 3 }, c: { 보습: 1, 피부장벽: 1 } },
  '야외 활동·자외선': { w: { 톤: 3, 진정: 2 }, c: { '잡티/미백': 1, 진정: 1 } },
  '미세먼지·도심': { w: { 장벽: 3, 진정: 2 }, c: { 피부장벽: 1, 진정: 1 } },
  '고온다습': { w: { 유분: -4 }, c: { 산뜻함: 1.5 } },
  '마스크 장시간 착용': { w: { 진정: 2, '각질·트러블': 2 }, c: { 진정: 1, '트러블·각질': 1 } },
};
const envOf = prof => (Array.isArray(prof?.survey?.env) ? prof.survey.env : []).filter(e => Object.hasOwn(ENV, e));

const norm = s => {
  const k = s.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d.,]+\s*(%|ppm|ppb)/g, '').replace(/[\s.*]+/g, '');
  return Object.hasOwn(D.alias, k) ? D.alias[k] : k;
};
// "1,2-헥산다이올"의 쉼표는 구분자가 아니다. 돌려주는 순서가 곧 성분표 순서다.
const parse = t => {
  t = String(t || '').replace(/(\d),(\d)/g, '$1\u0001$2');
  t = /[,;、]/.test(t) ? t.replace(/\n/g, ' ') : t.replace(/\n/g, ',');
  return [...new Set(t.split(/[,;、·]/).map(x => norm(x.replace(/\u0001/g, ','))).filter(x => x && x.length < 80))];
};

// 앞쪽 성분일수록 크게: 1번째 1.0, 6번째 0.63, 11번째 0.45, 26번째 0.25
const weight = i => 1 / (1 + i * 0.12);

// custom: DB에서 온 [{n:이름, r:[역할]}]
const customMap = c => new Map((c || []).map(x => [x.n, (x.r || []).filter(r => ROLES.includes(r))]));
const rolesOf = (x, cm) => cm?.has(x) ? cm.get(x) : D.exact[x] || ROLES.filter(r => D.roles[r].some(w => x.includes(w)));
const known = (x, cm) => !!cm?.has(x) || BASE.has(x) || rolesOf(x, cm).length > 0 || D.neutral.some(w => x.includes(w));
const roleHits = (list, cm) => {
  const o = {};
  list.forEach((x, i) => rolesOf(x, cm).forEach(r => (o[r] ??= []).push({ n: x, i })));
  return o;
};

const isBad = i => (i.tags || []).some(t => REACT.includes(t));
// 평가 이유. 가격과 용기는 성분과 무관해서 성분 비교에 쓰지 않는다
const PROS = ['보습', '산뜻함', '진정', '저자극', '흡수력', '발림성', '피부결', '톤 개선', '탄력', '지속력', '향', '가격', '용기'];
const CONS = ['건조함', '번들거림', '끈적임', '무거움', '밀림', '들뜸', '자극', '효과 부족', '향', '가격', '용기'];
const OUTSIDE = ['가격', '용기'];
const outside = l => (l || []).length > 0 && l.every(x => OUTSIDE.includes(x));
// 만족도 -5~+5. 예전 기록(만족 0~10, 불만족 0~10)도 같은 눈금으로 읽는다
const likeOf = i => i.like != null ? Math.max(-5, Math.min(5, +i.like)) : i.good != null && i.bad != null ? Math.round((i.good - i.bad) / 2) : i.good != null ? i.good - 5 : i.bad != null ? -Math.round(i.bad / 2) : null;
const isGood = i => likeOf(i) >= 2 && !isBad(i) && !outside(i.pros);
const dislike = i => isBad(i) || (likeOf(i) <= -2 && !outside(i.cons));
// 산 나라와 다른 나라의 성분표는 실제 제품과 다를 수 있어 추천 기준에서 뺀다
const foreign = i => !!i.ingFrom && i.ingFrom !== i.nat;
const force = i => .6 + .1 * Math.abs(likeOf(i) ?? 4);
// 고른 이유가 어떤 역할의 성분을 반기거나 꺼리는지
const LIKE = { 보습: { 보습: 1, 장벽: .5 }, 산뜻함: { 유분: -1 }, 진정: { 진정: 1 }, 피부결: { '각질·트러블': 1 }, '톤 개선': { 톤: 1 }, 탄력: { 탄력: 1 } };
const HATE = { 건조함: { 보습: 1, 장벽: .5 }, 번들거림: { 유분: -1 }, 끈적임: { 유분: -.5 }, 무거움: { 유분: -1 }, 자극: { '자극 주의': -1, '향 관련': -.5 }, 향: { '향 관련': -1 } };
function taste4roles(items) {
  const o = {}, vote = (m, l) => (l || []).forEach(x => Object.entries(m[x] || {}).forEach(([r, v]) => o[r] = (o[r] || 0) + v * 2));
  items.forEach(i => { vote(LIKE, i.pros); vote(HATE, i.cons); });
  return Object.entries(o).map(([r, v]) => [r, Math.max(-6, Math.min(6, v))]).filter(x => x[1]);
}

// 피부 반응이 있던 제품에 자주, 앞쪽에 있고 잘 맞은 제품에는 드문 성분
function suspects(items) {
  const L = items.map(i => ({ i, l: parse(i.ing) })).filter(x => x.l.length);
  const B = L.filter(x => isBad(x.i)).map(x => x.l), G = L.filter(x => isGood(x.i)).map(x => x.l), out = [];
  if (B.length >= 2 && G.length >= 2) for (const n of new Set(B.flat())) {
    const inB = B.filter(x => x.includes(n)), b = inB.length, g = G.filter(x => x.includes(n)).length;
    const lift = ((b + .5) / (B.length + 1)) / ((g + .5) / (G.length + 1));
    if (b >= 2 && lift >= 2) out.push({ n, b, g, lift, w: inB.reduce((s, x) => s + weight(x.indexOf(n)), 0) / b });
  }
  out.sort((x, y) => y.lift * (.5 + y.w) - x.lift * (.5 + x.w));
  return { list: out.slice(0, 8), B: B.length, G: G.length };
}

const hit = (avoid, list) => {
  const a = norm(avoid);
  return list.filter(x => x === a || (a === '에탄올' ? x === '변성알코올' : a.length > 1 && x.includes(a)));
};

// 나의 리뷰가 NEED개 이상 쌓이면 만족한 제품과 그 외 제품의 성분 차이로 맞을 성분과 안 맞을 성분을 추정한다.
// 리뷰와 전성분이 모두 있는 제품만 세고, 다른 사용자의 리뷰는 보지 않는다. 안 맞을 성분의 기준은 suspects와 같다
const NEED = 10, PLANT = /추출물|발효|오일|버터|잎수|꽃수/, FILLER = /트라이글리세라이드|글라이콜$|셀룰로오스|글루타메이트|타우레이트/;
function insight(items, custom) {
  const cm = customMap(custom), key = s => String(s || '').replace(/\s/g, '').toLowerCase(), seen = new Set, L = [], blank = []; let part = 0;
  const rated = items.filter(i => likeOf(i) != null || isBad(i)).map(i => ({ i, l: foreign(i) ? [] : parse(i.ing) })).sort((a, b) => !!b.l.length - !!a.l.length);
  for (const x of rated) { const k = key(x.i.name); if (seen.has(k)) continue; seen.add(k); if (x.l.length) { L.push(x); if (x.i.ingBy === 'part') part++; } else blank.push(x.i.name); }
  const G = L.filter(x => isGood(x.i)), B = L.filter(x => dislike(x.i)), O = L.filter(x => !isGood(x.i));
  const base = { need: NEED, n: L.length, total: seen.size, blank, part, G: G.length, B: B.length, O: O.length, ready: L.length >= NEED, good: [], bad: [] };
  if (!base.ready) return base;
  const cnt = (l, n) => l.filter(x => x.l.includes(n)).length, rate = (k, n) => (k + .5) / (n + 1);
  const depth = (l, n) => { const h = l.filter(x => x.l.includes(n)); return h.reduce((s, x) => s + weight(x.l.indexOf(n)) * force(x.i), 0) / h.length; };
  const plain = n => BASE.has(n) || (!rolesOf(n, cm).length && (FILLER.test(n) || D.neutral.some(w => n.includes(w))));
  const sus = suspects(L.map(x => x.i)), bad = new Map(sus.list.map(x => [x.n, { n: x.n, b: cnt(B, x.n), g: cnt(G, x.n), react: x.b, s: 100 + x.lift }]));
  if (B.length >= 2 && G.length >= 2) for (const n of new Set(B.flatMap(x => x.l))) {
    if (bad.has(n) || plain(n)) continue;
    const b = cnt(B, n), g = cnt(G, n), lift = rate(b, B.length) / rate(g, G.length);
    if (b >= 2 && lift >= 2) bad.set(n, { n, b, g, react: 0, s: lift * (.5 + depth(B, n)) });
  }
  const good = [];
  if (G.length >= 3) for (const n of new Set(G.flatMap(x => x.l))) {
    const r = rolesOf(n, cm);
    if (bad.has(n) || plain(n) || r.includes('향 관련') || r.includes('자극 주의') || (!r.length && !PLANT.test(n))) continue;
    const g = cnt(G, n), o = cnt(O, n), lift = rate(g, G.length) / rate(o, O.length);
    if (g >= 3 && lift >= 1.5) good.push({ n, g, o, roles: r, s: lift * (r.length ? 1 : .6) * (.5 + depth(G, n)) * (g / G.length) });
  }
  const top = l => l.sort((a, b) => b.s - a.s).slice(0, 8);
  return { ...base, good: top(good), bad: top([...bad.values()]) };
}

// 직접 확정한 적합 성분(prof.suit). 부적합 확정은 제외 성분(prof.avoid)과 같은 목록이고, 둘 다 예상보다 우선한다
const suited = (prof, n) => (prof?.suit || []).some(a => hit(a.name, [n]).length);

// 순서까지 본 겹침 정도 0~1
function sim(a, b) {
  const m = l => new Map(l.map((x, i) => [x, weight(i)]).filter(x => !BASE.has(x[0])));
  const A = m(a), B = m(b); let lo = 0, hi = 0;
  for (const x of new Set([...A.keys(), ...B.keys()])) { const p = A.get(x) || 0, q = B.get(x) || 0; lo += Math.min(p, q); hi += Math.max(p, q); }
  return hi ? lo / hi : 0;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// product: {id, name, ing}, ctx: {items, prof, custom}. 다른 사람의 리뷰(summary)는 보지 않는다
function judge(product, ctx) {
  const items = ctx.items || [], prof = ctx.prof || {}, cm = customMap(ctx.custom), list = parse(product.ing);
  if (!list.length) return null;
  const rows = [], add = (p, t) => { p = Math.round(p); if (p) rows.push({ p, t }); };
  const types = prof.types || [], worries = prof.worries || [], mine = [...types, ...worries];
  const own = items.filter(i => likeOf(i) != null || isBad(i)), key = s => String(s || '').replace(/\s/g, '').toLowerCase();

  // 1. 같은 제품에 직접 매긴 평가는 점수와 요인에 넣지 않는다. 비교할 때 자기 자신을 빼는 데만 쓴다
  const same = own.find(i => i.id === product.id || (product.name && key(i.name) === key(product.name)));

  // 2. 써본 제품과 비슷한 정도
  const near = f => own.filter(i => i !== same && f(i)).map(i => ({ i, l: parse(i.ing) })).filter(x => x.l.length).map(x => ({ ...x, v: sim(list, x.l) })).sort((a, b) => b.v - a.v)[0];
  const g = near(isGood), b = near(dislike);
  if (g && g.v >= .15) add(35 * g.v * force(g.i), `만족 제품 “${g.i.name}” 대비 성분 유사도 ${Math.round(g.v * 100)}%`);
  if (b && b.v >= .15) add(-40 * b.v * force(b.i), `불만족 제품 “${b.i.name}” 대비 성분 유사도 ${Math.round(b.v * 100)}%`);

  // 3. 의심 성분
  const s = suspects(items), sus = s.list.filter(x => list.includes(x.n) && !suited(prof, x.n)).slice(0, 3);
  sus.forEach(x => { const i = list.indexOf(x.n); add(-(8 + 14 * weight(i)), `주의 성분: ${x.n}`); });

  const fit = list.filter(n => suited(prof, n));
  if (fit.length) add(Math.min(20, 10 * fit.length), `적합 확정 성분: ${fit.slice(0, 3).join(', ')}`);

  // 4. 피부 타입과 고민
  const hits = roleHits(list, cm), want = {};
  types.forEach(t => Object.entries(SKIN[t] || {}).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  worries.forEach(t => Object.entries(WORRY[t] || {}).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  envOf(prof).forEach(t => Object.entries(ENV[t].w).forEach(([r, v]) => (want[r] ??= []).push([t, v])));
  taste4roles(items).forEach(([r, v]) => (want[r] ??= []).push(['개인 평가', v]));
  for (const [r, l] of Object.entries(want)) if (hits[r]) {
    const total = clamp(l.reduce((q, x) => q + x[1], 0), -14, 14), strong = Math.min(1, .35 + .65 * hits[r].reduce((q, x) => q + weight(x.i), 0));
    add(total * strong, `${r}: ${hits[r].slice(0, 3).map(x => x.n).join(', ')}${hits[r].length > 3 ? ` 외 ${hits[r].length - 3}개` : ''}`);
  }

  // 결론. 피하는 성분은 다른 점수가 아무리 좋아도 못 뒤집는다
  let score = clamp(50 + rows.reduce((q, x) => q + x.p, 0), 0, 100); const limits = [];
  const no = (prof.avoid || []).map(a => [a.name, hit(a.name, list)]).filter(x => x[1].length);
  no.forEach(([a, h]) => limits.push(`부적합 확정 성분: ${h.join(', ')} · 최대 20점`));
  if (no.length) score = Math.min(score, 20);
  else if (sus.length && score > 60) { score = 60; limits.push('주의 성분 포함 · 최대 60점'); }
  const seen = own.filter(i => (isGood(i) || dislike(i)) && parse(i.ing).length).length;
  const evidence = { records: seen, skin: mine.length };
  const blind = !no.length && !rows.length && !seen && !mine.length;
  const [k, t] = no.length || score <= 25 ? ['no', '맞지 않음'] : blind ? ['unknown', '정보 부족'] : score <= 40 ? ['care', '주의'] : score < 65 ? ['mid', '무난함'] : ['yes', '잘 맞음'];
  return { k, t, score: blind ? null : score, rows: rows.sort((a, b) => Math.abs(b.p) - Math.abs(a.p)), limits, evidence, hits, n: list.length, unknown: list.filter(x => !known(x, cm)) };
}

// 연고류 성분도 기준에 넣지만, 찾을 종류(cats)에서는 뺀다. 추천은 화장품만 한다.
// 비슷한 제품을 찾을 때 쓸 취향: 좋았던 제품(없으면 쓰고 있는 제품)에서 특징이 되는 성분
function taste(items, custom) {
  const cm = customMap(custom), has = items.filter(i => !foreign(i) && parse(i.ing).length), good = has.filter(isGood);
  const from = good.length ? good : has.filter(i => i.status === 'using' && !dislike(i)), sc = new Map();
  const skip = new Set(suspects(items).list.map(x => x.n));
  from.forEach(i => parse(i.ing).forEach((x, k) => {
    if (BASE.has(x) || skip.has(x)) return;
    const r = rolesOf(x, cm); if (!r.length && D.neutral.some(w => x.includes(w))) return;
    if (r.includes('향 관련') || r.includes('자극 주의')) return;
    sc.set(x, (sc.get(x) || 0) + (r.length ? 1 : .4) * (.4 + weight(k)));
  }));
  return { liked: good.length > 0, from: from.map(i => i.name), keys: [...sc].sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]), cats: [...new Set(from.map(i => i.cat).filter(c => c && c !== 'oint'))] };
}

// 육각형 항목 후보. 프로필에 따라 중요한 6개를 고른다. 뒤의 세 개는 해당 성분이 적을수록 높다
const POOL = { 보습: ['보습'], 진정: ['진정'], 순함: null, '잡티/미백': ['톤'], '트러블·각질': ['각질·트러블'], 주름개선: ['탄력'], 피부장벽: ['장벽'], 모공: ['각질·트러블', '톤'], 산뜻함: null, 무향: null };
const LESS = { 순함: { '자극 주의': [.2, .4], '향 관련': [.1, .25] }, 산뜻함: { 유분: [.2, .5] }, 무향: { '향 관련': [.4, .5] } };
const CARE = {
  건성: { 보습: 3, 피부장벽: 3, 순함: 1 }, 지성: { 산뜻함: 3, '트러블·각질': 2, 모공: 2, 보습: 1 }, 복합성: { 보습: 2, 산뜻함: 2, 모공: 1, 진정: 1 }, 중성: { 보습: 2, 순함: 1 },
  민감성: { 진정: 3, 순함: 3, 피부장벽: 2, 무향: 2 }, '수분부족 지성': { 보습: 3, 산뜻함: 2, 피부장벽: 2, 모공: 1 },
  건조함: { 보습: 3, 피부장벽: 2 }, 트러블: { '트러블·각질': 4, 진정: 2, 산뜻함: 1 }, 붉은기: { 진정: 4, 순함: 2, 피부장벽: 1 }, 모공: { 모공: 4, 산뜻함: 1 }, 잡티: { '잡티/미백': 4 }, 주름: { 주름개선: 4, 보습: 1 }, 각질: { '트러블·각질': 3, 보습: 2 },
};
function care(prof) {
  const o = {}; Object.keys(POOL).forEach((a, i) => o[a] = .9 - i * .09);
  [...(prof?.types || []), ...(prof?.worries || [])].forEach(t => Object.entries(CARE[t] || {}).forEach(([a, v]) => o[a] += v));
  envOf(prof).forEach(t => Object.entries(ENV[t].c).forEach(([a, v]) => o[a] += v));
  return o;
}
const axesOf = prof => Object.entries(care(prof)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
const needs = prof => Object.fromEntries(Object.entries(care(prof)).map(([a, v]) => [a, clamp(.2 + v / 6, .2, 1)]));
function powers(ing, custom) {
  const list = parse(ing); if (!list.length) return null;
  const h = roleHits(list, customMap(custom)), o = {};
  for (const [a, rs] of Object.entries(POOL)) {
    if (rs) { const l = new Map(rs.flatMap(r => h[r] || []).map(x => [x.n, x])); o[a] = l.size ? Math.min(1, .3 + .7 * [...l.values()].reduce((q, x) => q + weight(x.i), 0)) : .06; }
    else o[a] = clamp(1 - Object.entries(LESS[a]).reduce((q, [r, [b, k]]) => q + (h[r] || []).reduce((s, x) => s + b + k * weight(x.i), 0), 0), .06, 1);
  }
  return o;
}
const strong = (o, a) => !!o && o[a] >= (LESS[a] ? .85 : .5);

// ---- 계절. 추천을 받을 때만 쓰고 적합도분석에는 넣지 않는다
const SEASONS = ['봄', '여름', '가을', '겨울'];
const SEASON = { 봄: { 진정: 6, 순함: 4, 피부장벽: 2 }, 여름: { 산뜻함: 8, 진정: 3, 모공: 3 }, 가을: { 보습: 6, 피부장벽: 5 }, 겨울: { 피부장벽: 8, 보습: 6, 순함: 2 } };
const SEASON_CAT = { 여름: 'sun', 겨울: 'cream' };
// 설문의 계절별 피부 변화
const CHANGE = { dry: { 보습: 6, 피부장벽: 4 }, oil: { 산뜻함: 6, 모공: 3 }, sens: { 진정: 6, 순함: 5 } };
const seasonNow = d => SEASONS[Math.floor(((d || new Date()).getMonth() + 10) % 12 / 3)];
function seasonWant(season, prof) {
  if (!SEASON[season]) return null;
  const o = { ...SEASON[season] };
  Object.entries(CHANGE[prof?.survey?.sea?.[season]] || {}).forEach(([a, v]) => o[a] = (o[a] || 0) + v);
  return o;
}
const seasonAxes = (season, prof) => Object.entries(seasonWant(season, prof) || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
// v는 -1(계절과 반대) ~ 1(계절에 맞음)
function seasonFit(product, season, prof, custom) {
  const w = seasonWant(season, prof), o = w && powers(product.ing, custom); if (!o) return null;
  const l = Object.entries(w), v = l.reduce((q, [a, x]) => q + x * (2 * o[a] - 1), 0) / l.reduce((q, x) => q + x[1], 0);
  return { v, axes: l.sort((a, b) => b[1] - a[1]).map(x => x[0]).filter(a => strong(o, a)).slice(0, 2) };
}

// ---- 다른 사용자의 리뷰. 유사 제품 추천의 순위에만 쓴다. 피부가 같은 사람의 경험을 크게, 적게 읽었으면 작게 본다
function reviewFit(summary, prof) {
  const my = [...(prof?.types || []), ...(prof?.worries || [])], o = { good: 0, bad: 0, mg: 0, mb: 0 };
  for (const c of Array.isArray(summary?.cases) ? summary.cases : []) {
    if (c.effect !== 'good' && c.effect !== 'bad') continue;
    const skin = c.skin || [], mine = skin.some(x => my.includes(x)), n = clamp(+c.n || 1, 1, 5);
    o[c.effect] += n * (mine ? 1 : skin.length ? .2 : .4);
    if (mine) o[c.effect === 'good' ? 'mg' : 'mb'] += n;
  }
  if (!(o.good + o.bad)) return null;
  return { v: (o.good - o.bad) / (o.good + o.bad + 1) * Math.min(1, (+summary.read || 0) / 10), good: o.mg, bad: o.mb };
}

// ---- 선호 브랜드
const brandKey = s => String(s || '').replace(/\([^)]*\)/g, '').replace(/[\s.·'’-]/g, '').toLowerCase();
const sameBrand = (a, b) => { const x = brandKey(a), y = brandKey(b); return !!x && !!y && (x === y || Math.min(x.length, y.length) > 1 && (x.includes(y) || y.includes(x))); };
// liked: 만족 제품이 2개 이상이고 불만족보다 많은 브랜드. ings: 적합 성분마다 그 성분을 앞쪽에 쓰는 브랜드
// 등록했거나 검색으로 찾은 제품만 근거로 삼는다. 추천과 같이 메이크업과 의약품은 뺀다
function brands(items, prods, prof, custom) {
  const ok = x => brandKey(x.brand) && x.cat !== 'makeup' && x.cat !== 'oint', nk = x => String(x.name || '').replace(/\s/g, '').toLowerCase(), seen = new Map();
  for (const x of [...items.filter(ok).sort((a, b) => (likeOf(b) != null) - (likeOf(a) != null)).map(x => ({ x, own: true })), ...prods.filter(ok).map(x => ({ x, own: false }))]) {
    const o = seen.get(nk(x.x)); if (!o) seen.set(nk(x.x), x); else if (!parse(o.x.ing).length && parse(x.x.ing).length) o.x = { ...o.x, ing: x.x.ing, ingFrom: x.x.ingFrom, nat: x.x.nat };
  }
  const all = [...seen.values()], by = new Map();
  for (const { x, own } of all) if (own && (likeOf(x) != null || isBad(x))) {
    const k = brandKey(x.brand), b = by.get(k) || { brand: x.brand, n: 0, good: 0, bad: 0, sum: 0, names: [] };
    b.n++; b.sum += likeOf(x) ?? -3; if (isGood(x)) { b.good++; b.names.push(x.name); } else if (dislike(x)) b.bad++; by.set(k, b);
  }
  const liked = [...by.values()].filter(b => b.good >= 2 && b.good > b.bad).map(b => ({ ...b, avg: b.sum / b.n })).sort((a, b) => b.sum / (b.n + 1) - a.sum / (a.n + 1)).slice(0, 5);
  const own = (prof?.suit || []).map(a => a.name), guess = insight(items, custom).good.map(x => x.n).filter(n => !avoided(prof, [n]) && !own.some(a => hit(a, [n]).length));
  const ings = [...own.map(n => ({ n, own: true })), ...guess.map(n => ({ n, own: false }))].map(g => {
    const m = new Map();
    for (const { x, own: mine } of all) {
      if (foreign(x)) continue; const l = parse(x.ing), h = hit(g.n, l)[0]; if (!h) continue;
      const k = brandKey(x.brand), b = m.get(k) || { brand: x.brand, n: 0, good: 0, best: 99, s: 0 }, i = l.indexOf(h);
      b.n++; b.best = Math.min(b.best, i + 1); b.s += weight(i) + (mine && isGood(x) ? .5 : mine && dislike(x) ? -1 : 0); if (mine && isGood(x)) b.good++; m.set(k, b);
    }
    return { ...g, brands: [...m.values()].filter(b => b.s > 0).sort((a, b) => b.s - a.s).slice(0, 3) };
  }).filter(g => g.brands.length).slice(0, 8);
  return { liked, ings };
}

// ---- 우선 노출. 켠 조건에 맞는 제품을 앞에 둘 뿐, 맞지 않는 제품을 빼지는 않는다
// 미구매 브랜드: 내 제품으로 등록한 적이 없는 브랜드. 신제품: 출시 월(rel, YYYY-MM)이 12개월 이내
const isNew = (rel, now) => {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(rel || ''); if (!m) return false;
  const d = now || new Date(), gap = (d.getFullYear() - m[1]) * 12 + d.getMonth() + 1 - m[2];
  return gap >= 0 && gap <= 12;
};
function priority(x, items, on = {}, now) {
  const tags = [];
  if (on.brand && brandKey(x.brand) && !items.some(i => sameBrand(i.brand, x.brand))) tags.push('미구매 브랜드');
  if (on.fresh && isNew(x.rel, now)) tags.push(`신제품 ${x.rel.replace('-', '.')} 출시`);
  return { rank: tags.length, tags };
}

// ---- 맞춤 추천 세 갈래: like 유사 제품, ingr 성분 지정(적합 확정 성분만), goal 효능 지정
// 후보를 찾을 때 검색에 쓰는 효능별 대표 성분
const REP = { 보습: ['소듐하이알루로네이트', '판테놀', '스쿠알란'], 진정: ['병풀추출물', '마데카소사이드', '알란토인'], '잡티/미백': ['나이아신아마이드', '트라넥사믹애씨드', '알부틴', '아스코빅애씨드'], '트러블·각질': ['살리실릭애씨드', '티트리잎오일', '아젤라익애씨드'], 주름개선: ['레티놀', '펩타이드', '아데노신'], 피부장벽: ['세라마이드엔피', '콜레스테롤', '피토스핑고신'], 모공: ['살리실릭애씨드', '나이아신아마이드', '징크피씨에이'] };
const uniq = l => [...new Set(l)];
const avoided = (prof, words) => (prof?.avoid || []).some(a => { const n = norm(a.name); return n && words.some(w => n.includes(w) || (n.length > 1 && w.includes(n))); });
const names4 = (hits, a) => uniq((POOL[a] || []).flatMap(r => hits[r] || []).sort((x, y) => x.i - y.i).map(x => x.n)).slice(0, 3);

// 무엇을 기준으로 찾을지 정한다. 정보가 모자라면 need에 무엇이 필요한지 담는다
// 추천은 스킨케어만 다룬다. 메이크업은 기준 제품으로도 쓰지 않는다
function plan(kind, ctx, o = {}) {
  const p = planOf(kind, ctx, o);
  return SEASON[o.season] ? { ...p, season: o.season, seasonAxes: seasonAxes(o.season, ctx.prof) } : p;
}
function planOf(kind, ctx, o) {
  const items = (ctx.items || []).filter(i => i.cat !== 'makeup'), prof = ctx.prof || {}, t = taste(items, ctx.custom), ok = l => uniq(l).filter(x => !avoided(prof, [x]));
  if (kind === 'like') return t.liked && t.keys.length ? { kind, keys: ok(t.keys), sub: [], from: t.from } : { kind, need: 'liked' };
  if (kind === 'ingr') {
    // 고를 수 있는 것은 직접 확정한 적합 성분뿐이다. 예상 성분은 확정해야 쓴다
    const all = (prof.suit || []).map(a => a.name), ings = (o.ings || []).filter(x => all.includes(x));
    return { kind, all, axes: [], ings, keys: ings, sub: [], ...(!all.length ? { need: 'suit' } : !ings.length ? { need: 'pick' } : {}) };
  }
  const axes = (o.axes || []).filter(a => REP[a]);
  if (!axes.length) return { kind, need: 'pick' };
  const keys = ok(axes.flatMap(a => REP[a]));
  return { kind, axes, ings: [], keys, sub: ok(t.keys).filter(x => !keys.includes(x)).slice(0, 6) };
}

// 찾은 제품의 실제 전성분으로 다시 확인한다. skip이면 추천하지 않는 이유, 아니면 순위 점수와 추천 이유
function rate(p, product, ctx) {
  const j = judge(product, ctx); if (!j) return { skip: '전성분 없음' };
  const items = ctx.items || [], prof = ctx.prof || {}, list = parse(product.ing);
  if (j.k === 'no') return { skip: j.limits.length ? '부적합 확정 성분 포함' : '적합도 낮음' };
  const sus = suspects(items).list.find(x => list.includes(x.n) && !suited(prof, x.n)); if (sus) return { skip: `주의 성분 포함: ${sus.n}` };
  const s = p.season && seasonFit(product, p.season, prof, ctx.custom);
  if (s && s.v < -.5) return { skip: `${p.season} 적합도 낮음` };
  const base = (j.score ?? 50) * .3 + (s ? 20 * s.v + (SEASON_CAT[p.season] === product.cat ? 4 : 0) : 0), tail = s?.axes.length ? ` · ${p.season} 관리: ${s.axes.join(', ')}` : '';
  if (p.kind === 'like') {
    // 성분 몇 개가 아니라 전체 구성이 닮아야 한다. 개별 성분 포함 여부는 ingr이 본다
    const near = items.filter(i => isGood(i) && !foreign(i) && parse(i.ing).length).map(i => ({ n: i.name, v: sim(list, parse(i.ing)) })).sort((a, b) => b.v - a.v)[0];
    if ((near?.v || 0) < .15) return { skip: '성분 구성 유사도 낮음' };
    const r = reviewFit(product.summary, prof);
    if (r && r.bad >= 3 && r.bad > r.good * 2) return { skip: '동일 피부 부정 리뷰 다수' };
    return { score: near.v * 100 + base + (r ? 20 * r.v : 0), why: `“${near.n}” 대비 성분 유사도 ${Math.round(near.v * 100)}%${r && r.good > r.bad ? ` · 동일 피부 긍정 리뷰 ${r.good}건` : ''}${tail}` };
  }
  const v = powers(product.ing, ctx.custom), axes = p.axes.filter(a => strong(v, a)), ings = p.ings.map(x => [x, hit(x, list)]).filter(x => x[1].length);
  if (p.axes.length && !axes.length) return { skip: '선택 효능 성분 부족' };
  if (p.ings.length && !ings.length) return { skip: '선택 성분 없음' };
  if ((prof.types || []).includes('민감성')) { const h = (j.hits['자극 주의'] || [])[0]; if (h) return { skip: `자극 우려 성분 포함: ${h.n}` }; }
  if (j.k === 'care') return { skip: '적합도 낮음' };
  if ((j.evidence.skin || j.evidence.records) && !j.rows.some(x => x.p > 0)) return { skip: '피부에 맞는 성분 부족' };
  const want = p.axes.length + p.ings.length;
  return { score: (axes.length + ings.length) / want * 60 + ings.reduce((q, x) => q + 8 * weight(list.indexOf(x[1][0])), 0) + axes.reduce((q, a) => q + v[a] * 8, 0) + base, why: [...axes.map(a => `${a}: ${names4(j.hits, a).join(', ')}`), ...(ings.length ? [`지정 성분: ${uniq(ings.flatMap(x => x[1].slice(0, 2))).join(', ')}`] : [])].join(' · ') + tail };
}

globalThis.Cosmetic = { ENVS: Object.keys(ENV), SEASONS, seasonNow, seasonAxes, seasonFit, reviewFit, brands, sameBrand, isNew, priority, insight, suited, plan, rate, REP, avoided,  axesOf, powers, strong, needs, PROS, CONS, score: likeOf, taste, REACT, ROLES, TYPES: Object.keys(SKIN), WORRIES: Object.keys(WORRY), norm, parse, weight, customMap, rolesOf, known, roleHits, isBad, isGood, dislike, foreign, suspects, hit, sim, judge };
})();
