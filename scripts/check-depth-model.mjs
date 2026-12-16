import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const required = [
  ['public/models/onnx-community/depth-anything-v2-small/config.json', 38, '3aee5b9bc4f711ee885c2526d871f0c8c6c8c4b26b8e04253d0167f6a83264f5'],
  ['public/models/onnx-community/depth-anything-v2-small/preprocessor_config.json', 461, '03576db3c13dd0471fdf5f5e1428befcb95de063fe699879150b293dc9e0a2c6'],
  ['public/models/onnx-community/depth-anything-v2-small/onnx/model_quantized.onnx', 27258801, 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d'],
  ['public/runtime/onnxruntime-web/ort-wasm-simd-threaded.mjs', 24180, '5f2cd914554830762579c372d0211614c1e3f40ab3f6c0cfcf0900343229071d'],
  ['public/runtime/onnxruntime-web/ort-wasm-simd-threaded.wasm', 12942611, 'f4f290847a4df02d0b93cdbf39b4b0e71acefbe80573e7e6b9342a7abd7b290a'],
  ['public/runtime/onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs', 47389, '5959c6733039619c9af710d8e1bae8d6e84402787990637be987c2b1bd6c5fa9'],
  ['public/runtime/onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm', 23567050, 'e0c0c6d3e73d43b8a249972f8358f845b08cc16fec3c80efafdf8bed40366786'],
];

for (const [relativePath, expectedSize, expectedHash] of required) {
  const absolutePath = path.resolve(process.cwd(), relativePath);
  const metadata = await stat(absolutePath).catch(() => null);
  if (!metadata?.isFile() || metadata.size !== expectedSize) {
    throw new Error(`内置空间深度模型缺失或大小不正确: ${relativePath}`);
  }
  const digest = createHash('sha256').update(await readFile(absolutePath)).digest('hex');
  if (digest !== expectedHash) {
    throw new Error(`内置空间深度模型校验失败: ${relativePath}`);
  }
}

console.log('内置空间深度模型与WASM运行库校验通过');
