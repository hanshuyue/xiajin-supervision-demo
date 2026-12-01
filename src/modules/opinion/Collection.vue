<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { Play, Square, RefreshCw, Download, Radio, CheckCircle2, ExternalLink } from 'lucide-vue-next'
import { UiButton, UiCard, UiTag, UiEmpty } from '@/design/ui'
import { controlCollectionLogin, getCollectionStatus, saveCollectionLoginSettings, startPlatformLogin, startCollection, stopCollection } from '@/app/opinionCollector'
import { collectionPlatforms, defaultLoginSettings, type CollectionLoginSettings, type CollectionPlatform, type CollectionStatus, type CollectionTask, type CollectedPost } from '@/types/opinion-collection'
import { localityHint, validateCollectionConfig, validateLoginSettings } from '@/engines/opinion-collection'
import { useOpinionStore } from '@/stores/opinion'
import { useSystemStore } from '@/stores/system'
import { towns } from '@/mock/geo'
import { downloadText } from '@/app/download'
import { toast } from '@/app/toast'

const store = useOpinionStore()
const system = useSystemStore()
const platforms = ref<CollectionPlatform[]>([])
const keywords = ref('夏津')
const maxNotes = ref(3)
const mode = ref<'test' | 'collect'>('test')
const continueOnError = ref(false)
const maxComments = ref(10)
const comments = ref(true)
try {
  const raw = localStorage.getItem('xiajin-collector-draft')
  if (raw) {
    const draft = JSON.parse(raw)
    const empty = Array.isArray(draft.platforms) && draft.platforms.length === 0
    const saved = validateCollectionConfig({ ...draft, platforms: empty ? ['dy'] : draft.platforms })
    platforms.value = empty ? [] : saved.platforms; keywords.value = saved.keywords.join('\n'); maxNotes.value = saved.maxNotes
    maxComments.value = saved.maxComments; comments.value = saved.comments
    mode.value = saved.mode || 'test'; continueOnError.value = saved.continueOnError || false
  }
} catch { /* Invalid drafts do not prevent manually selecting a platform. */ }
watch([platforms, keywords, maxNotes, maxComments, comments, mode, continueOnError], () => {
  try { localStorage.setItem('xiajin-collector-draft', JSON.stringify({ platforms: platforms.value, keywords: keywords.value.split(/[\n,，]/).map(k => k.trim()).filter(Boolean), maxNotes: maxNotes.value, maxComments: maxComments.value, comments: comments.value, mode: mode.value, continueOnError: continueOnError.value })) } catch { /* The form remains usable without storage. */ }
}, { deep: true })
const loginSettings = ref<CollectionLoginSettings>(JSON.parse(JSON.stringify(defaultLoginSettings)))
let settingsLoaded = false
const loginGuides: Record<CollectionPlatform, { scan: string; manual: string }> = {
  dy: { scan: '在抖音网页点击“登录”，选择扫码；用抖音 App 扫码并在手机确认。', manual: '在抖音网页登录窗口选择验证码登录，手机号、验证码均在平台官网填写。' },
  wb: { scan: '使用微博 App 扫描官方登录页二维码，并在手机确认。随后系统会检查采集使用的微博移动站会话。', manual: '在微博官方登录页选择短信或账号入口，完成登录及手机确认；系统会检查微博移动站会话。' },
  tieba: { scan: '在贴吧网页点击“登录”，按官方页面提示使用百度或贴吧 App 扫码并确认。', manual: '在百度官方登录窗口选择短信或账号入口，手机号、密码和验证码均在平台页面填写。' },
  xhs: { scan: '在小红书网页打开登录窗口，用小红书 App 扫码并在手机确认；完成后回到本页检查会话。', manual: '在小红书官方登录窗口选择手机验证码登录，手机号与验证码仅在平台官网填写；出现验证时自行处理。' },
}
const status = ref<CollectionStatus | null>(null)
const connectionError = ref('')
const busy = ref(false)
const actionMessage = ref('')
const actionError = ref('')
const refreshing = ref(false)
const taskId = ref('')
const search = ref('')
const locality = ref('all')
const onlyNew = ref(true)
const selected = ref<string[]>([])
const importTown = ref('')
const importVillage = ref('')
const detail = ref<CollectedPost | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
let polling = false
let pollGeneration = 0
let refreshPromise: Promise<void> | undefined
const stateLabels: Record<CollectionTask['state'], string> = { running: '采集中', waiting_login: '等待人工登录', stopping: '正在停止', completed: '已完成', failed: '存在异常', stopped: '已停止', interrupted: '服务重启中断' }
const platformName = (p: CollectionPlatform) => collectionPlatforms.find(x => x.key === p)?.name || p
const active = computed(() => status.value?.tasks.find(t => ['running', 'waiting_login', 'stopping'].includes(t.state)))
const unavailableReason = computed(() => connectionError.value ? '本机采集服务连接失败，请点击“检查连接”重试。' : !status.value ? '正在检查本机采集服务…' : !status.value.ready ? status.value.checks.filter(c => !c.ok).map(c => `${c.label}：${c.detail}`).join('；') : '')
const settingsDirty = computed(() => JSON.stringify(loginSettings.value) !== JSON.stringify(status.value?.loginSettings || defaultLoginSettings))
const activeLoginSettings = computed(() => active.value?.currentPlatform ? active.value.config.login?.[active.value.currentPlatform] || defaultLoginSettings[active.value.currentPlatform] : undefined)
const task = computed(() => status.value?.tasks.find(t => t.id === taskId.value) || status.value?.tasks[0])
const activeComments = computed(() => active.value?.results.reduce((sum, post) => sum + post.comments.length, 0) || 0)
const taskComments = computed(() => task.value?.results.reduce((sum, post) => sum + post.comments.length, 0) || 0)
const viewingHistory = computed(() => Boolean(active.value && task.value?.id !== active.value.id))
const taskInProgress = computed(() => Boolean(task.value && ['running', 'waiting_login', 'stopping'].includes(task.value.state)))
const latestStage = (item: CollectionTask) => item.logs[item.logs.length - 1]
const importedKeys = computed(() => new Set(store.posts.filter(p => p.collection).map(p => p.collection!.key)))
const results = computed(() => (task.value?.results || []).filter(p => {
  if (onlyNew.value && importedKeys.value.has(p.key)) return false
  if (locality.value !== 'all' && localityHint(p) !== locality.value) return false
  return !search.value.trim() || `${p.title} ${p.content}`.includes(search.value.trim())
}))
const selectedRows = computed(() => results.value.filter(p => selected.value.includes(p.key)))
const totalResults = computed(() => task.value?.results.length || 0)
const emptyResultTitle = computed(() => totalResults.value ? '暂无符合条件的采集结果' : taskInProgress.value ? task.value?.state === 'waiting_login' ? '等待平台登录，尚未取得正文' : '任务正在运行，尚未取得正文' : '本次任务未取得正文')
const emptyResultText = computed(() => totalResults.value ? `本任务已有 ${totalResults.value} 条正文，当前筛选未显示。可清除检索、属地和未导入筛选后查看。` : taskInProgress.value ? '请查看上方当前阶段和运行日志；运行中的 0 条不代表没有匹配内容。已取得的正文会陆续显示。' : task.value?.state === 'failed' ? '任务执行存在异常，请按运行日志中的错误检查登录、平台验证或连接后重试。' : task.value?.state === 'stopped' || task.value?.state === 'interrupted' ? '任务在取得正文前已停止或中断，可调整参数后重新测试。' : '可调整关键词重新测试，或切换历史任务查看已取得结果。')
watch(() => task.value?.results, rows => {
  if (detail.value) detail.value = rows?.find(row => row.key === detail.value!.key) || null
})

