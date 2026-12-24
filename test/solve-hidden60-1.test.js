import { solveTest } from '../test-support/solves.js';
solveTest('60% of frames hidden, 4 turns/s', 1, { tps: 4, hide: 0.6 }, false);
