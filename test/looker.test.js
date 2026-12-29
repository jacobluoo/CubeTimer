// Which finds of the detector are trusted, with stand-ins for the networks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { looker } from '../reader/model/looker.mjs';
import { OUT } from '../reader/model/nn.mjs';

const W = 64, H = 36, frame = new Uint8Array(W * H * 4).fill(120), at = (score, x = 10) => ({ x, y: 5, w: 20, h: 20, score });
const make = finds => { let i = 0; return looker({ detect: async () => finds[i++] ?? null, read: async (_, n) => new Float32Array(n * OUT).fill(0.1) }, W, H); };
const run = async (finds, need) => { const look = make(finds), out = []; for (let i = 0; i < finds.length; i++) out.push(!isNaN((await look(frame, need)).record[0])); return out; };

test('looker: before the solve a doubtful find, such as a hand, is not read', async () => assert.deepEqual(await run([at(0.7), at(0.85), at(0.95)], 0.9), [false, false, true]));
test('looker: a cube once found may be a little less sure, but not somewhere else', async () => assert.deepEqual(await run([at(0.95), at(0.75), at(0.6), at(0.95), at(0.75, 40)], 0.9), [true, true, false, true, false]));
test('looker: before the solve nothing is read from where the cube was', async () => assert.deepEqual(await run([at(0.95), null, null], 0.9), [true, false, false]));
test('looker: during the solve it stays as forgiving as it was', async () => assert.deepEqual(await run([at(0.55), null, at(0.5)], undefined), [true, true, true]));
test('looker: the networks get lime yellow as yellow, and the frame itself is left alone', async () => {
  const lime = new Uint8Array(W * H * 4); for (let i = 0; i < lime.length; i += 4) lime.set([203, 241, 129, 255], i); let got;
  await looker({ detect: async f => { got = [...f.slice(0, 4)]; return null; }, read: async () => {} }, W, H)(lime, 0.9);
  assert.equal(got[0], got[1]); assert.ok(got[2] < 40); assert.equal(got[3], 255); assert.deepEqual([...lime.slice(0, 4)], [203, 241, 129, 255]);
});
