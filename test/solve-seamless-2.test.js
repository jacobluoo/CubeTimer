import { solveTest } from '../test-support/solves.js';
solveTest('seamless cube, half hidden, 3 turns/s', 2, { tps: 3, hide: 0.5, fused: true, blur: 1 }, true);
