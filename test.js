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
check('En hızlıya 3 dk yakın 100, daha yavaşsa (en hızlı / (senin − 3))² ile', () => {
  assert.strictEqual(E.points(57, 57), 100);
  assert.strictEqual(E.points(57, 60), 100);
  assert.strictEqual(E.points(57, 61), 95);
  assert.strictEqual(E.points(13, 21), 50);
  assert.strictEqual(E.points(57, 65), 85);
});

console.log('T6 Sirkeci–Kazlıçeşme');
check('T6 16 Aralık günlük bulmacasında yok, 17 Aralık\'tan itibaren var', () => {
  const G16 = E.build(net, '2026-12-16'), G17 = E.build(net, '2026-12-17');
  const t6 = net.lines.findIndex(l => l.id === 'T6');
  assert.ok(!G16.lineOpen[t6] && G17.lineOpen[t6]);
});
check('T6 yöne göre farklı sürer: Sirkeci → Kazlıçeşme 17 dk, ters yön 25 dk (bekleme hariç)', () => {
  const G17 = E.build(net, '2026-12-17');
  const s = cx(G17, 'Sirkeci', 'T6'), k = cx(G17, 'Kazlıçeşme', 'T6');
  const ride = r => r.legs.reduce((a, l) => a + l.ride, 0);
  assert.strictEqual(Math.round(ride(E.search(G17, s, k, ['T6']))), 17);
  assert.strictEqual(Math.round(ride(E.search(G17, k, s, ['T6']))), 25);
});
check('Kumkapı → Yedikule: T6 tek hat', () => {
  const G17 = E.build(net, '2026-12-17');
  assert.deepStrictEqual(E.best(G17, cx(G17, 'Kumkapı'), cx(G17, 'Yedikule')).chips, ['T6']);
});

check('T2, F3, TF1, TF2 17 Aralık\'ta açık; T3 bakımda olduğu için kapalı', () => {
  const G17 = E.build(net, '2026-12-17'), id = x => net.lines.findIndex(l => l.id === x);
  for (const x of ['T2', 'F3', 'TF1', 'TF2']) assert.ok(G17.lineOpen[id(x)], x);
  assert.ok(!G17.lineOpen[id('T3')]);
  assert.deepStrictEqual(E.best(G17, cx(G17, 'Galatasaray Lisesi'), cx(G17, 'Kabataş')).chips, ['T2', 'F1']);
  assert.deepStrictEqual(E.best(G17, cx(G17, 'Vadistanbul'), cx(G17, 'Taksim')).chips, ['F3', 'M2']);
});
check('T3 tek yönlü halka: açıldığında Kadıköy → Moda Caddesi saat yönünde, ters yönde gidilemez', () => {
  const t3 = net.lines.find(l => l.id === 'T3');
  const open = Object.assign({}, net, { lines: net.lines.map(l => l === t3 ? Object.assign({}, l, { closed: undefined }) : l) });
  const Go = E.build(open, '2026-12-17');
  const r = E.search(Go, cx(Go, 'Kadıköy'), cx(Go, 'Moda Caddesi'), ['T3']);
  assert.ok(r && r.legs[0].nodes.length === 8);   // Kadıköy, İskele Cami, ..., Moda Caddesi
  const back = E.search(Go, cx(Go, 'Moda Caddesi'), cx(Go, 'Moda İlkokulu'), ['T3']);
  assert.ok(back && back.legs[0].nodes.length === 11);   // the long way round
});

console.log('Zor ve imkânsız mod kuralları');
const K = cx(G, 'Kadıköy'), T = cx(G, 'Taksim'), U = cx(G, 'Üsküdar'), L = cx(G, 'Levent');
check('Yasak hat: Kadıköy → Taksim, vapur yasakken M4 → Marmaray → M2', () => {
  const r = E.search(G, K, T, null, 0, { ban: ['Vapur'] });
  assert.deepStrictEqual(r.chips, ['M4', 'Marmaray', 'M2']);
  assert.strictEqual(E.explain(G, K, T, ['Vapur', 'F1'], { ban: ['Vapur'] }), 'Vapur bu turda yasak');
});
check('Zorunlu hat ve uğrak istasyon', () => {
  assert.ok(E.search(G, K, T, null, 0, { must: 'Marmaray' }).chips.includes('Marmaray'));
  const ay = cx(G, 'Ayrılık Çeşmesi');
  const r = E.search(G, K, T, null, 0, { through: ay });
  assert.ok(r.legs.some(l => l.nodes.some(n => G.nodeCx[n] === ay)));
  assert.strictEqual(E.explain(G, K, T, ['Vapur', 'F1'], { through: ay }), 'bu rota Ayrılık Çeşmesi istasyonundan geçmiyor');
});
check('Aktarma istasyonu: Üsküdar → Levent, Altunizade ve Zincirlikuyu doğru, Üsküdar yanlış', () => {
  const v = [cx(G, 'Altunizade', 'M5'), cx(G, 'Zincirlikuyu', 'Metrobüs')];
  assert.strictEqual(Math.round(E.search(G, U, L, ['M5', 'Metrobüs', 'M2'], 0, { via: v }).time), 39);
  assert.strictEqual(E.search(G, U, L, ['M5', 'Metrobüs', 'M2'], 0, { via: [U, v[1]] }), null);
  assert.strictEqual(E.explain(G, U, L, ['M5', 'Metrobüs', 'M2'], { via: [U, v[1]] }), 'Üsküdar istasyonunda M5 ile Metrobüs arasında aktarma yok');
});
check('İmkânsız mod: her kural cevabı en az 4 dk değiştirir ve cevap kurala uyar', () => {
  const rng = E.mulberry32(42);
  for (let i = 0; i < 25; i++) {
    const p = E.pickPuzzle(G, rng), q = E.constrain(G, rng, p);
    if (!q) continue;
    assert.ok(q.opt.time - p.opt.time >= 4);
    const again = E.search(G, q.a, q.b, q.opt.chips, 0, q.rule);
    assert.ok(again && Math.abs(again.time - q.opt.time) < 0.01);
  }
});
check('Yaka filtresi: Anadolu turlarının iki ucu da Anadolu yakasında', () => {
  const ps = E.pickPuzzles(G, E.mulberry32(7), 5, { side: 'A' });
  assert.strictEqual(ps.length, 5);
  for (const p of ps) assert.ok(net.complexes[p.a].side === 'A' && net.complexes[p.b].side === 'A');
});

console.log('Günlük turlar');
const SEED = 'aktarma-ist'; // index.html ile aynı olmalı
const daily = ds => { const g = E.build(net, ds); return E.pickPuzzles(g, E.mulberry32(E.seedFrom(SEED + '|' + ds)), 5); };
check('Günlük turlar sabit: 16 Aralık 2026 ilk tur değişmedi', () => {
  const p = daily('2026-12-16')[0];
  assert.deepStrictEqual([net.complexes[p.a].n, net.complexes[p.b].n, p.opt.chips.join('>')], ["Sağmalcılar","Atatürk Havalimanı","T4>Metrobüs>M1"]);
});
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
