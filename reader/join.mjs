/** Join the two directions where they reach the same state at the same time; otherwise report both parts. */
export function join(fwd, bwd) {
  const back = new Map(); for (const n of bwd) if (!back.has(n.state) || back.get(n.state).total < n.total) back.set(n.state, n);
  let best = null;
  for (const f of fwd) {
    const b = back.get(f.state); // backward nodes run from b (earlier) to a (later)
    if (!b || f.a > b.a || b.b > f.b + 1.5) continue;
    if (!best || f.total + b.score > best.v) best = { v: f.total + b.score, f, b };
  }
  const f = best?.f ?? fwd[0], b = best?.b ?? bwd[0];
  if (best) return { joined: true, moves: [...f.moves, ...b.moves], start: f.moves, end: b.moves, startTo: f.b, endFrom: b.b };
  // If wrong paths overlap, trust each only up to the middle of the overlap.
  const cut = f.b > b.b ? (f.b + b.b) / 2 : null, start = cut === null ? f.moves : f.moves.filter(m => m.t < cut), end = cut === null ? b.moves : b.moves.filter(m => m.t >= cut);
  return { joined: false, moves: [...start, ...end], start, end, startTo: cut ?? f.b, endFrom: cut ?? b.b };
}
