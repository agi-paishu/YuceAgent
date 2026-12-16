import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'configs/ffmpeg-sidecar.lock.json'), 'utf8'));
const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify-only');

const argumentValue = name => {
  const inline = args.find(value => value.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : '';
};

const hostTarget = () => {
  const explicit = argumentValue('--target') || process.env.TAURI_ENV_TARGET_TRIPLE;
  if (explicit) return explicit;
  const result = spawnSync('rustc', ['-vV'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('无法读取 Rust host target');
  const match = String(result.stdout).match(/^host:\s*(.+)$/m);
  if (!match) throw new Error('Rust host target 格式无效');
  return match[1].trim();
};

const sha256 = filePath => new Promise((resolve, reject) => {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  stream.on('data', chunk => hash.update(chunk));
  stream.on('error', reject);
  stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
});

const verifyFile = async (filePath, expected) => {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size !== expected.size) return false;
  return await sha256(filePath) === expected.sha256;
};

const download = (url, target, redirects = 0) => new Promise((resolve, reject) => {
  if (redirects > 5) return reject(new Error('FFmpeg下载重定向次数过多'));
  const request = https.get(url, response => {
    if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
      response.resume();
      const next = new URL(response.headers.location, url).href;
      return resolve(download(next, target, redirects + 1));
    }
    if (response.statusCode !== 200) {
      response.resume();
      return reject(new Error(`FFmpeg下载失败：HTTP ${response.statusCode || 0}`));
    }
    const partial = `${target}.part`;
    const output = fs.createWriteStream(partial);
    response.pipe(output);
    output.on('finish', () => {
      output.close(() => {
        fs.renameSync(partial, target);
        resolve();
      });
    });
    output.on('error', reject);
  });
  request.on('error', reject);
});

const findArchiveRoot = (directory, expectedName) => {
  const direct = path.join(directory, expectedName);
  if (fs.existsSync(direct)) return direct;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const nested = findArchiveRoot(path.join(directory, entry.name), expectedName);
    if (nested) return nested;
  }
  return '';
};

const target = hostTarget();
const targetLock = lock.targets[target];
if (!targetLock) {
  throw new Error(`FFmpeg内置运行库尚未配置目标平台：${target}`);
}

const entries = [...Object.values(targetLock.binaries), ...Object.values(targetLock.notices)];
const outputsReady = (await Promise.all(entries.map(entry => verifyFile(path.join(root, entry.output), entry)))).every(Boolean);
if (outputsReady) {
  console.log(`FFmpeg内置运行库校验通过：${lock.version} | ${target}`);
  process.exit(0);
}
if (verifyOnly) {
  throw new Error('FFmpeg内置运行库缺失或哈希不匹配，请先运行 npm run ffmpeg:prepare');
}

const cacheRoot = path.join(root, 'tmp', 'ffmpeg-sidecar');
const resolvedCacheRoot = `${path.resolve(cacheRoot)}${path.sep}`;
const assertCachePath = candidate => {
  if (!path.resolve(candidate).startsWith(resolvedCacheRoot)) {
    throw new Error('FFmpeg缓存路径超出任务缓存目录，已停止文件操作');
  }
};
const archivePath = path.join(cacheRoot, lock.archive.fileName);
assertCachePath(archivePath);
fs.mkdirSync(cacheRoot, { recursive: true });
if (!await verifyFile(archivePath, lock.archive)) {
  fs.rmSync(archivePath, { force: true });
  fs.rmSync(`${archivePath}.part`, { force: true });
  console.log(`正在下载FFmpeg ${lock.version} Windows Essentials运行库…`);
  await download(lock.sourceUrl, archivePath);
}
if (!await verifyFile(archivePath, lock.archive)) {
  throw new Error('FFmpeg下载包大小或SHA-256校验失败');
}

const extractRoot = path.join(cacheRoot, `extract-${lock.version}-${target}`);
assertCachePath(extractRoot);
fs.rmSync(extractRoot, { recursive: true, force: true });
fs.mkdirSync(extractRoot, { recursive: true });
const extract = spawnSync('tar', ['-xf', archivePath, '-C', extractRoot], { stdio: 'inherit' });
if (extract.status !== 0) throw new Error('FFmpeg下载包解压失败');
const archiveRoot = findArchiveRoot(extractRoot, targetLock.archiveRoot);
if (!archiveRoot) throw new Error(`FFmpeg下载包缺少目录：${targetLock.archiveRoot}`);

for (const entry of entries) {
  const source = path.join(archiveRoot, entry.source);
  if (!await verifyFile(source, entry)) throw new Error(`FFmpeg源文件校验失败：${entry.source}`);
  const output = path.join(root, entry.output);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.copyFileSync(source, output);
}

const prepared = (await Promise.all(entries.map(entry => verifyFile(path.join(root, entry.output), entry)))).every(Boolean);
if (!prepared) throw new Error('FFmpeg内置运行库复制后校验失败');
console.log(`FFmpeg内置运行库准备完成：${lock.version} | ${target}`);
