import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { promises as fsAsync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { matchesAllCollectionTerms, matchesCollectionRegion, matchesCollectionStartDate, normalizeCollectedPosts, validateCollectionConfig, validateLoginSettings } from '../../src/engines/opinion-collection'
import { collectionPlatforms, defaultCollectionConfig, defaultLoginSettings, type CollectionLoginSettings } from '../../src/types/opinion-collection'
import type { CollectionConfig, CollectionPlatform, CollectionTask, CollectionStatus } from '../../src/types/opinion-collection'

const activeStates = new Set(['running', 'waiting_login', 'stopping'])
const UNLIMITED_CRAWLER_COUNT = 1000000
const chinaNow = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })

const errorMessages: Record<string, string> = {
  search_unavailable: '平台搜索接口拒绝或未能完成当前页请求，已保留已取得正文；这不代表已达到数量上限，请稍后重试或在官方页面检查访问状态',
  login_required: '平台会话尚未就绪，请到平台账号管理登录并验证；采集任务不会自动打开登录窗口',
  login_timeout: '等待人工登录超过设定时长，已结束当前平台；请重试该平台',
  browser_closed: '采集浏览器被关闭，请重试当前平台并保持浏览器打开',
  profile_busy: '该平台的采集浏览器资料正被占用，请关闭对应的采集浏览器后再试，不要清理日常浏览器资料',
  missing_dependency: '采集引擎缺少依赖，请重新执行 npm run collector:setup',
  network_error: '浏览器无法连接平台，请检查本机网络或代理后重试',
  page_timeout: '平台页面在 60 秒内未能打开，请检查网络或在浏览器中重试',
  engine_error: '采集引擎执行异常，已停止当前平台，可单独重试',
  platform_restricted: '平台限制了当前请求，请在平台浏览器检查账号提示或稍后重试',
  session_response_changed: '平台会话接口未返回可校验的结果，不能据此认定账号未登录',
  search_timeout: '平台搜索请求超过 45 秒，请检查网络或平台提示后重试',
  search_invalid_response: '平台搜索未返回预期的结果列表，不能当作没有匹配内容；请检查平台验证或引擎适配',
  detail_timeout: '单条正文读取超时，已保留其他已取得内容',
  comments_timeout: '单帖评论读取超时，正文及已取得评论仍保留',
  detail_unavailable: '平台未返回部分正文详情，已保留其余内容；请核对原帖或平台提示',
  detail_invalid_response: '平台正文接口未返回预期详情，已保留已取得内容；请检查原帖访问或引擎适配',
  comments_unavailable: '部分评论读取失败或该帖评论不可见，已跳过并保留正文',
  comments_invalid_response: '平台评论接口未返回预期列表，已跳过并保留正文',
  cookie_invalid: '未在粘贴内容中找到该平台的有效登录 Cookie，请确认已在官网登录并复制完整的 Cookie 请求头或 cURL',
  cookie_unverified: 'Cookie 已写入但平台未认可该会话（可能已过期或缺少关键字段），请刷新官网重新复制后再试',
}
export function collectorProgress(line: string): { state?: 'waiting_login' | 'running'; message: string; error?: string; authenticated?: boolean; diagnostic?: boolean; officialWindow?: boolean } | undefined {
  if (line.startsWith('OPINION_EVENT ')) {
    try {
      const event = JSON.parse(line.slice('OPINION_EVENT '.length))
      const bounded = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10_000_000 ? value : undefined
      const platform = collectionPlatforms.find(p => p.key === event.platform)?.name || '当前平台'
      const keyword = typeof event.keyword === 'string' ? event.keyword.slice(0, 60).replace(/[\r\n\x00]/g, '') : ''
      if (event.kind === 'stage') {
        const index = bounded(event.index)
        const total = bounded(event.total)
        const progress = index !== undefined ? `（${index}${total !== undefined && total > 0 ? `/${total}` : ''}）` : ''
        if (event.stage === 'search') return { state: 'running', message: `${platform}：正在检索关键词“${keyword}”${index !== undefined ? `（第 ${index} 页）` : ''}。` }
        if (event.stage === 'detail') return { state: 'running', message: `${platform}：正在读取正文${progress}，取得后立即显示。` }
        if (event.stage === 'comments') return { state: 'running', message: `${platform}：正在读取评论${progress}，已取得正文可先预览。` }
      }
      if (event.kind === 'page_filtered') {
        const irrelevant = bounded(event.irrelevant) ?? 0
        return { message: `${platform}：第 ${bounded(event.index) ?? '?'} 页新增 ${bounded(event.count) ?? 0} 条符合条件正文${irrelevant > 0 ? `，属地/词不符跳过 ${irrelevant} 条` : ''}，日期不符或不明 ${bounded(event.excluded) ?? 0} 条，重复或无有效编号 ${bounded(event.duplicates) ?? 0} 条。` }
      }
      if (event.kind === 'search_results' && bounded(event.count) !== undefined) return { message: `${platform}：关键词“${keyword}”本页返回 ${event.count} 条待处理记录${event.count === 0 ? '；本页没有匹配结果' : '，接下来读取正文'}。` }
      if (event.kind === 'result_saved' && bounded(event.count) !== undefined) return { message: `${platform}：已保存 ${event.count} 条正文${bounded(event.comments) !== undefined ? `、${event.comments} 条评论` : ''}，结果同步到下方列表。` }
      if (event.kind === 'warning') {
        const index = bounded(event.index)
        const reasonText = errorMessages[event.reason] || (event.reason === 'engine_error' ? '接口返回异常' : '请求未能完成')
        if (event.code === 'date_cutoff_reached') return { message: `${platform}：关键词“${keyword}”连续多页发布时间均早于起始日期，已自动结束该词翻页。` }
        if (event.code === 'duplicate_page_reached') return { message: `${platform}：关键词“${keyword}”已到达平台末尾或重复翻页，已自动结束该词翻页。` }
        if (event.code === 'irrelevant_pages_reached') return { message: `${platform}：关键词“${keyword}”连续多页均为非属地泛推荐内容，已自动结束该词翻页。` }
        if (event.code === 'in_page_irrelevant_stopped') return { message: `${platform}：关键词“${keyword}”第 ${index ?? '?'} 页连续多条详情均非目标属地，已提前跳过本页剩余卡片以节省请求。` }
        if (event.code === 'keyword_skipped') return { message: `${platform}：关键词“${keyword}”${index ? `第 ${index} 页` : ''}请求受限或未完成（${reasonText}），已保留已采正文并继续后续关键词。` }
        if (event.code === 'comments_skipped') return { message: `${platform}：第 ${index ?? '?'} 条正文评论读取未完成（${reasonText}），已跳过该帖评论并保留正文。` }
        if (event.code === 'comments_paused') return { message: `${platform}：连续多条评论接口受限，已暂停本词剩余评论抓取，继续采集正文并保留已有结果。` }
        if (event.code === 'detail_skipped') return { message: `${platform}：第 ${index ?? '?'} 条长文详情读取失败（${reasonText}），已保留列表摘要并继续采集。` }
        return { message: `${platform}：采集提示（${reasonText}），已保留已取得结果并继续执行。` }
      }
      if (event.kind === 'item_failed') {
        const commentCode = event.code === 'search_unavailable' ? 'comments_unavailable' : event.code
        const message = event.stage === 'comments' ? `评论读取未完成：${commentCode === 'engine_error' ? '平台评论接口返回异常' : errorMessages[commentCode] || errorMessages.comments_unavailable!}；已取得正文保留，正文数量与评论数量分别统计。` : errorMessages[event.code] || errorMessages.detail_unavailable!
        return event.fatal === false ? { message } : { message, error: message }
      }
      if (event.kind === 'network_proxy_unavailable') return { message: '发现失效的本机代理，当前采集进程已改用直接连接；系统代理设置未修改。' }
      if (event.kind === 'login_diagnostic') {
        const diagnostics: Record<string, string> = {
          qr_unavailable: '未取得官方二维码，请刷新重试；如仍未出现，可主动打开官方窗口检查平台提示。',
          platform_verification_required: '平台要求安全验证，暂未提供登录二维码。请点击“打开官方窗口处理验证”，完成后返回本页；系统不会自动打开窗口。',
          session_cookie_missing: '当前采集浏览器中尚未发现该平台的有效登录凭证，请确认登录的是弹出的独立采集浏览器。',
          page_not_ready: '平台页面尚未就绪，请等待页面加载后重新检查会话。',
          site_not_authenticated: '平台会话接口尚未确认登录，请完成手机确认或在当前平台页面重新登录。',
          session_query_failed: `平台会话查询未能完成：${errorMessages[event.reason] || '网络、平台验证或采集引擎适配异常'}。这不等同于账号未登录。`,
          cookie_missing_required: '未在粘贴内容中找到该平台的关键登录 Cookie，请确认已在官网登录并复制完整的请求头 Cookie。',
        }
        if (diagnostics[event.code]) return { message: diagnostics[event.code]!, diagnostic: true }
      }
      if (event.kind === 'waiting_login') {
        const officialWindow = Boolean(event.officialWindow)
        return {
          state: 'waiting_login',
          officialWindow,
          message: officialWindow
            ? '已打开官方浏览器窗口，请在弹出的窗口中完成验证与登录（支持扫码、短信或密码），完成后点击“我已完成登录”或等待自动识别。'
            : '请在当前登录弹窗扫描官方二维码并在手机确认；需要平台安全验证时可主动打开官方窗口。',
        }
      }
      if (event.kind === 'login_not_ready') return { state: 'waiting_login', message: '尚未检测到登录会话。请确认已在官方窗口完成登录或手机确认后再点击“我已完成登录”。' }
      if (event.kind === 'login_confirmed') return { state: 'running', authenticated: true, officialWindow: false, message: '已检查本机平台会话，登录检查完成；平台是否允许采集仍以请求结果为准。' }
      if (event.kind === 'login_verification_failed') return { state: 'waiting_login', message: '检测到本机凭证，但平台会话验证未通过。请在官方窗口确认已完整进入首页、检查网络后再点“我已完成登录”。' }
      if (event.kind === 'navigation_slow') return { message: '登录页面加载较慢，浏览器保持打开，可手动刷新后继续登录。' }
      if (event.kind === 'error') {
        const message = errorMessages[event.code] || errorMessages.engine_error!
        return { message, error: message }
      }
    } catch { /* Ignore incomplete or non-contract output. */ }
    return
  }
  // A rejected old session is a normal login transition, not a terminal failure.
  if (/cookie may be invalid|Pong .*failed|again login|try to login again/i.test(line)) return
  if (/ModuleNotFoundError/.test(line)) return { message: errorMessages.missing_dependency!, error: errorMessages.missing_dependency! }
  if (/search.*(?:failed|风控)|账号也许被风控/.test(line)) return { message: '平台搜索请求失败，可能需要重新验证登录或稍后重试。', error: '平台搜索请求失败，已停止当前平台，请检查登录或平台验证' }
  if (/search.*keyword|搜索关键词/i.test(line)) return { message: '正在按关键词搜索公开内容。' }
}

