// 1. 내 구매내역. 온라인몰과 매장 구매를 한 목록으로 모은다
const DAY = 864e5, day = s => Date.parse(s + 'T00:00:00Z');

// 매장 구매는 바로, 온라인몰 구매는 배송완료 뒤 취소·환불 기간(기본 30일)이 지나면 구매내역으로 옮긴다
// purchases: [{ id, productId, channel: 'store' | 'online', date, deliveredAt }], today: 'YYYY-MM-DD'
export function splitPurchases(purchases, reviews, today, { returnDays = 30 } = {}) {
  const done = new Set(reviews.map(r => r.productId)), orders = [], history = [];
  for (const p of purchases) {
    const kept = p.channel === 'store' || (p.deliveredAt && (day(today) - day(p.deliveredAt)) / DAY >= returnDays);
    if (kept) history.push({ ...p, action: done.has(p.productId) ? '리뷰 보기' : '리뷰 작성' }); else orders.push(p);
  }
  return { orders, history };
}
