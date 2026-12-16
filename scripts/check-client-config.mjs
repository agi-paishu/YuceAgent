import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { buildChaojizhitiEndpoint } = await server.ssrLoadModule('/src/utils/chaojizhiti-endpoint.ts');
  const { filterModelsForField, appendImageResolutionSuffix } = await server.ssrLoadModule('/src/utils/model-routing.ts');
  const { DEFAULT_RUNTIME_CONFIG } = await server.ssrLoadModule('/src/config/runtime.ts');
  assert.equal(buildChaojizhitiEndpoint(' https://gateway.example.com:9443/proxy/v1/ '), 'https://gateway.example.com:9443/proxy/v1');
  assert.equal(buildChaojizhitiEndpoint('http://127.0.0.1:3000/v1'), 'http://127.0.0.1:3000/v1');
  assert.equal(buildChaojizhitiEndpoint('https://secret@example.com/v1'), '');
  assert.deepEqual(filterModelsForField(['custom/text-v2'], 'textModel'), ['custom/text-v2']);
  assert.deepEqual(filterModelsForField(['custom/image-4K'], 'imageModel'), ['custom/image-4K']);
  assert.equal(appendImageResolutionSuffix('custom/image-4K', '2K'), 'custom/image-4K');
  assert.equal(appendImageResolutionSuffix('图片-旧模型', '4K'), '图片-旧模型-4K');
  for (const field of ['endpoint', 'apiKey', 'imageEndpoint', 'imageApiKey', 'videoApiKey']) {
    assert.equal(DEFAULT_RUNTIME_CONFIG[field], '');
  }
  console.log('自定义中转地址、模型 ID 和空凭据默认值校验通过');
} finally {
  await server.close();
}
