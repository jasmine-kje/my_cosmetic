// 성분 기반 추천 알고리즘
// 준비  toIngredientRows: 전성분 글 → 성분 표에 넣을 행
// A     estimateIngredients: 고객 한 명의 리뷰 → 좋은 성분, 싫은 성분 후보 (베이지안 추정)
// B     recommendProducts: 좋은 성분, 싫은 성분 리스트 → 카테고리별 추천 상품 n개
//       안에서 filterProducts(먼저 거르기)와 scoreProducts(점수 계산)를 차례로 부른다
// 이 파일 하나로 동작한다. 화면, DB, 서버, AI, 외부 패키지를 쓰지 않는다. 입력과 출력은 docs/algorithm.md에 있다.

// ── 기준값. 실제 데이터로 확인한 뒤 조정한다
const RULE = {
  // 준비. 성분 표
  tailFrom: 11,         // 1% 이하 표시 성분이 없으면 11번째부터 1% 이하로 추정
  tailValue: 0.25,      // 함량을 모르는 1% 이하 성분의 영향도. 순서와 상관없이 같다
  // A. 성분 추정
  minReviews: 3,        // 추정에 필요한 평가 제품 수
  minHaving: 2,         // 후보가 되려면 그 성분이 든 평가 제품이 2개 이상
  priorStrength: 2,     // 사전값의 무게. 리뷰 2개만큼
  linkWeight: 1.5,      // 고른 이유와 이어지는 성분은 그 리뷰의 무게를 1.5배로
  recommendFrom: 0.8,   // 맞을 확률이 80% 이상이면 좋은 성분 후보
  avoidTo: 0.2,         // 맞을 확률이 20% 이하면 싫은 성분 후보
  maxResults: 8,        // 각각 최대 8개
  // B. 상품 필터와 점수
  minorPercent: 1,      // 싫은 성분 1개를 허용하는 최대 함량(%)
  minorPenalty: 0.7,    // 허용한 싫은 성분이 있으면 상품 점수 × 0.7
  brandMonths: 12,      // 브랜드 구매와 신제품을 보는 기간(개월)
  brandCount: 2,        // 자주 산 브랜드: 2번 이상 구매
  brandMinScore: 3,     // 평균 만족도가 3(보통)보다 낮은 브랜드는 가점 없음
  brandBonus: [0.05, 0.1], // 2번 구매 5%, 3번 이상 10%
  similarPeople: 30,    // 비슷한 고객 반응: 평가한 사람이 30명 이상일 때만 본다
  similarRate: 0.7,     // 보정한 만족 비율이 70% 이상이면 '조건부 적합 상품'
  similarPrior: 20,     // 보정: 만족 반, 불만족 반인 가상의 20명을 더한다
  tieWidth: 0.01,       // 점수 차이가 이 값 이하이면 동점으로 보고 무작위로 고른다. 0이면 정확히 같을 때만
};

// ── 준비. 전성분 정리. 제품 하나를 성분마다 한 행으로 바꾼다
// product: { productId, ingredients: '전성분 글', amounts: { 성분: % } }
// 행: { productId, ingredient, rank 순서, percent 함량(모르면 null), low 1% 이하인지, influence 영향도 0.05~1 }
function toIngredientRows(product) {
  const entries = parseIngredients(product?.ingredients), known = new Map();
  entries.forEach(x => x.percent && known.set(x.name, x.percent));
  for (const [k, v] of Object.entries(product?.amounts || {})) if (v > 0 && v <= 100) known.set(unifyName(k), +v);
  const mark = entries.findIndex(x => ONE_PERCENT.includes(x.name)), tail = mark >= 0 ? Math.min(mark, RULE.tailFrom - 1) : RULE.tailFrom - 1;
  return entries.map(({ name }, i) => {
    const percent = known.get(name) ?? null, low = percent ? percent <= RULE.minorPercent : i >= tail;
    const influence = percent ? clamp(0.4 + 0.3 * Math.log10(percent), 0.05, 1) // 100% 1.0, 10% 0.7, 1% 0.4, 0.1% 0.1
      : low ? RULE.tailValue : 1 / (1 + 0.12 * i);                             // 1번째 1.0, 3번째 0.81, 6번째 0.63
    return { productId: product.productId, ingredient: name, rank: i + 1, percent, low, influence };
  });
}