export function crawlerArguments(config: CollectionConfig, platform: CollectionPlatform, output: string, runner: string) {
  const maxNotesArg = config.maxNotes === 0 ? UNLIMITED_CRAWLER_COUNT : config.maxNotes
  const commentsEnabled = Boolean(config.comments)
  const maxCommentsArg = commentsEnabled ? (config.maxComments === 0 ? UNLIMITED_CRAWLER_COUNT : config.maxComments) : 0
  return [runner, '--platform', platform, '--lt', 'qrcode', '--type', 'search',
    '--keywords', config.keywords.join(','), '--save_data_option', 'jsonl', '--save_data_path', output,
    '--crawler_max_notes_count', String(maxNotesArg), '--max_concurrency_num', '1',
    '--get_comment', String(commentsEnabled), '--max_comments_count_singlenotes', String(maxCommentsArg),
    '--get_sub_comment', 'false', '--get_media', 'false', '--headless', 'true', '--enable_ip_proxy', 'false']
}

function readRows(directory: string, kind: 'contents' | 'comments', live = false): Record<string, unknown>[] {
  if (!existsSync(directory)) return []
  const rows: Record<string, unknown>[] = []
  // Paths are generated by this service; never accept an output path from the browser.
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) rows.push(...readRows(file, kind, live))
    else if (entry.isFile() && entry.name.includes(`_${kind}_`) && entry.name.endsWith('.jsonl')) {
      if (statSync(file).size > 512 * 1024 * 1024) throw new Error('单个采集文件超过 512MB，请分批采集')
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const [index, line] of lines.entries()) {
        if (!line.trim()) continue
        try {
          const row = JSON.parse(line)
          if (row && typeof row === 'object' && !Array.isArray(row)) rows.push(row)
        } catch {
          // The writer may currently own the last line; never skip malformed completed lines.
          if (live && index === lines.length - 1) continue
          throw new Error('采集输出存在不完整记录，请检查任务后重试')
        }
      }
    }
  }
  return rows
}

