/* Rotadle İstanbul — routing engine. Pure functions over the network JSON; no DOM. */
const Engine = (() => {
  const EPS_LEG = 0.01; // tie-break: among equal times prefer fewer legs

  function build(net, dateStr) {
    const N = net.nodes.length;
    // opens: not yet in service; added: in the game only from that date (keeps earlier daily puzzles unchanged)
    const lineOpen = net.lines.map(l => !l.closed && (!l.opens || dateStr >= l.opens) && (!l.added || dateStr >= l.added));
    const chipOf = net.lines.map(l => l.label);
    const wait = net.lines.map(l => l.hw / 2);
    const nodeLine = net.nodes.map(n => n[3]);
    const nodeCx = net.nodes.map(n => n[4]);
    const ride = Array.from({ length: N }, () => []);
    net.lines.forEach((l, li) => {
      if (!lineOpen[li]) return;
      for (let i = 0; i < l.stops.length - 1; i++) {
        const a = l.stops[i], b = l.stops[i + 1], t = l.t[i];
        ride[a].push([b, t, li, i]);
        if (!l.oneway) ride[b].push([a, l.tr ? l.tr[i] : t, li, i]);   // tr: reverse running times, if they differ
      }
      (l.branch || []).forEach(([a, b, t], bi) => { ride[a].push([b, t, li, 'b' + bi]); ride[b].push([a, t, li, 'b' + bi]); });
    });
    const xfer = Array.from({ length: N }, () => []);
    net.transfers.forEach(([a, b, t]) => {
      if (!lineOpen[nodeLine[a]] || !lineOpen[nodeLine[b]]) return;
      xfer[a].push([b, t]); xfer[b].push([a, t]);
    });
    // which nodes are active (on open lines)
    const active = nodeLine.map(li => lineOpen[li]);
    const cxNodes = net.complexes.map(c => c.s.filter(k => active[k]));
    const chips = [];
    net.lines.forEach((l, li) => { if (!chips.includes(l.label)) chips.push(l.label); });
    const chipLines = {};
    net.lines.forEach((l, li) => { (chipLines[l.label] = chipLines[l.label] || []).push(li); });
    // chip adjacency: is there any transfer between a line of chip A and a line of chip B
    const chipAdj = {};
    net.transfers.forEach(([a, b]) => {
      if (!active[a] || !active[b]) return;
      const ca = chipOf[nodeLine[a]], cb = chipOf[nodeLine[b]];
      if (ca === cb) return;
      (chipAdj[ca] = chipAdj[ca] || new Set()).add(cb);
      (chipAdj[cb] = chipAdj[cb] || new Set()).add(ca);
    });
    return { net, N, lineOpen, chipOf, wait, nodeLine, nodeCx, ride, xfer, active, cxNodes, chips, chipLines, chipAdj, dateStr };
  }

  // Binary heap keyed on cost
  function Heap() { this.a = []; }
  Heap.prototype.push = function (c, v) {
    const a = this.a; a.push([c, v]); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  };
  Heap.prototype.pop = function () {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  };
  Heap.prototype.size = function () { return this.a.length; };

  /* Search. seq = null for the free optimum, or an array of chip labels the route must use in order.
     penalty = extra minutes per change (for the fewest-changes variant).
     o = optional rules:
       ban: chips that may not be used          must: a chip the route has to use
       through: a station complex the route has to pass
       via: for each change in seq, the station complex where it happens (null = anywhere)
     Returns {time, legs, chips, groupRide, walkOut} or null. */
  function search(G, startCx, endCx, seq, penalty = 0, o = {}) {
    const K = seq ? seq.length : 1;
    const ban = o.ban && o.ban.length ? new Set(o.ban) : null;
    const must = o.must || null, thr = o.through == null ? null : o.through, via = seq && o.via ? o.via : null;
    // flags: which "has to happen" rules are already met (must chip used, through station passed)
    const MB = must ? 1 : 0, TB = thr != null ? (must ? 2 : 1) : 0, FULL = MB | TB;
    const NK = G.N * K, S = NK * (FULL + 1), END = S;
    const dist = new Float64Array(S + 1).fill(Infinity);
    const prev = new Int32Array(S + 1).fill(-1);
    const prevKind = new Array(S + 1); // 'ride' | 'xfer' | 'start'
    const startWalk = new Float64Array(S);
    let endWalk = 0;
    const h = new Heap();
    const okChip = (li, k) => (!seq || G.chipOf[li] === seq[k]) && (!ban || !ban.has(G.chipOf[li]));
    const flagAt = (f, n) => {
      if (MB && G.chipOf[G.nodeLine[n]] === must) f |= MB;
      if (TB && G.nodeCx[n] === thr) f |= TB;
      return f;
    };
    const seed = (n, walk) => {
      const li = G.nodeLine[n];
      if (!okChip(li, 0)) return;
      const s = flagAt(0, n) * NK + n;
      const c = walk + G.wait[li] + (walk ? EPS_LEG : 0);
      if (c < dist[s]) { dist[s] = c; prevKind[s] = 'start'; startWalk[s] = walk; h.push(c, s); }
    };
    for (const n of G.cxNodes[startCx]) {
      seed(n, 0);
      for (const [m, t] of G.xfer[n]) if (G.nodeCx[m] !== startCx) seed(m, t);   // walk to a nearby station first
    }
    const endSet = new Set(G.cxNodes[endCx]);
    while (h.size()) {
      const [c, s] = h.pop();
      if (c > dist[s]) continue;
      if (s === END) break;
      const n = s % G.N, k = ((s / G.N) | 0) % K, f = (s / NK) | 0;
      if ((!seq || k === K - 1) && f === FULL) {
        if (endSet.has(n) && c < dist[END]) { dist[END] = c; prev[END] = s; endWalk = 0; h.push(c, END); }
        for (const [m, t] of G.xfer[n]) if (endSet.has(m) && !endSet.has(n) && c + t < dist[END]) {
          dist[END] = c + t; prev[END] = s; endWalk = t; h.push(c + t, END);
        }
      }
      for (const [m, t] of G.ride[n]) {
        if (prevKind[s] === 'ride' && prev[s] % G.N === m) continue;   // no U-turns on a moving train
        const s2 = flagAt(f, m) * NK + k * G.N + m, c2 = c + t;
        if (c2 < dist[s2]) { dist[s2] = c2; prev[s2] = s; prevKind[s2] = 'ride'; h.push(c2, s2); }
      }
      for (const [m, t] of G.xfer[n]) {
        const lm = G.nodeLine[m];
        if (ban && ban.has(G.chipOf[lm])) continue;
        let k2 = k;
        if (seq) {
          if (G.chipOf[lm] === seq[k]) k2 = k;                       // same chip, other branch (M1A <-> M1B) or another boat
          else if (k + 1 < K && okChip(lm, k + 1)) k2 = k + 1;
          else continue;
          // a named change station: get off there or board the next line there
          if (k2 === k + 1 && via && via[k] != null && G.nodeCx[n] !== via[k] && G.nodeCx[m] !== via[k]) continue;
        }
        const s2 = flagAt(f, m) * NK + k2 * G.N + m, c2 = c + t + G.wait[lm] + EPS_LEG + penalty;
        if (c2 < dist[s2]) { dist[s2] = c2; prev[s2] = s; prevKind[s2] = 'xfer'; h.push(c2, s2); }
      }
    }
    if (prev[END] === -1) return null;
    const chain = [];
    for (let s = prev[END]; s !== -1; s = prev[s]) chain.push([s % G.N, prevKind[s], s]);
    chain.reverse();
    const legs = [];
    let cur = null;
    for (let i = 0; i < chain.length; i++) {
      const [n, kind, s] = chain[i];
      if (kind === 'start' || kind === 'xfer') {
        const li = G.nodeLine[n];
        let walk = kind === 'start' ? startWalk[s] : 0;
        if (kind === 'xfer') {
          const pn = chain[i - 1][0];
          walk = (G.xfer[pn].find(e => e[0] === n) || [0, 0])[1];
        }
        cur = { line: li, chip: G.chipOf[li], from: n, to: n, nodes: [n], walk, wait: G.wait[li], ride: 0 };
        legs.push(cur);
      } else {
        const pn = chain[i - 1][0];
        const e = G.ride[pn].find(x => x[0] === n);
        cur.ride += e ? e[1] : 0; cur.to = n; cur.nodes.push(n);
      }
    }
    if (legs.some(l => l.nodes.length < 2)) return null;
    const time = legs.reduce((s, l) => s + l.walk + l.wait + l.ride, 0) + endWalk;
    const chips = [];
    legs.forEach(l => { if (chips[chips.length - 1] !== l.chip) chips.push(l.chip); });
    // ride minutes per chip group (for puzzle quality checks)
    const groupRide = [];
    legs.forEach((l, i) => { if (i && legs[i - 1].chip === l.chip) groupRide[groupRide.length - 1] += l.ride; else groupRide.push(l.ride); });
    return { time, legs, chips, groupRide, walkOut: endWalk };
  }

  const best = (G, a, b) => search(G, a, b, null, 0);
  const fewest = (G, a, b) => search(G, a, b, null, 15);

  /* Why a chip sequence cannot work (first reason found), or null. */
  function explain(G, a, b, seq, o = {}) {
    const serves = (cx, chip) => G.cxNodes[cx].some(n => G.chipOf[G.nodeLine[n]] === chip || G.xfer[n].some(([m]) => G.chipOf[G.nodeLine[m]] === chip));
    const name = cx => G.net.complexes[cx].n;
    if (!seq.length) return 'Önce en az bir hat seç.';
    const banned = o.ban ? seq.find(c => o.ban.includes(c)) : null;
    if (banned) return `${banned} bu turda yasak`;
    if (o.must && !seq.includes(o.must)) return `bu turda ${o.must} kullanmak zorunlu`;
    if (!serves(a, seq[0])) return `ilk hat (${seq[0]}) başlangıç istasyonundan geçmiyor`;
    for (let i = 0; i < seq.length - 1; i++) {
      if (seq[i] === seq[i + 1]) return `${seq[i]} art arda iki kez seçilmiş`;
      if (!(G.chipAdj[seq[i]] && G.chipAdj[seq[i]].has(seq[i + 1]))) return `${seq[i]} ile ${seq[i + 1]} arasında aktarma yok`;
    }
    if (!serves(b, seq[seq.length - 1])) return `son hat (${seq[seq.length - 1]}) varış istasyonuna gitmiyor`;
    if (o.via) for (let k = 0; k < seq.length - 1; k++) {
      const v = o.via[k];
      if (v == null) continue;
      const linked = G.net.transfers.some(([x, y]) => G.active[x] && G.active[y] && [[x, y], [y, x]].some(([p, q]) =>
        G.chipOf[G.nodeLine[p]] === seq[k] && G.chipOf[G.nodeLine[q]] === seq[k + 1] && (G.nodeCx[p] === v || G.nodeCx[q] === v)));
      if (!linked) return `${name(v)} istasyonunda ${seq[k]} ile ${seq[k + 1]} arasında aktarma yok`;
    }
    const plain = { ban: o.ban, must: o.must, via: o.via };
    if (o.through != null && search(G, a, b, seq, 0, plain)) return `bu rota ${name(o.through)} istasyonundan geçmiyor`;
    if (o.via && search(G, a, b, seq, 0, { ban: o.ban, must: o.must })) return 'seçtiğin aktarma istasyonlarıyla bu rota kurulamıyor';
    return 'bu hat sırası iki istasyonu birbirine bağlamıyor';
  }

  // seeded RNG: string hash (xmur3) -> mulberry32
  function seedFrom(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* Pick a start/end pair. rng: () => [0,1). Prefers pairs where the fewest-changes route is not the fastest. */
  function pickPuzzle(G, rng, opts = {}) {
    const minT = opts.minT || 25, maxT = opts.maxT || 70;
    const cands = [];
    G.net.complexes.forEach((c, i) => {
      if (!G.cxNodes[i].length) return;
      if (G.cxNodes[i].every(n => G.net.lines[G.nodeLine[n]].kind === 'ferry')) return;
      if (opts.side && c.side !== opts.side) return;   // free mode: one side of the Bosphorus only
      cands.push(i);
    });
    let fallback = null;
    for (let tries = 0; tries < 400; tries++) {
      const a = cands[Math.floor(rng() * cands.length)], b = cands[Math.floor(rng() * cands.length)];
      if (a === b) continue;
      const opt = best(G, a, b);
      if (!opt || opt.time < minT || opt.time > maxT) continue;
      if (opt.chips.length < 2 || opt.chips.length > (opts.maxLegs || 3)) continue;
      if (opt.groupRide.some(r => r < 3)) continue;
      // the start and end must not already be one walk apart
      if (G.cxNodes[a].some(n => G.xfer[n].some(([m]) => G.nodeCx[m] === b))) continue;
      const few = fewest(G, a, b);
      const trap = few && few.chips.join() !== opt.chips.join() && few.time - opt.time >= 3;
      const p = { a, b, opt, trap, few };
      if (trap || tries > 120) return p;
      if (!fallback) fallback = p;
    }
    return fallback;
  }

  function colors(guess, opt) {
    return guess.map((c, i) => opt[i] === c ? 'g' : opt.includes(c) ? 'y' : 'x');
  }

  /* n distinct puzzles from one random stream, easiest first (fewer lines, then shorter). */
  function pickPuzzles(G, rng, n, opts = {}) {
    const out = [], used = new Set();
    for (let guard = 0; out.length < n && guard < 40; guard++) {
      const p = pickPuzzle(G, rng, opts);
      if (!p || used.has(p.a) || used.has(p.b)) continue;
      used.add(p.a); used.add(p.b); out.push(p);
    }
    return out.sort((x, y) => x.opt.chips.length - y.opt.chips.length || x.opt.time - y.opt.time);
  }

  /* Routes within TOL minutes of the fastest count as the fastest: the time model is an estimate.
     Points before penalties: 100 within TOL, then (fastest / (yours - TOL))^2, in steps of 5.
     A route 8 minutes slower on a 13-minute trip earns 50; on a 57-minute trip, 85. */
  const TOL = 3;
  function points(optTime, time) {
    if (time <= optTime + TOL + 1e-4) return 100;
    return Math.max(5, Math.round(100 * (optTime / (time - TOL)) ** 2 / 5) * 5);
  }

  /* Impossible mode: add one rule to a puzzle (a banned line, a required line, or a station to pass).
     The rule has to change the answer by at least 4 minutes and keep the trip reasonable. Returns a new puzzle or null. */
  function constrain(G, rng, p, side) {
    const shuffle = arr => { const x = arr.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
    const onSide = r => !side || r.legs.every(l => l.nodes.every(n => G.net.complexes[G.nodeCx[n]].side === side));
    const fine = r => r && r.legs.every(l => new Set(l.nodes).size === l.nodes.length) && r.time - p.opt.time >= 4 && r.time - p.opt.time <= 25 && r.time <= 95 && r.chips.length <= 4 && r.groupRide.every(x => x >= 2) && onSide(r);
    const open = G.chips.filter(c => G.chipLines[c].some(li => G.lineOpen[li]));
    for (const type of shuffle(['ban', 'must', 'through'])) {
      if (type === 'ban') for (const c of shuffle(p.opt.chips)) {
        const rule = { ban: [c] }, r = search(G, p.a, p.b, null, 0, rule);
        if (fine(r)) return { a: p.a, b: p.b, opt: r, trap: false, few: null, rule: { type, chip: c, ...rule } };
      }
      if (type === 'must') for (const c of shuffle(open.filter(c => !p.opt.chips.includes(c))).slice(0, 12)) {
        const rule = { must: c }, r = search(G, p.a, p.b, null, 0, rule);
        if (fine(r)) return { a: p.a, b: p.b, opt: r, trap: false, few: null, rule: { type, chip: c, ...rule } };
      }
      if (type === 'through') {
        const pass = new Set(p.opt.legs.flatMap(l => l.nodes.map(n => G.nodeCx[n])));
        const cands = G.net.complexes.map((c, i) => i).filter(i => i !== p.a && i !== p.b && !pass.has(i) && G.cxNodes[i].length &&
          (!side || G.net.complexes[i].side === side) && !G.cxNodes[i].every(n => G.net.lines[G.nodeLine[n]].kind === 'ferry'));
        for (const cx of shuffle(cands).slice(0, 40)) {
          const rule = { through: cx }, r = search(G, p.a, p.b, null, 0, rule);
          if (fine(r)) return { a: p.a, b: p.b, opt: r, trap: false, few: null, rule: { type, cx, ...rule } };
        }
      }
    }
    return null;
  }

  return { build, search, best, fewest, explain, pickPuzzle, pickPuzzles, points, constrain, TOL, mulberry32, seedFrom, colors };
})();
if (typeof module !== 'undefined') module.exports = Engine;