// ── A. 내 성분 찾기: 베타 분포를 쓰는 베이지안 추정
// 성분마다 "든 제품의 만족률"과 "안 든 제품의 만족률"을 추정하고, 든 쪽이 더 높을 확률을 구한다.
// 본인의 다른 제품과 비교하므로 만족도를 후하게 주는 사람도 모든 성분이 높게 나오지 않는다
// reviews: [{ productId, satisfaction: 1~5, goodPoints: [], badPoints: [] }], rows: 평가한 제품들의 성분 표
// priors(선택): { average: 0.7, ingredients: { 판테놀: 0.8 } } 비슷한 피부타입 고객의 전체 만족률과 성분별 만족률
function estimateIngredients({ reviews, rows, priors } = {}) {
  if (!Array.isArray(reviews) || !Array.isArray(rows)) throw new TypeError('reviews와 rows는 배열이어야 합니다');
  const byProduct = new Map(), last = new Map(reviews.filter(Boolean).map(r => [r.productId, r]));
  for (const x of rows) { if (!byProduct.has(x.productId)) byProduct.set(x.productId, new Map()); byProduct.get(x.productId).set(x.ingredient, x); }
  const used = [...last.values()].filter(r => byProduct.has(r.productId) && [1, 2, 3, 4, 5].includes(r.satisfaction)).map(r => {
    const good = listOf(r.goodPoints), bad = listOf(r.badPoints), reacted = bad.some(x => REACTION.includes(x));
    // y: 만족 정도 0~1. 따가움이나 트러블이 있었으면 만족도와 상관없이 0
    return { has: byProduct.get(r.productId), y: reacted ? 0 : (r.satisfaction - 1) / 4, good, bad, reacted };
  });
  const result = { ready: used.length >= RULE.minReviews, reviews: used.length, needed: Math.max(0, RULE.minReviews - used.length), skipped: last.size - used.length, goodIngredients: [], badIngredients: [] };
  if (!result.ready) return result;

  const total = used.reduce((s, r) => s + r.y, 0), k = RULE.priorStrength;
  const own = clamp((total + 1) / (used.length + 2), 0.05, 0.95); // 본인 평균. 사전값이 없을 때 모든 성분의 출발점
  const seen = new Map();
  for (const r of used) for (const x of r.has.values()) { if (!seen.has(x.ingredient)) seen.set(x.ingredient, []); seen.get(x.ingredient).push(r); }

  for (const [name, having] of seen) {
    if (having.length < RULE.minHaving || isCommon(name)) continue;
    const start = clamp(own + ((priors?.ingredients?.[name] ?? priors?.average ?? 0) - (priors?.average ?? priors?.ingredients?.[name] ?? 0)), 0.05, 0.95);
    let a = k * start, b = k * (1 - start), sum = 0;
    for (const r of having) {
      const linked = r.y >= 0.5 ? r.good.some(p => has(GOOD_LINK[p], name)) : r.bad.some(p => has(BAD_LINK[p], name));
      const w = (0.5 + 0.5 * r.has.get(name).influence) * (linked ? RULE.linkWeight : 1);
      a += w * r.y; b += w * (1 - r.y); sum += r.y;
    }
    const restGood = total - sum, rest = used.length - having.length;
    const probability = chanceHigher(a, b, k * own + restGood, k * (1 - own) + rest - restGood);
    const x = { name, probability, reviews: having.length, evidence: having.length >= 6 ? '충분' : having.length >= 4 ? '보통' : '적음', satisfaction: 1 + 4 * sum / having.length, others: rest ? 1 + 4 * restGood / rest : null };
    if (probability >= RULE.recommendFrom && canRecommend(name) && !having.some(r => r.reacted)) result.goodIngredients.push(x);
    if (probability <= RULE.avoidTo) result.badIngredients.push({ ...x, reaction: having.some(r => r.reacted) });
  }
  result.goodIngredients.sort((x, y) => y.probability - x.probability || y.reviews - x.reviews);
  result.badIngredients.sort((x, y) => x.probability - y.probability || y.reviews - x.reviews);
  for (const key of ['goodIngredients', 'badIngredients']) result[key] = result[key].slice(0, RULE.maxResults);
  return result;
}