export class OpinionCollector {
  readonly dataRoot: string
  readonly crawlerRoot: string
  readonly python: string
  private tasks: CollectionTask[] = []
  private child?: ChildProcess
  private active?: CollectionTask
  private children = new Map<string, ChildProcess>()
  private stopped = new Set<string>()
  private loginSettings: CollectionLoginSettings = validateLoginSettings(defaultLoginSettings)
  private profileChecks: NonNullable<CollectionStatus['profiles']> = {}
  private preflight?: { at: number; checks: { label: string; ok: boolean; detail: string }[] }
  private lastLiveRead = 0
  private probing = false
  private saveTimer?: ReturnType<typeof setTimeout>
  private saveQueue: Promise<void> = Promise.resolve()
  private storageError = ''
  constructor(readonly projectRoot: string, crawlerRoot?: string, private readonly launch: typeof spawn = spawn) {
    this.dataRoot = path.join(projectRoot, 'output', 'opinion-collection')
    this.crawlerRoot = path.resolve(crawlerRoot || path.join(projectRoot, '.tools', 'MediaCrawler'))
    this.python = path.join(this.crawlerRoot, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
    try { this.loginSettings = validateLoginSettings(JSON.parse(readFileSync(path.join(this.dataRoot, 'login-settings.json'), 'utf8'))) } catch { /* Use supported defaults on first use or corrupt settings. */ }
    try { this.profileChecks = JSON.parse(readFileSync(path.join(this.dataRoot, 'session-checks.json'), 'utf8')) || {} } catch { /* No previously checked sessions. */ }

    if (existsSync(this.historyPath)) {
      try {
        const saved = JSON.parse(readFileSync(this.historyPath, 'utf8'))
        if (Array.isArray(saved)) this.tasks = saved.slice(0, 20)
      } catch { /* A damaged history must not prevent access to setup diagnostics. */ }
    }
    let changed = false
    for (const task of this.tasks) if (activeStates.has(task.state)) {
      task.state = 'interrupted'
      task.error = '本地服务已重启，原任务中断。已完成的平台结果仍可查看。'
      task.finishedAt = chinaNow()
      changed = true
    }
    if (changed) {
      // 启动恢复只执行一次，先落盘，避免服务再次中断后恢复为运行中。
      try { const pending = `${this.historyPath}.tmp`; writeFileSync(pending, JSON.stringify(this.tasks), 'utf8'); renameSync(pending, this.historyPath) }
      catch { this.storageError = '重启恢复状态尚未保存，请检查本机磁盘。' }
    }
  }
  private get historyPath() { return path.join(this.dataRoot, 'tasks.json') }
  private save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      const content = JSON.stringify(this.tasks)
      this.saveQueue = this.saveQueue.then(async () => {
        await fsAsync.mkdir(this.dataRoot, { recursive: true })
        const pending = `${this.historyPath}.tmp`
        for (let attempt = 0; attempt < 3; attempt++) {
          try { await fsAsync.writeFile(pending, content, 'utf8'); await fsAsync.rename(pending, this.historyPath); this.storageError = ''; return }
          catch (error) { if (attempt === 2) throw error; await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1))) }
        }
      }).catch(() => { this.storageError = '采集任务历史尚未保存，磁盘可能不可写；请检查目录并保留原始结果。' })
    }, 200)
  }
  private log(task: CollectionTask, text: string) {
    task.logs.push({ time: chinaNow(), text })
    task.logs = task.logs.slice(-2000)
  }
  status(): CollectionStatus {
    if (this.active?.currentPlatform && this.active.kind !== 'login' && Date.now() - this.lastLiveRead > 1000) {
      this.lastLiveRead = Date.now()
      try { this.syncResults(this.active, this.active.currentPlatform, true) }
      catch { /* A full final read reports corrupt output; live status remains available. */ }
    }
    if (!this.probing && (!this.preflight || Date.now() - this.preflight.at > 30000)) {
      const source = existsSync(path.join(this.crawlerRoot, 'main.py'))
      const environment = existsSync(this.python)
      let browser = false
      if (environment) {
        browser = this.preflight?.checks[2]?.ok || false
        this.probing = true
        execFile(this.python, ['-c', 'from playwright.sync_api import sync_playwright; import os; p=sync_playwright().start(); print("READY" if os.path.isfile(p.chromium.executable_path) else "MISSING"); p.stop()'], { cwd: this.crawlerRoot, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: path.join(this.projectRoot, '.tools', 'playwright-browsers') }, encoding: 'utf8', timeout: 10000, windowsHide: true }, (error, stdout) => {
          this.probing = false
          if (this.preflight) { this.preflight.at = Date.now(); this.preflight.checks[2] = { label: '采集浏览器', ok: !error && stdout.trim() === 'READY', detail: !error && stdout.trim() === 'READY' ? '独立 Chromium 已就绪，首次采集需人工登录' : '未检测到采集浏览器，请运行安装脚本后重试' } }
        })
      }
      this.preflight = { at: Date.now(), checks: [
        { label: '采集引擎', ok: source, detail: source ? '已找到本机 MediaCrawler' : '尚未安装，运行 npm run collector:setup' },
        { label: '运行环境', ok: environment, detail: environment ? '已找到独立 Python 环境' : '安装脚本会准备独立 Python 环境' },
        { label: '采集浏览器', ok: browser, detail: browser ? '独立 Chromium 已就绪，首次采集需扫码' : '安装脚本会安装采集浏览器' },
      ] }
    }
    const profiles = Object.fromEntries(collectionPlatforms.map(({ key }) => [key, { hasProfile: existsSync(path.join(this.dataRoot, 'browser-profiles', key)), ...this.profileChecks[key] }]))
    return { ready: this.preflight!.checks.every(c => c.ok), checks: this.preflight!.checks, tasks: this.tasks, loginSettings: this.loginSettings, profiles, storageError: this.storageError }
  }
  saveLoginSettings(input: unknown) {
    const settings = validateLoginSettings(input)
    mkdirSync(this.dataRoot, { recursive: true })
    const file = path.join(this.dataRoot, 'login-settings.json')
    writeFileSync(`${file}.tmp`, JSON.stringify(settings), 'utf8')
    renameSync(`${file}.tmp`, file)
    this.loginSettings = settings
    return settings
  }
  private syncResults(task: CollectionTask, platform: CollectionPlatform, live = false) {
    const output = path.join(this.dataRoot, task.id, platform)
    const commentCap = !task.config.comments ? 0 : task.config.maxComments === 0 ? Infinity : task.config.maxComments
    const rows = normalizeCollectedPosts(platform, readRows(output, 'contents', live), readRows(output, 'comments', live), chinaNow(), commentCap)
    const region = task.config.region || '夏津'
    const filtered = rows.filter(row =>
      matchesCollectionStartDate(row, task.config.startDate)
      && (!task.config.strictRegion || matchesCollectionRegion(row, region))
      && (!task.config.requireAllKeywords || matchesAllCollectionTerms(row, region)))
    const retained = task.config.maxNotes > 0 ? filtered.slice(0, task.config.maxNotes * (task.config.keywords.length + (platform === 'tieba' && task.config.tiebaForumScan ? 1 : 0))) : filtered
    // Replace this platform's snapshot when comments arrive or on final read, never append duplicates.
    const previous = new Map(task.results.map(row => [row.key, row.capturedAt]))
    for (const row of retained) if (previous.has(row.key)) row.capturedAt = previous.get(row.key)!
    task.results = [...task.results.filter(row => row.platform !== platform), ...retained]
    return { rows, retained }
  }
  private pendingCookies = new Map<string, string>()
  startLogin(platform: unknown, action: unknown = 'login') {
    if (!collectionPlatforms.some(p => p.key === platform)) throw new Error('请选择支持的平台')
    if (!['login', 'verify', 'replace', 'window'].includes(String(action))) throw new Error('账号操作无效')
    return this.start({ ...defaultCollectionConfig, platforms: [platform], login: this.loginSettings }, 'login', action as CollectionTask['accountAction'])
  }
  importCookie(platform: unknown, cookie: unknown) {
    if (!collectionPlatforms.some(p => p.key === platform)) throw new Error('请选择支持的平台')
    const raw = typeof cookie === 'string' ? cookie.trim() : ''
    if (!raw || raw.length < 5 || raw.length > 32768) throw new Error('请粘贴有效的 Cookie 字符串（不超过 32KB）')
    const task = this.start({ ...defaultCollectionConfig, platforms: [platform], login: this.loginSettings }, 'login', 'cookie', raw)
    return task
  }
  start(input: unknown, kind: 'collect' | 'login' = 'collect', accountAction?: CollectionTask['accountAction'], pendingCookie?: string) {

    const config = validateCollectionConfig(input && typeof input === 'object' ? { ...input, login: (input as CollectionConfig).login ?? this.loginSettings } : input)
    if (!this.status().ready) throw new Error('采集环境未就绪，请先按环境检查提示安装')
    const running = this.tasks.filter(t => ['running','waiting_login','stopping'].includes(t.state))
    if (running.some(t => (kind !== 'login' && t.kind !== 'login') || t.config.platforms.some(p => config.platforms.includes(p)))) throw new Error('对应平台已有任务，请等待该平台完成；其他平台可同时验证')
    const taskKind = kind === 'login' ? 'login' : config.mode === 'test' ? 'test' : 'collect'
    const task: CollectionTask = { id: `COL-${randomUUID()}`, kind: taskKind, accountAction, ...(accountAction === 'window' ? { officialWindowOpen: true } : {}), config, state: 'running', startedAt: chinaNow(), logs: [], results: [] }
    if (pendingCookie) this.pendingCookies.set(task.id, pendingCookie)
    this.tasks.unshift(task)
    this.tasks = this.tasks.slice(0, 20)
    this.active = task
    this.stopped.delete(task.id)
    this.log(task, kind === 'login' ? (accountAction === 'cookie' ? 'Cookie 导入与验证任务已建立，凭据仅在本机独立资料中使用，不写入日志。' : accountAction === 'window' ? '官方窗口登录任务已建立，正在直接打开平台官方浏览器窗口。' : '登录检查任务已建立，本任务只处理账号登录，不搜索或采集内容。') : `${taskKind === 'test' ? '测试' : '采集'}任务已建立，${config.startDate ? `起始日期：${config.startDate}（含当天，按发布时间筛选）；` : ''}${config.strictRegion ? `属地强过滤：${config.region || '夏津'}；` : ''}${config.requireAllKeywords ? '要求命中全部组合词；' : ''}${config.tiebaForumScan && config.platforms.includes('tieba') ? `贴吧顺带直扫：${(config.region || '夏津').replace(/吧$/, '')}吧；` : ''}正文上限：${config.maxNotes === 0 ? '不限' : `每词 ${config.maxNotes} 条`}；评论：${!config.comments ? '不采集' : config.maxComments === 0 ? '不限' : `每帖 ${config.maxComments} 条`}；请求间隔：${config.sleepSeconds ?? 5} 秒；仅执行所选平台：${config.platforms.map(p => collectionPlatforms.find(x => x.key === p)!.name).join('、')}。${config.continueOnError ? '平台失败后继续其他已选平台。' : '平台失败后停止。'}`)
    this.save()
    void this.run(task)
    return task
  }
  private async run(task: CollectionTask) {
    const failures: string[] = []
    try {
      for (const platform of task.config.platforms) {
        if (this.stopped.has(task.id)) break
        task.currentPlatform = platform
        task.loginMessage = undefined
        task.loginDiagnostic = undefined
        const output = path.join(this.dataRoot, task.id, platform)
        mkdirSync(output, { recursive: true })
        this.log(task, `开始${task.kind === 'login' ? '登录检查' : '采集'} ${collectionPlatforms.find(p => p.key === platform)!.name}。`)
        this.save()
        try { await this.runPlatform(task, platform, output) }
        catch (error) {
          const message = error instanceof Error ? error.message : '采集异常'
          failures.push(message)
          task.failedPlatform = platform
          if (task.accountAction === 'verify' || message.includes('登录')) this.profileChecks[platform] = { ...this.profileChecks[platform], hasProfile: existsSync(path.join(this.dataRoot, 'browser-profiles', platform)), verification: message.includes('登录') ? 'expired' : 'unverified' }
          this.log(task, message)
        }
        // Collect partial output even when stopped or the upstream process failed.
        try {
          const { rows, retained } = task.kind === 'login' ? { rows: [], retained: [] } : this.syncResults(task, platform)
          if (task.kind !== 'login') this.log(task, `本平台保留 ${retained.length} 条去重正文${rows.length > retained.length ? `（引擎返回 ${rows.length} 条，按日期及数量条件保留）` : ''}${task.config.startDate ? `；起始日期 ${task.config.startDate}，排除早于日期或发布时间不明的记录${task.config.maxNotes > 0 ? '，筛选后可能少于上限' : ''}` : ''}；请人工核对属地后导入。`)
        } catch (error) {
          const message = error instanceof Error ? error.message : '采集结果解析失败'
          failures.push(message)
          task.failedPlatform = platform
          this.log(task, message)
        }
        this.save()
        if (failures.length && !task.config.continueOnError) {
          task.failedPlatform = platform
          this.log(task, '已停止后续平台。可点击“重试失败平台”，保留原有已完成结果。')
          break
        }
      }
      task.state = this.stopped.has(task.id) ? 'stopped' : failures.length ? 'failed' : 'completed'
      task.error = failures.length ? failures.join('；') : undefined
      if (task.kind !== 'login' && !task.results.length && !this.stopped.has(task.id) && !failures.length) this.log(task, task.config.startDate ? `本次检索范围内未取得发布时间在 ${task.config.startDate} 当天及之后的正文；请调整日期或关键词，不代表账号登录失效。` : '本次检索未取得正文，请调整关键词或检查平台提示。')
    } finally {
      task.finishedAt = chinaNow()
      task.currentPlatform = undefined
      task.loginMessage = undefined
      task.officialWindowOpen = false
      this.log(task, `${task.kind === 'login' ? '登录检查' : '采集任务'}${task.state === 'completed' ? '完成' : task.state === 'stopped' ? '已停止' : '结束，存在异常'}${task.kind === 'login' ? '。' : `，共 ${task.results.length} 条结果。`}`)
      this.children.delete(task.id)
      if (this.active?.id === task.id) this.active = this.tasks.find(t => ['running','waiting_login','stopping'].includes(t.state))
      this.save()
    }
  }
  private runPlatform(task: CollectionTask, platform: CollectionPlatform, output: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const loginSettings = task.config.login?.[platform] || defaultLoginSettings[platform]
      let cookieFile = ''
      const pendingCookie = this.pendingCookies.get(task.id)
      if (pendingCookie) {
        this.pendingCookies.delete(task.id)
        cookieFile = path.join(output, 'cookie-import.tmp')
        writeFileSync(cookieFile, pendingCookie, { encoding: 'utf8', mode: 0o600 })
      }
      const child = this.launch(this.python, crawlerArguments(task.config, platform, output, path.join(this.projectRoot, 'scripts', 'collector', 'run.py')), {
        cwd: this.crawlerRoot, shell: false, windowsHide: true,
        env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', MPLCONFIGDIR: path.join(this.dataRoot, 'font-cache'), PLAYWRIGHT_BROWSERS_PATH: path.join(this.projectRoot, '.tools', 'playwright-browsers'), OPINION_PROFILE_DIR: path.join(this.dataRoot, 'browser-profiles'), OPINION_COMMAND_FILE: path.join(output, 'login-command.json'), ...(cookieFile ? { OPINION_COOKIE_FILE: cookieFile } : {}), OPINION_LOGIN_SETTINGS: JSON.stringify(loginSettings), OPINION_JOB_KIND: task.kind || 'collect', OPINION_ACCOUNT_ACTION: task.accountAction || 'login', OPINION_PLATFORM: platform, OPINION_START_DATE: task.config.startDate || '', OPINION_REGION: task.config.region || '夏津', OPINION_STRICT_REGION: task.config.strictRegion ? '1' : '0', OPINION_REQUIRE_ALL_KEYWORDS: task.config.requireAllKeywords ? '1' : '0', OPINION_TIEBA_FORUM_SCAN: task.config.tiebaForumScan ? '1' : '0', OPINION_UNLIMITED_NOTES: task.config.maxNotes === 0 ? '1' : '0', OPINION_UNLIMITED_COMMENTS: task.config.comments && task.config.maxComments === 0 ? '1' : '0', OPINION_SLEEP_SECONDS: String(task.config.sleepSeconds ?? 5) },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      this.children.set(task.id, child)
      let failureMessage = ''
      let authenticated = false
      const seen = new Set<string>()
      const processLine = (line: string) => {
        const progress = collectorProgress(line)
        if (!progress) return
        if (progress.error && !failureMessage) failureMessage = progress.error
        if (progress.diagnostic) task.loginDiagnostic = progress.message
        if (progress.officialWindow !== undefined) {
          task.officialWindowOpen = progress.officialWindow
          if (progress.officialWindow) task.loginDiagnostic = undefined
        }
        if (progress.authenticated) {
          task.loginDiagnostic = undefined
          task.officialWindowOpen = false
          authenticated = true
          const verified = task.accountAction === 'verify' || task.accountAction === 'cookie' || task.accountAction === 'window' || !task.accountAction
          const now = chinaNow()
          this.profileChecks[platform] = { ...this.profileChecks[platform], hasProfile: true, method: loginSettings.method, verification: verified ? 'ready' : 'unverified', ...(verified ? { lastCheckedAt: now, lastLoginAt: now } : { lastLoginAt: now }) }
          const profilePath = path.join(this.dataRoot, 'session-checks.json')
          this.saveQueue = this.saveQueue.then(async () => { await fsAsync.writeFile(`${profilePath}.tmp`, JSON.stringify(this.profileChecks), 'utf8'); await fsAsync.rename(`${profilePath}.tmp`, profilePath) }).catch(() => { this.storageError = '平台会话检查记录尚未保存，请检查本机磁盘。' })
        }
        if (progress.state && !this.stopped.has(task.id)) {
          task.state = progress.state
          task.loginMessage = progress.state === 'waiting_login' ? progress.message : undefined
        }
        if (task.kind !== 'login') {
          try { this.syncResults(task, platform, true) } catch { /* Final parsing reports incomplete output. */ }
        }
        if (!seen.has(progress.message) || progress.state === 'waiting_login') {
          seen.add(progress.message)
          this.log(task, progress.message)
        }
        this.save()
      }
      const streams = [child.stdout, child.stderr].filter(Boolean)
      const flushers: (() => void)[] = []
      for (const stream of streams) {
        const decoder = new StringDecoder('utf8')
        let pending = ''
        stream!.on('data', (chunk: Buffer) => {
          pending += decoder.write(chunk)
          let end: number
          while ((end = pending.indexOf('\n')) >= 0) {
            processLine(pending.slice(0, end).trim())
            pending = pending.slice(end + 1)
          }
          pending = pending.slice(-16000)
        })
        flushers.push(() => processLine((pending + decoder.end()).trim()))
      }
      const timer = task.kind === 'login' ? setTimeout(() => {
        failureMessage = '登录检查超过允许时长，已结束当前平台'
        this.log(task, '登录检查超时，已请求结束。')
        this.terminateChild(child)
      }, (loginSettings.timeoutSeconds + 120) * 1000) : undefined
      const cleanupCookie = () => { if (cookieFile) try { rmSync(cookieFile, { force: true }) } catch { /* ignore */ } }
      child.once('error', () => { cleanupCookie(); if (timer) clearTimeout(timer); reject(new Error('无法启动采集进程，请重新运行安装检查')) })
      child.once('close', code => {
        cleanupCookie()
        flushers.forEach(flush => flush())
        if (timer) clearTimeout(timer)
        if (this.children.get(task.id) === child) this.children.delete(task.id)
        if (this.stopped.has(task.id)) resolve()
        else if (code !== 0 || failureMessage || (task.kind === 'login' && !authenticated)) reject(new Error(failureMessage || (task.kind === 'login' && !authenticated ? '登录检查未取得有效会话，不能标记完成' : '采集进程异常退出，请重试当前平台')))
        else resolve()
      })
    })
  }
  login(id: string, platform: string, action: string) {
    const active = this.tasks.find(t => t.id === id)
    if (!active || active.id !== id || active.state !== 'waiting_login' || active.currentPlatform !== platform) throw new Error('当前没有该平台的待登录步骤，请刷新任务状态')
    if (!['confirm_login', 'reopen_login', 'open_official'].includes(action)) throw new Error('无效的登录操作')
    const command = path.join(this.dataRoot, active.id, platform, 'login-command.json')
    writeFileSync(`${command}.tmp`, JSON.stringify({ action }), 'utf8')
    renameSync(`${command}.tmp`, command)
    this.log(active, action === 'confirm_login' ? '已请求检查登录会话，尚未确认成功。' : action === 'open_official' ? '已请求打开官方浏览器窗口，请在弹出的窗口中完成验证与登录。' : '已请求刷新官方登录页面与二维码。')
    if (action === 'open_official') {
      active.loginDiagnostic = undefined
      active.officialWindowOpen = true
    } else if (action === 'reopen_login') {
      active.loginDiagnostic = undefined
    }
    this.save()
  }
  loginQr(id: string) {
    const task = this.tasks.find(t => t.id === id)
    if (!task || task.id !== id || task.kind !== 'login' || task.accountAction === 'verify' || task.state !== 'waiting_login' || !task.currentPlatform) return null
    const file = path.join(this.dataRoot, task.id, task.currentPlatform, 'login-qr.png')
    try {
      const stat = statSync(file)
      if (Date.now() - stat.mtimeMs > 30000 || stat.size > 512000) return null
      const png = readFileSync(file)
      return png.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? png : null
    } catch { return null }
  }
  private terminateChild(child: ChildProcess) {
    if (!child.pid) return
    if (process.platform === 'win32') {
      // Kill only this owned process tree, including its dedicated browser.
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' })
      killer.on('error', () => { child.kill() })
    } else child.kill('SIGTERM')
  }
  stop(id: string) {
    const task = this.tasks.find(t => t.id === id && ['running','waiting_login','stopping'].includes(t.state))
    if (!task) throw new Error('该任务已结束或不存在')
    this.stopped.add(id)
    task.state = 'stopping'
    this.log(task, '正在停止当前采集进程，已完成结果会保留。')
    this.save()
    const child = this.children.get(id)
    if (child) this.terminateChild(child)
  }
  dispose() {
    for (const task of this.tasks.filter(t => ['running','waiting_login','stopping'].includes(t.state))) this.stop(task.id)
  }

}

