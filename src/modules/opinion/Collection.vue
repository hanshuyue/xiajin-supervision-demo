<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { Play, Square, RefreshCw, Download, CheckCircle2, ExternalLink, FileText, RotateCcw, ChevronDown } from 'lucide-vue-next'
import { UiButton, UiCard, UiTag, UiEmpty, UiDrawer } from '@/design/ui'
import { getCollectionStatus, startCollection, stopCollection } from '@/app/opinionCollector'
import { collectionPlatforms, defaultLoginSettings, type CollectionLoginSettings, type CollectionPlatform, type CollectionStatus, type CollectionTask, type CollectedPost } from '@/types/opinion-collection'
import { localityHint, validateCollectionConfig } from '@/engines/opinion-collection'
import { useOpinionStore } from '@/stores/opinion'
import { useSystemStore } from '@/stores/system'
import { towns } from '@/mock/geo'
import { downloadText } from '@/app/download'
import { toast } from '@/app/toast'
import { collectionTopics, analyzeCollectedPost, collectedContentKey } from '@/engines/opinion-relevance'

const topic = ref('')
const keywordRegion = ref('夏津')
const relevanceFilter = ref('all')
const collapseDuplicates = ref(false)
const showLogs = ref(false)

function applyTopic() {
  const chosen = collectionTopics.find(t => t.key === topic.value)
  const region = keywordRegion.value.trim()
  if (!chosen || !region || region.length > 20 || /[,，\r\n]/.test(region)) return
  keywords.value = chosen.terms.map(term => `${region} ${term}`).join('\n')
}

const store = useOpinionStore()
const system = useSystemStore()
const platforms = ref<CollectionPlatform[]>([])
const keywords = ref('夏津')
const startDate = ref('')
const maxNotes = ref(0)
const mode = ref<'test' | 'collect'>('collect')
const continueOnError = ref(true)
const maxComments = ref(0)
const comments = ref(true)
const sleepSeconds = ref(5)
const strictRegion = ref(true)
const requireAllKeywords = ref(false)
const tiebaForumScan = ref(true)
let lastFiniteNotes = 10
let lastFiniteComments = 10

const unlimitedNotes = computed({
  get: () => maxNotes.value === 0,
  set: (value: boolean) => {
    if (value) {
      if (maxNotes.value > 0) lastFiniteNotes = maxNotes.value
      maxNotes.value = 0
    } else {
      maxNotes.value = lastFiniteNotes || 10
    }
  },
})

const unlimitedComments = computed({
  get: () => maxComments.value === 0,
  set: (value: boolean) => {
    if (value) {
      if (maxComments.value > 0) lastFiniteComments = maxComments.value
      maxComments.value = 0
    } else {
      maxComments.value = lastFiniteComments || 10
    }
  },
})

const platformOrder: CollectionPlatform[] = ['tieba', 'wb', 'dy', 'xhs']
const orderedPlatforms = (list: CollectionPlatform[]) => [...new Set(list)].sort((a, b) => platformOrder.indexOf(a) - platformOrder.indexOf(b))
const targetForumLabel = computed(() => `${(keywordRegion.value.trim() || '夏津').replace(/吧$/, '')}吧`)
const keywordCount = computed(() => keywords.value.split(/[\n,，]/).map(k => k.trim()).filter(Boolean).length)

try {
  const raw = localStorage.getItem('xiajin-collector-draft')
  if (raw) {
    const draft = JSON.parse(raw)
    const empty = Array.isArray(draft.platforms) && draft.platforms.length === 0
    const saved = validateCollectionConfig({ ...draft, platforms: empty ? ['dy'] : draft.platforms })
    topic.value = saved.topic || ''
    if (saved.region) keywordRegion.value = saved.region
    startDate.value = saved.startDate || ''
    platforms.value = empty ? [] : orderedPlatforms(saved.platforms)
    keywords.value = saved.keywords.join('\n')
    maxNotes.value = saved.maxNotes
    maxComments.value = saved.maxComments
    comments.value = saved.comments
    sleepSeconds.value = saved.sleepSeconds ?? 5
    strictRegion.value = draft.strictRegion === undefined ? true : Boolean(saved.strictRegion)
    requireAllKeywords.value = Boolean(saved.requireAllKeywords)
    tiebaForumScan.value = draft.tiebaForumScan === undefined ? true : Boolean(saved.tiebaForumScan)
    if (saved.maxNotes > 0) lastFiniteNotes = saved.maxNotes
    if (saved.maxComments > 0) lastFiniteComments = saved.maxComments
    mode.value = saved.mode || 'collect'
    continueOnError.value = draft.continueOnError === undefined ? true : Boolean(saved.continueOnError)
  }
} catch { /* Invalid drafts do not prevent manually selecting a platform. */ }