// 베타(a1, b1)에서 뽑은 값이 베타(a2, b2)에서 뽑은 값보다 클 확률. 0~1을 200칸으로 나눠 더한다
function chanceHigher(a1, b1, a2, b2) {
  const N = 200, bar = (a, b) => { const l = []; for (let i = 0; i < N; i++) { const x = (i + 0.5) / N; l.push((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x)); } const m = Math.max(...l), e = l.map(v => Math.exp(v - m)), s = e.reduce((p, q) => p + q, 0); return e.map(v => v / s); };
  const p = bar(a1, b1), q = bar(a2, b2); let below = 0, sum = 0;
  for (let i = 0; i < N; i++) { sum += p[i] * (below + q[i] / 2); below += q[i]; }
  return sum;
}

// ── B. 상품 추천
// 입력 항목은 filterProducts와 scoreProducts의 설명에 있다. 상품이 많으면 filterProducts 대신 DB 쿼리를 쓰고 scoreProducts만 부른다
function recommendProducts(input = {}) {
  const { products, excluded } = filterProducts(input);
  return { categories: scoreProducts({ ...input, products }), excluded };
}

// ── B-1. 상품 필터. 점수를 계산하기 전에 조건에 맞지 않는 상품을 뺀다. 같은 조건의 SQL은 docs/algorithm.md에 있다
// products: [{ productId, name, brand, category, onSale, releasedAt }], rows: 상품들의 성분 표
// goodIngredients: ['판테놀'], badIngredients: ['향료']. A의 결과를 그대로 넣어도 된다. categories(선택): ['토너', '앰플']
function filterProducts({ products, rows, goodIngredients, badIngredients = [], purchases = [], categories } = {}) {
  needArrays({ products, rows, goodIngredients });
  const found = confirmedRows(rows, goodIngredients, badIngredients), bought = new Set(purchases.map(x => x.productId)), left = [], excluded = [];
  for (const p of products) {
    if (categories && !categories.includes(p.category)) continue; // 요청하지 않은 카테고리는 제외 목록에도 넣지 않는다
    const { good, bad } = found.get(p.productId) || NONE;
    const reason = p.onSale === false ? '판매 중 아님'
      : !good.length ? '좋은 성분 없음'
      : bought.has(p.productId) ? '이미 구매한 상품'
      // 싫은 성분: 기본은 제외. 1개뿐이고 영향이 작을 때만 남긴다
      : bad.length >= 2 ? `싫은 성분 ${bad.length}개: ${bad.map(x => x.ingredient).join(', ')}`
      : bad.length && bad[0].reaction ? `피부 반응 관련 성분: ${bad[0].ingredient}`
      : bad.length && !bad[0].low ? `싫은 성분 많음: ${bad[0].ingredient}` : '';
    if (reason) excluded.push({ productId: p.productId, reason }); else left.push(p);
  }
  return { products: left, excluded };
}

