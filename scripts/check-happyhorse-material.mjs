import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true },
});

try {
  const happyHorse = await server.ssrLoadModule('/src/components/video/happyhorse-material.ts');
  const runtimeConfig = await server.ssrLoadModule('/src/config/runtime.ts');

  assert.equal(runtimeConfig.FIXED_VIDEO_MATERIAL_ENDPOINT, 'https://model.jdcloud.com/joycreator/openApi');
  assert.equal(runtimeConfig.DEFAULT_RUNTIME_CONFIG.videoMaterialEndpoint, runtimeConfig.FIXED_VIDEO_MATERIAL_ENDPOINT);
  assert.equal(runtimeConfig.DEFAULT_RUNTIME_CONFIG.videoMaterialModel, 'HappyHorse-1.1');

  assert.deepEqual(happyHorse.resolveHappyHorseMode(0), { mode: 't2v', apiId: '200206', label: '文生视频' });
  assert.deepEqual(happyHorse.resolveHappyHorseMode(1), { mode: 'i2v', apiId: '200207', label: '图生视频' });
  assert.equal(happyHorse.resolveHappyHorseMode(2).apiId, '200208');
  assert.equal(happyHorse.resolveHappyHorseMode(9).apiId, '200208');
  assert.deepEqual(
    [...happyHorse.happyHorseRatiosForMode('t2v')],
    ['16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '5:4', '9:21', '21:9'],
  );
  assert.deepEqual([...happyHorse.happyHorseRatiosForMode('i2v')], []);
  assert.deepEqual(
    [...happyHorse.happyHorseRatiosForMode('r2v')],
    ['16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '5:4', '9:21', '21:9'],
  );

  const common = {
    prompt: 'A product rotates under studio light',
    modelName: 'HappyHorse-1.1',
    duration: 5,
    resolution: '720P',
    ratio: '16:9',
    watermark: false,
    seed: 42,
  };
  const t2v = happyHorse.buildHappyHorseRequest({ ...common, imageUrls: [] });
  assert.equal(t2v.apiId, '200206');
  assert.equal(t2v.params.ratio, '16:9');
  assert.equal(t2v.params.seed, 42);
  assert.equal('image_urls' in t2v.params, false);

  const randomSeedT2v = happyHorse.buildHappyHorseRequest({ ...common, seed: undefined, imageUrls: [] });
  assert.equal('seed' in randomSeedT2v.params, false);

  const i2v = happyHorse.buildHappyHorseRequest({
    ...common,
    imageUrls: ['https://example.com/first.png'],
  });
  assert.equal(i2v.apiId, '200207');
  assert.equal(i2v.params.image_urls, 'https://example.com/first.png');
  assert.equal('ratio' in i2v.params, false);

  const references = ['https://example.com/a.png', 'https://example.com/b.png'];
  const r2v = happyHorse.buildHappyHorseRequest({ ...common, imageUrls: references });
  assert.equal(r2v.apiId, '200208');
  assert.deepEqual(r2v.params.multi_model_url, references);
  assert.equal(r2v.params.ratio, '16:9');

  const compiledMentions = happyHorse.compileHappyHorsePromptMentions(
    '@图片1 保持主体，结合 @图片 2 的环境和 [Image 2] 的光线',
    2,
  );
  assert.equal(compiledMentions.prompt, '[Image 1] 保持主体，结合 [Image 2] 的环境和 [Image 2] 的光线');
  assert.deepEqual(compiledMentions.referencedIndexes, [1, 2]);
  assert.deepEqual(compiledMentions.invalidIndexes, []);

  const invalidMention = happyHorse.compileHappyHorsePromptMentions('使用 @图片3', 2);
  assert.deepEqual(invalidMention.invalidIndexes, [3]);
  assert.equal(invalidMention.prompt, '使用 @图片3');

  const remappedMention = happyHorse.remapHappyHorsePromptAfterImageRemoval(
    '让 @图片3 采用 [Image 2] 的颜色',
    1,
  );
  assert.equal(remappedMention.referencesRemovedImage, false);
  assert.equal(remappedMention.prompt, '让 @图片2 采用 [Image 1] 的颜色');
  assert.equal(
    happyHorse.remapHappyHorsePromptAfterImageRemoval('保持 @图片2 的主体', 2).referencesRemovedImage,
    true,
  );

  assert.deepEqual(
    happyHorse.detectHappyHorseMentionQuery('镜头跟随 @图', '镜头跟随 @图'.length),
    { start: 5, end: 7, query: '图' },
  );
  assert.equal(happyHorse.detectHappyHorseMentionQuery('镜头跟随 @图片1 ', '镜头跟随 @图片1 '.length), null);
  assert.equal(happyHorse.readHappyHorseSavePathError(''), '请先在“任务与结果”中选择视频保存路径，选择后才能生成视频');
  assert.equal(happyHorse.readHappyHorseSavePathError('  D:\\videos  '), '');

  const running = happyHorse.parseHappyHorseQuery({ result: { result: { taskStatus: 1 } } }, false);
  assert.equal(running.kind, 'running');

  const failed = happyHorse.parseHappyHorseQuery({
    result: { result: { taskStatus: 2, taskResults: [{ failReason: 'provider rejected' }] } },
  }, false);
  assert.equal(failed.kind, 'failed');
  assert.equal(failed.error, 'provider rejected');

  const resultPayload = {
    result: {
      result: {
        taskStatus: 4,
        taskResults: [{
          url: 'https://example.com/result.mp4',
          watermarkUrl: 'https://example.com/watermark.mp4',
        }],
      },
    },
  };
  assert.equal(happyHorse.parseHappyHorseQuery(resultPayload, false).videoUrl, 'https://example.com/result.mp4');
  assert.equal(happyHorse.parseHappyHorseQuery(resultPayload, true).videoUrl, 'https://example.com/watermark.mp4');

  const providerA = await happyHorse.createHappyHorseProviderIdentity(
    'https://model.jdcloud.com/joycreator/openApi/',
    'secret-a',
  );
  const providerAFullSubmit = await happyHorse.createHappyHorseProviderIdentity(
    'https://model.jdcloud.com/joycreator/openApi/submitTask',
    'secret-a',
  );
  const providerB = await happyHorse.createHappyHorseProviderIdentity(
    'https://model.jdcloud.com/joycreator/openApi',
    'secret-b',
  );
  assert.ok(providerA);
  assert.equal(providerA, providerAFullSubmit);
  assert.notEqual(providerA, providerB);

  console.log('HappyHorse material contract checks passed.');
} finally {
  await server.close();
}