watch([platforms, keywords, keywordRegion, startDate, topic, maxNotes, maxComments, comments, sleepSeconds, strictRegion, requireAllKeywords, tiebaForumScan, mode, continueOnError], () => {
  try {
    localStorage.setItem('xiajin-collector-draft', JSON.stringify({
      topic: topic.value || undefined,
      region: keywordRegion.value.trim() || '夏津',
      strictRegion: strictRegion.value,
      requireAllKeywords: requireAllKeywords.value,
      tiebaForumScan: tiebaForumScan.value,
      startDate: startDate.value || undefined,
      platforms: platforms.value,
      keywords: keywords.value.split(/[\n,，]/).map(k => k.trim()).filter(Boolean),
      maxNotes: maxNotes.value,
      maxComments: maxComments.value,
      comments: comments.value,
      sleepSeconds: sleepSeconds.value,
      mode: mode.value,
      continueOnError: continueOnError.value,
    }))
  } catch { /* The form remains usable without storage. */ }
}, { deep: true })

const loginSettings = ref<CollectionLoginSettings>(JSON.parse(JSON.stringify(defaultLoginSettings)))
let settingsLoaded = false
const status = ref<CollectionStatus | null>(null)
const connectionError = ref('')
const busy = ref(false)
const actionMessage = ref('')
const actionError = ref('')
const refreshing = ref(false)
const taskId = ref('')
const search = ref('')
const locality = ref('all')
const onlyNew = ref(false)
const selected = ref<string[]>([])
const importTown = ref('')
const importVillage = ref('')
const detail = ref<CollectedPost | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
let polling = false
let pollGeneration = 0
let refreshPromise: Promise<void> | undefined

const stateLabels: Record<CollectionTask['state'], string> = {
  running: '采集中',
  waiting_login: '等待人工登录',
  stopping: '正在停止',
  completed: '已完成',
  failed: '存在异常',
  stopped: '已停止',
  interrupted: '服务重启中断',
}

const platformName = (p: CollectionPlatform) => collectionPlatforms.find(x => x.key === p)?.name || p
const readyCount = computed(() => collectionPlatforms.filter(p => status.value?.profiles?.[p.key]?.verification === 'ready').length)
const active = computed(() => status.value?.tasks.find(t => ['running', 'waiting_login', 'stopping'].includes(t.state)))
const unavailableReason = computed(() => {
  if (connectionError.value) return connectionError.value
  if (!status.value) return ''
  if (!status.value.ready) return status.value.checks.filter(c => !c.ok).map(c => `${c.label}：${c.detail}`).join('；')
  return ''
})
const collectionTasks = computed(() => status.value?.tasks.filter(t => t.kind !== 'login') || [])
const task = computed(() => collectionTasks.value.find(t => t.id === taskId.value) || collectionTasks.value[0])
const activeComments = computed(() => active.value?.results.reduce((sum, post) => sum + post.comments.length, 0) || 0)
const taskComments = computed(() => task.value?.results.reduce((sum, post) => sum + post.comments.length, 0) || 0)
const viewingHistory = computed(() => Boolean(active.value && task.value?.id !== active.value.id))
const taskInProgress = computed(() => Boolean(task.value && ['running', 'waiting_login', 'stopping'].includes(task.value.state)))
const latestStage = (item: CollectionTask) => item.logs[item.logs.length - 1]
const importedKeys = computed(() => new Set(store.posts.filter(p => p.collection).map(p => p.collection!.key)))
const taskRegion = computed(() => task.value?.config.region || '夏津')
const relevance = (post: CollectedPost) => analyzeCollectedPost(post, task.value?.config.keywords || [], taskRegion.value)

const advancedSummary = computed(() => {
  const parts = [
    maxNotes.value === 0 ? '正文不限' : `每词 ${maxNotes.value} 条`,
    !comments.value ? '不采评论' : maxComments.value === 0 ? '评论不限' : `每帖 ${maxComments.value} 评`,
    `间隔 ${sleepSeconds.value} 秒`,
  ]
  if (strictRegion.value) parts.push(`属地强过滤(${keywordRegion.value.trim() || '夏津'})`)
  if (tiebaForumScan.value) parts.push(`直扫${targetForumLabel.value}`)
  if (requireAllKeywords.value) parts.push('全词命中')
  return parts.join(' · ')
})

const results = computed(() => (task.value?.results || []).filter((p, index, rows) => {
  const assessment = relevance(p)
  if (relevanceFilter.value === 'priority' && !assessment.priority) return false
  if (relevanceFilter.value !== 'all' && relevanceFilter.value !== 'priority' && assessment.category !== relevanceFilter.value) return false
  if (collapseDuplicates.value && rows.findIndex(row => collectedContentKey(row) === collectedContentKey(p)) !== index) return false
  if (onlyNew.value && importedKeys.value.has(p.key)) return false
  if (locality.value !== 'all' && localityHint(p, taskRegion.value) !== locality.value) return false
  return !search.value.trim() || search.value.trim().toLocaleLowerCase().split(/\s+/).every(term => `${p.title} ${p.content} ${p.forumName || ''} ${p.comments.map(c => c.text).join(' ')}`.toLocaleLowerCase().includes(term))
}))

