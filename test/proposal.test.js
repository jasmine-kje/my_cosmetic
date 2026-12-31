import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, decide, emptyIngredients, productIngredients, searchQuery } from '../analyze.js';
import { splitPurchases } from '../history.js';
import { recommend } from '../recommend.js';
import { createReview, forTester, isDisliked, isLiked } from '../review.js';
import { tree } from '../tree.js';

const P = (id, ing, o = {}) => ({ id, name: id, brand: 'A', ing, ...o });
const R = (productId, satisfaction, bad = []) => createReview({ productId, satisfaction, bad }).review;
const products = Array.from({ length: 10 }, (_, i) => P('p' + i, i < 6 ? '정제수,글리세린,판테놀,병풀추출물' : '정제수,글리세린,코코넛오일,향료'));
const reviews = products.map((p, i) => R(p.id, i < 6 ? '만족' : '불만족', i < 6 ? [] : ['향']));
const mine = { recommended: ['판테놀'], avoided: ['향료'], excluded: [] };
const today = '2026-12-31';

test('리뷰는 만족도만으로 등록할 수 있고, 만족도가 없으면 등록하지 않는다', () => {
  assert.deepEqual(createReview({ productId: 'a', satisfaction: '보통' }).errors, []);
  assert.equal(createReview({ productId: 'a', good: ['보습'] }).review, null);
  assert.equal(createReview({ productId: 'a', satisfaction: '만족', bad: ['없는 항목'] }).review, null);
  assert.ok(!forTester(R('a', '만족')));
});
test('만족해도 피부 반응이 있으면 불만족 제품으로 본다', () => {
  assert.ok(isLiked(R('a', '만족', ['끈적임'])));
  assert.ok(!isLiked(R('a', '매우 만족', ['트러블'])) && isDisliked(R('a', '매우 만족', ['트러블'])));
});
test('매장 구매는 바로, 온라인몰 구매는 기간이 지나면 구매내역에 넣는다', () => {
  const r = splitPurchases([{ id: 1, productId: 'a', channel: 'store', date: today }, { id: 2, productId: 'b', channel: 'online', deliveredAt: '2026-12-01' }, { id: 3, productId: 'c', channel: 'online', deliveredAt: '2026-12-02' }, { id: 4, productId: 'd', channel: 'online' }], [R('b', '만족')], today);
  assert.deepEqual(r.history.map(x => [x.id, x.action]), [[1, '리뷰 작성'], [2, '리뷰 보기']]);
  assert.deepEqual(r.orders.map(x => x.id), [3, 4]);
});
test('평가 제품 10개부터 분석하고 흔한 성분은 뺀다', () => {
  assert.equal(analyze(reviews.slice(1), products).ready, false);
  const a = analyze(reviews, products);
  assert.deepEqual(a.recommend.map(x => x.name).sort(), ['병풀추출물', '판테놀']);
  assert.deepEqual(a.avoid.map(x => [x.name, x.count, x.of]), [['향료', 4, 4], ['코코넛오일', 4, 4]]);
});
test('확정하거나 제외한 성분은 후보에 다시 나오지 않고, 선택은 바꿀 수 있다', () => {
  let m = decide(decide(emptyIngredients(), '판테놀', '추천'), '향료', '제외');
  const a = analyze(reviews, products, m);
  assert.ok(!a.recommend.some(x => x.name === '판테놀') && !a.avoid.some(x => x.name === '향료'));
  m = decide(m, '판테놀', '비추천'); assert.deepEqual([m.recommended, m.avoided], [[], ['판테놀']]);
});
test('상세 화면의 성분 개수와 검색어는 확정 성분만 쓴다', () => {
  assert.deepEqual(productIngredients(P('x', '정제수,판테놀,향료'), mine), { recommended: ['판테놀'], avoided: ['향료'] });
  assert.equal(searchQuery(['판테놀', '레티놀'], mine), '판테놀');
});
test('비추천 성분과 기구매 제품을 빼고, 추천 성분이 앞쪽일수록 위에 둔다', () => {
  const c = [P('back', '정제수,글리세린,카보머,판테놀'), P('front', '정제수,판테놀'), P('bad', '판테놀,향료'), P('had', '판테놀'), P('none', '정제수')];
  const r = recommend(c, mine, [{ productId: 'had', date: '2020-01-01' }], { today });
  assert.deepEqual(r.picks.map(x => x.product.id), ['front', 'back']);
  assert.deepEqual(r.skipped.map(x => x.id), ['bad', 'had', 'none']);
  assert.ok(recommend(c, emptyIngredients(), [], { today }).need);
});
test('미구매 브랜드와 신제품 우선은 각각 켜고 끌 수 있다', () => {
  const c = [P('had', '판테놀'), P('same', '판테놀'), P('brand', '정제수,판테놀', { brand: 'B' }), P('fresh', '정제수,글리세린,판테놀', { releasedAt: '2026-10-01' })], buy = [{ productId: 'had', date: '2026-06-01' }];
  const ids = (b, f, l = buy) => recommend(c, mine, l, { today, newBrandFirst: b, newProductFirst: f }).picks.map(x => x.product.id);
  assert.deepEqual(ids(false, false), ['same', 'brand', 'fresh']);
  assert.deepEqual(ids(true, false), ['brand', 'same', 'fresh']);
  assert.deepEqual(ids(false, true), ['fresh', 'same', 'brand']);
  assert.ok(recommend(c, mine, [{ productId: 'had', date: '2025-12-31' }], { today }).picks.every(x => x.newBrand), '1년이 지난 구매는 미구매 브랜드로 본다');
});
test('나무는 구매량으로 자라고 성분 비중으로 꽃과 열매가 달라진다', () => {
  const buy = (n, id) => Array.from({ length: n }, () => ({ productId: id }));
  assert.deepEqual([0, 4, 5, 15].map(n => tree(buy(n, 'p0'), products, mine).stage), ['새싹', '새싹', '작은 나무', '큰 나무']);
  assert.equal(tree(buy(3, 'p0'), products, mine).bloom, '예쁜 꽃과 열매');
  assert.equal(tree([...buy(1, 'p0'), ...buy(3, 'p9')], products, mine).bloom, '예쁘지 않은 꽃과 열매');
  assert.equal(tree([], products, mine).bloom, '없음');
});