function refresh(): Promise<void> {
  if (refreshPromise) return refreshPromise
  refreshing.value = true
  refreshPromise = (async () => { try {
    const result = await getCollectionStatus()
    if (!disposed) {
      status.value = result; connectionError.value = ''
      if (!settingsLoaded && result.loginSettings) { loginSettings.value = JSON.parse(JSON.stringify(result.loginSettings)); settingsLoaded = true }
    }
  } catch (error) {
    if (!disposed) connectionError.value = error instanceof Error ? error.message : '采集服务未连接'
  } finally { refreshing.value = false; refreshPromise = undefined } })()
  return refreshPromise
}
async function poll(generation: number) {
  await refresh()
  if (!disposed && polling && generation === pollGeneration) timer = setTimeout(() => poll(generation), active.value ? 2500 : 10000)
}
function resumePolling() {
  if (disposed || polling) return
  polling = true
  void poll(++pollGeneration)
}
function pausePolling() { polling = false; pollGeneration++; clearTimeout(timer) }
function regainFocus() { if (polling) void refresh() }
onMounted(() => { resumePolling(); window.addEventListener('focus', regainFocus) })
onActivated(resumePolling)
onDeactivated(pausePolling)
onUnmounted(() => { disposed = true; pausePolling(); window.removeEventListener('focus', regainFocus) })
function rememberTask(created: CollectionTask) {
  if (status.value) status.value.tasks = [created, ...status.value.tasks.filter(t => t.id !== created.id)]
  taskId.value = created.id; selected.value = []; detail.value = null
}
async function refreshFresh() {
  // A poll started before a control request may carry an older task snapshot.
  if (refreshPromise) await refreshPromise
  await refresh()
}
async function createAndTrack(create: () => Promise<CollectionTask>, matches: (item: CollectionTask) => boolean) {
  const knownIds = new Set(status.value?.tasks.map(item => item.id))
  let created: CollectionTask
  try { created = await create() }
  catch (error) {
    actionMessage.value = '启动请求未返回成功，正在核对本机是否已建立任务…'
    await refreshFresh()
    const recovered = !connectionError.value && status.value?.tasks.find(item => !knownIds.has(item.id) && matches(item))
    if (!recovered) throw error
    // A timeout does not prove creation failed. Show the observed task without submitting twice.
    rememberTask(recovered)
    actionError.value = '启动响应未确认，但本机发现同参数的新任务，已切换显示；请核对任务状态，无需重复启动。'
    return recovered
  }
  rememberTask(created)
  await refreshFresh()
  if (!status.value?.tasks.some(item => item.id === created.id)) rememberTask(created)
  return created
}
async function waitForStop(id: string) {
  try { await stopCollection(id) }
  catch (error) { await refresh(); if (connectionError.value || active.value) throw error }
  for (let attempt = 0; attempt < 15; attempt++) {
    await refresh()
    if (connectionError.value) throw new Error('停止请求已发出，但连接中断；恢复连接后再启动测试')
    if (!active.value) return
    if (active.value.id !== id) throw new Error('另一个任务已启动，请检查当前任务后重试')
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('当前任务仍在停止，请等待停止完成后再测试')
}
async function start(onlyPlatforms?: CollectionPlatform[], runMode?: 'test' | 'collect') {
  if (busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    const config = validateCollectionConfig({ platforms: onlyPlatforms || platforms.value, keywords: keywords.value.split(/[\n,，]/).map(k => k.trim()).filter(Boolean), maxNotes: maxNotes.value, maxComments: maxComments.value, comments: comments.value, login: loginSettings.value, mode: runMode || mode.value, continueOnError: continueOnError.value })
    if (active.value) {
      if (!onlyPlatforms) throw new Error('请先停止当前任务，或点击某个平台的“停止后测试”')
      actionMessage.value = `正在停止当前任务，随后只测试 ${config.platforms.map(platformName).join('、')}…`
      await waitForStop(active.value.id)
    }
    actionMessage.value = `正在启动 ${config.platforms.map(platformName).join('、')}…`
    await saveCollectionLoginSettings(validateLoginSettings(loginSettings.value))
    await createAndTrack(() => startCollection(config), item => item.kind !== 'login' && JSON.stringify(item.config.platforms) === JSON.stringify(config.platforms) && JSON.stringify(item.config.keywords) === JSON.stringify(config.keywords) && item.config.maxNotes === config.maxNotes && item.config.maxComments === config.maxComments && item.config.comments === config.comments && (item.config.mode || 'collect') === (config.mode || 'collect'))
    system.log('opinion', '生成', '公开信息采集任务', `${config.platforms.map(platformName).join('、')}；关键词：${config.keywords.join('、')}`)
    toast(actionError.value ? '已显示本机新任务，请核对运行状态' : `${config.mode === 'test' ? '测试' : '采集'}已启动：${config.platforms.map(platformName).join('、')}`, actionError.value ? 'warn' : 'ok')
  } catch (error) { actionError.value = error instanceof Error ? error.message : '启动失败'; toast(actionError.value, 'warn') }
  finally { busy.value = false; actionMessage.value = '' }
}
async function saveLogins() {
  if (busy.value) return
  busy.value = true
  actionError.value = ''
  try { await saveCollectionLoginSettings(validateLoginSettings(loginSettings.value)); await refresh(); toast('各平台的登录设置已保存到本机', 'ok') }
  catch (error) { actionError.value = error instanceof Error ? error.message : '保存失败'; toast(actionError.value, 'warn') }
  finally { busy.value = false }
}
async function setupLogin(platform: CollectionPlatform) {
  if (busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    if (active.value) { actionMessage.value = `正在停止当前任务，随后检查 ${platformName(platform)} 登录…`; await waitForStop(active.value.id) }
    actionMessage.value = `正在启动 ${platformName(platform)} 登录检查…`
    await saveCollectionLoginSettings(validateLoginSettings(loginSettings.value))
    await createAndTrack(() => startPlatformLogin(platform), item => item.kind === 'login' && item.config.platforms.length === 1 && item.config.platforms[0] === platform)
    system.log('opinion', '生成', `${platformName(platform)}账号登录检查`, '仅验证账号会话，不采集内容')
    toast(actionError.value ? '已显示本机登录检查任务，请核对运行状态' : '登录检查已启动，请按本页提示在平台浏览器完成登录', actionError.value ? 'warn' : 'ok')
  } catch (error) { actionError.value = error instanceof Error ? error.message : '启动登录检查失败'; toast(actionError.value, 'warn') }
  finally { busy.value = false; actionMessage.value = '' }
}
async function stop() {
  if (!active.value || busy.value) return
  busy.value = true
  actionError.value = ''
  try { await stopCollection(active.value.id); await refreshFresh(); toast('已请求停止，正在保留已完成结果', 'ok') }
  catch (error) { await refreshFresh(); actionError.value = error instanceof Error ? error.message : '停止失败'; toast(actionError.value, 'warn') }
  finally { busy.value = false }
}
async function login(action: 'confirm_login' | 'reopen_login') {
  if (!active.value?.currentPlatform || busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    await controlCollectionLogin(active.value.id, active.value.currentPlatform, action)
    await refreshFresh()
    toast(action === 'confirm_login' ? '已请求检查会话，请等待任务状态更新' : '已请求重新打开登录页', 'ok')
  } catch (error) { await refreshFresh(); actionError.value = error instanceof Error ? error.message : '登录操作失败'; toast(actionError.value, 'warn') }
  finally { busy.value = false }
}
async function retryFailed() {
  if (!task.value?.failedPlatform || active.value || busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    const created = task.value.kind === 'login' ? await startPlatformLogin(task.value.failedPlatform) : await startCollection({ ...task.value.config, platforms: [task.value.failedPlatform], login: loginSettings.value })
    rememberTask(created)
    await refreshFresh()
    toast('已单独重试失败平台，原任务结果保留', 'ok')
  } catch (error) { await refreshFresh(); actionError.value = error instanceof Error ? error.message : '重试失败'; toast(actionError.value, 'warn') }
  finally { busy.value = false }
}
function loadTaskConfig() {
  if (!task.value || task.value.kind === 'login') return
  const c = task.value.config
  platforms.value = [...c.platforms]; keywords.value = c.keywords.join('\n'); maxNotes.value = c.maxNotes
  maxComments.value = c.maxComments; comments.value = c.comments; mode.value = c.mode || 'collect'; continueOnError.value = c.continueOnError || false
  toast('任务参数已载入，可调整平台和关键词后重新运行', 'ok')
}
function selectTask(id: string) { taskId.value = id; selected.value = []; detail.value = null; resetResultFilters() }
function resetResultFilters() { search.value = ''; locality.value = 'all'; onlyNew.value = false }
function toggleAll() {
  const selectable = results.value.filter(p => !importedKeys.value.has(p.key))
  selected.value = selectable.length && selectable.every(p => selected.value.includes(p.key)) ? [] : selectable.map(p => p.key)
}
function importSelected() {
  if (!selectedRows.value.length || !importTown.value) return
  let imported = 0
  for (const row of selectedRows.value) if (store.ingestCollectedPost(row, { town: importTown.value, village: importVillage.value.trim(), taskId: task.value!.id })) imported++
  selected.value = []
  toast(`已导入 ${imported} 条公开信息，可前往信息检索及苗头研判`, 'ok', { label: '查看信息', to: '/opinion/feed' })
}
function exportResults() {
  if (!task.value) return
  downloadText(`舆情采集结果-${task.value.id}.json`, JSON.stringify(task.value.results, null, 2), 'application/json;charset=utf-8')
  system.log('opinion', '导出', '公开信息采集结果', `${task.value.id}，${task.value.results.length} 条`)
}
</script>

<template>
  <div class="collection-page">
    <section class="collector-intro">
      <div><h2><Radio :size="20" />公开信息采集</h2><p>抖音、微博、贴吧、小红书 · 手动小批量采集 · 核对属地后导入研判</p></div>
      <UiButton :icon="RefreshCw" :loading="refreshing" @click="refresh">检查连接</UiButton>
    </section>
    <div v-if="connectionError" class="connection-error" role="alert">{{ connectionError }}</div>
    <section v-if="status" class="environment" aria-label="采集环境检查">
      <div v-for="check in status.checks" :key="check.label"><UiTag :tone="check.ok ? 'green' : 'gold'">{{ check.ok ? '已就绪' : '待准备' }}</UiTag><strong>{{ check.label }}</strong><span>{{ check.detail }}</span></div>
    </section>
    <div v-if="actionError" class="connection-error" role="alert">{{ actionError }}</div>
    <section class="run-status" aria-label="当前采集状态" role="status">
      <template v-if="actionMessage"><strong>{{ actionMessage }}</strong></template>
      <template v-else-if="active"><div class="active-summary"><strong>{{ active.currentPlatform ? platformName(active.currentPlatform) : active.config.platforms.map(platformName).join('、') }} · {{ stateLabels[active.state] }}</strong><p>当前任务：{{ active.startedAt }} · {{ active.config.platforms.map(platformName).join('、') }}<template v-if="active.kind !== 'login'"> · 搜索词：{{ active.config.keywords.join('、') }} · 每词最多 {{ active.config.maxNotes }} 条 · {{ active.config.comments && active.config.maxComments > 0 ? `每帖最多 ${active.config.maxComments} 条评论` : '不采集评论' }}</template></p><p v-if="active.kind !== 'login'" class="live-result-count" aria-label="当前任务实时结果">已取得 {{ active.results.length }} 条正文、{{ activeComments }} 条评论。{{ active.results.length ? '任务仍在处理，已取得内容可先查看。' : '等待平台返回正文，尚不能判断是否无匹配内容。' }}</p><p v-if="latestStage(active)" class="current-stage" aria-label="当前处理阶段">{{ latestStage(active)!.time.slice(11) }} · {{ latestStage(active)!.text }}</p><p>下方参数仅用于下一次任务。切换平台可点击该平台的“停止后测试”，原任务已取得的结果会保留。</p></div><div class="actions"><UiButton v-if="viewingHistory" :disabled="busy" @click="selectTask(active.id)">查看当前任务结果与日志</UiButton><UiButton :icon="Square" :disabled="busy || active.state === 'stopping'" @click="stop">停止当前任务</UiButton></div></template>
      <template v-else-if="unavailableReason"><strong>{{ unavailableReason }}</strong><UiButton :loading="refreshing" @click="refresh">重新检查连接</UiButton></template>
      <template v-else><strong>可以独立测试任意平台，无需先勾选。</strong><span>先填写关键词与数量，再点击对应平台的“单独测试”。</span></template>
    </section>
    <section v-if="active?.state === 'waiting_login'" class="login-panel" aria-label="人工登录确认" role="status">
      <h3>等待登录 {{ active.currentPlatform ? platformName(active.currentPlatform) : '' }}</h3>
      <p>{{ active.loginMessage || '请在弹出的采集浏览器里完成平台登录。浏览器会保留，最多等待 10 分钟。' }}</p>
      <p v-if="active.loginDiagnostic" class="task-error">最近检查结果：{{ active.loginDiagnostic }}</p>
      <p v-if="active.currentPlatform">本次方式：{{ activeLoginSettings?.method === 'manual' ? '短信／账号登录' : 'App 扫码登录' }} · 等待 {{ (activeLoginSettings?.timeoutSeconds || 600) / 60 }} 分钟。{{ activeLoginSettings?.method === 'manual' ? loginGuides[active.currentPlatform].manual : loginGuides[active.currentPlatform].scan }}</p>
      <p>扫码后请同时在手机上确认。验证码或滑块请自行处理。完成后点击下方按钮检查会话，未登录时会继续等待。</p>
      <div class="actions"><UiButton variant="primary" :loading="busy" @click="login('confirm_login')">我已登录，继续采集</UiButton><UiButton :disabled="busy" @click="login('reopen_login')">重新打开登录页</UiButton></div>
    </section>
      <UiCard title="测试与采集参数" subtitle="先调整参数，再点击下方任意平台的“单独测试”。勾选平台用于组合运行。">
        <form @submit.prevent="start()" class="task-form quick-parameters">
          <div class="selection-summary" role="status">{{ platforms.length ? `组合运行 ${platforms.length} 个平台：${platforms.map(platformName).join('、')}` : '可直接点击下方某个平台的“单独测试”；组合运行时再勾选平台。' }}</div>
          <label class="field">运行方式<select v-model="mode" aria-label="运行方式" :disabled="busy"><option value="test">测试采集</option><option value="collect">普通采集</option></select></label>
          <label class="field">监测关键词 <small>每行一个，最多 5 个</small><textarea v-model="keywords" rows="2" :disabled="busy" placeholder="夏津&#10;夏津 补贴&#10;夏津 村务公开" /></label>
          <div class="limits"><label class="field">每词每平台正文上限<input type="number" v-model.number="maxNotes" min="1" max="30" :disabled="busy" /></label><label class="field">每帖评论上限<input type="number" v-model.number="maxComments" min="0" max="20" :disabled="busy || !comments" /></label></div>
          <label class="checkbox-label"><input type="checkbox" v-model="comments" :disabled="busy" />采集公开一级评论</label>
          <label class="checkbox-label"><input type="checkbox" v-model="continueOnError" :disabled="busy" />某个平台失败后继续其他已选平台</label>
          <p class="form-note">首次使用需在平台浏览器登录。平台可能按整页返回，结果按数量上限保留。测试结果可预览、导出或人工导入；不会自动转线索。</p>
          <div class="actions"><UiButton type="submit" variant="primary" :icon="Play" :loading="busy" :disabled="!status?.ready || Boolean(connectionError) || Boolean(active) || !platforms.length || !keywords.trim()">{{ mode === 'test' ? '开始测试' : '开始采集' }}</UiButton><UiButton v-if="active" :icon="Square" :disabled="busy || active.state === 'stopping'" @click="stop">停止任务</UiButton></div>
        </form>
      </UiCard>
    <UiCard title="选择平台与独立测试" subtitle="“单独测试”仅运行对应平台，使用上方参数。有任务运行时，可停止后切换到任意平台。">
      <div class="platform-selection-tools"><UiButton size="sm" :disabled="busy" @click="platforms = collectionPlatforms.map(p => p.key)">全选平台</UiButton><UiButton size="sm" :disabled="busy" @click="platforms = []">清空选择</UiButton><span>{{ platforms.length ? `当前已选：${platforms.map(platformName).join('、')}` : '尚未选择平台；也可直接点击某个平台的单独测试。' }}</span></div>
      <div class="login-settings-grid">
        <section v-for="p in collectionPlatforms" :key="p.key" class="platform-login" :aria-label="`${p.name}登录设置`">
          <header><label class="checkbox-label"><input type="checkbox" v-model="platforms" :value="p.key" :aria-label="`选择采集平台${p.name}`" :disabled="busy" /><strong>{{ p.name }}</strong></label><UiTag :tone="status?.profiles?.[p.key]?.lastCheckedAt ? 'blue' : 'gray'">{{ status?.profiles?.[p.key]?.lastCheckedAt ? '有历史检查记录' : status?.profiles?.[p.key]?.hasProfile ? '已保存浏览器资料' : '尚未检查' }}</UiTag></header>
          <UiButton variant="primary" :disabled="busy || Boolean(unavailableReason)" :aria-label="active ? `停止后测试${p.name}` : `单独测试${p.name}`" @click="start([p.key], 'test')">{{ active ? '停止后测试' : '单独测试' }} {{ p.name }}</UiButton>
          <UiButton :disabled="busy || Boolean(unavailableReason)" :aria-label="active ? `停止后检查${p.name}登录` : `${p.name}登录或检查`" @click="setupLogin(p.key)">{{ active ? '停止后检查登录' : '登录／检查' }} {{ p.name }}</UiButton>
          <details class="login-options"><summary>登录方式与会话设置</summary>
          <label class="field">登录方式<select v-model="loginSettings[p.key].method" :aria-label="`${p.name}登录方式`" :disabled="busy"><option value="qrcode">App 扫码登录（推荐）</option><option value="manual">短信／账号登录（手动）</option></select></label>
          <p class="platform-guide">{{ loginSettings[p.key].method === 'qrcode' ? loginGuides[p.key].scan : loginGuides[p.key].manual }}</p>
          <label class="field">等待时间<select v-model.number="loginSettings[p.key].timeoutSeconds" :aria-label="`${p.name}登录等待时间`" :disabled="busy"><option :value="300">5 分钟</option><option :value="600">10 分钟</option><option :value="900">15 分钟</option></select></label>
          <label class="checkbox-label"><input v-model="loginSettings[p.key].reuseSession" type="checkbox" :aria-label="`${p.name}复用登录会话`" :disabled="busy" />优先检查并复用本机已有会话</label>
          </details>
          <small class="last-check">{{ status?.profiles?.[p.key]?.lastCheckedAt ? `上次检查：${status.profiles[p.key]!.lastCheckedAt}，当前有效性需重新检查` : '浏览器资料与其他平台独立保存' }}</small>

        </section>
      </div>
      <div class="login-save"><UiButton :disabled="busy || !status || Boolean(connectionError) || !settingsDirty" @click="saveLogins">保存登录设置</UiButton><span>{{ settingsDirty ? '设置有改动；登录或开始采集时也会自动保存。' : '设置已保存；关闭页面后仍保留。' }}</span></div>
    </UiCard>
      <UiCard title="采集任务与运行日志" subtitle="任务记录保存在本机，切换页面不会停止采集">
        <UiEmpty v-if="!status?.tasks.length" title="尚无采集任务" text="准备环境后，选择平台和关键词开始采集。" />
        <template v-else>
          <p v-if="viewingHistory" class="history-notice" role="status">正在查看历史任务（{{ task?.startedAt }}），下方日志和结果属于该记录。当前运行任务另列于页面顶部。<UiButton size="sm" @click="selectTask(active!.id)">返回当前任务</UiButton></p>
          <label class="field">任务记录<select aria-label="任务记录" :value="task?.id" @change="selectTask(($event.target as HTMLSelectElement).value)"><option v-for="item in status.tasks" :key="item.id" :value="item.id">{{ item.startedAt }} · {{ item.config.platforms.map(platformName).join('、') }} · {{ item.kind === 'login' ? '登录检查' : item.kind === 'test' ? '测试' : '采集' }} · {{ stateLabels[item.state] }}{{ item.kind === 'login' ? '' : ` · ${item.results.length} 条` }}</option></select></label>
          <div v-if="task" class="task-state"><UiTag :tone="task.state === 'completed' ? 'green' : task.state === 'failed' ? 'red' : 'blue'">{{ stateLabels[task.state] }}</UiTag><span>{{ task.currentPlatform ? `当前平台：${platformName(task.currentPlatform)}` : task.kind === 'login' ? '账号登录检查任务' : `已整理 ${totalResults} 条正文` }}</span></div>
          <p v-if="task?.error" class="task-error" role="alert">{{ task.error }}</p>
          <p v-if="task" class="task-parameters">{{ task.kind === 'login' ? '登录检查' : task.kind === 'test' ? '测试采集' : '普通采集' }} · {{ task.config.platforms.map(platformName).join('、') }}<template v-if="task.kind !== 'login'"> · 搜索词：{{ task.config.keywords.join('、') }} · 每词最多 {{ task.config.maxNotes }} 条 · {{ task.config.comments && task.config.maxComments > 0 ? `每帖最多 ${task.config.maxComments} 条评论` : '不采集评论' }}</template></p>
          <UiButton v-if="task && task.kind !== 'login'" size="sm" :disabled="busy" @click="loadTaskConfig">载入此任务参数再调整</UiButton>
          <UiButton v-if="task?.state === 'failed' && task.failedPlatform" size="sm" :disabled="busy || Boolean(active)" @click="retryFailed">重试失败平台（{{ platformName(task.failedPlatform) }}）</UiButton>
          <ol class="task-logs" aria-label="运行日志"><li v-for="(entry, i) in task?.logs" :key="i"><time>{{ entry.time.slice(11) }}</time><span>{{ entry.text }}</span></li></ol>
        </template>
      </UiCard>
    <UiCard title="采集结果待筛选" subtitle="搜索词不等于属地判定。请核对正文和原帖，为选中记录确认乡镇后导入。">
      <p v-if="task" class="result-summary" aria-label="所查看任务结果">{{ task.startedAt }} · {{ task.config.platforms.map(platformName).join('、') }} · {{ stateLabels[task.state] }} · 已取得 {{ totalResults }} 条正文、{{ taskComments }} 条评论；当前显示 {{ results.length }} 条<template v-if="taskInProgress">。任务仍在运行，正文与评论会继续更新。</template></p>
      <div class="result-toolbar"><input v-model="search" class="search-input" aria-label="检索采集结果" placeholder="检索标题或正文" /><select v-model="locality" aria-label="属地初筛"><option value="all">全部属地状态</option><option value="matched">正文提及夏津</option><option value="review">待核对属地</option></select><label class="checkbox-label"><input v-model="onlyNew" type="checkbox" />仅看未导入</label><UiButton size="sm" :icon="Download" :disabled="!totalResults" @click="exportResults">导出结果</UiButton></div>
      <div class="import-bar"><span>已选 {{ selectedRows.length }} 条</span><select v-model="importTown" aria-label="人工确认属地乡镇"><option value="">请选择确认属地</option><option value="county">夏津县（乡镇待核实）</option><option v-for="t in towns" :key="t.id" :value="t.id">{{ t.name }}</option></select><input v-model="importVillage" aria-label="村居名称" placeholder="村居（选填，须与选中内容一致）" /><UiButton variant="primary" size="sm" :icon="CheckCircle2" :disabled="!selectedRows.length || !importTown" @click="importSelected">确认属地并导入</UiButton></div>
      <template v-if="!results.length"><UiEmpty :title="emptyResultTitle" :text="emptyResultText" /><UiButton v-if="totalResults" size="sm" @click="resetResultFilters">清除结果筛选</UiButton></template>
      <div v-else class="tbl-wrap"><table class="tbl"><thead><tr><th><input type="checkbox" aria-label="全选当前结果" :checked="results.filter(p => !importedKeys.has(p.key)).length > 0 && results.filter(p => !importedKeys.has(p.key)).every(p => selected.includes(p.key))" @change="toggleAll" /></th><th>平台 / 时间</th><th>标题及正文摘要</th><th>属地初筛</th><th>评论</th><th>操作</th></tr></thead><tbody><tr v-for="row in results" :key="row.key"><td><input type="checkbox" v-model="selected" :value="row.key" :disabled="importedKeys.has(row.key)" :aria-label="`选择${row.title}`" /></td><td class="source-cell"><b>{{ platformName(row.platform) }}</b><small>{{ row.publishedAt || '发布时间待核实' }}</small></td><td class="content-cell"><button class="post-title" @click="detail = row">{{ row.title }}</button><p>{{ row.content.slice(0, 120) }}</p><small v-if="importedKeys.has(row.key)">已导入舆情池</small></td><td><UiTag :tone="localityHint(row) === 'matched' ? 'green' : 'gold'">{{ localityHint(row) === 'matched' ? '提及夏津' : '待核对' }}</UiTag></td><td>{{ row.comments.length }} 条已采集</td><td><a :href="row.url" target="_blank" rel="noopener noreferrer" class="original-link">原帖 <ExternalLink :size="12" /></a></td></tr></tbody></table></div>
      <section v-if="detail" class="post-preview"><header><strong>{{ detail.title }}</strong><UiButton size="sm" variant="ghost" @click="detail = null">收起详情</UiButton></header><p>{{ detail.content }}</p><h4>已采集公开评论（{{ detail.comments.length }} 条）</h4><ul><li v-for="comment in detail.comments" :key="comment.id"><small>{{ comment.author }} · {{ comment.time || '时间待核实' }}</small><p>{{ comment.text }}</p></li></ul><p v-if="!detail.comments.length" class="form-note">本次未取得评论。</p></section>
    </UiCard>
    <p class="collector-footnote">本机采集由独立安装的 MediaCrawler 提供。其许可证限非商业学习研究，客户交付需取得适用授权；遵守目标平台规则。真实采集记录独立标识，不自动关联演示线索。</p>
  </div>
</template>

<style scoped>
.collection-page{display:flex;flex-direction:column;gap:18px}.collector-intro{display:flex;justify-content:space-between;align-items:center;padding:20px 24px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-md)}h2{display:flex;align-items:center;gap:10px;font-size:20px;margin:0 0 6px}.collector-intro p,.form-note,.collector-footnote{color:var(--text-3);font-size:13px;line-height:1.7}.environment{display:flex;gap:14px;flex-wrap:wrap}.environment>div{display:flex;align-items:center;gap:8px;font-size:13px}.environment span{color:var(--text-3)}.collection-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.task-form{display:flex;flex-direction:column;gap:14px}fieldset{border:0;padding:0;margin:0}legend{font-size:14px;font-weight:600;margin-bottom:10px}.platform-options,.checkbox-label,.actions{display:flex;align-items:center;gap:12px}.platform-options label{display:flex;gap:6px;align-items:center;padding:8px 14px;background:var(--surface-2);border-radius:var(--r-sm)}.field{display:flex;flex-direction:column;gap:7px;font-size:14px}.field small{font-size:12px;color:var(--text-3)}input:not([type=checkbox]),textarea,select{border:1px solid var(--line-2);border-radius:var(--r-sm);padding:8px 10px;color:var(--text);background:var(--surface);font:inherit;min-width:0}textarea{resize:vertical}.limits{display:grid;grid-template-columns:1fr 1fr;gap:14px}.checkbox-label{font-size:13px;gap:6px}.task-state{display:flex;align-items:center;gap:10px;margin:14px 0;font-size:13px}.task-logs{list-style:none;padding:12px;margin:0;background:var(--surface-2);border-radius:var(--r-sm);max-height:290px;overflow:auto;min-height:170px}.task-logs li{display:flex;gap:12px;padding:7px 0;font-size:13px;line-height:1.6}.task-logs time{color:var(--text-3);flex-shrink:0}.connection-error,.task-error{padding:12px 16px;border:1px solid var(--risk-high-line);background:var(--risk-high-bg);color:var(--risk-high);border-radius:var(--r-sm);font-size:13px}.result-toolbar,.import-bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px}.search-input{flex:1;max-width:320px}.import-bar{background:var(--surface-2);padding:12px;border-radius:var(--r-sm);font-size:13px}.source-cell{min-width:130px}.source-cell b,.source-cell small{display:block}.source-cell small,.content-cell p,.content-cell small{font-size:12px;color:var(--text-3)}.content-cell{min-width:240px;max-width:520px}.post-title{font-weight:600;text-align:left;line-height:1.6;color:var(--text)}.post-title:hover,.original-link{color:var(--red)}.original-link{display:flex;align-items:center;gap:4px;white-space:nowrap}.post-preview{margin-top:18px;border:1px solid var(--line);border-radius:var(--r-sm);padding:18px}.post-preview header{display:flex;justify-content:space-between;align-items:center;gap:12px}.post-preview p{white-space:pre-wrap;font-size:14px;line-height:1.9;margin:12px 0}.post-preview ul{list-style:none;padding:0}.post-preview li{padding:10px 0;border-top:1px solid var(--line)}.post-preview small{color:var(--text-3)}@media(max-width:1100px){.collection-grid{grid-template-columns:1fr}.collector-intro{align-items:flex-start;gap:12px}.environment{flex-direction:column}}
</style>