const selectedRows = computed(() => results.value.filter(p => selected.value.includes(p.key)))
const totalResults = computed(() => task.value?.results.length || 0)
const emptyResultTitle = computed(() => totalResults.value ? '暂无符合条件的采集结果' : taskInProgress.value ? task.value?.state === 'waiting_login' ? '等待平台登录，尚未取得正文' : '任务正在运行，尚未取得正文' : '本次任务未取得正文')
const emptyResultText = computed(() => totalResults.value ? `本任务已有 ${totalResults.value} 条正文，当前筛选未显示。可清除筛选后查看。` : taskInProgress.value ? '已取得的正文会实时显示在列表中。' : task.value?.state === 'failed' ? '任务存在异常，可展开运行日志排查后重试。' : '可调整平台或关键词后重新采集。')

watch(() => task.value?.results, rows => {
  if (detail.value) detail.value = rows?.find(row => row.key === detail.value!.key) || null
})

function refresh(): Promise<void> {
  if (refreshPromise) return refreshPromise
  refreshing.value = true
  refreshPromise = (async () => {
    try {
      const result = await getCollectionStatus()
      if (!disposed) {
        status.value = result
        connectionError.value = ''
        if (!settingsLoaded && result.loginSettings) {
          loginSettings.value = JSON.parse(JSON.stringify(result.loginSettings))
          settingsLoaded = true
        }
      }
    } catch (error) {
      if (!disposed) connectionError.value = error instanceof Error ? error.message : '采集服务未连接'
    } finally {
      refreshing.value = false
      refreshPromise = undefined
    }
  })()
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
  taskId.value = created.id
  selected.value = []
  detail.value = null
}

async function refreshFresh() {
  if (refreshPromise) await refreshPromise
  await refresh()
}

async function createAndTrack(create: () => Promise<CollectionTask>, matches: (item: CollectionTask) => boolean) {
  const knownIds = new Set(status.value?.tasks.map(item => item.id))
  let created: CollectionTask
  try {
    created = await create()
  } catch (error) {
    actionMessage.value = '启动请求未返回成功，正在核对本机是否已建立任务…'
    await refreshFresh()
    const recovered = !connectionError.value && status.value?.tasks.find(item => !knownIds.has(item.id) && matches(item))
    if (!recovered) throw error
    rememberTask(recovered)
    actionError.value = '启动响应未确认，但本机发现同参数的新任务，已切换显示；请核对任务状态，无需重复启动。'
    return recovered
  }
  rememberTask(created)
  await refreshFresh()
  if (!status.value?.tasks.some(item => item.id === created.id)) rememberTask(created)
  return created
}

async function start(onlyPlatforms?: CollectionPlatform[], runMode?: 'test' | 'collect') {
  if (busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    const config = validateCollectionConfig({
      topic: topic.value || undefined,
      region: keywordRegion.value.trim() || '夏津',
      strictRegion: strictRegion.value,
      requireAllKeywords: requireAllKeywords.value,
      tiebaForumScan: tiebaForumScan.value,
      startDate: startDate.value || undefined,
      platforms: orderedPlatforms(onlyPlatforms || platforms.value),
      keywords: keywords.value.split(/[\n,，]/).map(k => k.trim()).filter(Boolean),
      maxNotes: maxNotes.value,
      maxComments: maxComments.value,
      comments: comments.value,
      sleepSeconds: sleepSeconds.value,
      login: loginSettings.value,
      mode: runMode || mode.value,
      continueOnError: continueOnError.value,
    })
    if (active.value) throw new Error('请等待当前任务结束')
    const unready = config.platforms.filter(p => status.value?.profiles?.[p]?.verification !== 'ready')
    if (unready.length) throw new Error(`${unready.map(platformName).join('、')}尚未验证，请先前往平台账号管理`)
    if (config.mode === 'test') {
      config.maxNotes = config.maxNotes === 0 ? 3 : Math.min(config.maxNotes, 3)
      if (config.maxComments === 0) config.maxComments = 10
    }
    actionMessage.value = `正在启动 ${config.platforms.map(platformName).join('、')}…`
    await createAndTrack(
      () => startCollection(config),
      item =>
        item.kind !== 'login' &&
        JSON.stringify(item.config.platforms) === JSON.stringify(config.platforms) &&
        JSON.stringify(item.config.keywords) === JSON.stringify(config.keywords) &&
        item.config.maxNotes === config.maxNotes &&
        item.config.maxComments === config.maxComments &&
        item.config.comments === config.comments &&
        (item.config.sleepSeconds ?? 5) === (config.sleepSeconds ?? 5) &&
        item.config.startDate === config.startDate &&
        (item.config.mode || 'collect') === (config.mode || 'collect'),
    )
    system.log('opinion', '生成', '公开信息采集任务', `${config.platforms.map(platformName).join('、')}；关键词：${config.keywords.join('、')}`)
    toast(actionError.value ? '已显示本机新任务，请核对运行状态' : `${config.mode === 'test' ? '小量试采' : '采集'}已启动：${config.platforms.map(platformName).join('、')}`, actionError.value ? 'warn' : 'ok')
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : '启动失败'
  } finally {
    busy.value = false
    actionMessage.value = ''
  }
}

