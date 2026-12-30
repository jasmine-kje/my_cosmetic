const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8');

test('화면의 모든 버튼에 처리 함수가 있다', () => {
  const act = html.slice(html.indexOf('const ACT='), html.indexOf("document.addEventListener('click'"));
  const used = [...new Set([...html.matchAll(/data-act="([a-z0-9]+)"/g)].map(m => m[1]))];
  assert.ok(used.length > 30);
  assert.deepStrictEqual(used.filter(a => !new RegExp(`(^|[\\s,}])(async )?${a}\\(`).test(act)), []);
});