<style scoped>
.active-summary{flex:1;min-width:240px}.current-stage,.live-result-count{font-weight:500}.history-notice,.result-summary{font-size:13px;line-height:1.8;color:var(--text-2);padding:12px;background:var(--surface-2);border-radius:var(--r-sm);margin:0 0 14px}.history-notice .ui-btn{margin-left:10px}.run-status{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:16px 20px;border:1px solid var(--line-2);border-radius:var(--r-sm);background:var(--surface-2);font-size:14px}.run-status p{font-size:13px;color:var(--text-2);margin:6px 0 0}.run-status span{color:var(--text-2)}.login-options{font-size:13px}.login-options summary{cursor:pointer;color:var(--text-2)}.login-options[open]{display:flex;flex-direction:column;gap:12px}.login-options .field{margin-top:12px}.quick-parameters{display:grid;grid-template-columns:1fr 1fr;align-items:start}.quick-parameters .selection-summary,.quick-parameters .form-note,.quick-parameters .actions{grid-column:1/-1}@media(max-width:700px){.quick-parameters{grid-template-columns:1fr}}.login-panel{padding:18px 22px;border:1px solid var(--gold-line);border-radius:var(--r-md);background:var(--cream)}.login-panel h3{margin:0 0 8px;font-size:17px}.login-panel p{font-size:14px;line-height:1.8;margin:8px 0;color:var(--text-2)}.login-panel .actions{margin-top:14px;flex-wrap:wrap}@media(max-width:700px){.collector-intro{flex-direction:column}.collector-intro h2{white-space:nowrap}.limits{grid-template-columns:1fr}}
.platform-selection-tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px;font-size:13px;color:var(--text-2)}.selection-summary{padding:12px;background:var(--surface-2);border-radius:var(--r-sm);font-size:14px}.task-parameters{font-size:13px;line-height:1.7;color:var(--text-2);margin:10px 0}.login-settings-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.platform-login{padding:16px;border:1px solid var(--line);border-radius:var(--r-sm);display:flex;flex-direction:column;gap:12px}.platform-login header{display:flex;align-items:center;justify-content:space-between;gap:8px}.platform-guide{font-size:13px;color:var(--text-2);line-height:1.7;min-height:66px}.last-check{color:var(--text-3);font-size:12px;line-height:1.6}.login-save{display:flex;align-items:center;gap:12px;margin-top:16px;font-size:13px;color:var(--text-3)}@media(max-width:1100px){.platform-selection-tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px;font-size:13px;color:var(--text-2)}.selection-summary{padding:12px;background:var(--surface-2);border-radius:var(--r-sm);font-size:14px}.task-parameters{font-size:13px;line-height:1.7;color:var(--text-2);margin:10px 0}.login-settings-grid{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.platform-guide{min-height:0}.login-save{flex-wrap:wrap}}
</style>
