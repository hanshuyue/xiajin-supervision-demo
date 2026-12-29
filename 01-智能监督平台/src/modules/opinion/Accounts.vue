<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue'
import { UiButton, UiModal, UiTag } from '@/design/ui'
import { collectionPlatforms, type CollectionStatus, type CollectionPlatform } from '@/types/opinion-collection'
import { getCollectionStatus, startPlatformLogin, importPlatformCookie, controlCollectionLogin, stopCollection } from '@/app/opinionCollector'

const cookieGuides: Record<CollectionPlatform, { url: string; keys: string }> = {
  dy: { url: 'https://www.douyin.com', keys: 'sessionid / sessionid_ss / LOGIN_STATUS' },
  wb: { url: 'https://m.weibo.cn 或 https://weibo.com', keys: 'SUB' },
  tieba: { url: 'https://tieba.baidu.com', keys: 'BDUSS / STOKEN / PTOKEN' },
  xhs: { url: 'https://www.xiaohongshu.com/explore', keys: 'web_session' },
}

const status = ref<CollectionStatus>()
const error = ref('')
const busy = ref(false)
const dialogPlatform = ref<CollectionPlatform>()
const jobId = ref('')
const dialogMode = ref<'relogin' | 'login' | 'cookie'>('login')
const resetProfileOnLogin = ref(false)
const cookieInput = ref('')
const dialog = computed(() => Boolean(dialogPlatform.value))
const job = computed(() => status.value?.tasks.find(t => t.id === jobId.value))
const active = computed(() => status.value?.tasks.find(t => ['running', 'waiting_login', 'stopping'].includes(t.state)))
const officialWindowOpen = computed(() => Boolean(job.value?.officialWindowOpen))
const readyCount = computed(() => collectionPlatforms.filter(p => status.value?.profiles?.[p.key]?.verification === 'ready').length)
const hasAnyProfile = computed(() => collectionPlatforms.some(p => status.value?.profiles?.[p.key]?.hasProfile))
const failedChecks = computed(() => (status.value?.checks || []).filter(c => !c.ok))
const connectionError = ref('')
const qr = ref('')
const qrError = ref('')
const batch = ref(false)
let qrStartedAt = 0
let timer: ReturnType<typeof setTimeout> | undefined
let enabled = false
let disposed = false
let refreshing = false

const platformName = (key?: string) => collectionPlatforms.find(p => p.key === key)?.name || ''

function latestVerifyError(key: CollectionPlatform) {
  if (state(key) === '已就绪') return ''
  const latest = status.value?.tasks.find(
    t => t.kind === 'login' && (t.accountAction === 'verify' || t.accountAction === 'cookie' || t.accountAction === 'window') && t.config.platforms.includes(key),
  )
  return latest?.state === 'failed' ? latest.error || '登录验证未通过，请重新登录。' : ''
}

function state(key: CollectionPlatform) {
  const running = status.value?.tasks.find(t => ['running', 'waiting_login', 'stopping'].includes(t.state) && t.config.platforms.includes(key))
  if (running) return running.accountAction === 'verify' ? '验证中' : running.accountAction === 'cookie' ? '导入验证中' : '登录中'
  const profile = status.value?.profiles?.[key]
  if (profile?.verification === 'ready') return '已就绪'
  if (profile?.verification === 'expired') return '登录已失效'
  return profile?.hasProfile ? '待验证' : '未登录'
}

function stateTone(key: CollectionPlatform): 'green' | 'red' | 'gold' | 'blue' | 'gray' {
  const current = state(key)
  if (current === '已就绪') return 'green'
  if (current === '登录已失效') return 'red'
  if (current === '待验证') return 'gold'
  if (current === '验证中' || current === '导入验证中' || current === '登录中') return 'blue'
  return 'gray'
}

function platformBusy(key: CollectionPlatform) {
  return Boolean(status.value?.tasks.some(t => ['running', 'waiting_login', 'stopping'].includes(t.state) && t.config.platforms.includes(key)))
}

function clearQr() {
  if (qr.value) URL.revokeObjectURL(qr.value)
  qr.value = ''
}

