import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeCollectedPosts, validateCollectionConfig, validateLoginSettings } from '../../src/engines/opinion-collection'
import { collectionPlatforms, defaultCollectionConfig, defaultLoginSettings, type CollectionLoginSettings } from '../../src/types/opinion-collection'
import type { CollectionConfig, CollectionPlatform, CollectionTask, CollectionStatus } from '../../src/types/opinion-collection'

const activeStates = new Set(['running', 'waiting_login', 'stopping'])
const chinaNow = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })

const errorMessages: Record<string, string> = {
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
  comments_unavailable: '部分评论读取失败，已保留正文和已取得评论',
}
export function collectorProgress(line: string): { state?: 'waiting_login' | 'running'; message: string; error?: string; authenticated?: boolean; diagnostic?: boolean } | undefined {
  if (line.startsWith('OPINION_EVENT ')) {
    try {
      const event = JSON.parse(line.slice('OPINION_EVENT '.length))
      const bounded = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000 ? value : undefined
      const platform = collectionPlatforms.find(p => p.key === event.platform)?.name || '当前平台'
      const keyword = typeof event.keyword === 'string' ? event.keyword.slice(0, 60).replace(/[\r\n\x00]/g, '') : ''
      if (event.kind === 'stage') {
        const index = bounded(event.index)
        const total = bounded(event.total)
        const progress = index !== undefined ? `（${index}${total !== undefined ? `/${total}` : ''}）` : ''
        if (event.stage === 'search') return { state: 'running', message: `${platform}：正在检索关键词“${keyword}”。` }
        if (event.stage === 'detail') return { state: 'running', message: `${platform}：正在读取正文${progress}，取得后立即显示。` }
        if (event.stage === 'comments') return { state: 'running', message: `${platform}：正在读取评论${progress}，已取得正文可先预览。` }
      }
      if (event.kind === 'search_results' && bounded(event.count) !== undefined) return { message: `${platform}：关键词“${keyword}”本页返回 ${event.count} 条待处理记录${event.count === 0 ? '；本页没有匹配结果' : '，接下来读取正文'}。` }
      if (event.kind === 'result_saved' && bounded(event.count) !== undefined) return { message: `${platform}：已保存 ${event.count} 条正文${bounded(event.comments) !== undefined ? `、${event.comments} 条评论` : ''}，结果同步到下方列表。` }
      if (event.kind === 'item_failed') {
        const message = errorMessages[event.code] || (event.stage === 'comments' ? errorMessages.comments_unavailable! : errorMessages.detail_unavailable!)
        return { message, error: message }
      }
      if (event.kind === 'network_proxy_unavailable') return { message: '发现失效的本机代理，当前采集进程已改用直接连接；系统代理设置未修改。' }
      if (event.kind === 'login_diagnostic') {
        const diagnostics: Record<string, string> = {
          session_cookie_missing: '当前采集浏览器中尚未发现该平台的有效登录凭证，请确认登录的是弹出的独立采集浏览器。',
          page_not_ready: '平台页面尚未就绪，请等待页面加载后重新检查会话。',
          site_not_authenticated: '平台会话接口尚未确认登录，请完成手机确认或在当前平台页面重新登录。',
          session_query_failed: `平台会话查询未能完成：${errorMessages[event.reason] || '网络、平台验证或采集引擎适配异常'}。这不等同于账号未登录。`,
        }
        if (diagnostics[event.code]) return { message: diagnostics[event.code]!, diagnostic: true }
      }
      if (event.kind === 'waiting_login') return { state: 'waiting_login', message: '等待人工登录：请在采集浏览器中登录，完成后回到本页点击“我已登录，继续采集”。' }
      if (event.kind === 'login_not_ready') return { state: 'waiting_login', message: '尚未检测到登录会话。浏览器将保持打开，请完成扫码或手机确认后再点击继续。' }
      if (event.kind === 'login_confirmed') return { state: 'running', authenticated: true, message: '已检查本机平台会话，登录检查完成；平台是否允许采集仍以请求结果为准。' }
      if (event.kind === 'login_verification_failed') return { state: 'waiting_login', message: '检测到本机凭证，但平台会话验证未通过。请在浏览器中确认登录、检查网络后重试；当前不会开始采集。' }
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
  if (/search.*(?:failed|风控)|账号也许被风控|DataFetchError/.test(line)) return { message: '平台搜索请求失败，可能需要重新验证登录或稍后重试。', error: '平台搜索请求失败，已停止当前平台，请检查登录或平台验证' }
  if (/search.*keyword|搜索关键词/i.test(line)) return { message: '正在按关键词搜索公开内容。' }
}

export function crawlerArguments(config: CollectionConfig, platform: CollectionPlatform, output: string, runner: string) {
  return [runner, '--platform', platform, '--lt', 'qrcode', '--type', 'search',
    '--keywords', config.keywords.join(','), '--save_data_option', 'jsonl', '--save_data_path', output,
    '--crawler_max_notes_count', String(config.maxNotes), '--max_concurrency_num', '1',
    '--get_comment', String(config.comments && config.maxComments > 0), '--max_comments_count_singlenotes', String(config.maxComments),
    '--get_sub_comment', 'false', '--get_media', 'false', '--headless', 'false', '--enable_ip_proxy', 'false']
}

function readRows(directory: string, kind: 'contents' | 'comments', live = false): Record<string, unknown>[] {
  if (!existsSync(directory)) return []
  const rows: Record<string, unknown>[] = []
  // Paths are generated by this service; never accept an output path from the browser.
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) rows.push(...readRows(file, kind, live))
    else if (entry.isFile() && entry.name.includes(`_${kind}_`) && entry.name.endsWith('.jsonl')) {
      if (statSync(file).size > 20 * 1024 * 1024) throw new Error('单个采集文件超过 20MB，请缩小采集范围')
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
  private stopping = false
  private loginSettings: CollectionLoginSettings = validateLoginSettings(defaultLoginSettings)
  private profileChecks: Partial<Record<CollectionPlatform, { lastCheckedAt: string; method: 'qrcode' | 'manual' }>> = {}
  private preflight?: { at: number; checks: { label: string; ok: boolean; detail: string }[] }
  private lastLiveRead = 0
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
    if (changed) this.save()
  }
  private get historyPath() { return path.join(this.dataRoot, 'tasks.json') }
  private save() {
    mkdirSync(this.dataRoot, { recursive: true })
    const pending = `${this.historyPath}.tmp`
    writeFileSync(pending, JSON.stringify(this.tasks), 'utf8')
    renameSync(pending, this.historyPath)
  }
  private log(task: CollectionTask, text: string) {
    task.logs.push({ time: chinaNow(), text })
    task.logs = task.logs.slice(-200)
  }
  status(): CollectionStatus {
    if (this.active?.currentPlatform && this.active.kind !== 'login' && Date.now() - this.lastLiveRead > 1000) {
      this.lastLiveRead = Date.now()
      try { this.syncResults(this.active, this.active.currentPlatform, true) }
      catch { /* A full final read reports corrupt output; live status remains available. */ }
    }
    if (!this.preflight || Date.now() - this.preflight.at > 30000) {
      const source = existsSync(path.join(this.crawlerRoot, 'main.py'))
      const environment = existsSync(this.python)
      let browser = false
      if (environment) {
        const probe = spawnSync(this.python, ['-c', 'from playwright.sync_api import sync_playwright; import os; p=sync_playwright().start(); print("READY" if os.path.isfile(p.chromium.executable_path) else "MISSING"); p.stop()'], { cwd: this.crawlerRoot, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: path.join(this.projectRoot, '.tools', 'playwright-browsers') }, encoding: 'utf8', timeout: 10000, windowsHide: true })
        browser = probe.status === 0 && probe.stdout.trim() === 'READY'
      }
      this.preflight = { at: Date.now(), checks: [
        { label: '采集引擎', ok: source, detail: source ? '已找到本机 MediaCrawler' : '尚未安装，运行 npm run collector:setup' },
        { label: '运行环境', ok: environment, detail: environment ? '已找到独立 Python 环境' : '安装脚本会准备独立 Python 环境' },
        { label: '采集浏览器', ok: browser, detail: browser ? '独立 Chromium 已就绪，首次采集需扫码' : '安装脚本会安装采集浏览器' },
      ] }
    }
    const profiles = Object.fromEntries(collectionPlatforms.map(({ key }) => [key, { hasProfile: existsSync(path.join(this.dataRoot, 'browser-profiles', key)), ...this.profileChecks[key] }]))
    return { ready: this.preflight.checks.every(c => c.ok), checks: this.preflight.checks, tasks: this.tasks, loginSettings: this.loginSettings, profiles }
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
    const rows = normalizeCollectedPosts(platform, readRows(output, 'contents', live), readRows(output, 'comments', live), chinaNow(), task.config.comments ? task.config.maxComments : 0)
    const retained = rows.slice(0, task.config.maxNotes * task.config.keywords.length)
    // Replace this platform's snapshot when comments arrive or on final read, never append duplicates.
    const previous = new Map(task.results.map(row => [row.key, row.capturedAt]))
    for (const row of retained) if (previous.has(row.key)) row.capturedAt = previous.get(row.key)!
    task.results = [...task.results.filter(row => row.platform !== platform), ...retained]
    return { rows, retained }
  }
  startLogin(platform: unknown) {
    if (!collectionPlatforms.some(p => p.key === platform)) throw new Error('请选择支持的平台')
    return this.start({ ...defaultCollectionConfig, platforms: [platform], login: this.loginSettings }, 'login')
  }
  start(input: unknown, kind: 'collect' | 'login' = 'collect') {
    if (this.active) throw new Error('已有任务正在运行，请等待完成或先停止')
    const config = validateCollectionConfig(input && typeof input === 'object' ? { ...input, login: (input as CollectionConfig).login ?? this.loginSettings } : input)
    if (!this.status().ready) throw new Error('采集环境未就绪，请先按环境检查提示安装')
    const taskKind = kind === 'login' ? 'login' : config.mode === 'test' ? 'test' : 'collect'
    const task: CollectionTask = { id: `COL-${randomUUID()}`, kind: taskKind, config, state: 'running', startedAt: chinaNow(), logs: [], results: [] }
    this.tasks.unshift(task)
    this.tasks = this.tasks.slice(0, 20)
    this.active = task
    this.stopping = false
    this.log(task, kind === 'login' ? '登录检查任务已建立，本任务只处理账号登录，不搜索或采集内容。' : `${taskKind === 'test' ? '测试' : '采集'}任务已建立，仅执行所选平台：${config.platforms.map(p => collectionPlatforms.find(x => x.key === p)!.name).join('、')}。${config.continueOnError ? '平台失败后继续其他已选平台。' : '平台失败后停止。'}`)
    this.save()
    void this.run(task)
    return task
  }
  private async run(task: CollectionTask) {
    const failures: string[] = []
    try {
      for (const platform of task.config.platforms) {
        if (this.stopping) break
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
          this.log(task, message)
        }
        // Collect partial output even when stopped or the upstream process failed.
        try {
          const { rows, retained } = task.kind === 'login' ? { rows: [], retained: [] } : this.syncResults(task, platform)
          if (task.kind !== 'login') this.log(task, `本平台保留 ${retained.length} 条去重正文${rows.length > retained.length ? `（引擎按分页返回 ${rows.length} 条，已按所设上限截取）` : ''}；请人工核对属地后导入。`)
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
      task.state = this.stopping ? 'stopped' : failures.length ? 'failed' : 'completed'
      task.error = failures.length ? failures.join('；') : undefined
      if (task.kind !== 'login' && !task.results.length && !this.stopping && !failures.length) this.log(task, '未获得正文。可能无匹配内容、登录未完成或平台限制，请检查浏览器后调整关键词。')
    } finally {
      task.finishedAt = chinaNow()
      task.currentPlatform = undefined
      task.loginMessage = undefined
      this.log(task, `${task.kind === 'login' ? '登录检查' : '采集任务'}${task.state === 'completed' ? '完成' : task.state === 'stopped' ? '已停止' : '结束，存在异常'}${task.kind === 'login' ? '。' : `，共 ${task.results.length} 条结果。`}`)
      this.child = undefined
      this.active = undefined
      this.save()
    }
  }
  private runPlatform(task: CollectionTask, platform: CollectionPlatform, output: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const loginSettings = task.config.login?.[platform] || defaultLoginSettings[platform]
      const child = this.launch(this.python, crawlerArguments(task.config, platform, output, path.join(this.projectRoot, 'scripts', 'collector', 'run.py')), {
        cwd: this.crawlerRoot, shell: false, windowsHide: true,
        env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', MPLCONFIGDIR: path.join(this.dataRoot, 'font-cache'), PLAYWRIGHT_BROWSERS_PATH: path.join(this.projectRoot, '.tools', 'playwright-browsers'), OPINION_PROFILE_DIR: path.join(this.dataRoot, 'browser-profiles'), OPINION_COMMAND_FILE: path.join(output, 'login-command.json'), OPINION_LOGIN_SETTINGS: JSON.stringify(loginSettings), OPINION_JOB_KIND: task.kind || 'collect', OPINION_PLATFORM: platform },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      this.child = child
      let failureMessage = ''
      let authenticated = false
      const seen = new Set<string>()
      const processLine = (line: string) => {
        const progress = collectorProgress(line)
        if (!progress) return
        if (progress.error && !failureMessage) failureMessage = progress.error
        if (progress.diagnostic) task.loginDiagnostic = progress.message
        if (progress.authenticated) {
          task.loginDiagnostic = undefined
          authenticated = true
          this.profileChecks[platform] = { lastCheckedAt: chinaNow(), method: loginSettings.method }
          writeFileSync(path.join(this.dataRoot, 'session-checks.json'), JSON.stringify(this.profileChecks), 'utf8')
        }
        if (progress.state && !this.stopping) {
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
      const timer = setTimeout(() => {
        failureMessage = '单个平台运行超过允许时长，已结束当前平台'
        this.log(task, '单个平台运行超时，已请求结束，保留已取得的结果。')
        this.terminateChild(child)
      }, (loginSettings.timeoutSeconds + 900) * 1000)
      child.once('error', () => { clearTimeout(timer); reject(new Error('无法启动采集进程，请重新运行安装检查')) })
      child.once('close', code => {
        flushers.forEach(flush => flush())
        clearTimeout(timer)
        if (this.child === child) this.child = undefined
        if (this.stopping) resolve()
        else if (code !== 0 || failureMessage || (task.kind === 'login' && !authenticated)) reject(new Error(failureMessage || (task.kind === 'login' && !authenticated ? '登录检查未取得有效会话，不能标记完成' : '采集进程异常退出，请重试当前平台')))
        else resolve()
      })
    })
  }
  login(id: string, platform: string, action: string) {
    if (!this.active || this.active.id !== id || this.active.state !== 'waiting_login' || this.active.currentPlatform !== platform) throw new Error('当前没有该平台的待登录步骤，请刷新任务状态')
    if (action !== 'confirm_login' && action !== 'reopen_login') throw new Error('无效的登录操作')
    const command = path.join(this.dataRoot, this.active.id, platform, 'login-command.json')
    writeFileSync(`${command}.tmp`, JSON.stringify({ action }), 'utf8')
    renameSync(`${command}.tmp`, command)
    this.log(this.active, action === 'confirm_login' ? '已请求检查登录会话，尚未确认成功。' : '已请求重新打开登录页面。')
    this.save()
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
    if (!this.active || this.active.id !== id) throw new Error('该任务已结束或不存在')
    this.stopping = true
    this.active.state = 'stopping'
    this.log(this.active, '正在停止当前采集进程，已完成结果会保留。')
    this.save()
    if (this.child) this.terminateChild(this.child)
  }
  dispose() {
    if (this.active) this.stop(this.active.id)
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
    if (!allowedRequest(req)) return reply(403, { error: '采集控制台仅允许本机同源访问' })
    try {
      const route = req.url.split('?')[0]
      if (req.method === 'GET' && route === '/api/opinion-collector/status') return reply(200, collector.status())
      if (req.method !== 'POST') return reply(404, { error: '接口不存在' })
      let body = ''
      for await (const chunk of req) {
        body += chunk.toString('utf8')
        if (body.length > 8192) return reply(413, { error: '请求内容过长' })
      }
      const input = JSON.parse(body || '{}')
      if (route === '/api/opinion-collector/tasks') return reply(201, collector.start(input))
      if (route === '/api/opinion-collector/settings') return reply(200, collector.saveLoginSettings(input))
      if (route === '/api/opinion-collector/accounts/login') return reply(201, collector.startLogin(input.platform))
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
