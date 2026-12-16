import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), '..');
const lockPath = path.join(root, 'configs', 'chaojizhiti-sidecar.lock.json');
const lock = JSON.parse(await readFile(lockPath, 'utf8'));
const verifyOnly = process.argv.includes('--verify-only');
const targetOverride = process.argv.find(value => value.startsWith('--target='))?.slice('--target='.length);

const resolveTarget = () => {
  if (targetOverride) return targetOverride;
  if (process.platform === 'win32' && process.arch === 'x64') return 'x86_64-pc-windows-msvc';
  if (process.platform === 'win32' && process.arch === 'arm64') return 'aarch64-pc-windows-msvc';
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'aarch64-apple-darwin';
  if (process.platform === 'darwin' && process.arch === 'x64') return 'x86_64-apple-darwin';
  throw new Error(`Unsupported sidecar target: ${process.platform}/${process.arch}`);
};

const target = resolveTarget();
const isWindowsTarget = target.includes('windows');
const extension = isWindowsTarget ? '.exe' : '';
const outputDir = path.join(root, 'src-tauri', 'binaries');
const outputPath = path.join(outputDir, `chaojizhiti-${target}${extension}`);
const patchPath = path.join(root, ...lock.fork.patch.split('/'));

const sha256 = async filePath => new Promise((resolve, reject) => {
  const hash = createHash('sha256');
  const stream = createReadStream(filePath);
  stream.on('data', chunk => hash.update(chunk));
  stream.on('error', reject);
  stream.on('end', () => resolve(hash.digest('hex')));
});

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    encoding: options.encoding,
    stdio: options.encoding ? undefined : 'inherit',
    windowsHide: true,
    cwd: options.cwd,
    env: options.env,
  });
  if (result.status !== 0) {
    const detail = options.encoding ? `${result.stdout || ''}${result.stderr || ''}`.trim() : '';
    throw new Error(`${command} ${args.join(' ')} failed (${result.status})${detail ? `: ${detail}` : ''}`);
  }
  return result;
};

const verifyBinary = async () => {
  if (!existsSync(outputPath)) throw new Error(`Missing sidecar: ${outputPath}`);
  const outputName = path.basename(outputPath);
  const expectedDigest = lock.fork.binarySha256?.[outputName];
  if (!/^[0-9a-f]{64}$/.test(expectedDigest || '')) {
    throw new Error(`超级智体运行引擎缺少当前平台的 SHA-256 锁定值：${outputName}`);
  }
  const outputDigest = await sha256(outputPath);
  if (outputDigest !== expectedDigest) {
    throw new Error(`超级智体运行引擎 SHA-256 不匹配：${outputDigest}`);
  }
  const version = run(outputPath, ['--version'], { encoding: 'utf8' });
  const versionText = `${version.stdout || ''}${version.stderr || ''}`.trim();
  if (!versionText.includes(lock.version.replace(/^v/, ''))) {
    throw new Error(`超级智体运行引擎版本不匹配：${versionText || '(empty)'}`);
  }

  const capability = run(outputPath, [lock.fork.capabilityFlag], { encoding: 'utf8' });
  let value;
  try {
    value = JSON.parse((capability.stdout || '').trim());
  } catch {
    throw new Error(`超级智体运行引擎缺少可解析的定制能力输出：${capability.stdout || capability.stderr || '(empty)'}`);
  }
  const required = {
    product: lock.product,
    engineVersion: lock.version.replace(/^v/, ''),
    upstreamCommit: lock.commit,
    schema: lock.fork.capabilitySchema,
    capability: lock.fork.capabilityId,
    runtimeRoot: true,
    projectRoot: true,
    runtimeReadOnlySandbox: true,
    managedSkills: true,
    globalKmsRoot: true,
    structuredTurnResources: true,
    strictTurnKmsAllowlist: true,
    brandedEnvironmentOnly: true,
    legacyEnvironmentAutoload: false,
    configEnvironment: 'CHAOJIZHITI_CONFIG',
    managedSkillsDirectoryEnvironment: 'CHAOJIZHITI_MANAGED_SKILLS_DIR',
  };
  for (const [key, expected] of Object.entries(required)) {
    if (value[key] !== expected) {
      throw new Error(`超级智体运行引擎能力不匹配：${key}=${JSON.stringify(value[key])}, expected ${JSON.stringify(expected)}`);
    }
  }
  console.log(`超级智体运行引擎校验通过：${target} | chaojizhiti ${lock.version} | ${value.capability}`);
};