// ── B-2. 점수 계산. 필터를 통과한 상품만 넣는다
// rows: 좋은 성분과 싫은 성분의 행만 있으면 된다. n: 카테고리마다 추천할 상품 수
// similar(선택): [{ productId, people: 120, satisfied: 96 }] 피부타입이 비슷한 고객의 상품별 집계
// nOkay: 카테고리마다 따로 보여줄 '조건부 적합 상품' 수. n에 포함하지 않는다
// random: 0 이상 1 미만을 돌려주는 함수. 같은 결과를 다시 내야 할 때만 바꾼다
function scoreProducts({ products, rows, goodIngredients, badIngredients = [], purchases = [], categories, today, newBrandFirst = false, newProductFirst = false, n = 10, nOkay = 3, similar = [], tieWidth = RULE.tieWidth, random = Math.random } = {}) {
  needArrays({ products, rows, goodIngredients });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '')) throw new TypeError("today는 'YYYY-MM-DD'여야 합니다");
  if (!Number.isInteger(n) || n < 1) throw new TypeError('n은 1 이상의 정수여야 합니다');
  if (!Number.isInteger(nOkay) || nOkay < 0) throw new TypeError('nOkay는 0 이상의 정수여야 합니다');
  const reactions = new Map(similar.map(x => [x.productId, x]));
  const found = confirmedRows(rows, goodIngredients, badIngredients), brands = brandHistory(purchases, today), groups = new Map((categories || []).map(c => [c, []]));
  const show = l => l.map(x => ({ name: x.ingredient, rank: x.rank, percent: x.percent }));
  for (const p of products) {
    const { good, bad } = found.get(p.productId) || NONE, category = p.category ?? '미분류';
    if (!good.length || (categories && !categories.includes(category))) continue;
    // 자주 산 브랜드 가점. 미구매 브랜드 우선을 켜면 서로 반대되므로 끈다
    const b = brands.get(brandKey(p.brand)), newBrand = !!brandKey(p.brand) && !b, newProduct = within(p.releasedAt, today);
    const liked = b && b.count >= RULE.brandCount && (b.average === null || b.average >= RULE.brandMinScore);
    const brandBonus = liked && !newBrandFirst ? RULE.brandBonus[Math.min(b.count - RULE.brandCount, RULE.brandBonus.length - 1)] : 0;
    const score = good.reduce((s, x) => s + x.influence, 0) * (bad.length ? RULE.minorPenalty : 1) * (1 + brandBonus);
    if (!groups.has(category)) groups.set(category, []);
    const x = { productId: p.productId, name: p.name, brand: p.brand, score, matched: show(good), caution: show(bad), brandBonus, newBrand, newProduct };
    // 싫은 성분이 조금 들었어도 비슷한 고객이 많이 만족했으면 일반 추천과 나눠 따로 낸다
    const liking = bad.length ? similarRate(reactions.get(p.productId)) : null;
    if (liking && liking.rate >= RULE.similarRate) x.similar = liking;
    groups.get(category).push(x);
  }
  // 켜 둔 우선 조건에 많이 맞는 상품을 앞에, 그 안에서는 점수 순서로 놓고, 동점끼리만 무작위로 섞는다
  const first = x => (newBrandFirst && x.newBrand) + (newProductFirst && x.newProduct);
  const choose = (l, size) => shuffleTies(l.sort((x, y) => first(y) - first(x) || y.score - x.score), first, size, tieWidth, random);
  return [...groups].map(([category, l]) => ({ category, candidates: l.length, picks: choose(l.filter(x => !x.similar), n), okay: choose(l.filter(x => x.similar), nOkay) }));
}

// 사람이 적을수록 50%에 가깝게 보정한 만족 비율. 최소 인원이 안 되거나 값이 이상하면 null
function similarRate(x) {
  if (!x || !(x.people >= RULE.similarPeople) || !(x.satisfied >= 0 && x.satisfied <= x.people)) return null;
  return { people: x.people, satisfied: x.satisfied, rate: (x.satisfied + RULE.similarPrior / 2) / (x.people + RULE.similarPrior) };
}
// 순위대로 놓인 목록에서 묶음의 1등과 점수 차이가 tieWidth 이하인 상품을 동점으로 묶어 섞고, 앞에서 n개를 고른다
function shuffleTies(sorted, first, n, tieWidth, random) {
  const picks = [];
  for (let i = 0; i < sorted.length && picks.length < n;) {
    let j = i + 1; while (j < sorted.length && first(sorted[j]) === first(sorted[i]) && sorted[i].score - sorted[j].score <= tieWidth + 1e-9) j++;
    const group = sorted.slice(i, j);
    for (let a = group.length - 1; a > 0; a--) { const b = Math.floor(random() * (a + 1)); [group[a], group[b]] = [group[b], group[a]]; }
    picks.push(...group.slice(0, n - picks.length)); i = j;
  }
  return picks;
}

