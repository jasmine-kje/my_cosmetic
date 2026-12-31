// 3. 성분 기반 추천. 확정한 성분만 쓴다
import { find, parse, weight } from './ingredients.js';

const months = (from, to) => { const [a, b] = [from, to].map(s => s.split('-').map(Number)); return (b[0] - a[0]) * 12 + b[1] - a[1] - (a[2] && b[2] < a[2] ? 1 : 0); };
const recent = (date, today, n) => !!date && date <= today && months(date, today) < n;
const key = s => String(s || '').replace(/\s/g, '').toLowerCase();

// catalog: [{ id, name, brand, ing, releasedAt }], purchases: [{ productId, date }]
// newBrandFirst, newProductFirst: 우선 노출을 각각 켜고 끈다. 순서만 바꾸고 다른 제품을 빼지는 않는다
export function recommend(catalog, mine, purchases, { today, newBrandFirst = true, newProductFirst = true, months: span = 12, limit = 10 } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '')) throw new Error("today는 'YYYY-MM-DD'");
  if (!mine.recommended.length) return { need: '확정한 추천 성분', picks: [], skipped: [] };
  const byId = new Map(catalog.map(p => [p.id, p])), bought = new Set(purchases.map(p => p.productId));
  const brands = new Set(purchases.filter(p => recent(p.date, today, span)).map(p => key(p.brand || byId.get(p.productId)?.brand)));
  const picks = [], skipped = [];
  for (const p of catalog) {
    const list = parse(p.ing), no = mine.avoided.flatMap(n => find(n, list));
    if (no.length) { skipped.push({ id: p.id, reason: `비추천 성분 함유: ${no[0]}` }); continue; }
    if (bought.has(p.id)) { skipped.push({ id: p.id, reason: '기구매 제품' }); continue; }
    const at = [...new Set(mine.recommended.flatMap(n => find(n, list).slice(0, 1)))].map(n => ({ n, i: list.indexOf(n) })).sort((a, b) => a.i - b.i);
    if (!at.length) { skipped.push({ id: p.id, reason: '추천 성분 없음' }); continue; }
    const newBrand = !!key(p.brand) && !brands.has(key(p.brand)), newProduct = recent(p.releasedAt, today, span);
    picks.push({
      product: p, newBrand, newProduct,
      first: (newBrandFirst && newBrand) + (newProductFirst && newProduct),
      score: at.reduce((s, x) => s + weight(x.i), 0), // 성분표 앞쪽일수록 크다
      why: [`${at.map(x => x.n).join(', ')} 함유`, newBrand && '미구매 브랜드', newProduct && '신제품'].filter(Boolean).join(' · '),
    });
  }
  picks.sort((a, b) => b.first - a.first || b.score - a.score);
  return { picks: picks.slice(0, limit), skipped };
}
