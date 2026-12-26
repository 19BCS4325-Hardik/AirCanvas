import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import { loadLayersModel } from '@tensorflow/tfjs-layers';

const read = (p) => readFileSync(new URL(p, import.meta.url));

test('exported model gives the same probabilities as Keras', async () => {
  const json = JSON.parse(read('../public/model/model.json'));
  const bin = read('../public/model/weights.bin');
  const ref = JSON.parse(read('../training/reference.json'));
  const model = await loadLayersModel({
    load: async () => ({
      modelTopology: json.modelTopology,
      weightSpecs: json.weightsManifest[0].weights,
      weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength),
    }),
  });
  const x = tf.tensor4d(ref.x.flat().map((v) => v / 255), [ref.x.length, 28, 28, 1]);
  const got = model.predict(x).dataSync();
  const t0 = performance.now();
  model.predict(tf.slice(x, [0], [1])).dataSync();
  console.log(`one prediction: ${(performance.now() - t0).toFixed(0)} ms`);
  const worst = Math.max(...ref.probs.flat().map((p, i) => Math.abs(p - got[i])));
  assert.ok(worst < 1e-3, `largest difference ${worst}`);
});
