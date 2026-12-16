import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(await readFile(path.join(root, 'configs', 'chaojizhiti-sidecar.lock.json'), 'utf8'));
const target = process.platform === 'win32'
  ? process.arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc'
  : process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin';
const extension = process.platform === 'win32' ? '.exe' : '';
const binary = path.join(root, 'src-tauri', 'binaries', `chaojizhiti-${target}${extension}`);
const sandbox = path.join(root, 'tmp', `chaojizhiti-smoke-${process.pid}`);
const project = path.join(sandbox, 'real-code-project');
const runtime = path.join(sandbox, 'runtime-workspace', '.chaojizhiti');
const globalRoot = path.join(sandbox, 'global-workspace', '.chaojizhiti');
const globalKms = path.join(globalRoot, 'state', 'kms');
const managedSkills = path.join(globalRoot, 'state', 'managed-skills');
const runtimeHome = path.join(globalRoot, 'state', 'runtime-home');

const sha256 = filePath => new Promise((resolve, reject) => {
  const hash = createHash('sha256');
  const stream = createReadStream(filePath);
  stream.on('data', chunk => hash.update(chunk));
  stream.on('error', reject);
  stream.on('end', () => resolve(hash.digest('hex')));
});

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    server.close(error => error ? reject(error) : resolve(port));
  });
});

const waitForHealth = async (port, child) => {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`超级智体运行引擎在健康检查前退出：${child.exitCode}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(750) });
      if (response.ok) return response.status;
    } catch {
      // Server is still booting.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('超级智体运行引擎健康检查超时');
};

const openWebSocket = (port) => new Promise((resolve, reject) => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const timer = setTimeout(() => {
    socket.close();
    reject(new Error('超级智体 WebSocket 连接超时'));
  }, 5000);
  socket.addEventListener('open', () => {
    clearTimeout(timer);
    resolve(socket);
  }, { once: true });
  socket.addEventListener('error', () => {
    clearTimeout(timer);
    reject(new Error('超级智体 WebSocket 连接失败'));
  }, { once: true });
});

const waitForPath = async (target, child) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (existsSync(target)) return;
    if (child.exitCode !== null) throw new Error(`超级智体运行引擎提前退出：${child.exitCode}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`等待运行路径超时：${target}`);
};

const expectedDigest = lock.fork.binarySha256?.[path.basename(binary)];
if (!/^[0-9a-f]{64}$/.test(expectedDigest || '')) {
  throw new Error(`超级智体运行引擎缺少当前平台的 SHA-256 锁定值：${path.basename(binary)}`);
}
const binaryDigest = await sha256(binary);
if (binaryDigest !== expectedDigest) {
  throw new Error(`超级智体运行引擎 SHA-256 不匹配：${binaryDigest}`);
}

const capabilityRun = spawnSync(binary, [lock.fork.capabilityFlag], { encoding: 'utf8', windowsHide: true });
if (capabilityRun.status !== 0) {
  throw new Error(`定制能力命令失败，退出码 ${capabilityRun.status}: ${capabilityRun.stderr || ''}`);
}
const capabilities = JSON.parse((capabilityRun.stdout || '').trim());
if (
  capabilities.capability !== lock.fork.capabilityId
  || capabilities.schema !== lock.fork.capabilitySchema
  || capabilities.strictTurnKmsAllowlist !== true
) {
  throw new Error('定制能力标识不匹配');
}

await mkdir(project, { recursive: true });
await mkdir(runtime, { recursive: true });
await mkdir(managedSkills, { recursive: true });
await mkdir(globalKms, { recursive: true });
await mkdir(runtimeHome, { recursive: true });
await writeFile(path.join(project, 'project-marker.txt'), 'real project root\n');
const bundledSkills = path.join(root, 'src-tauri', 'resources', 'chaojizhiti', lock.version, 'skills');
if (existsSync(bundledSkills)) {
  await cp(bundledSkills, managedSkills, { recursive: true, force: true });
}
for (const hidden of ['.thclaws', '.chaojizhiti']) {
  if (existsSync(path.join(project, hidden))) throw new Error(`烟测项目预先存在 ${hidden}`);
}

const port = await freePort();
const childEnv = { ...process.env };
for (const key of Object.keys(childEnv)) {
  if (key.startsWith('THCLAWS_')) delete childEnv[key];
}
Object.assign(childEnv, {
  OPENAI_COMPAT_BASE_URL: 'http://127.0.0.1:1/v1',
  OPENAI_COMPAT_API_KEY: 'smoke-only',
  CHAOJIZHITI_RUNTIME_ROOT: runtime,
  CHAOJIZHITI_PROJECT_ROOT: project,
  CHAOJIZHITI_GLOBAL_KMS_ROOT: globalKms,
  CHAOJIZHITI_MANAGED_SKILLS_DIR: managedSkills,
  CHAOJIZHITI_CONFIG: path.join(runtime, 'settings.json'),
  HOME: runtimeHome,
  USERPROFILE: runtimeHome,
});
const child = spawn(binary, [
  '--serve', '--no-scheduler', '--bind', '127.0.0.1', '--port', String(port), '--model', 'oai/smoke-test',
], {
  cwd: project,
  windowsHide: true,
  stdio: 'ignore',
  env: childEnv,
});

let socket;
try {
  const status = await waitForHealth(port, child);
  // A health check alone does not create a chat worker. Exercise the same
  // WebSocket handshake as the desktop host so the session store is actually
  // initialized before checking its location.
  socket = await openWebSocket(port);
  socket.send(JSON.stringify({ type: 'frontend_ready' }));
  socket.send(JSON.stringify({ type: 'sessions_request' }));
  for (const hidden of ['.thclaws', '.chaojizhiti']) {
    if (existsSync(path.join(project, hidden))) {
      throw new Error(`真实代码项目根不应生成 ${hidden}`);
    }
  }
  if (!existsSync(path.join(runtime, 'settings.json'))) {
    throw new Error('私有运行根没有生成引擎 settings.json');
  }
  const sessions = path.join(runtime, 'state', 'sessions');
  await waitForPath(sessions, child);
  for (const nested of ['.thclaws', '.chaojizhiti']) {
    if (existsSync(path.join(runtime, nested))) {
      throw new Error(`私有运行根不应再次嵌套 ${nested}`);
    }
  }
  if (!existsSync(path.join(project, 'project-marker.txt'))) {
    throw new Error('真实代码项目根不可访问');
  }
  console.log(`超级智体运行引擎烟测通过：HTTP ${status}；代码项目零隐藏运行目录；${capabilities.capability}`);
} finally {
  socket?.close();
  child.kill();
  await Promise.race([
    new Promise(resolve => child.once('close', resolve)),
    new Promise(resolve => setTimeout(resolve, 2500)),
  ]);
  const stillRunning = child.exitCode === null && child.signalCode === null;
  await rm(sandbox, { recursive: true, force: true });
  if (stillRunning) throw new Error('超级智体运行引擎未在烟测后退出');
}
