// 지어낸 제품으로 전체 흐름을 보여준다: 리뷰 → 성분 후보 → 확정 → 추천 → 나무
import { analyze, decide, emptyIngredients, productIngredients, searchQuery } from './analyze.js';
import { splitPurchases } from './history.js';
import { recommend } from './recommend.js';
import { createReview } from './review.js';
import { tree } from './tree.js';

const today = '2026-12-31';
const good = '정제수, 글리세린, 판테놀, 병풀추출물, 카보머', bad = '정제수, 코코넛오일, 글리세린, 향료';
const products = Array.from({ length: 11 }, (_, i) => ({ id: 'p' + i, name: '예시 제품 ' + i, brand: i < 6 ? '브랜드A' : '브랜드B', ing: i < 6 ? good : i < 9 ? bad : '정제수, 글리세린, 카보머' }));
const catalog = [
  ...products,
  { id: 'n1', name: '진정 세럼', brand: '브랜드C', ing: '정제수, 글리세린, 부틸렌글라이콜, 판테놀', releasedAt: '2026-10-01' },
  { id: 'n2', name: '장벽 크림', brand: '브랜드A', ing: '정제수, 판테놀, 병풀추출물', releasedAt: '2023-03-01' },
  { id: 'n3', name: '향 로션', brand: '브랜드D', ing: '정제수, 판테놀, 향료', releasedAt: '2026-11-01' },
];
const purchases = products.map((p, i) => ({ id: 'o' + i, productId: p.id, date: '2026-08-01', ...(i % 2 ? { channel: 'store' } : { channel: 'online', deliveredAt: i ? '2026-08-03' : '2026-12-20' }) }));
const reviews = products.map((p, i) => createReview({ productId: p.id, satisfaction: i < 6 ? '만족' : i < 9 ? '불만족' : '보통', good: i < 6 ? ['진정'] : [], bad: i >= 6 && i < 9 ? ['향'] : [] }).review);

const { orders, history } = splitPurchases(purchases, reviews, today);
console.log(`주문/배송 ${orders.length}건, 내 구매내역 ${history.length}건`);

let mine = emptyIngredients();
const a = analyze(reviews, products, mine);
for (const [t, l] of [['추천', a.recommend], ['비추천', a.avoid]]) for (const x of l) {
  console.log(`${t} 성분 후보: ${x.name} (${x.of}개 중 ${x.count}개 함유)`);
  mine = decide(mine, x.name, t); // 실제로는 사용자가 하나씩 고른다
}
console.log('검색어:', searchQuery(['판테놀'], mine));
console.log('향 로션 전성분:', productIngredients(catalog.at(-1), mine));
for (const on of [true, false]) {
  console.log(`\n미구매 브랜드·신제품 우선 ${on ? '켜짐' : '꺼짐'}`);
  recommend(catalog, mine, purchases, { today, newBrandFirst: on, newProductFirst: on }).picks.forEach((x, i) => console.log(` ${i + 1}. ${x.product.brand} ${x.product.name} · ${x.why}`));
}
const t = tree(purchases, products, mine);
console.log(`\n피부 나무: ${t.stage}, 꽃과 열매: ${t.bloom}`);