const updateBuiltBinaryHash = async () => {
  const outputName = path.basename(outputPath);
  const outputDigest = await sha256(outputPath);
  lock.fork.binarySha256 = {
    ...(lock.fork.binarySha256 || {}),
    [outputName]: outputDigest,
  };
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`超级智体运行引擎 SHA-256 已锁定：${outputName} ${outputDigest}`);
};

if (verifyOnly) {
  await verifyBinary();
  process.exit(0);
}

await mkdir(outputDir, { recursive: true });

if (target === 'universal-apple-darwin') {
  if (process.platform !== 'darwin') throw new Error('Universal macOS sidecar must be built on macOS with lipo.');
  for (const component of ['aarch64-apple-darwin', 'x86_64-apple-darwin']) {
    run(process.execPath, [scriptPath, `--target=${component}`]);
  }
  const arm64Path = path.join(outputDir, 'chaojizhiti-aarch64-apple-darwin');
  const x64Path = path.join(outputDir, 'chaojizhiti-x86_64-apple-darwin');
  run('lipo', ['-create', arm64Path, x64Path, '-output', outputPath]);
  await chmod(outputPath, 0o755);
  await verifyBinary();
  process.exit(0);
}

if ((await sha256(patchPath)) !== lock.fork.patchSha256) {
  throw new Error(`定制补丁 SHA-256 不匹配：${lock.fork.patch}`);
}

const cacheRoot = path.join(root, 'tmp', 'chaojizhiti-engine', lock.version);
const archivePath = path.join(cacheRoot, lock.source.archive);
const buildRoot = path.join(cacheRoot, target);
const extractDir = path.join(buildRoot, 'source');
const cargoTargetDir = path.join(buildRoot, 'target');
await mkdir(cacheRoot, { recursive: true });

let download = !existsSync(archivePath);
if (!download) download = (await sha256(archivePath)) !== lock.source.sha256;
if (download) {
  const response = await fetch(lock.source.url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Source download failed: ${response.status} ${response.statusText}`);
  await writeFile(archivePath, Buffer.from(await response.arrayBuffer()));
}
const sourceDigest = await sha256(archivePath);
if (sourceDigest !== lock.source.sha256) {
  throw new Error(`Source SHA-256 mismatch: ${sourceDigest}`);
}

await rm(extractDir, { recursive: true, force: true });
await mkdir(extractDir, { recursive: true });
run('tar', ['-xzf', archivePath, '-C', extractDir]);
const roots = [];
for (const entry of await readdir(extractDir, { withFileTypes: true })) {
  if (entry.isDirectory() && existsSync(path.join(extractDir, entry.name, 'Cargo.toml'))) {
    roots.push(path.join(extractDir, entry.name));
  }
}
if (roots.length !== 1) throw new Error(`Expected one source root, found ${roots.length}`);
const sourceRoot = roots[0];

// The desktop project itself is a Git worktree and the extracted archive
// lives underneath it. Give the archive its own repository boundary so
// `git apply` can never walk upward and target the host checkout.
run('git', ['init', '--quiet'], { cwd: sourceRoot });
run('git', ['apply', '--check', patchPath], { cwd: sourceRoot });
run('git', ['apply', patchPath], { cwd: sourceRoot });
const sentinel = path.join(sourceRoot, 'crates', 'core', 'src', 'chaojizhiti.rs');
const patchedLock = await readFile(path.join(sourceRoot, 'Cargo.lock'), 'utf8');
if (!existsSync(sentinel)
  || !/name = "thclaws-core"\r?\nversion = "0\.97\.0"/.test(patchedLock)) {
  throw new Error('定制补丁未落入锁定源码目录，拒绝继续构建。');
}
run('cargo', [
  'build', '--release', '--locked', '-p', 'thclaws-core', '--features', 'gui', '--bin', 'thclaws', '--target', target,
], {
  cwd: sourceRoot,
  env: { ...process.env, CARGO_TARGET_DIR: cargoTargetDir },
});

const builtBinary = path.join(cargoTargetDir, target, 'release', `thclaws${extension}`);
if (!existsSync(builtBinary)) throw new Error(`Built sidecar missing: ${builtBinary}`);
await copyFile(builtBinary, outputPath);
if (!isWindowsTarget) await chmod(outputPath, 0o755);
await updateBuiltBinaryHash();
await verifyBinary();