async function refresh() {
  if (refreshing || disposed) return
  refreshing = true
  try {
    const next = await getCollectionStatus()
    if (disposed) return
    status.value = next
    connectionError.value = ''
    if (dialog.value && job.value?.state === 'waiting_login' && job.value.accountAction === 'login' && !job.value.officialWindowOpen) {
      const requestedJob = jobId.value
      const response = await fetch(`/api/opinion-collector/accounts/qr?id=${encodeURIComponent(requestedJob)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
      if (disposed || !dialog.value || jobId.value !== requestedJob) return
      if (response.ok && response.headers.get('content-type')?.includes('image/png')) {
        const blob = await response.blob()
        if (!disposed && dialog.value && jobId.value === requestedJob) {
          clearQr()
          qr.value = URL.createObjectURL(blob)
          qrError.value = ''
        }
      } else {
        clearQr()
        qrError.value = job.value?.loginDiagnostic || (Date.now() - qrStartedAt >= 15000 ? '暂未取得官方二维码，请改用官方窗口登录或粘贴 Cookie 导入。' : '')
      }
    } else {
      clearQr()
      if (job.value?.officialWindowOpen) qrError.value = job.value.loginDiagnostic || ''
    }
  } catch (e) {
    if (dialog.value && job.value?.state === 'waiting_login' && !job.value.officialWindowOpen) {
      qrError.value = '二维码加载失败，请改用官方窗口登录或粘贴 Cookie 导入。'
    } else {
      connectionError.value = e instanceof Error ? e.message : '账号服务连接失败'
    }
  } finally {
    refreshing = false
  }
}

async function poll() {
  await refresh()
  if (enabled && !disposed) timer = setTimeout(poll, 2500)
}
function resume() { if (!enabled && !disposed) { enabled = true; void poll() } }
function pause() { enabled = false; clearTimeout(timer); clearQr() }
onMounted(resume)
onActivated(resume)
onDeactivated(pause)
onUnmounted(() => { disposed = true; batch.value = false; pause() })

async function begin(key: CollectionPlatform, action: 'login' | 'verify' | 'replace' | 'window') {
  if (busy.value || platformBusy(key)) return
  busy.value = true
  error.value = ''
  qrError.value = ''
  qrStartedAt = Date.now()
  clearQr()
  try {
    const created = await startPlatformLogin(key, action)
    jobId.value = created.id
    dialogMode.value = 'login'
    if (status.value) status.value.tasks = [created, ...status.value.tasks.filter(t => t.id !== created.id)]
    if (action !== 'verify') dialogPlatform.value = key
    await refresh()
  } catch (e) {
    const message = e instanceof Error ? e.message : '账号操作失败'
    await refresh()
    error.value = message
  } finally {
    busy.value = false
  }
}

function openCookieDialog(key: CollectionPlatform) {
  if (busy.value || platformBusy(key)) return
  dialogPlatform.value = key
  dialogMode.value = 'cookie'
  jobId.value = ''
  cookieInput.value = ''
  qrError.value = ''
  clearQr()
}

function openActiveProgress() {
  if (!active.value) return
  dialogPlatform.value = active.value.currentPlatform
  jobId.value = active.value.id
  dialogMode.value = active.value.accountAction === 'cookie' ? 'cookie' : 'login'
  void refresh()
}

function openReloginDialog(key: CollectionPlatform) {
  if (busy.value || platformBusy(key)) return
  dialogPlatform.value = key
  dialogMode.value = 'relogin'
  resetProfileOnLogin.value = false
  jobId.value = ''
  cookieInput.value = ''
  qrError.value = ''
  clearQr()
}

async function startWindowFromModal() {
  const key = dialogPlatform.value
  if (!key || busy.value) return
  await begin(key, resetProfileOnLogin.value ? 'replace' : 'window')
}

async function switchToCookieMode() {
  const key = dialogPlatform.value
  if (!key || busy.value) return
  if (job.value && ['running', 'waiting_login', 'stopping'].includes(job.value.state)) {
    busy.value = true
    try {
      if (job.value.state !== 'stopping') await stopCollection(job.value.id)
      await refresh()
    } catch (e) {
      qrError.value = e instanceof Error ? e.message : '切换失败，请重试'
      busy.value = false
      return
    } finally {
      busy.value = false
    }
  }
  dialogMode.value = 'cookie'
  jobId.value = ''
  cookieInput.value = ''
  qrError.value = ''
  clearQr()
}

async function submitCookie() {
  const key = dialogPlatform.value
  const raw = cookieInput.value.trim()
  if (!key || !raw || busy.value) return
  busy.value = true
  error.value = ''
  qrError.value = ''
  clearQr()
  try {
    const created = await importPlatformCookie(key, raw)
    cookieInput.value = ''
    jobId.value = created.id
    dialogMode.value = 'cookie'
    if (status.value) status.value.tasks = [created, ...status.value.tasks.filter(t => t.id !== created.id)]
    await refresh()
  } catch (e) {
    qrError.value = e instanceof Error ? e.message : 'Cookie 导入失败，请检查粘贴内容'
    await refresh()
  } finally {
    busy.value = false
  }
}

async function command(action: 'open_official' | 'confirm_login') {
  if (!job.value?.currentPlatform || busy.value) return
  busy.value = true
  try {
    if (action !== 'confirm_login') {
      clearQr()
      qrError.value = ''
      qrStartedAt = Date.now()
    }
    await controlCollectionLogin(job.value.id, job.value.currentPlatform, action)
    await refresh()
  } catch (e) {
    qrError.value = e instanceof Error ? e.message : '操作失败，请重试'
  } finally {
    busy.value = false
  }
}

async function close() {
  if (busy.value) return
  if (job.value && ['running', 'waiting_login', 'stopping'].includes(job.value.state)) {
    busy.value = true
    try {
      if (job.value.state !== 'stopping') await stopCollection(job.value.id)
    } catch (e) {
      error.value = e instanceof Error ? e.message : '停止失败'
      busy.value = false
      return
    } finally {
      busy.value = false
    }
  }
  dialogPlatform.value = undefined
  jobId.value = ''
  cookieInput.value = ''
  qrError.value = ''
  clearQr()
}

async function verifyAll() {
  if (batch.value) return
  batch.value = true
  try {
    for (const platform of collectionPlatforms) {
      if (disposed || !enabled) break
      if (!status.value?.profiles?.[platform.key]?.hasProfile) continue
      await begin(platform.key, 'verify')
    }
  } finally {
    batch.value = false
  }
}

const modalTitle = computed(() => {
  const name = platformName(dialogPlatform.value)
  if (!jobId.value && dialogMode.value === 'cookie') return `导入 ${name} Cookie`
  if (!jobId.value && dialogMode.value === 'relogin') return `更新 / 更换 ${name} 账号`
  return `登录 ${name}`
})
</script>

<template>
  <div class="accounts-page">
    <section class="accounts-bar">
      <div class="bar-meta">
        <span class="ready-pill" :class="{ all: readyCount === collectionPlatforms.length }">
          <i class="dot" />已就绪 {{ readyCount }} / {{ collectionPlatforms.length }}
        </span>
        <span class="bar-tip">支持直接弹出官方窗口登录，或粘贴日常浏览器 Cookie 快速生效。</span>
      </div>
      <div class="bar-actions">
        <UiButton v-if="hasAnyProfile" size="sm" :disabled="!status?.ready || busy || batch || !!active" @click="verifyAll">
          {{ batch ? '正在验证…' : '验证全部' }}
        </UiButton>
        <RouterLink to="/opinion/collection" class="go-collect">前往公开采集 →</RouterLink>
      </div>
    </section>

    <div v-if="error || connectionError" class="banner-error" role="alert">
      <span>{{ error || connectionError }}</span>
      <UiButton size="sm" @click="refresh">重新检查连接</UiButton>
    </div>

    <div v-else-if="status && !status.ready" class="banner-error" role="alert">
      <span>本机采集环境未就绪：{{ failedChecks.map(c => `${c.label}（${c.detail}）`).join('；') }}</span>
      <UiButton size="sm" @click="refresh">重新检查</UiButton>
    </div>

    <div v-if="active" class="banner-running" role="status">
      <span>
        <b>{{ platformName(active.currentPlatform) }}</b> ·
        {{
          active.kind !== 'login'
            ? '采集任务运行中，请结束后管理账号'
            : active.accountAction === 'verify'
              ? '正在验证登录状态…'
              : active.accountAction === 'cookie'
                ? '正在导入并校验 Cookie…'
                : '正在等待官方窗口登录…'
        }}
      </span>
      <UiButton
        v-if="active.kind === 'login' && active.accountAction !== 'verify'"
        size="sm"
        @click="openActiveProgress"
      >
        查看进度
      </UiButton>
    </div>

    <section class="account-grid" aria-label="平台账号状态">
      <article v-for="platform in collectionPlatforms" :key="platform.key" class="account-card">
        <header class="card-top">
          <span class="platform-icon">{{ platform.name.slice(0, 1) }}</span>
          <div class="card-title">
            <h3>{{ platform.name }}</h3>
            <small>
              {{ status?.profiles?.[platform.key]?.lastCheckedAt ? `最近验证：${status?.profiles?.[platform.key]?.lastCheckedAt}` : status?.profiles?.[platform.key]?.hasProfile ? '已保存本地资料，尚未验证' : '尚未登录' }}
            </small>
          </div>
          <UiTag :tone="stateTone(platform.key)">{{ state(platform.key) }}</UiTag>
        </header>

        <p v-if="latestVerifyError(platform.key)" class="card-error">{{ latestVerifyError(platform.key) }}</p>

        <footer class="card-actions">
          <template v-if="state(platform.key) === '已就绪'">
            <UiButton size="sm" :disabled="!status?.ready || busy || batch || platformBusy(platform.key)" @click="begin(platform.key, 'verify')">验证登录</UiButton>
            <UiButton size="sm" variant="ghost" :disabled="!status?.ready || busy || batch || platformBusy(platform.key)" @click="openReloginDialog(platform.key)">重新登录</UiButton>
          </template>
          <template v-else-if="state(platform.key) === '待验证'">
            <UiButton size="sm" variant="primary" :disabled="!status?.ready || busy || batch || platformBusy(platform.key)" @click="begin(platform.key, 'verify')">验证登录</UiButton>
            <UiButton size="sm" :disabled="!status?.ready || busy || batch || platformBusy(platform.key)" @click="openReloginDialog(platform.key)">重新登录</UiButton>
          </template>
          <template v-else>
            <UiButton size="sm" variant="primary" :disabled="!status?.ready || busy || batch || platformBusy(platform.key)" @click="begin(platform.key, 'window')">窗口登录</UiButton>
            <UiButton size="sm" :disabled="!status?.ready || busy || batch || platformBusy(platform.key)" @click="openCookieDialog(platform.key)">导入 Cookie</UiButton>
          </template>
        </footer>
      </article>
    </section>

    <UiModal :model-value="dialog" :title="modalTitle" :width="520" @update:model-value="value => { if (!value) close() }">
      <div class="login-dialog">
        <template v-if="!jobId && dialogMode === 'relogin' && dialogPlatform">
          <div class="relogin-choices">
            <button type="button" class="choice-card" :disabled="busy || !!active" @click="startWindowFromModal">
              <strong>弹出官方窗口登录</strong>
              <span>直接打开{{ platformName(dialogPlatform) }}官网窗口完成扫码、短信或安全验证。</span>
            </button>
            <button type="button" class="choice-card" :disabled="busy || !!active" @click="dialogMode = 'cookie'">
              <strong>粘贴 Cookie 快速导入</strong>
              <span>复制你常用 Chrome / Edge 中已登录的 Cookie，约 5 秒完成验证。</span>
            </button>
          </div>
          <label class="reset-check">
            <input v-model="resetProfileOnLogin" type="checkbox" />
            <span>先清空当前登录资料（更换为其他账号时勾选）</span>
          </label>
        </template>

        <template v-else-if="!jobId && dialogMode === 'cookie' && dialogPlatform">
          <div class="cookie-guide">
            <ol>
              <li>在日常 Chrome / Edge 登录 <code>{{ cookieGuides[dialogPlatform].url }}</code></li>
              <li>按 <code>F12</code> → <b>网络 (Network)</b> → 刷新 → 点任一官网请求 → 复制请求标头中的 <b>Cookie</b>（或右键“复制为 cURL”）</li>
              <li>粘贴到下方（需含 <code>{{ cookieGuides[dialogPlatform].keys }}</code>，仅存本机不上传）</li>
            </ol>
          </div>
          <textarea v-model="cookieInput" class="cookie-input" rows="5" aria-label="粘贴平台Cookie" :disabled="busy" placeholder="粘贴 Cookie: ... 或完整 cURL 或 JSON 数组" />
          <p v-if="qrError" class="card-error" role="status">{{ qrError }}</p>
          <div class="dialog-actions">
            <UiButton variant="primary" :disabled="busy || !cookieInput.trim()" @click="submitCookie">导入并验证</UiButton>
            <UiButton variant="ghost" :disabled="busy || !!active" @click="dialogPlatform && begin(dialogPlatform, 'window')">改用官方窗口登录</UiButton>
          </div>
        </template>

        <template v-else-if="job?.state === 'completed'">
          <div class="success-mark">✓</div>
          <h3>登录并验证成功，平台已就绪</h3>
          <p>可以关闭窗口并前往公开信息采集。</p>
        </template>

        <template v-else-if="job?.state === 'failed' || job?.state === 'stopped' || job?.state === 'interrupted'">
          <p class="card-error">{{ job.error || '本次登录未完成，请重试。' }}</p>
          <div class="dialog-actions">
            <UiButton variant="primary" :disabled="busy || !!active" @click="dialogPlatform && begin(dialogPlatform, 'window')">窗口登录</UiButton>
            <UiButton :disabled="busy || !!active" @click="dialogMode = 'cookie'; jobId = ''; qrError = ''">导入 Cookie</UiButton>
          </div>
        </template>

        <template v-else-if="job?.accountAction === 'cookie'">
          <div class="official-box">
            <strong>正在导入并校验 Cookie…</strong>
            <p>正在写入本机资料并向{{ platformName(dialogPlatform) }}确认会话是否有效，请稍候。</p>
          </div>
        </template>

        <template v-else-if="officialWindowOpen">
          <div class="official-box">
            <strong>官方浏览器窗口已打开</strong>
            <p>请在弹出的{{ platformName(dialogPlatform) }}官方窗口中完成登录或安全验证，进入首页后点击下方确认。</p>
            <small>请勿手动关闭该窗口；系统也会在检测到登录态后自动完成。</small>
          </div>
          <p v-if="job?.loginMessage" class="login-hint" role="status">{{ job.loginMessage }}</p>
          <p v-if="qrError" class="card-error" role="status">{{ qrError }}</p>
          <div class="dialog-actions">
            <UiButton v-if="job?.state === 'waiting_login'" size="sm" variant="primary" :disabled="busy" @click="command('confirm_login')">我已完成登录</UiButton>
            <UiButton size="sm" variant="ghost" :disabled="busy" @click="switchToCookieMode">改用导入 Cookie</UiButton>
          </div>
        </template>

        <template v-else>
          <div class="qr-box">
            <img v-if="qr" :src="qr" alt="平台官网登录二维码" @error="clearQr(); qrError = '二维码加载失败，请改用窗口登录或导入 Cookie。'" />
            <span v-else>{{ job?.accountAction === 'verify' ? '正在验证登录…' : qrError ? '二维码暂不可用' : '正在连接官方登录页…' }}</span>
          </div>
          <p v-if="qrError" class="card-error" role="status">{{ qrError }}</p>
          <div v-if="job?.state === 'waiting_login'" class="dialog-actions">
            <UiButton size="sm" variant="primary" :disabled="busy" @click="command('open_official')">打开官方窗口登录</UiButton>
            <UiButton size="sm" :disabled="busy" @click="switchToCookieMode">改用导入 Cookie</UiButton>
          </div>
        </template>
      </div>
      <template #footer>
        <UiButton :disabled="busy" @click="close">{{ job?.state === 'completed' ? '完成' : '取消' }}</UiButton>
      </template>
    </UiModal>
  </div>
</template>

<style scoped>
.accounts-page{display:flex;flex-direction:column;gap:16px}
.accounts-bar{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:12px 18px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-md);box-shadow:var(--shadow-1)}
.bar-meta{display:flex;align-items:center;gap:12px;flex-wrap:wrap;min-width:0}
.ready-pill{display:inline-flex;align-items:center;gap:7px;padding:4px 10px;border-radius:999px;font-size:13px;font-weight:600;background:var(--surface-2);color:var(--text-2);border:1px solid var(--line)}
.ready-pill .dot{width:7px;height:7px;border-radius:50%;background:var(--gold)}
.ready-pill.all{background:var(--ok-bg);color:var(--ok);border-color:var(--ok-line)}
.ready-pill.all .dot{background:var(--ok)}
.bar-tip{font-size:13px;color:var(--text-3)}
.bar-actions{display:flex;align-items:center;gap:12px}
.go-collect{font-size:13px;font-weight:600;color:var(--red);white-space:nowrap}
.go-collect:hover{color:var(--red-600)}
.banner-error,.banner-running{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 16px;border-radius:var(--r-sm);font-size:13px;line-height:1.6}
.banner-error{background:var(--risk-high-bg);border:1px solid var(--risk-high-line);color:var(--risk-high)}
.banner-running{background:var(--cream);border:1px solid var(--gold-line);color:var(--text-2)}
.account-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.account-card{display:flex;flex-direction:column;gap:14px;padding:18px 20px;background:var(--card-bg,var(--surface));border:1px solid var(--line);border-radius:var(--r-md);box-shadow:var(--shadow-1)}
.card-top{display:flex;align-items:center;gap:12px}
.platform-icon{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;color:var(--red);background:var(--red-50);border:1px solid var(--red-line);font-weight:700;font-size:16px;flex:none}
.card-title{flex:1;min-width:0}
.card-title h3{margin:0;font-size:16px;font-weight:700;line-height:1.35}
.card-title small{display:block;margin-top:3px;font-size:12px;color:var(--text-3)}
.card-error{margin:0;padding:8px 12px;border-radius:var(--r-sm);background:var(--risk-high-bg);border:1px solid var(--risk-high-line);color:var(--risk-high);font-size:12.5px;line-height:1.6;width:100%;text-align:left}
.card-actions{display:flex;align-items:center;gap:8px;padding-top:12px;border-top:1px solid var(--line)}
.login-dialog{text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px;padding:4px 0}
.relogin-choices{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:12px}
.choice-card{display:flex;flex-direction:column;gap:6px;padding:16px;text-align:left;background:var(--surface-2);border:1px solid var(--line-2);border-radius:var(--r-md);cursor:pointer;transition:border-color var(--dur),background var(--dur)}
.choice-card:hover:not(:disabled){border-color:var(--red-line);background:var(--red-25)}
.choice-card strong{font-size:14px;color:var(--text)}
.choice-card span{font-size:12.5px;color:var(--text-3);line-height:1.6}
.reset-check{align-self:flex-start;display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--text-2);cursor:pointer}
.cookie-guide,.official-box{width:100%;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-sm);background:var(--surface-2);display:grid;gap:8px;text-align:left;font-size:13px;line-height:1.7}
.cookie-guide ol{margin:0;padding-left:18px;display:grid;gap:6px}
.cookie-guide code{padding:1px 5px;border-radius:4px;background:var(--surface);font-size:12px}
.cookie-input{width:100%;box-sizing:border-box;border:1px solid var(--line-2);border-radius:var(--r-sm);padding:10px 12px;font-family:monospace;font-size:12px;background:var(--surface);color:var(--text);resize:vertical}
.dialog-actions{display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap}
.qr-box{width:220px;height:220px;border:1px solid var(--line);border-radius:var(--r-md);background:#fff;color:var(--text-3);display:grid;place-items:center;font-size:13px}
.qr-box img{max-width:200px;max-height:200px}
.login-hint{margin:0;font-size:13px;color:var(--text-2)}
.official-box small{color:var(--text-3);font-size:12px}
.success-mark{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;background:var(--ok-bg);color:var(--ok);border:1px solid var(--ok-line);font-size:28px;font-weight:700}
.login-dialog h3{margin:0;font-size:17px}
.login-dialog p{margin:0;font-size:13px;color:var(--text-2);line-height:1.7}
@media(max-width:860px){.account-grid,.relogin-choices{grid-template-columns:1fr}}
</style>
