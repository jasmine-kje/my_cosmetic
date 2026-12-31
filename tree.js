// 피부 나무. 구매량으로 자라고, 구매한 제품의 성분으로 꽃과 열매가 달라진다
import { productIngredients } from './analyze.js';

// 단계를 나누는 구매 수와 최소 비중은 예시. 실제 구매 분포를 보고 정한다
export const STAGES = [[0, '새싹'], [5, '작은 나무'], [15, '큰 나무']], MIN_SHARE = .3;

export function tree(purchases, products, mine) {
  const byId = new Map(products.map(p => [p.id, p])), n = purchases.length; let good = 0, bad = 0;
  for (const x of purchases) {
    const p = byId.get(x.productId); if (!p) continue;
    const { recommended, avoided } = productIngredients(p, mine);
    if (avoided.length) bad++; else if (recommended.length) good++; // 둘 다 들었으면 비추천으로 센다
  }
  const share = { recommended: n ? good / n : 0, avoided: n ? bad / n : 0 }, stage = STAGES.findLast(s => n >= s[0])[1];
  const bloom = Math.max(share.recommended, share.avoided) < MIN_SHARE || good === bad ? '없음' : good > bad ? '예쁜 꽃과 열매' : '예쁘지 않은 꽃과 열매';
  return { stage, bloom, purchases: n, share };
}
