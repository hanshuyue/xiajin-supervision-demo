import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

// 用全新目录模拟拉取代码，避免开发机的 .env.local 掩盖默认配置缺失。
const root = fileURLToPath(new URL('../', import.meta.url))
const shared = await readFile(join(root, '.env'), 'utf8')
const example = await readFile(join(root, '.env.example'), 'utf8')
const directory = await mkdtemp(join(tmpdir(), 'xiajin-map-config-'))
const names = ['VITE_AMAP_KEY', 'VITE_AMAP_SECURITY_CODE']
const inherited = names.map(name => [name, process.env[name]])
try {
  for (const name of names) delete process.env[name]
  await writeFile(join(directory, '.env'), shared)
  const defaults = loadEnv('development', directory, '')
  assert.ok(defaults.VITE_AMAP_KEY?.trim(), '共享地图 Key 未配置')
  assert.ok(defaults.VITE_AMAP_SECURITY_CODE?.trim(), '共享地图校验码未配置')
  const configuredNames = shared.split(/\r?\n/).filter(line => /^\s*[A-Za-z_][\w]*\s*=/.test(line)).map(line => line.split('=')[0].trim())
  assert.ok(configuredNames.every(name => names.includes(name)), '共享文件只能包含网页地图配置')
  await writeFile(join(directory, '.env.local'), example)
  const copied = loadEnv('development', directory, '')
  for (const name of names) assert.ok(copied[name] === defaults[name], '示例配置不应覆盖共享地图配置')
  await writeFile(join(directory, '.env.local'), 'VITE_AMAP_KEY=local-test-key\nVITE_AMAP_SECURITY_CODE=local-test-code\n')
  const overridden = loadEnv('development', directory, '')
  assert.ok(overridden.VITE_AMAP_KEY === 'local-test-key' && overridden.VITE_AMAP_SECURITY_CODE === 'local-test-code', '本机配置应优先')
  await writeFile(join(directory, '.env.local'), 'VITE_AMAP_KEY=\n')
  assert.ok(loadEnv('development', directory, '').VITE_AMAP_KEY === '', '应允许显式禁用真实地图')
  console.log('地图配置检查通过：全新拉取、示例复制、本机覆盖、显式禁用。')
} finally {
  for (const [name, value] of inherited) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  await rm(directory, { recursive: true, force: true })
}