const NONE = { good: [], bad: [] };
const needArrays = o => { for (const [k, v] of Object.entries(o)) if (!Array.isArray(v)) throw new TypeError(`${k}는 배열이어야 합니다`); };
// 성분 표에서 좋은 성분과 싫은 성분의 행만 상품별로 모은다. 양쪽에 다 있으면 싫은 성분으로 본다
function confirmedRows(rows, goodList, badList) {
  const nameOf = x => unifyName(typeof x === 'string' ? x : x.name), no = new Map(badList.map(x => [nameOf(x), !!x.reaction])), yes = new Set(goodList.map(nameOf)), m = new Map();
  for (const x of rows) {
    const bad = no.has(x.ingredient); if (!bad && !yes.has(x.ingredient)) continue;
    if (!m.has(x.productId)) m.set(x.productId, { good: [], bad: [] });
    if (bad) m.get(x.productId).bad.push({ ...x, reaction: no.get(x.ingredient) }); else m.get(x.productId).good.push(x);
  }
  for (const v of m.values()) { v.good.sort((x, y) => x.rank - y.rank); v.bad.sort((x, y) => x.rank - y.rank); }
  return m;
}

// 최근 12개월에 산 브랜드별 구매 횟수와 평균 만족도
function brandHistory(purchases, today) {
  const m = new Map();
  for (const x of purchases) {
    const k = brandKey(x.brand); if (!k || (x.date && !within(x.date, today))) continue;
    const b = m.get(k) || { count: 0, scores: [], average: null };
    b.count++; if ([1, 2, 3, 4, 5].includes(x.satisfaction)) b.scores.push(x.satisfaction);
    b.average = b.scores.length ? b.scores.reduce((p, q) => p + q, 0) / b.scores.length : null; m.set(k, b);
  }
  return m;
}
const brandKey = s => String(s || '').replace(/\s/g, '').toLowerCase();
function within(date, today) {
  if (!date || date > today) return false;
  const [a, b] = [date, today].map(x => x.split('-').map(Number));
  return (b[0] - a[0]) * 12 + b[1] - a[1] - (b[2] < (a[2] || 1) ? 1 : 0) < RULE.brandMonths;
}

// ── 계산에 쓰는 작은 함수
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const listOf = x => Array.isArray(x) ? x : [];
const has = (words, name) => (words || []).some(w => name.includes(w));
const isIrritant = name => name === '에탄올' || has(IRRITANT, name);
const isKnown = name => has(EFFECTIVE, name) || has(OILY, name);
const isCommon = name => COMMON.includes(name) || (!isKnown(name) && !has(FRAGRANCE, name) && !isIrritant(name) && (FILLER.test(name) || has(FORMULA, name)));
// 추천 후보는 효능이 알려진 성분과 식물 성분만. 향·자극 성분은 뺀다
const canRecommend = name => !has(FRAGRANCE, name) && !isIrritant(name) && (isKnown(name) || PLANT.test(name));

