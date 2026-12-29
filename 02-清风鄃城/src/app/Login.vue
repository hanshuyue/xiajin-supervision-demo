<script setup lang="ts">

import { ref, inject, onMounted, onBeforeUnmount } from 'vue'
import { loadCockpit } from './router'
import { preloadAmap, loadAmap } from './amap'
import { useRoute, useRouter } from 'vue-router'
import { Eye, EyeOff, LockKeyhole, UserRound, ArrowRight, ShieldCheck, Check } from 'lucide-vue-next'
import { useSessionStore } from '@/stores/session'
import { useSystemStore } from '@/stores/system'

const session = useSessionStore()
const router = useRouter()
const route = useRoute()
const username = ref(session.rememberedUsername())
const password = ref('')
const remember = ref(Boolean(username.value))
const showPassword = ref(false)
const accountInput = ref<HTMLInputElement>()
const passwordInput = ref<HTMLInputElement>()
const error = ref('')
const submitting = ref(false)
const invalidField = ref<'account' | 'password'>()
const phase = ref(false)
const sceneOpen = inject('sceneOpen', ref(false))
const playScene = inject<() => Promise<void>>('playScene')
const hideScene = inject<() => void>('hideScene')

// 仅为默认驾驶舱预热，业务深链、退出动画和节流网络不触发预取。
let idle = 0
let timer = 0
function warmCockpit() {
  if (sceneOpen.value || document.hidden || submitting.value || phase.value) return
  if (route.query.redirect && !String(route.query.redirect).startsWith('/cockpit')) return
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (connection?.saveData) return
  preloadAmap()
  void loadCockpit().catch(() => { /* 登录导航仍可重新加载 */ })
}
onMounted(() => {
  if (window.requestIdleCallback) idle = window.requestIdleCallback(warmCockpit, { timeout: 1200 })
  else timer = window.setTimeout(warmCockpit, 300)
})
onBeforeUnmount(() => {
  if (idle) window.cancelIdleCallback(idle)
  window.clearTimeout(timer)
})

function clearError() {
  error.value = ''
  invalidField.value = undefined
}
async function submit() {
  if (phase.value || submitting.value) return
  if (!username.value.trim() || !password.value) {
    const missingAccount = !username.value.trim()
    invalidField.value = missingAccount ? 'account' : 'password'
    error.value = missingAccount ? '请输入账号' : '请输入密码'
    const input = missingAccount ? accountInput : passwordInput
    input.value?.focus()
    return
  }
  submitting.value = true
  try {
    if (!await session.signIn(username.value, password.value, remember.value)) {
      invalidField.value = 'password'
      error.value = '账号或密码不正确，请重新输入'
      passwordInput.value?.focus()
      passwordInput.value?.select()
      return
    }
  } catch (err) {
    error.value = err instanceof Error && !(err instanceof TypeError) ? err.message : '连接失败，请稍后重试'
    return
  } finally { submitting.value = false }

  const system = useSystemStore()
  system.role = 'leader'
  system.log('system', '登录', '展示账号', '展示账号登录')
  phase.value = true
  const next = route.query.redirect
  const target = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//')
    ? router.resolve(next) : undefined
  const returnTo = target && (target.meta.module || target.name === 'forbidden' || target.name === 'cockpit') ? target.fullPath : '/cockpit'
  try {
    if (returnTo === '/cockpit' || target?.name === 'cockpit') void loadAmap()
    const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
    const scene = motion ? playScene?.() : undefined
    // 登录通过后，驾驶舱在转场背后立即挂载。
    const [failure] = await Promise.all([route.name === 'login' && router.replace(returnTo), scene])
    if (failure) {
      error.value = '页面未能打开，请重试'
    }
  } catch {
    error.value = '系统加载失败，请刷新后重试'
  } finally {
    hideScene?.()
    phase.value = false
  }
}
</script>


