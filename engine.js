/* Rotadle İstanbul — routing engine. Pure functions over the network JSON; no DOM. */
const Engine = (() => {
  const EPS_LEG = 0.01; // tie-break: among equal times prefer fewer legs
  // vehicle types (for the "different type" rules) and how each one crosses the Bosphorus
  const TYPES = ['metro', 'tram', 'funicular', 'cable', 'marmaray', 'metrobus', 'ferry'];
  const TYPE_TR = ['metro', 'tramvay', 'füniküler', 'teleferik', 'Marmaray', 'Metrobüs', 'vapur'];
  const CROSS = { ferry: 'deniz', marmaray: 'tunel', metrobus: 'kopru' };
  const CROSS_TR = { deniz: 'vapurla', tunel: "Marmaray'la", kopru: "Metrobüs'le" };
  // "at least 3 types": the set of types used so far, with every set of 3 or more folded into one state
  const T3 = (() => {
    const pc = m => { let c = 0; for (; m; m &= m - 1) c++; return c; };
    const idx = new Int16Array(128), masks = [];
    for (let m = 0; m < 128; m++) if (pc(m) <= 2) { idx[m] = masks.length; masks.push(m); }
    const FULL = masks.length;
    for (let m = 0; m < 128; m++) if (pc(m) > 2) idx[m] = FULL;
    masks.push(127);
    return { idx, masks, FULL, size: FULL + 1 };
  })();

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
    const nodeSide = net.nodes.map(n => net.complexes[n[4]].side);
    const lineKind = net.lines.map(l => l.kind);
    const chipType = {}, chipNum = {};
    net.lines.forEach(l => {
      if (chipType[l.label] == null) chipType[l.label] = TYPES.indexOf(l.kind);
      const m = /^[A-Z]+(\d+)/.exec(l.label); chipNum[l.label] = m ? +m[1] : null;
    });
    return { net, N, lineOpen, chipOf, wait, nodeLine, nodeCx, ride, xfer, active, cxNodes, chips, chipLines, chipAdj, dateStr, nodeSide, lineKind, chipType, chipNum };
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
       through: a station complex (or a list of up to 2) the route has to pass, in any order
       via: for each change in seq, the station complex where it happens (null = anywhere)
       avoid: station complexes where you may not get on, off or change (riding through is fine)
       cross: allowed ways to cross the Bosphorus ('deniz' ferry, 'tunel' Marmaray, 'kopru' Metrobüs)
       pair: 'kind' = consecutive lines of different vehicle types, 'asc' = line numbers growing
       kinds: at least 3 vehicle types          walk: at most this many minutes of walking at changes, in total
     Returns {time, legs, chips, groupRide, walkOut} or null. */
  function search(G, startCx, endCx, seq, penalty = 0, o = {}) {
    const K = seq ? seq.length : 1;
    const ban = o.ban && o.ban.length ? new Set(o.ban) : null;
    const must = o.must || null, via = seq && o.via ? o.via : null;
    const thr = o.through == null ? [] : [].concat(o.through);
    const avoid = o.avoid && o.avoid.length ? new Set(o.avoid) : null;
    const cross = o.cross ? new Set(o.cross) : null;
    const pair = o.pair || null, useT = !!o.kinds, budget = o.walk != null ? o.walk : null;
    // flags: which "has to happen" rules are already met (must chip used, through stations passed),
    // times the set of vehicle types used (kinds rule) and the walking minutes used (walk rule)
    const MB = must ? 1 : 0, TB = thr.map((_, i) => 1 << (i + MB)), NB = 1 << (MB + thr.length), FULLB = NB - 1;
    const NT = useT ? T3.size : 1, NW = budget != null ? budget + 1 : 1, NBT = NB * NT;
    // states: (flags, line step k, node), twice: as just boarded ("fresh": must ride on) and after riding at least one stop
    const NK = G.N * K, NS = NK * NB * NT * NW, S = 2 * NS, END = S;
    const dist = new Float64Array(S + 1).fill(Infinity);
    const prev = new Int32Array(S + 1).fill(-1);
    const prevKind = new Array(S + 1); // 'ride' | 'xfer' | 'start'
    const startWalk = new Float64Array(S);
    let endWalk = 0;
    const h = new Heap();
    const okChip = (li, k) => (!seq || G.chipOf[li] === seq[k]) && (!ban || !ban.has(G.chipOf[li]));
    const flagAt = (f, n) => {
      if (MB && G.chipOf[G.nodeLine[n]] === must) f |= MB;
      for (let i = 0; i < thr.length; i++) if (G.nodeCx[n] === thr[i]) f |= TB[i];
      return f;
    };
    // boarding a line: add its vehicle type to the set
    const board = (f, li) => {
      if (!useT) return f;
      const b = f % NB, t = ((f / NB) | 0) % NT, w = (f / NBT) | 0;
      return b + NB * (T3.idx[T3.masks[t] | (1 << G.chipType[G.chipOf[li]])] + NT * w);
    };
    const seed = (n, walk) => {
      const li = G.nodeLine[n];
      if (!okChip(li, 0) || (avoid && avoid.has(G.nodeCx[n]))) return;
      const s = NS + board(flagAt(0, n), li) * NK + n;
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
      // a boarded line has to be ridden at least one stop before getting off (no "touching" a line to tick a rule)
      const rode = s < NS, s0 = rode ? s : s - NS;
      const n = s0 % G.N, k = ((s0 / G.N) | 0) % K, f = (s0 / NK) | 0;
      if (rode && (!seq || k === K - 1) && f % NB === FULLB && (!useT || ((f / NB) | 0) % NT === T3.FULL)) {
        if (endSet.has(n) && c < dist[END]) { dist[END] = c; prev[END] = s; endWalk = 0; h.push(c, END); }
        if (!(avoid && avoid.has(G.nodeCx[n])))
          for (const [m, t] of G.xfer[n]) if (endSet.has(m) && !endSet.has(n) && c + t < dist[END]) {
            dist[END] = c + t; prev[END] = s; endWalk = t; h.push(c + t, END);
          }
      }
      for (const [m, t, li] of G.ride[n]) {
        if (prevKind[s] === 'ride' && prev[s] % G.N === m) continue;   // no U-turns on a moving train
        if (cross && G.nodeSide[n] !== G.nodeSide[m] && !cross.has(CROSS[G.lineKind[li]])) continue;
        const s2 = flagAt(f, m) * NK + k * G.N + m, c2 = c + t;
        if (c2 < dist[s2]) { dist[s2] = c2; prev[s2] = s; prevKind[s2] = 'ride'; h.push(c2, s2); }
      }
      if (!rode || (avoid && avoid.has(G.nodeCx[n]))) continue;   // no getting off here
      for (const [m, t] of G.xfer[n]) {
        const lm = G.nodeLine[m];
        if (ban && ban.has(G.chipOf[lm])) continue;
        if (avoid && avoid.has(G.nodeCx[m])) continue;
        const cn = G.chipOf[G.nodeLine[n]], cm = G.chipOf[lm];
        if (pair && cn !== cm) {
          if (pair === 'kind' && G.chipType[cn] === G.chipType[cm]) continue;
          if (pair === 'asc' && !(G.chipNum[cm] > G.chipNum[cn])) continue;
        }
        let k2 = k;
        if (seq) {
          if (cm === seq[k]) k2 = k;                                  // same chip, other branch (M1A <-> M1B) or another boat
          else if (k + 1 < K && okChip(lm, k + 1)) k2 = k + 1;
          else continue;
          // a named change station: get off there or board the next line there
          if (k2 === k + 1 && via && via[k] != null && G.nodeCx[n] !== via[k] && G.nodeCx[m] !== via[k]) continue;
        }
        let f2 = flagAt(f, m);
        if (budget != null) {
          const w = ((f2 / NBT) | 0) + Math.round(t);
          if (w > budget) continue;
          f2 = f2 % NBT + NBT * w;
        }
        if (cm !== cn) f2 = board(f2, lm);
        const s2 = NS + f2 * NK + k2 * G.N + m, c2 = c + t + G.wait[lm] + EPS_LEG + penalty;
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
    if (banned) {
      if (o.type === 'odd') return `${banned} tek numaralı bir hat değil`;
      if (o.type === 'asc' && G.chipNum[banned] == null) return `${banned} numarasız bir hat; bu turda yalnızca numaralı hatlar var`;
      return `${banned} bu turda yasak`;
    }
    if (o.must && !seq.includes(o.must)) return `bu turda ${o.must} kullanmak zorunlu`;
    for (let i = 0; i < seq.length - 1; i++) {
      if (o.pair === 'kind' && G.chipType[seq[i]] === G.chipType[seq[i + 1]] && seq[i] !== seq[i + 1])
        return `${seq[i]} ve ${seq[i + 1]} ikisi de ${TYPE_TR[G.chipType[seq[i]]]}; art arda aynı tür olmaz`;
      if (o.pair === 'asc' && !(G.chipNum[seq[i + 1]] > G.chipNum[seq[i]])) return `numaralar büyümeli: ${seq[i]} → ${seq[i + 1]} olmaz`;
    }
    if (o.kinds) { const n = new Set(seq.map(c => G.chipType[c])).size; if (n < 3) return `en az 3 farklı araç türü kullanmalısın (bu rotada ${n})`; }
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
    // rules about the shape of the route: drop one at a time and see which one blocks this sequence
    const thr = o.through == null ? [] : [].concat(o.through);
    const msg = {
      through: thr.length > 1 ? `bu rota ${thr.map(name).join(' ve ')} istasyonlarının ikisinden birden geçmiyor` : `bu rota ${thr.length ? name(thr[0]) : ''} istasyonundan geçmiyor`,
      avoid: `bu rota ${(o.avoid || []).map(name).join(', ')} istasyonunda aktarma gerektiriyor, ama bu turda orada inip binemezsin`,
      cross: `Boğaz'ı bu turda yalnızca ${(o.cross || []).map(c => CROSS_TR[c]).join(' ya da ')} geçebilirsin`,
      walk: `bu hattı kullanırken aktarmalarda toplam ${o.walk} dakikadan fazla yürümen gerekiyor`,
      via: 'seçtiğin aktarma istasyonlarıyla bu rota kurulamıyor',
    };
    const present = Object.keys(msg).filter(k => k === 'through' ? thr.length : o[k] != null && !(Array.isArray(o[k]) && !o[k].length));
    for (const k of present) {
      const o2 = Object.assign({}, o); delete o2[k];
      if (search(G, a, b, seq, 0, o2)) return msg[k];
    }
    if (present.length > 1) {
      const o2 = Object.assign({}, o); present.forEach(k => delete o2[k]);
      if (search(G, a, b, seq, 0, o2)) return 'bu hatlar turun kurallarına uymuyor';
    }
    return 'bu hatlarla başlangıçtan varışa gidilemiyor';
  }

  /* Round trip (git-dön): tokens = go chips, '|', return chips. The return may not use any line of the way there.
     Returns {time, go, ret, chips} or null; explainRound says why not. */
  function splitRound(tokens, vias) {
    const i = tokens.indexOf('|');
    if (i < 0) return null;
    return { g: tokens.slice(0, i), r: tokens.slice(i + 1), vg: vias ? vias.slice(0, Math.max(0, i - 1)) : null, vr: vias ? vias.slice(i + 1) : null };
  }
  const roundOf = (go, ret) => ({ time: go.time + ret.time, go, ret, chips: [...go.chips, '|', ...ret.chips], groupRide: [...go.groupRide, ...ret.groupRide] });
  function searchRound(G, a, b, tokens, vias) {
    const p = splitRound(tokens, vias);
    if (!p || !p.g.length || !p.r.length || p.g.some(c => p.r.includes(c))) return null;
    const go = search(G, a, b, p.g, 0, p.vg && p.vg.length ? { via: p.vg } : {});
    const ret = go && search(G, b, a, p.r, 0, p.vr && p.vr.length ? { via: p.vr } : {});
    return go && ret ? roundOf(go, ret) : null;
  }
  function explainRound(G, a, b, tokens, vias) {
    const p = splitRound(tokens, vias);
    if (!p || !p.g.length || !p.r.length) return 'gidiş ve dönüş rotalarının ikisini de seç';
    const both = p.g.find(c => p.r.includes(c));
    if (both) return `${both} hem gidişte hem dönüşte var; dönüşte gidişteki hatlar kullanılamaz`;
    const og = p.vg && p.vg.length ? { via: p.vg } : {}, or = p.vr && p.vr.length ? { via: p.vr } : {};
    if (!search(G, a, b, p.g, 0, og)) return 'gidiş: ' + explain(G, a, b, p.g, og);
    return 'dönüş: ' + explain(G, b, a, p.r, or);
  }
  /* Fastest round trip without a shared line: try the best ways there and back, each with the other leg's lines banned. */
  function bestRound(G, a, b) {
    const there = [], back = [];
    const add = (arr, r) => { if (r && !arr.some(x => x.chips.join() === r.chips.join())) arr.push(r); };
    const g0 = search(G, a, b, null), r0 = search(G, b, a, null);
    if (!g0 || !r0) return null;
    add(there, g0); add(back, r0);
    g0.chips.forEach(c => add(there, search(G, a, b, null, 0, { ban: [c] })));
    r0.chips.forEach(c => add(back, search(G, b, a, null, 0, { ban: [c] })));
    let bestR = null;
    for (const go of there) { const ret = search(G, b, a, null, 0, { ban: go.chips }); if (ret && (!bestR || go.time + ret.time < bestR.time)) bestR = roundOf(go, ret); }
    for (const ret of back) { const go = search(G, a, b, null, 0, { ban: ret.chips }); if (go && (!bestR || go.time + ret.time < bestR.time)) bestR = roundOf(go, ret); }
    return bestR;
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

  /* Rules for impossible mode (and some daily rounds). Each rule changes the answer by 4-25 minutes and keeps the trip reasonable.
     Returns a new puzzle {a, b, opt, rule} or null. The rule object holds the search options plus its type and story. */
  const LANDMARKS = [['Sultanahmet', 'Ayasofya'], ['Gülhane', 'Topkapı Sarayı'], ['Beyazıt-Kapalıçarşı', 'Kapalıçarşı'], ['Şişhane', 'Galata Kulesi'],
    ['Galatasaray Lisesi', 'İstiklal Caddesi'], ['Kabataş', 'Dolmabahçe Sarayı'], ['Üsküdar', 'Kız Kulesi'], ['Eminönü', 'Mısır Çarşısı'],
    ['Piyer Loti', 'Haliç manzarası'], ['Boğaziçi Üniversitesi/Hisarüstü', 'Rumeli Hisarı'], ['Balat', 'renkli Balat evleri'], ['Yedikule', 'Yedikule Hisarı']];
  // events by place only: no club, venue or brand names
  const EVENTS = [['Söğütlüçeşme', "Kadıköy'de derbi çıkışı"], ['Kabataş', "Dolmabahçe'de maç çıkışı"], ['Seyrantepe', "Seyrantepe'de maç çıkışı"],
    ['Olimpiyat', "Olimpiyat Stadı'nda final maçı"], ['Gayrettepe', "Zincirlikuyu'da konser"], ['Taksim', 'Yılbaşı gecesi'],
    ['Yenikapı', 'Akşam yoğunluğu'], ['Mecidiyeköy', 'Akşam yoğunluğu'], ['Üsküdar', 'Akşam yoğunluğu'], ['Ayrılık Çeşmesi', 'Akşam yoğunluğu'],
    ['Sirkeci', 'Akşam yoğunluğu'], ['Aksaray', 'Akşam yoğunluğu'], ['Kadıköy', 'Akşam yoğunluğu'], ['Eminönü', 'Akşam yoğunluğu']];
  const RULE_TYPES = ['ban', 'must', 'through', 'through2', 'avoid', 'closed', 'cross', 'rail', 'nometro', 'kind', 'kinds3', 'odd', 'asc', 'walk', 'round'];
  function constrain(G, rng, p, side, types = RULE_TYPES) {
    const shuffle = arr => { const x = arr.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
    const cxSide = i => G.net.complexes[i].side;
    const onSide = r => !side || r.legs.every(l => l.nodes.every(n => cxSide(G.nodeCx[n]) === side));
    const clean = r => r.legs.every(l => new Set(l.nodes).size === l.nodes.length) && r.chips.length <= 4 && r.groupRide.every(x => x >= 2) && onSide(r);
    const fine = (r, max = 25) => r && clean(r) && r.time - p.opt.time >= 4 && r.time - p.opt.time <= max && r.time <= 95;
    const byName = n => { const i = G.net.complexes.findIndex(c => c.n === n); return i >= 0 && G.cxNodes[i].length ? i : -1; };
    const open = G.chips.filter(c => G.chipLines[c].some(li => G.lineOpen[li]));
    const usable = i => i !== p.a && i !== p.b && G.cxNodes[i].length && (!side || cxSide(i) === side) && !G.cxNodes[i].every(n => G.net.lines[G.nodeLine[n]].kind === 'ferry');
    const passed = new Set(p.opt.legs.flatMap(l => l.nodes.map(n => G.nodeCx[n])));
    const changes = new Set(p.opt.legs.flatMap((l, i) => i ? [G.nodeCx[p.opt.legs[i - 1].to], G.nodeCx[l.from]] : []));
    const typesOf = r => new Set(r.chips.map(c => G.chipType[c]));
    const out = (r, rule) => ({ a: p.a, b: p.b, opt: r, trap: false, few: null, rule });
    const tryRule = (rule, max) => { const r = search(G, p.a, p.b, null, 0, rule); return fine(r, max) ? out(r, rule) : null; };
    const order = shuffle(types);
    for (const type of order) {
      let res = null;
      if (type === 'ban') for (const c of shuffle(p.opt.chips)) {
        const kind = G.net.lines[G.chipLines[c][0]].kind;
        const storm = kind === 'cable';
        const ban = storm ? ['TF1', 'TF2', 'Vapur'] : [c];
        const story = kind === 'ferry' ? 'lodos' : storm ? 'firtina' : kind === 'metrobus' ? 'yol' : 'ariza';
        if ((res = tryRule({ type, chip: c, ban, story }))) break;
      }
      if (type === 'must') for (const c of shuffle(open.filter(c => !p.opt.chips.includes(c))).slice(0, 12))
        if ((res = tryRule({ type, chip: c, must: c }))) break;
      if (type === 'through') {
        // half the time a sight on the way (tourist guide), otherwise any station
        const sights = LANDMARKS.map(([n, s]) => [byName(n), s]).filter(([i]) => i >= 0 && usable(i) && !passed.has(i));
        if (sights.length && rng() < 0.5) for (const [cx, sight] of shuffle(sights)) { if ((res = tryRule({ type, cx, through: cx, sight }))) break; }
        if (!res) for (const cx of shuffle(G.net.complexes.map((c, i) => i).filter(i => usable(i) && !passed.has(i))).slice(0, 40))
          if ((res = tryRule({ type, cx, through: cx }))) break;
      }
      if (type === 'through2') {
        const sights = LANDMARKS.map(([n, s]) => [byName(n), s]).filter(([i]) => i >= 0 && usable(i));
        const pool = shuffle(sights);
        for (let i = 0; i < pool.length && !res; i++) for (let j = i + 1; j < pool.length && !res; j++) {
          if (passed.has(pool[i][0]) && passed.has(pool[j][0])) continue;
          res = tryRule({ type, cxs: [pool[i][0], pool[j][0]], through: [pool[i][0], pool[j][0]], sights: [pool[i][1], pool[j][1]] }, 30);
        }
      }
      if (type === 'avoid') for (const [n, ev] of shuffle(EVENTS)) {
        const cx = byName(n);
        if (cx < 0 || !usable(cx) || !changes.has(cx)) continue;
        if ((res = tryRule({ type, cx, avoid: [cx], event: ev }))) break;
      }
      // a station closed for works: trains pass without stopping (any change station of the fastest route)
      if (type === 'closed') for (const cx of shuffle([...changes].filter(usable)))
        if ((res = tryRule({ type, cx, avoid: [cx] }))) break;
      if (type === 'cross' && !side && cxSide(p.a) !== cxSide(p.b)) {
        const used = new Set();
        p.opt.legs.forEach(l => l.nodes.forEach((n, i) => { if (i && G.nodeSide[l.nodes[i - 1]] !== G.nodeSide[n]) used.add(CROSS[G.net.lines[l.line].kind]); }));
        const opts = [['deniz'], ['tunel'], ['kopru'], ['deniz', 'tunel']].filter(c => [...used].some(u => !c.includes(u)));
        for (const c of shuffle(opts)) if ((res = tryRule({ type, cross: c, story: c.length > 1 ? 'maraton' : c[0] }))) break;
      }
      if (type === 'rail' && p.opt.chips.some(c => c === 'Metrobüs' || c === 'Vapur')) res = tryRule({ type, ban: ['Metrobüs', 'Vapur'] });
      if (type === 'nometro' && p.opt.chips.some(c => G.chipType[c] === 0)) res = tryRule({ type, ban: open.filter(c => G.chipType[c] === 0) });
      if (type === 'kind' && p.opt.chips.some((c, i) => i && G.chipType[c] === G.chipType[p.opt.chips[i - 1]])) res = tryRule({ type, pair: 'kind' });
      if (type === 'kinds3' && typesOf(p.opt).size < 3) res = tryRule({ type, kinds: 3 });
      if (type === 'odd' && p.opt.chips.some(c => !(G.chipNum[c] % 2))) res = tryRule({ type, ban: open.filter(c => !(G.chipNum[c] % 2)) });
      if (type === 'asc') res = tryRule({ type, pair: 'asc', ban: open.filter(c => G.chipNum[c] == null) });
      if (type === 'walk') {
        const w = p.opt.legs.slice(1).reduce((s, l) => s + Math.round(l.walk), 0);
        for (const lim of [4, 6, 8, 10].filter(x => x < w).reverse()) if ((res = tryRule({ type, walk: lim }))) break;
      }
      if (type === 'round' && type === order[0]) {   // always possible (it picks its own pair), so only when drawn first
        // a round trip needs two stations with several lines each: it picks its own pair
        const multi = G.net.complexes.map((c, i) => i).filter(i => usable(i) && new Set(G.cxNodes[i].map(n => G.chipOf[G.nodeLine[n]])).size >= 2);
        for (let t = 0; t < 60 && !res; t++) {
          const a = multi[Math.floor(rng() * multi.length)], b = multi[Math.floor(rng() * multi.length)];
          if (a === b) continue;
          const there = best(G, a, b), back = there && best(G, b, a);
          if (!back || there.time < 15 || there.time > 40 || !clean(there)) continue;
          const r = bestRound(G, a, b);
          if (r && r.time - there.time - back.time >= 4 && r.time <= 110 && clean(r.go) && clean(r.ret))
            res = { a, b, opt: r, trap: false, few: null, rule: { type } };
        }
      }
      if (res) return res;
    }
    return null;
  }

  /* Randevu (rendezvous) mode: arrive in a target time, not the fastest. Different line sequences, by banning lines of
     the routes found so far; the target is one of the slower ones. */
  function alternatives(G, a, b, maxSearch = 40, rng = Math.random) {
    const seen = new Map(), q = [[]], tried = new Set(['']);
    for (let n = 0; q.length && n < maxSearch; n++) {
      const ban = q.shift();
      const r = search(G, a, b, null, 0, ban.length ? { ban } : {});
      if (!r) continue;
      const key = r.chips.join('>');
      if (!seen.has(key)) seen.set(key, r);
      if (ban.length < 3) for (const c of r.chips) {
        const nb = [...ban, c].sort(), k = nb.join();
        if (!tried.has(k)) { tried.add(k); q.push(nb); }
      }
    }
    // and routes that have to use some other line
    const used = new Set([...seen.values()].flatMap(r => r.chips));
    const others = G.chips.filter(c => !used.has(c) && G.chipLines[c].some(li => G.lineOpen[li])).sort();
    for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
    for (const c of others.slice(0, 16)) {
      const r = search(G, a, b, null, 0, { must: c });
      if (r && !seen.has(r.chips.join('>'))) seen.set(r.chips.join('>'), r);
    }
    return [...seen.values()];
  }
  function rendezvous(G, rng, p, side) {
    const onSide = r => !side || r.legs.every(l => l.nodes.every(n => G.net.complexes[G.nodeCx[n]].side === side));
    const ok = alternatives(G, p.a, p.b, 40, rng).filter(r => r.time >= p.opt.time + 7 && r.time <= p.opt.time + 35 && r.time <= 95 && r.chips.length <= 4 &&
      r.groupRide.every(x => x >= 2) && r.legs.every(l => new Set(l.nodes).size === l.nodes.length) && onSide(r));
    // a natural slower route: as few lines as the fastest one or one more, at most 3 when possible
    // ...and no crossing the Bosphorus to come back again
    const crossings = r => r.legs.reduce((s, l) => s + l.nodes.filter((n, i) => i && G.nodeSide[l.nodes[i - 1]] !== G.nodeSide[n]).length, 0);
    const need = G.net.complexes[p.a].side !== G.net.complexes[p.b].side ? 1 : 0;
    const pool = ok.filter(r => r.chips.length <= Math.max(3, p.opt.chips.length) && r.chips.length <= p.opt.chips.length + 1 && crossings(r) <= need &&
      new Set(r.chips).size === r.chips.length);   // no line twice (no detours up a cable car and back)
    if (!pool.length) return null;
    const tgt = pool[Math.floor(rng() * pool.length)];
    return { a: p.a, b: p.b, opt: p.opt, tgt, T: Math.round(tgt.time) };
  }
  /* Rendezvous points: full within TOL minutes of the target (rounded minutes), then 5 fewer per minute, at least 5. */
  function rdvPoints(T, time) {
    const d = Math.abs(Math.round(time) - T);
    return d <= TOL ? 100 : Math.max(5, 100 - 5 * (d - TOL));
  }

  return { build, search, best, fewest, explain, searchRound, explainRound, bestRound, pickPuzzle, pickPuzzles, points, constrain, RULE_TYPES, alternatives, rendezvous, rdvPoints, TOL, TYPE_TR, CROSS_TR, mulberry32, seedFrom, colors };
})();
if (typeof module !== 'undefined') module.exports = Engine;