async function stop() {
  if (!active.value || busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    await stopCollection(active.value.id)
    await refreshFresh()
    toast('已请求停止，正在保留已完成结果', 'ok')
  } catch (error) {
    await refreshFresh()
    actionError.value = error instanceof Error ? error.message : '停止失败'
  } finally {
    busy.value = false
  }
}

async function retryFailed() {
  if (!task.value?.failedPlatform || active.value || busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    const created = await startCollection({ ...task.value.config, platforms: [task.value.failedPlatform], login: loginSettings.value })
    rememberTask(created)
    await refreshFresh()
    toast('已单独重试失败平台，原任务结果保留', 'ok')
  } catch (error) {
    await refreshFresh()
    actionError.value = error instanceof Error ? error.message : '重试失败'
  } finally {
    busy.value = false
  }
}

function selectTask(id: string) {
  taskId.value = id
  selected.value = []
  detail.value = null
  resetResultFilters()
}

function resetResultFilters() {
  relevanceFilter.value = 'all'
  collapseDuplicates.value = false
  search.value = ''
  locality.value = 'all'
  onlyNew.value = false
}

function toggleAll() {
  const selectable = results.value.filter(p => !importedKeys.value.has(p.key))
  selected.value = selectable.length && selectable.every(p => selected.value.includes(p.key)) ? [] : selectable.map(p => p.key)
}

function importSelected() {
  if (!selectedRows.value.length || !importTown.value) return
  let imported = 0
  for (const row of selectedRows.value) {
    if (store.ingestCollectedPost(row, { town: importTown.value, village: importVillage.value.trim(), taskId: task.value!.id })) imported++
  }
  selected.value = []
  toast(`已导入 ${imported} 条公开信息，可前往涉纪信息检索研判`, 'ok', { label: '查看信息', to: '/opinion/feed' })
}

function exportResults() {
  if (!task.value) return
  downloadText(`舆情采集结果-${task.value.id}.json`, JSON.stringify(task.value.results, null, 2), 'application/json;charset=utf-8')
  system.log('opinion', '导出', '公开信息采集结果', `${task.value.id}，${task.value.results.length} 条`)
}
</script>