// 전성분 글자를 [{ name, percent }]로 바꾼다. 영문·옛 표기는 한 이름으로 맞추고, 적힌 함량은 %로 바꿔 둔다
function parseIngredients(text) {
  let t = String(text || '').replace(/\([^()]*\)|\[[^\[\]]*\]/g, m => m.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/[,;、·\n]/g, ' ')); // 괄호 안의 쉼표는 구분자가 아니다
  t = t.replace(/(\d),(?=\d)/g, '$1\u0001'); // "1,2-헥산다이올"의 쉼표도 구분자가 아니다
  t = /[,;、]/.test(t) ? t.replace(/\n/g, ' ') : t.replace(/\n/g, ',');
  const m = new Map();
  for (const raw of t.split(/[,;、·]/)) {
    const x = raw.replace(/\u0001/g, ','), name = unifyName(x), percent = amountOf(x);
    if (!name || name.length >= 80) continue;
    if (!m.has(name)) m.set(name, percent); else if (percent && !m.get(name)) m.set(name, percent);
  }
  return [...m].map(([name, percent]) => ({ name, percent }));
}
// "150,000ppm" → 15, "5%" → 5. 함량이 없거나 100%를 넘으면 null
function amountOf(text) {
  const m = /(\d[\d.,]*)\s*(%|ppm|ppb)/i.exec(text); if (!m) return null;
  const n = +m[1].replace(/,(?=\d{3}(?!\d))/g, '').replace(',', '.'), v = n / { '%': 1, ppm: 1e4, ppb: 1e7 }[m[2].toLowerCase()];
  return v > 0 && v <= 100 ? v : null;
}
function unifyName(name) {
  const k = name.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d.,]+\s*(%|ppm|ppb)/g, '').replace(/[\s.*]+/g, '');
  return Object.hasOwn(SAME_NAME, k) ? SAME_NAME[k] : k;
}