<template>
  <main class="login" :inert="sceneOpen">
    <svg class="currents" viewBox="0 0 1600 260" preserveAspectRatio="none" aria-hidden="true">
      <g v-for="i in 16" :key="i">
        <path :d="`M-20 ${58+i*6} C 350 ${340-i*10}, 600 ${30+i*7}, 935 ${130+i*5} S 1380 ${210-i*10}, 1620 ${30+i*9}`"
          :class="{ beam: i===6 || i===13 }" pathLength="100" />
      </g>
    </svg>
    <section class="hero" aria-label="清风夏津">
      <h1>清风夏津<span aria-hidden="true">廉政</span></h1>
      <p>夏津县纪检监察智慧监督平台</p>

    </section>
    <form class="panel" aria-labelledby="login-title" novalidate @submit.prevent="submit" @input="clearError">
      <header>
        <h2 id="login-title">账号登录</h2>
      </header>
      <p class="org">夏津县纪委监委</p>
        <div class="field">
          <label for="login-account">账号</label>
          <div class="entry" :class="{ invalid: invalidField === 'account' }">
            <UserRound aria-hidden="true" />
            <input id="login-account" ref="accountInput" v-model="username" name="username" autocomplete="username"
              autocapitalize="none" :spellcheck="false" required placeholder="请输入账号"
              :aria-invalid="invalidField === 'account'" :aria-describedby="error ? 'login-error' : undefined">
          </div>
        </div>
        <div class="field">
          <label for="login-password">密码</label>
          <div class="entry" :class="{ invalid: invalidField === 'password' }">
            <LockKeyhole aria-hidden="true" />
            <input id="login-password" ref="passwordInput" v-model="password" name="password" :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password" required placeholder="请输入密码"
              :aria-invalid="invalidField === 'password'" :aria-describedby="error ? 'login-error' : undefined">
            <button class="visibility" type="button" :aria-label="showPassword ? '隐藏密码' : '显示密码'"
              aria-controls="login-password" :aria-pressed="showPassword" @click="showPassword = !showPassword">
              <component :is="showPassword ? EyeOff : Eye" aria-hidden="true" />
            </button>
          </div>
        </div>
      <div class="options">
        <label class="remember">
          <input v-model="remember" type="checkbox" @change="!remember && session.forgetUsername()">记住账号
        </label>
        <p v-if="error" id="login-error" role="alert">{{ error }}</p>
      </div>
        <button class="submit" :class="{ ok: phase }" type="submit" :disabled="Boolean(phase) || submitting">
          <template v-if="phase"><span class="ok-mark"><Check :size="16" :stroke-width="3" aria-hidden="true" /></span>登录成功，正在进入</template>
          <template v-else-if="submitting">正在登录</template>
          <template v-else>登 录<ArrowRight :size="18" aria-hidden="true" /></template>
        </button>
      <footer><ShieldCheck :size="16" />仅限授权人员使用</footer>
    </form>
    <small>夏津县纪检监察 · 样例演示</small>
  </main>
</template>