<template>
  <div class="collection-page">
    <div v-if="status?.storageError" class="alert-bar" role="alert">
      <span>{{ status.storageError }}</span>
    </div>

    <div v-if="unavailableReason" class="alert-bar" role="alert">
      <span>{{ unavailableReason }}</span>
      <UiButton size="sm" :icon="RefreshCw" :loading="refreshing" @click="refresh">重新检查</UiButton>
    </div>

    <div v-if="actionError" class="alert-bar" role="alert">
      <span>{{ actionError }}</span>
    </div>

    <section v-if="actionMessage || active" class="run-banner" aria-label="当前采集状态" role="status">
      <template v-if="actionMessage">
        <strong>{{ actionMessage }}</strong>
      </template>
      <template v-else-if="active">
        <div class="active-summary">
          <div class="active-head">
            <UiTag tone="blue">{{ stateLabels[active.state] }}</UiTag>
            <strong>{{ active.currentPlatform ? platformName(active.currentPlatform) : active.config.platforms.map(platformName).join('、') }}</strong>
            <span v-if="active.kind !== 'login'" class="live-result-count" aria-label="当前任务实时结果">
              已取得 {{ active.results.length }} 条正文、{{ activeComments }} 条评论
            </span>
          </div>
          <p v-if="active.kind !== 'login'" class="active-meta">
            搜索词：{{ active.config.keywords.join('、') }} ·
            {{ active.config.maxNotes === 0 ? '正文不限' : `每词最多 ${active.config.maxNotes} 条` }} ·
            {{ !active.config.comments ? '不采评论' : active.config.maxComments === 0 ? '评论不限' : `每帖最多 ${active.config.maxComments} 条评论` }}
          </p>
          <p v-if="latestStage(active)" class="current-stage" aria-label="当前处理阶段">
            {{ latestStage(active)!.time.slice(11) }} · {{ latestStage(active)!.text }}
          </p>
        </div>
        <div class="run-actions">
          <UiButton v-if="viewingHistory" size="sm" :disabled="busy" @click="selectTask(active.id)">查看当前任务</UiButton>
          <UiButton size="sm" variant="danger" :icon="Square" :disabled="busy || active.state === 'stopping'" @click="stop">停止任务</UiButton>
        </div>
      </template>
    </section>

    <UiCard title="采集配置">
      <template #extra>
        <RouterLink to="/opinion/accounts" class="account-link">
          平台账号（{{ readyCount }}/{{ collectionPlatforms.length }} 就绪）→
        </RouterLink>
      </template>

      <form class="collect-form" @submit.prevent="start(undefined, 'collect')">
        <div class="platform-row" role="group" aria-label="选择采集平台">
          <label
            v-for="p in collectionPlatforms"
            :key="p.key"
            class="platform-chip"
            :class="{
              selected: platforms.includes(p.key),
              disabled: status?.profiles?.[p.key]?.verification !== 'ready',
            }"
          >
            <input
              v-model="platforms"
              type="checkbox"
              :value="p.key"
              :aria-label="`选择采集平台${p.name}`"
              :disabled="busy || status?.profiles?.[p.key]?.verification !== 'ready'"
            />
            <span class="chip-name">{{ p.name }}</span>
            <span class="chip-state" :class="{ ready: status?.profiles?.[p.key]?.verification === 'ready' }">
              {{ status?.profiles?.[p.key]?.verification === 'ready' ? '已就绪' : '未登录' }}
            </span>
          </label>
        </div>

        <div class="core-grid">
          <label class="field">
            <span>采集专题</span>
            <select v-model="topic" aria-label="采集专题" :disabled="busy" @change="applyTopic">
              <option value="">自定义关键词</option>
              <option v-for="item in collectionTopics" :key="item.key" :value="item.key">{{ item.name }}</option>
            </select>
          </label>

          <label class="field">
            <span>监测地域</span>
            <input
              v-model="keywordRegion"
              maxlength="20"
              aria-label="词包地域"
              placeholder="夏津或乡镇名"
              :disabled="busy"
              @change="topic && applyTopic()"
            />
          </label>

          <label class="field">
            <span>起始日期（选填）</span>
            <input v-model="startDate" type="date" aria-label="采集起始日期" :disabled="busy" />
          </label>
        </div>

        <label class="field">
          <span class="field-head">
            <span>监测关键词</span>
            <small>每行一个 · 当前 {{ keywordCount }} 个</small>
          </span>
          <textarea v-model="keywords" rows="3" :disabled="busy" placeholder="每行输入一个关键词，例如：&#10;夏津 补贴&#10;夏津 村务公开" />
        </label>

        <details class="advanced-box">
          <summary>
            <span class="adv-title"><ChevronDown :size="14" class="adv-arrow" />高级设置</span>
            <span class="adv-summary">{{ advancedSummary }}</span>
            <span v-if="platforms.includes('xhs') && sleepSeconds < 8" class="adv-warn">小红书建议间隔 ≥ 8 秒</span>
          </summary>

          <div class="adv-body">
            <div class="adv-numbers">
              <div class="field">
                <span class="field-head">
                  <span>每词正文上限</span>
                  <label class="inline-check"><input v-model="unlimitedNotes" type="checkbox" :disabled="busy" />不限</label>
                </span>
                <input v-model.number="maxNotes" type="number" min="0" :disabled="busy" />
              </div>

              <div class="field">
                <span class="field-head">
                  <span>每帖评论上限</span>
                  <label class="inline-check"><input v-model="unlimitedComments" type="checkbox" :disabled="busy || !comments" />不限</label>
                </span>
                <input v-model.number="maxComments" type="number" min="0" :disabled="busy || !comments" />
              </div>

              <label class="field">
                <span>请求间隔（秒）</span>
                <input v-model.number="sleepSeconds" type="number" min="1" max="60" step="0.5" aria-label="请求间隔秒数" :disabled="busy" />
              </label>
            </div>

            <div class="adv-checks">
              <label class="checkbox-label">
                <input v-model="strictRegion" type="checkbox" aria-label="采集期属地强过滤" :disabled="busy" />
                仅保留命中“{{ keywordRegion.trim() || '夏津' }}”属地内容（推荐）
              </label>
              <label class="checkbox-label">
                <input v-model="tiebaForumScan" type="checkbox" aria-label="贴吧直扫本地吧" :disabled="busy" />
                贴吧顺带直扫「{{ targetForumLabel }}」最新帖
              </label>
              <label class="checkbox-label">
                <input v-model="requireAllKeywords" type="checkbox" aria-label="严格命中组合词" :disabled="busy" />
                要求正文同时命中组合词全部词汇
              </label>
              <label class="checkbox-label">
                <input v-model="comments" type="checkbox" :disabled="busy" />
                采集公开一级评论
              </label>
              <label class="checkbox-label">
                <input v-model="continueOnError" type="checkbox" :disabled="busy" />
                单平台失败后继续采集其他平台
              </label>
            </div>
          </div>
        </details>

        <div class="form-footer">
          <span class="footer-hint" role="status">
            {{ platforms.length ? `采集顺序：${orderedPlatforms(platforms).map(platformName).join(' → ')}` : '请先勾选至少 1 个已就绪平台' }}
          </span>
          <div class="footer-actions">
            <UiButton :disabled="!status?.ready || !!active || busy || !platforms.length || !keywords.trim()" @click="start(undefined, 'test')">
              小量试采
            </UiButton>
            <UiButton
              type="submit"
              variant="primary"
              :icon="Play"
              :loading="busy"
              :disabled="!status?.ready || Boolean(connectionError) || Boolean(active) || !platforms.length || !keywords.trim()"
            >
              开始采集
            </UiButton>
          </div>
        </div>
      </form>
    </UiCard>

    <UiCard title="采集结果">
      <template #extra>
        <div v-if="collectionTasks.length" class="result-head-tools">
          <select aria-label="任务记录" class="task-select" :value="task?.id" @change="selectTask(($event.target as HTMLSelectElement).value)">
            <option v-for="item in collectionTasks" :key="item.id" :value="item.id">
              {{ item.startedAt }} · {{ item.config.platforms.map(platformName).join('、') }} · {{ stateLabels[item.state] }} · {{ item.results.length }} 条
            </option>
          </select>
          <UiTag v-if="task" :tone="task.state === 'completed' ? 'green' : task.state === 'failed' ? 'red' : 'blue'">
            {{ stateLabels[task.state] }}
          </UiTag>
          <span v-if="task" class="count-meta">{{ totalResults }} 正文 / {{ taskComments }} 评论</span>
          <UiButton v-if="task?.state === 'failed' && task.failedPlatform" size="sm" :icon="RotateCcw" :disabled="busy || Boolean(active)" @click="retryFailed">
            重试{{ platformName(task.failedPlatform) }}
          </UiButton>
          <UiButton size="sm" variant="ghost" :icon="FileText" @click="showLogs = !showLogs">
            {{ showLogs ? '收起日志' : '运行日志' }}
          </UiButton>
          <UiButton v-if="totalResults" size="sm" :icon="Download" @click="exportResults">导出</UiButton>
        </div>
      </template>

      <UiEmpty v-if="!collectionTasks.length" title="尚无采集记录" text="在上方勾选平台并设置关键词，点击「开始采集」即可获取公开信息。" />

      <template v-else>
        <div v-if="viewingHistory" class="history-notice" role="status">
          <span>正在查看历史任务（{{ task?.startedAt }}）</span>
          <UiButton size="sm" @click="selectTask(active!.id)">返回当前任务</UiButton>
        </div>

        <div v-if="task?.error" class="alert-bar task-alert" role="alert">
          <span>{{ task.error }}</span>
        </div>

        <ol v-if="showLogs" class="task-logs" aria-label="运行日志">
          <li v-for="(entry, i) in task?.logs" :key="i">
            <time>{{ entry.time.slice(11) }}</time>
            <span>{{ entry.text }}</span>
          </li>
          <li v-if="!task?.logs?.length" class="empty-log">暂无运行日志</li>
        </ol>

        <div class="result-toolbar">
          <input v-model="search" class="search-input" aria-label="检索采集结果" placeholder="检索标题或正文" />
          <select v-model="relevanceFilter" aria-label="相关性与信息分类">
            <option value="all">全部信息</option>
            <option value="priority">涉及夏津且含问题词</option>
            <option v-for="kind in ['问题反映待核实', '工作宣传相关', '通报相关', '报道相关', '一般信息', '地域待核对']" :key="kind" :value="kind">
              {{ kind }}
            </option>
          </select>
          <select v-model="locality" aria-label="属地初筛">
            <option value="all">全部属地</option>
            <option value="matched">正文提及夏津</option>
            <option value="review">待核对属地</option>
          </select>
          <label class="checkbox-label"><input v-model="collapseDuplicates" type="checkbox" />去重</label>
          <label class="checkbox-label"><input v-model="onlyNew" type="checkbox" />仅未导入</label>
        </div>

        <div v-if="selectedRows.length" class="import-bar">
          <strong>已选 {{ selectedRows.length }} 条</strong>
          <select v-model="importTown" aria-label="人工确认属地乡镇">
            <option value="">请选择确认属地乡镇</option>
            <option value="county">夏津县（乡镇待核实）</option>
            <option v-for="t in towns" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
          <input v-model="importVillage" class="village-input" aria-label="村居名称" placeholder="村居名称（选填）" />
          <UiButton variant="primary" size="sm" :icon="CheckCircle2" :disabled="!importTown" @click="importSelected">确认属地并导入</UiButton>
        </div>

        <template v-if="!results.length">
          <UiEmpty :title="emptyResultTitle" :text="emptyResultText">
            <UiButton v-if="totalResults" size="sm" @click="resetResultFilters">清除结果筛选</UiButton>
          </UiEmpty>
        </template>

        <div v-else class="tbl-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th class="col-check">
                  <input
                    type="checkbox"
                    aria-label="全选当前结果"
                    :checked="results.filter(p => !importedKeys.has(p.key)).length > 0 && results.filter(p => !importedKeys.has(p.key)).every(p => selected.includes(p.key))"
                    @change="toggleAll"
                  />
                </th>
                <th>平台 / 时间</th>
                <th>标题及正文摘要</th>
                <th class="col-nowrap">属地初筛</th>
                <th class="col-nowrap">评论</th>
                <th class="col-nowrap">原帖</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in results" :key="row.key">
                <td>
                  <input
                    v-model="selected"
                    type="checkbox"
                    :value="row.key"
                    :disabled="importedKeys.has(row.key)"
                    :aria-label="`选择${row.title}`"
                  />
                </td>
                <td class="source-cell">
                  <b>{{ platformName(row.platform) }}<template v-if="row.forumName"> · {{ row.forumName }}</template></b>
                  <small>{{ row.publishedAt || '时间待核实' }}</small>
                </td>
                <td class="content-cell">
                  <button type="button" class="post-title" @click="detail = row">{{ row.title }}</button>
                  <p>{{ row.content.slice(0, 120) }}</p>
                  <div class="row-tags">
                    <UiTag :tone="relevance(row).priority ? 'gold' : 'gray'">{{ relevance(row).category }}</UiTag>
                    <small>{{ relevance(row).evidence }}</small>
                    <UiTag v-if="importedKeys.has(row.key)" tone="green">已导入舆情池</UiTag>
                  </div>
                </td>
                <td class="col-nowrap">
                  <UiTag :tone="localityHint(row, taskRegion) === 'matched' ? 'green' : 'gold'">
                    {{ relevance(row).regionSignal || '待核对' }}
                  </UiTag>
                </td>
                <td class="col-nowrap">{{ row.comments.length }} 条</td>
                <td class="col-nowrap">
                  <a :href="row.url" target="_blank" rel="noopener noreferrer" class="original-link">
                    查看 <ExternalLink :size="12" />
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </UiCard>

    <UiDrawer
      :model-value="Boolean(detail)"
      :title="detail?.title"
      :subtitle="detail ? `${platformName(detail.platform)}${detail.forumName ? ' · ' + detail.forumName : ''} · ${detail.publishedAt || '发布时间待核实'}` : ''"
      :width="580"
      @update:model-value="value => { if (!value) detail = null }"
    >
      <template #extra>
        <a v-if="detail?.url" :href="detail.url" target="_blank" rel="noopener noreferrer" class="original-link">
          原帖 <ExternalLink :size="13" />
        </a>
      </template>
      <div v-if="detail" class="post-preview">
        <div class="drawer-tags">
          <UiTag :tone="localityHint(detail, taskRegion) === 'matched' ? 'green' : 'gold'">{{ relevance(detail).regionSignal || '待核对' }}</UiTag>
          <UiTag :tone="relevance(detail).priority ? 'gold' : 'gray'">{{ relevance(detail).category }}</UiTag>
        </div>
        <p class="drawer-content">{{ detail.content }}</p>
        <h4>已采集公开评论（{{ detail.comments.length }} 条）</h4>
        <ul v-if="detail.comments.length" class="comment-list">
          <li v-for="comment in detail.comments" :key="comment.id">
            <small>{{ comment.author }} · {{ comment.time || '时间待核实' }}</small>
            <p>{{ comment.text }}</p>
          </li>
        </ul>
        <p v-else class="empty-comment">本次未取得评论。</p>
      </div>
    </UiDrawer>
  </div>