// ── 성분 목록. 자체 성분 사전이 있으면 이 부분만 바꾼다
// 피부 반응으로 보는 아쉬웠던 점
const REACTION = ['따가움', '트러블'];
// 보통 1% 이하로 쓰는 성분. 이 성분부터 뒤는 1% 이하로 보고 순서를 믿지 않는다
const ONE_PERCENT = ['페녹시에탄올', '에틸헥실글리세린', '다이소듐이디티에이', '카보머', '잔탄검'];
// 거의 모든 제품에 있어 분석에서 빼는 성분(이름이 같을 때)
const COMMON = ['정제수', '글리세린', '부틸렌글라이콜', '프로판다이올', '다이프로필렌글라이콜', '1,2-헥산다이올', '에틸헥실글리세린', '카보머', '잔탄검', '트로메타민', '다이소듐이디티에이', '하이드록시아세토페논', '펜틸렌글라이콜', '토코페롤'];
// 제형을 만드는 성분이라 분석에서 빼는 성분(이름에 들어 있을 때)
const FORMULA = ['다이메티콘', '사이클로펜타실록산', '실리카', '만니톨', '카프릴레이트', '카프레이트', '카보네이트', '헥사노에이트', '스테아레이트', '팔미테이트', '라우레이트', '올리에이트', '베헤닐알코올', '세틸알코올', '세테아릴알코올', '스테아릴알코올', '아라키딜알코올', 'c14-22알코올', '글루코사이드', '코폴리머', '크로스폴리머', '폴리아크릴레이트', '레시틴', '스테아릭애씨드', '팔미틱애씨드', '아라키딕애씨드', '올레익애씨드', '폴리아이소부텐', '소듐하이드록사이드', '시트릭애씨드', '소듐시트레이트', '페녹시에탄올', '클로페네신', '티타늄디옥사이드', '징크옥사이드', '아이런옥사이드', '마이카'];
const FILLER = /트라이글리세라이드|글라이콜$|셀룰로오스|글루타메이트|타우레이트/;
// 피부 효능이 알려진 성분. 추천 후보가 될 수 있다
const MOISTURE = ['글리세린', '하이알루로', '히알루론', '베타인', '스쿠알란', '소듐피씨에이', '트레할로스', '판테놀', '우레아', '글리세레스', '폴리글루타믹', '꿀추출물'];
const BARRIER = ['세라마이드', '콜레스테롤', '피토스핑고신', '스핑고리피드', '팔미타마이드엠이에이', '라우라마이드엠이에이'];
const SOOTHING = ['판테놀', '알란토인', '병풀', '마데카', '아시아티코', '아시아틱', '약모밀', '어성초', '감초', '글리시리', '글리시레티닉', '비사보롤', '쑥', '알로에'];
const SMOOTHING = ['살리실릭애씨드', '글라이콜릭애씨드', '락틱애씨드', '만델릭애씨드', '글루코노락톤', '티트리', '징크피씨에이', '아젤라익애씨드'];
const BRIGHTENING = ['나이아신아마이드', '아스코빅', '아스코빌', '트라넥사믹', '알부틴', '글루타티온', '비사보롤', '유용성감초', '닥나무'];
const FIRMING = ['아데노신', '레티놀', '레티날', '레티닐', '레틴알', '레틴아마이드', '펩타이드', '바쿠치올', '콜라겐'];
const EFFECTIVE = [...MOISTURE, ...BARRIER, ...SOOTHING, ...SMOOTHING, ...BRIGHTENING, ...FIRMING];
// 식물 성분도 추천 후보가 될 수 있다
const PLANT = /추출물|발효|오일|버터|잎수|꽃수/;
const OILY = ['버터', '코코넛오일', '코코넛야자오일', '미네랄오일', '페트롤라툼', '라놀린', '올리브오일', '아이소프로필미리스테이트', '아이소프로필팔미테이트'];
// 추천 후보로 내지 않는 향·자극 성분
const FRAGRANCE = ['향료', '리모넨', '리날룰', '리날로올', '시트로넬올', '제라니올', '시트랄', '쿠마린', '유제놀', '파네솔', '헥실신남알', '벤질살리실레이트', '벤질벤조에이트', '라벤더오일', '베르가모트'];
const IRRITANT = ['멘톨', '캠퍼', '페퍼민트', '유칼립투스', '시나몬', '계피', '레몬껍질오일'];
// 좋았던 점과 이어지는 성분. 여기 없는 항목은 계산에 쓰지 않는다
const GOOD_LINK = { 보습: [...MOISTURE, ...BARRIER], 진정: SOOTHING, 피부결: SMOOTHING };
// 아쉬웠던 점과 이어지는 성분. 여기 없는 항목은 계산에 쓰지 않는다
const BAD_LINK = { 번들거림: OILY, 끈적임: OILY, 따가움: [...IRRITANT, '에탄올'], 향: FRAGRANCE };
// 같은 성분의 다른 이름
const SAME_NAME = {
  water: '정제수', aqua: '정제수', glycerin: '글리세린', fragrance: '향료', parfum: '향료', perfume: '향료', 향: '향료', 인공향료: '향료',
  niacinamide: '나이아신아마이드', 니아신아마이드: '나이아신아마이드', panthenol: '판테놀', butyleneglycol: '부틸렌글라이콜', squalane: '스쿠알란',
  ceramidenp: '세라마이드엔피', cholesterol: '콜레스테롤', allantoin: '알란토인', adenosine: '아데노신', retinol: '레티놀', betaine: '베타인',
  sodiumhyaluronate: '소듐하이알루로네이트', madecassoside: '마데카소사이드', limonene: '리모넨', linalool: '리날룰', dimethicone: '다이메티콘',
  alcoholdenat: '에탄올', 변성알코올: '에탄올', alcohol: '에탄올', 알코올: '에탄올', 알콜: '에탄올', 에틸알코올: '에탄올', salicylicacid: '살리실릭애씨드', 살리실산: '살리실릭애씨드',
  // 의약품 성분표에서 쓰는 이름을 화장품 이름으로 맞춘다
  덱스판테놀: '판테놀', 니코틴산아미드: '나이아신아마이드', 토코페롤아세테이트: '토코페릴아세테이트', 에녹솔론: '글리시레티닉애씨드',
  백색바셀린: '페트롤라툼', 바셀린: '페트롤라툼', 유동파라핀: '미네랄오일', 경질유동파라핀: '미네랄오일', 디메티콘: '다이메티콘', 산화아연: '징크옥사이드',
  프로필렌글리콜: '프로필렌글라이콜', 락트산: '락틱애씨드', 조합향료: '향료', 이소프로필팔미테이트: '아이소프로필팔미테이트', 이소프로필미리스테이트: '아이소프로필미리스테이트',
};

module.exports = { toIngredientRows, estimateIngredients, recommendProducts, filterProducts, scoreProducts };