<style scoped>
:global(html:has(main.login)) { scrollbar-gutter:auto }
.login {
  --ink:#103d3b;
  --accent:#087469;
  --focus:var(--accent);
  color:var(--ink);
  color-scheme:light;
  position:relative;
  display:grid;
  grid-template-columns:57% 43%;
  align-items:center;
  justify-items:center;
  min-height:100vh;
  min-height:100dvh;
  padding:54px 0;
  isolation:isolate;
  overflow:hidden;
  background:#edf2eb url('../assets/login/lake.png') center / cover no-repeat;
}
.login::before {
  content:''; position:absolute; inset:0; z-index:-1;
  background:linear-gradient(110deg,transparent 20%,#effefa21 54%,#9cdcd849),
    linear-gradient(0deg,#0f635945,transparent 22%);
}
.currents {
  position:absolute;bottom:0;left:0;width:100%;height:24%;z-index:-1;
  fill:none;stroke:#e4fffb80;stroke-width:.8;
}
.beam {stroke:#f6ffda;stroke-width:2;stroke-dasharray:5 95;filter:drop-shadow(0 0 3px #4dfbe1)}
@media(prefers-reduced-motion:no-preference){
  .beam {animation:flow 8s linear infinite}
  g:nth-child(13) .beam {animation-delay:-4s}
  @keyframes flow {to{stroke-dashoffset:-100}}
}
.hero {text-align:center;transform:translate(3%,-17vh)}
h1 {
  display:flex;align-items:center;justify-content:center;
  font:normal clamp(72px,7.4vw,142px)/1.16 STXingkai,STKaiti,KaiTi,serif;
  letter-spacing:.055em;color:#083f3b;
}
h1 span {
  writing-mode:vertical-rl;font:normal .19em/1.35 KaiTi,serif;letter-spacing:.1em;
  padding:.18em .03em .09em;background:#b34c3c;color:#fff7e7;
  border:1px solid #fff7e7;outline:2px solid #b34c3c;border-radius:4px;margin-left:.35em;
}
.hero p {display:flex;align-items:center;justify-content:center;gap:1em;font-size:clamp(18px,1.45vw,25px);font-weight:500;letter-spacing:.27em;color:#286764;margin:10px 0 1vh}
.hero p::before,.hero p::after {content:'';width:3em;height:1px;background:linear-gradient(90deg,transparent,#459a91)}
.hero p::after {transform:rotate(180deg)}
.panel {
  width:min(440px,90%);
  padding:clamp(32px,3.1vw,48px);
  transform:translateX(-6%);
  background:linear-gradient(135deg,#ffffffed,#f1fcf7cd);
  backdrop-filter:blur(22px);
  border:1px solid #fff;
  box-shadow:0 22px 68px #143e3921,0 3px 12px #15393108;
  border-radius:24px;
  border-top:3px solid #ffffff;
}
header,.entry,.options,.remember,.submit,footer,.visibility {display:flex;align-items:center}
header,.options {justify-content:space-between}
h2 {font-size:28px;letter-spacing:.04em;line-height:1.35}
.org {color:#59736f;margin:6px 0 30px;letter-spacing:.08em}
.field + .field {margin-top:20px}
.field label {display:block;font-weight:600;margin-bottom:8px}
.entry {height:52px;padding-left:16px;gap:12px;border:1px solid #d5e2df;border-radius:11px;background:#ffffffdb;color:#66817e;transition:.2s}
.entry:focus-within {border-color:var(--accent);box-shadow:0 0 0 3px #08857716;color:var(--accent)}
.entry.invalid {border-color:#c45242}
.entry svg {width:19px;height:19px;stroke-width:1.8}
.entry input {flex:1;min-width:0;height:100%;background:transparent;border:0;outline:0;color:#183936;font-size:15px;padding:0}
.entry input::placeholder {color:#829691}
.visibility {height:44px;width:44px;justify-content:center}
.visibility:hover {color:var(--accent)}
.options {margin:17px 0 24px;gap:8px;flex-wrap:wrap;font-size:13px;color:#455f5d}
.remember {gap:8px;cursor:pointer}
.remember input {margin:0;width:15px;height:15px;accent-color:var(--accent)}
#login-error {color:#aa382e}
.submit {justify-content:center;gap:12px;height:52px;width:100%;background:linear-gradient(105deg,#108778,#056258);color:white;font-size:16px;font-weight:600;border-radius:11px;box-shadow:0 7px 18px #12675f29;transition:.2s}
.submit:hover {filter:brightness(1.06)}
.submit:active {transform:translateY(1px)}
footer {justify-content:center;gap:6px;margin-top:24px;font-size:13px;color:#637b78}
small {position:absolute;bottom:18px;right:3%;font-size:12px;color:#365e58;letter-spacing:.08em;text-shadow:0 1px 3px white}
@media(max-width:900px){
  .login {grid-template-columns:100%;align-content:center;gap:16px;padding:60px 0 54px}
  .login {background-position:23% center;gap:30px}
  .panel {transform:none}
  .hero {transform:none;text-shadow:0 1px 8px #fff}
  h1 {font-size:clamp(42px,12vw,68px)}
  .hero p {font-size:min(15px,4vw);letter-spacing:.12em;gap:.5em;white-space:nowrap;margin:4px 0}
  h1 span {text-shadow:none}
  .panel {padding:28px 26px}
  .org {margin-bottom:20px}
  .entry input {font-size:16px}
  small {right:auto;background:#ffffffbc;padding:2px 10px;border-radius:6px}
}
@media(max-height:700px){
  .panel {padding-block:24px}
  .org, .options {margin-bottom:16px}
  footer,.field + .field {margin-top:14px}
}
@media(prefers-reduced-motion:no-preference){
  .login::after{content:'';position:absolute;pointer-events:none;z-index:-1;inset:55% -18% 16%;background:radial-gradient(ellipse,#fffdf496,transparent 65%);animation:mist 24s ease-in-out infinite alternate}
  @keyframes mist{from{transform:translateX(-18%);opacity:.28}to{transform:translateX(15%);opacity:.64}}
  .submit{transition:box-shadow .25s,transform .25s}
  .submit:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 9px 24px #07574644}
}
</style>