</template>

<style scoped>
.collection-page{display:flex;flex-direction:column;gap:16px}
.alert-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 16px;border:1px solid var(--risk-high-line);background:var(--risk-high-bg);color:var(--risk-high);border-radius:var(--r-sm);font-size:13px;line-height:1.6}
.task-alert{margin-bottom:12px}
.run-banner{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 18px;border:1px solid var(--gold-line);border-radius:var(--r-md);background:var(--cream)}
.active-summary{flex:1;min-width:260px;display:flex;flex-direction:column;gap:4px}
.active-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.live-result-count{font-size:13px;font-weight:600;color:var(--text)}
.active-meta,.current-stage{margin:0;font-size:12.5px;color:var(--text-2);line-height:1.5}
.current-stage{color:var(--text)}
.run-actions{display:flex;align-items:center;gap:8px}
.account-link{font-size:13px;font-weight:600;color:var(--red);white-space:nowrap}
.account-link:hover{color:var(--red-600)}
.collect-form{display:flex;flex-direction:column;gap:14px}
.platform-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.platform-chip{display:flex;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--line-2);border-radius:var(--r-sm);background:var(--surface);cursor:pointer;transition:border-color var(--dur),background var(--dur)}
.platform-chip:hover:not(.disabled){border-color:var(--red-line)}
.platform-chip.selected{border-color:var(--red);background:var(--red-25)}
.platform-chip.disabled{opacity:.55;cursor:not-allowed;background:var(--surface-2)}
.chip-name{font-size:14px;font-weight:600;color:var(--text);flex:1;min-width:0}
.chip-state{font-size:11.5px;padding:2px 7px;border-radius:999px;background:var(--surface-2);color:var(--text-3);white-space:nowrap}
.chip-state.ready{background:var(--ok-bg);color:var(--ok)}
.core-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--text-2);min-width:0}
.field>span,.field-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:500;color:var(--text)}
.field small{font-size:12px;font-weight:400;color:var(--text-3)}
input:not([type=checkbox]),textarea,select{border:1px solid var(--line-2);border-radius:var(--r-sm);padding:8px 10px;color:var(--text);background:var(--surface);font:inherit;font-size:13.5px;min-width:0}
input:not([type=checkbox]):focus,textarea:focus,select:focus{outline:none;border-color:var(--red)}
textarea{resize:vertical;line-height:1.6}
.advanced-box{border:1px solid var(--line);border-radius:var(--r-sm);background:var(--surface-2)}
.advanced-box summary{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;cursor:pointer;list-style:none;font-size:13px}
.advanced-box summary::-webkit-details-marker{display:none}
.adv-title{display:inline-flex;align-items:center;gap:5px;font-weight:600;color:var(--text)}
.adv-arrow{transition:transform var(--dur)}
.advanced-box[open] .adv-arrow{transform:rotate(180deg)}
.adv-summary{color:var(--text-3);font-size:12.5px;flex:1;min-width:180px}
.adv-warn{font-size:12px;color:var(--risk-mid);background:var(--risk-mid-bg);padding:2px 8px;border-radius:999px}
.adv-body{display:flex;flex-direction:column;gap:14px;padding:14px;border-top:1px solid var(--line);background:var(--surface)}
.adv-numbers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.inline-check{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:400;color:var(--text-2);cursor:pointer}
.adv-checks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px}
.checkbox-label{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--text-2);cursor:pointer}
.form-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--line)}
.footer-hint{font-size:13px;color:var(--text-3)}
.footer-actions{display:flex;align-items:center;gap:10px}
.result-head-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.task-select{max-width:340px;padding:5px 10px;font-size:13px}
.count-meta{font-size:12.5px;color:var(--text-3);white-space:nowrap}
.history-notice{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;margin-bottom:12px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r-sm);font-size:13px;color:var(--text-2)}
.task-logs{list-style:none;padding:12px 14px;margin:0 0 14px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r-sm);max-height:240px;overflow:auto;font-size:12.5px}
.task-logs li{display:flex;gap:12px;padding:5px 0;line-height:1.55;border-bottom:1px dashed var(--line)}
.task-logs li:last-child{border-bottom:0}
.task-logs time{color:var(--text-3);flex-shrink:0;font-variant-numeric:tabular-nums}
.empty-log{color:var(--text-3)}
.result-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.search-input{flex:1;min-width:200px;max-width:300px}
.import-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:12px;background:var(--cream);border:1px solid var(--gold-line);border-radius:var(--r-sm);font-size:13px}
.village-input{min-width:200px;flex:0 1 240px}
.col-check{width:36px}
.col-nowrap{white-space:nowrap}
.source-cell{min-width:130px;white-space:nowrap}
.source-cell b,.source-cell small{display:block}
.source-cell small{font-size:12px;color:var(--text-3);margin-top:2px}
.content-cell{min-width:260px}
.post-title{font-weight:600;text-align:left;line-height:1.55;color:var(--text);padding:0;background:none;border:0;cursor:pointer}
.post-title:hover,.original-link{color:var(--red)}
.content-cell p{margin:4px 0 6px;font-size:12.5px;color:var(--text-2);line-height:1.55}
.row-tags{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.row-tags small{font-size:12px;color:var(--text-3)}
.original-link{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-size:13px}
.post-preview{display:flex;flex-direction:column;gap:14px}
.drawer-tags{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.drawer-content{margin:0;white-space:pre-wrap;font-size:14px;line-height:1.85;color:var(--text)}
.post-preview h4{margin:4px 0 0;font-size:14px;padding-top:12px;border-top:1px solid var(--line)}
.comment-list{list-style:none;padding:0;margin:0}
.comment-list li{padding:10px 0;border-bottom:1px solid var(--line)}
.comment-list li:last-child{border-bottom:0}
.comment-list small{color:var(--text-3);font-size:12px}
.comment-list p{margin:4px 0 0;font-size:13.5px;line-height:1.7}
.empty-comment{margin:0;font-size:13px;color:var(--text-3)}
@media(max-width:960px){.platform-row{grid-template-columns:repeat(2,minmax(0,1fr))}.core-grid,.adv-numbers,.adv-checks{grid-template-columns:1fr}}
</style>
