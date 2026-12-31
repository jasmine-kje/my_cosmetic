// 2. 추천·비추천 성분 축적. 자동 분석은 후보만 내고, 사용자가 확정한 성분만 추천에 쓴다
import { find, norm, parse, plain, rolesOf, weight } from './ingredients.js';
import { isDisliked, isLiked } from './review.js';

export const MIN_REVIEWS = 10;
const PLANT = /추출물|발효|오일|버터|잎수|꽃수/;
// 아쉬웠던 점과 이어지는 성분 역할. 이 성분을 비추천 후보에서 먼저 보여준다
const CAUSE = { 번들거림: '유분', 끈적임: '유분', 따가움: '자극 주의', 향: '향 관련' };

export const emptyIngredients = () => ({ recommended: [], avoided: [], excluded: [] });

// reviews와 products를 productId로 잇는다. 전성분이 없는 제품은 세지 않는다
// 돌려주는 값: ready(10개 이상인지), n, liked, disliked, recommend[], avoid[]
export function analyze(reviews, products, mine = emptyIngredients()) {
  const byId = new Map(products.map(p => [p.id, p])), last = new Map(reviews.map(r => [r.productId, r]));
  const L = [...last.values()].map(r => ({ r, l: parse(byId.get(r.productId)?.ing) })).filter(x => x.l.length);
  const G = L.filter(x => isLiked(x.r)), B = L.filter(x => isDisliked(x.r)), O = L.filter(x => !isLiked(x.r));
  const out = { ready: L.length >= MIN_REVIEWS, n: L.length, need: MIN_REVIEWS, liked: G.length, disliked: B.length, recommend: [], avoid: [] };
  if (!out.ready) return out;

  const count = (l, n) => l.filter(x => x.l.includes(n)).length, share = (k, n) => (k + .5) / (n + 1);
  const depth = (l, n) => { const h = l.filter(x => x.l.includes(n)); return h.reduce((s, x) => s + weight(x.l.indexOf(n)), 0) / h.length; };
  const decided = n => [...mine.recommended, ...mine.avoided, ...mine.excluded].some(x => norm(x) === n);

  // 비추천 후보: 불만족 제품 2개 이상에 있고, 만족 제품보다 2배 이상 자주 나오는 성분
  const bad = new Set();
  if (B.length >= 2 && G.length >= 2) for (const n of new Set(B.flatMap(x => x.l))) {
    if (plain(n)) continue;
    const b = count(B, n), g = count(G, n), lift = share(b, B.length) / share(g, G.length);
    if (b < 2 || lift < 2) continue;
    bad.add(n);
    const cause = B.filter(x => x.l.includes(n) && x.r.bad.some(c => rolesOf(n).includes(CAUSE[c]))).length / b;
    out.avoid.push({ name: n, count: b, of: B.length, score: lift * (.5 + depth(B, n)) * (1 + cause) });
  }
  // 추천 후보: 만족 제품 3개 이상에 있고, 그 외 제품보다 1.5배 이상 자주 나오는 성분
  if (G.length >= 3) for (const n of new Set(G.flatMap(x => x.l))) {
    const r = rolesOf(n);
    if (bad.has(n) || plain(n) || r.includes('향 관련') || r.includes('자극 주의') || (!r.length && !PLANT.test(n))) continue;
    const g = count(G, n), lift = share(g, G.length) / share(count(O, n), O.length);
    if (g >= 3 && lift >= 1.5) out.recommend.push({ name: n, count: g, of: G.length, score: lift * (r.length ? 1 : .6) * (.5 + depth(G, n)) * (g / G.length) });
  }
  const top = l => l.filter(x => !decided(x.name)).sort((a, b) => b.score - a.score).slice(0, 8);
  return { ...out, recommend: top(out.recommend), avoid: top(out.avoid) };
}

// 사용자의 선택. choice: '추천' | '비추천' | '제외'. 받은 값은 고치지 않고 새 값을 돌려준다
export function decide(mine, name, choice) {
  const key = { 추천: 'recommended', 비추천: 'avoided', 제외: 'excluded' }[choice];
  if (!key) throw new Error('선택 값 오류: ' + choice);
  const o = Object.fromEntries(Object.entries({ ...emptyIngredients(), ...mine }).map(([k, l]) => [k, l.filter(x => norm(x) !== norm(name))]));
  o[key].push(name);
  return o;
}

// 성분 카드를 고르면 검색창에 넣을 말. 확정한 추천 성분만 카드가 된다
export const searchQuery = (cards, mine) => cards.filter(c => mine.recommended.some(x => norm(x) === norm(c))).join(' ');

// 상품 상세의 전성분 상단에 보여줄 추천·비추천 성분. 비추천 성분은 화면에서 빨간색으로 표시한다
export function productIngredients(product, mine) {
  const list = parse(product.ing), pick = l => [...new Set(l.flatMap(n => find(n, list)))], avoided = pick(mine.avoided);
  return { recommended: pick(mine.recommended).filter(n => !avoided.includes(n)), avoided };
}
