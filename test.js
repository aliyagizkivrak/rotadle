// Rota regresyon testleri: node test.js
// Bilinen bir rota ya da günlük bulmaca değişirse hata verir ve 1 koduyla çıkar.
const assert = require('assert');
const E = require('./engine.js');
const net = require('./net.json');

// İstasyon kompleksini adıyla bul; aynı adlı birden çok yer varsa (Bostancı, Göztepe...) hat çipiyle ayır.
function cx(G, name, chip) {
  const hits = net.complexes.map((c, i) => i).filter(i => {
    const c = net.complexes[i];
    if (c.n !== name && !c.alt.includes(name)) return false;
    return !chip || G.cxNodes[i].some(n => G.chipOf[G.nodeLine[n]] === chip);
  });
  if (hits.length !== 1) throw new Error(`"${name}"${chip ? ' (' + chip + ')' : ''}: ${hits.length} eşleşme`);
  return hits[0];
}

let failed = 0;
function check(label, fn) {
  try { fn(); console.log('  ok  ', label); }
  catch (e) { failed++; console.log('  HATA', label, '\n       ', e.message); }
}

const G = E.build(net, '2026-12-15');

console.log('En hızlı rotalar');
const cases = [
  // [nereden, nereye, beklenen hat sırası, beklenen dakika]
  ['Kadıköy', 'Taksim', ['Vapur', 'F1'], 35],
  ['Üsküdar', 'Levent', ['M5', 'Metrobüs', 'M2'], 39],
  ['Bakırköy', 'Hacıosman', ['Marmaray', 'M2'], 56],
  ['Karaköy', 'Taksim', ['F2', 'M2'], 14],
  ['Kadıköy', 'Eminönü', ['Vapur'], 25],
];
for (const [a, b, chips, min] of cases) {
  check(`${a} → ${b}: ${chips.join(' → ')}, ${min} dk`, () => {
    const r = E.best(G, cx(G, a), cx(G, b));
    assert.deepStrictEqual(r.chips, chips);
    assert.strictEqual(Math.round(r.time), min);
  });
}

console.log('Oyuncu tahminleri');
check('Kadıköy → Taksim, M4 → Marmaray → M2 = 43 dk', () => {
  const r = E.search(G, cx(G, 'Kadıköy'), cx(G, 'Taksim'), ['M4', 'Marmaray', 'M2']);
  assert.strictEqual(Math.round(r.time), 43);
});
check('Bağlanmayan sıra açıklanır', () => {
  assert.strictEqual(E.explain(G, cx(G, 'Kadıköy'), cx(G, 'Taksim'), ['M4', 'M2']), 'M4 ile M2 arasında aktarma yok');
  assert.strictEqual(E.search(G, cx(G, 'Kadıköy'), cx(G, 'Taksim'), ['M4', 'M2']), null);
});

console.log('Açılış tarihleri');
check('M12 19 Aralık 2026\'dan önce kapalı, sonra açık', () => {
  const before = E.build(net, '2026-12-18'), after = E.build(net, '2026-12-19');
  assert.strictEqual(E.best(before, cx(before, 'Ataşehir'), cx(before, 'Yenikapı')), null);
  assert.ok(E.best(after, cx(after, 'Ataşehir'), cx(after, 'Yenikapı')));
});

console.log('Puanlama');
check('En hızlıya 1 dk yakın 100, yavaş rotalar (en hızlı / senin)² ile', () => {
  assert.strictEqual(E.points(57, 57), 100);
  assert.strictEqual(E.points(57, 58), 100);
  assert.strictEqual(E.points(13, 21), 40);
  assert.strictEqual(E.points(57, 65), 75);
});

console.log('Günlük turlar');
const SEED = 'aktarma-ist'; // index.html ile aynı olmalı
const daily = ds => { const g = E.build(net, ds); return E.pickPuzzles(g, E.mulberry32(E.seedFrom(SEED + '|' + ds)), 5); };
check('15 Aralık 2026: 5 farklı tur, hepsi 2-3 hatlı ve 25-70 dk', () => {
  const ps = daily('2026-12-15');
  assert.strictEqual(ps.length, 5);
  const ends = new Set(ps.flatMap(p => [p.a, p.b]));
  assert.strictEqual(ends.size, 10);
  for (const p of ps) { assert.ok(p.opt.chips.length >= 2 && p.opt.chips.length <= 3); assert.ok(p.opt.time >= 25 && p.opt.time <= 70); }
});

if (process.argv.includes('--takvim')) {
  console.log('\nÖnümüzdeki 7 gün (cevap içerir)');
  const d = new Date('2026-12-15T12:00:00');
  for (let i = 0; i < 7; i++, d.setDate(d.getDate() + 1)) {
    const ds = d.toISOString().slice(0, 10);
    console.log('  ' + ds);
    daily(ds).forEach((p, k) => console.log(`    ${k + 1}. ${net.complexes[p.a].n} → ${net.complexes[p.b].n}  |  ${p.opt.chips.join(' → ')}  ${Math.round(p.opt.time)} dk`));
  }
}

console.log(failed ? `\n${failed} test başarısız` : '\nTüm testler geçti');
process.exit(failed ? 1 : 0);
