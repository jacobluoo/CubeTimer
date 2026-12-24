import { solveTest } from '../test-support/solves.js';
solveTest('85% of frames hidden, 6 turns/s', 2, { tps: 6, hide: 0.85 }, false);