const loopback = (address = '') => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
function allowedRequest(req: IncomingMessage) {
  if (!loopback(req.socket.remoteAddress)) return false
  try {
    const host = new URL(`http://${req.headers.host}`)
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host.hostname)) return false
    const origin = req.headers.origin
    if (origin && new URL(origin).host !== host.host) return false
    if (req.headers['sec-fetch-site'] === 'cross-site') return false
    return req.method === 'GET' || req.headers['x-opinion-client'] === 'local-console'
  } catch { return false }
}
export function collectorMiddleware(collector: OpinionCollector) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith('/api/opinion-collector')) return next()
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    const reply = (status: number, value: unknown) => { res.statusCode = status; res.end(JSON.stringify(value)) }
    if (!allowedRequest(req)) return reply(403, { error: '采集和平台登录须在运行服务的电脑操作，请在该电脑打开 http://127.0.0.1:5186/#/opinion/collection；局域网其他设备可查看业务页面，但不能远程控制采集浏览器。' })
    try {
      const route = req.url.split('?')[0]
      if (req.method === 'GET' && route === '/api/opinion-collector/accounts/qr') {
        const png = collector.loginQr(new URL(req.url, 'http://localhost').searchParams.get('id') || '')
        if (!png) return reply(404, { error: '二维码尚未就绪或已过期' })
        res.setHeader('Content-Type', 'image/png'); res.end(png); return
      }
      if (req.method === 'GET' && route === '/api/opinion-collector/status') return reply(200, collector.status())
      if (req.method !== 'POST') return reply(404, { error: '接口不存在' })
      let body = '', bytes = 0
      const decoder = new StringDecoder('utf8')
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 65536) { reply(413, { error: '请求内容过长' }); req.resume(); return }
        body += decoder.write(chunk)
      }
      body += decoder.end()
      const input = JSON.parse(body || '{}')
      if (route === '/api/opinion-collector/tasks') return reply(201, collector.start(input))
      if (route === '/api/opinion-collector/settings') return reply(200, collector.saveLoginSettings(input))
      if (route === '/api/opinion-collector/accounts/login') return reply(201, collector.startLogin(input.platform, input.action))
      if (route === '/api/opinion-collector/accounts/cookie') return reply(201, collector.importCookie(input.platform, input.cookie))
      if (route === '/api/opinion-collector/stop') { collector.stop(String(input.id)); return reply(200, { ok: true }) }
      if (route === '/api/opinion-collector/login') { collector.login(String(input.id), String(input.platform), String(input.action)); return reply(200, { ok: true }) }
      return reply(404, { error: '接口不存在' })
    } catch (error) { reply(400, { error: error instanceof Error ? error.message : '采集操作失败' }) }
  }
}

export function opinionCollectorPlugin(projectRoot: string, crawlerRoot?: string) {
  let collector: OpinionCollector | undefined
  const install = (server: any) => {
    collector = new OpinionCollector(projectRoot, crawlerRoot)
    server.middlewares.use(collectorMiddleware(collector))
    server.httpServer?.once('close', () => collector?.dispose())
  }
  return { name: 'local-opinion-collector', configureServer: install, configurePreviewServer: install }
}
