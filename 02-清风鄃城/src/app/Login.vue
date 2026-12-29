<script setup lang="ts">

import { ref, inject, onMounted, onBeforeUnmount } from 'vue'
import { loadCockpit } from './router'
import { preloadAmap, loadAmap } from './amap'
import { useRoute, useRouter } from 'vue-router'
import LoginClock from './LoginClock.vue'
import LakeView from './LakeView.vue'
import { Shield, Eye, EyeOff, LockKeyhole, UserRound, ArrowRight, ShieldCheck, Check } from 'lucide-vue-next'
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

const glass = ref<HTMLFormElement>()
let frame = 0
function trackLight(event: PointerEvent) {
  if(event.pointerType!=='mouse' || frame || !matchMedia('(min-width:901px) and (prefers-reduced-motion:no-preference)').matches) return
  frame=requestAnimationFrame(()=>{
    frame=0
    if(!glass.value) return
    const box=glass.value.getBoundingClientRect()
    glass.value.style.setProperty('--light-x',event.clientX-box.left+'px')
    glass.value.style.setProperty('--light-y',event.clientY-box.top+'px')
  })
}
function resetLight(){
  cancelAnimationFrame(frame)
  frame=0
}
onBeforeUnmount(resetLight)

function clearError() {
  error.value = ''
  invalidField.value = undefined
}
const sendWave=inject<(x:number,y:number)=>void>('loginWave')
const button=ref<HTMLButtonElement>()
// 退出时复用同一波源，直接以当前屏幕上的登录按钮为终点。
onMounted(()=>{
  if(!sceneOpen.value || !button.value) return
  const box=button.value.getBoundingClientRect()
  sendWave?.(box.left+box.width/2,box.top+box.height/2)
})
const splash=ref({key:0,x:0,y:0,size:0})
function ripple(event:MouseEvent){
  if(!button.value || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const box=button.value.getBoundingClientRect()
  // 键盘提交时以按钮中心为波源。
  const x=event.detail ? event.clientX-box.left : box.width/2
  const y=event.detail ? event.clientY-box.top : box.height/2
  splash.value={key:splash.value.key+1,x,y,size:2*Math.hypot(Math.max(x,box.width-x),box.height)}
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
    if (motion) {
      const box=button.value?.getBoundingClientRect()
      const wave=splash.value
      if(box) sendWave?.(box.left+(wave.key?wave.x:box.width/2),box.top+(wave.key?wave.y:box.height/2))
      await new Promise(resolve => window.setTimeout(resolve, 460))
    }
    const scene = motion ? playScene?.() : undefined
    // 先绘制转场首帧，避免路由挂载阻塞按钮水波与山水的交接。
    if (scene && !document.hidden) await new Promise<void>(resolve=>{
      const fallback=window.setTimeout(resolve,100)
      requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(fallback); resolve()}))
    })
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
  <main @pointermove="trackLight" @pointerleave="resetLight" class="login" :class="{departing:phase}" :inert="sceneOpen">
    <LakeView />
    <section class="hero" aria-label="清风夏津">
      <h1>清风夏津<span aria-hidden="true">廉政</span></h1>
      <p>夏津县纪检监察智慧监督平台</p>

    </section>
    <form ref="glass" class="panel" aria-labelledby="login-title" novalidate @submit.prevent="submit" @input="clearError">
      <LoginClock />
      <header>
        <h2 id="login-title">账号登录</h2>
        <span class="scan" aria-hidden="true"><Shield :size="44" :stroke-width="1.3"/><Check v-if="phase" :size="21"/><LockKeyhole v-else :size="17"/></span>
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
        <button ref="button" @click="ripple" class="submit" :class="{ ok: phase }" type="submit" :disabled="Boolean(phase) || submitting">
          <span v-if="splash.key" :key="splash.key" class="splash" aria-hidden="true"
            :style="{left:splash.x+'px',top:splash.y+'px',width:splash.size+'px'}"/>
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
  background:#fbefda;
}
.hero {text-align:center;transform:translate(9%,-17.3vh)}
h1 {
  display:flex;align-items:center;justify-content:center;
  font:normal clamp(68px,min(7.4vw,12vh),142px)/1.16 STXingkai,STKaiti,KaiTi,serif;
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
  width:clamp(370px,31vw,490px);max-width:94%;position:relative;
  padding:clamp(32px,3.1vw,48px);
  transform:translateX(-4%);
  background:linear-gradient(140deg,#dcf5ebdd,#ffffffea 31%,#f6fffcce 65%,#d8f4e9ce);
  backdrop-filter:blur(22px);

  border-radius:24px;
  border:2px solid #ffffff99;box-shadow:0 18px 48px #16594c24,0 0 16px #ffffff85,inset 0 0 18px #ffffff64;
}
header,.entry,.options,.remember,.submit,footer,.visibility {display:flex;align-items:center}
header,.options {justify-content:space-between}
h2 {font-size:28px;letter-spacing:.04em;line-height:1.35}
header{position:relative}
.scan{display:grid;place-items:center;color:#157f73;opacity:.72;position:absolute;right:2px;top:2px;transition:color .3s,opacity .3s}
.scan svg{grid-area:1/1}
.panel:focus-within .scan{opacity:1;color:#009e88}
.panel::before{content:'';position:absolute;top:-2px;left:7%;width:31%;height:2px;background:linear-gradient(90deg,transparent,#ffffff66,#fff,#ffffff66,transparent);box-shadow:0 0 9px 1px #ffffffdb}
.org {color:#59736f;margin:6px 0 30px;letter-spacing:.08em}
.field + .field {margin-top:20px}
.field label {display:block;font-weight:600;margin-bottom:8px}
.panel::after{
  content:'';position:absolute;inset:-2px;pointer-events:none;border-radius:inherit;padding:2px;
  background:radial-gradient(150px circle at var(--light-x,0px) var(--light-y,0px),#fff,#ffffffce 45%,transparent),linear-gradient(145deg,#ffffffed,#ffffff22 44%,#ffffffae 62%,#ffffff50);
  mask:linear-gradient(black 0 0) content-box,linear-gradient(black 0 0);
  mask-composite:exclude;
}
.scan::before{content:'';position:absolute;inset:-20px;border-radius:50%;background:radial-gradient(#49ebba4a,transparent 69%);z-index:-1}
.entry::after{position:absolute;content:'';bottom:-1px;left:5%;width:90%;height:2px;background:linear-gradient(90deg,transparent,#53e6cb,transparent);transform:scaleX(0);pointer-events:none}
.entry:focus-within:not(.invalid)::after{transform:scaleX(1)}
.entry {position:relative;height:52px;padding-left:16px;gap:12px;border:1px solid #d5e2df;border-radius:11px;background:#ffffffdb;color:#66817e;transition:.2s}
.entry:focus-within {border-color:#128d7c;box-shadow:0 0 0 2px #ffffffa8,0 6px 16px #12bd9a2e;color:var(--accent)}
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
.submit {justify-content:center;gap:12px;height:52px;width:100%;position:relative;overflow:hidden;border:1px solid #ecfffb;background:linear-gradient(168deg,#0ba993,#04776b 53%,#004943);color:white;font-size:16px;font-weight:600;border-radius:11px;box-shadow:0 7px 18px #12675f29;transition:.2s}
.submit::before{content:'';position:absolute;inset:0;width:38%;transform:translateX(-140%) skewX(-29deg);background:linear-gradient(90deg,transparent,#dceaff24 25%,#f5fcff87 48%,#ffffffb3 51%,#e0edff44 62%,transparent);pointer-events:none}
.splash{position:absolute;pointer-events:none;aspect-ratio:1;translate:-50% -50%;border-radius:50%;opacity:0;background:radial-gradient(circle closest-side,#fff1 24%,#c8e6ff44 65%,#f8ffff99 78%,transparent 80%,#ffffff55 95%,#fff 98%,transparent)}
.submit:hover {filter:brightness(1.06)}
.submit:active {transform:translateY(1px)}
footer {justify-content:center;gap:6px;margin-top:24px;font-size:13px;color:#637b78}
small {position:absolute;bottom:18px;right:3%;font-size:12px;color:#365e58;letter-spacing:.08em;text-shadow:0 1px 3px white}
@media(max-width:900px){
  .login {grid-template-columns:100%;align-content:center;gap:16px;padding:60px 0 54px}
  .login {gap:30px}
  .panel {transform:none;width:min(420px,90%)}
  .hero {transform:none;text-shadow:0 1px 8px #fff;background:radial-gradient(ellipse,#fff2dcdd 22%,transparent 72%)}
  .scan{transform:scale(.8);transform-origin:top right}
  h1 {font-size:clamp(42px,12vw,68px)}
  .hero p {font-size:min(15px,4vw);letter-spacing:.12em;gap:.5em;white-space:nowrap;margin:4px 0}
  h1 span {text-shadow:none}
  .panel {padding:28px 26px}
  .org {margin-bottom:20px}
  .entry input {font-size:16px}
  small {right:auto;background:#ffffffbc;padding:2px 10px;border-radius:6px}
}
@media(min-width:901px) and (max-width:1100px){.panel{transform:translateX(0)}}
@media(max-height:700px){
  .panel {padding-block:24px}
  .org, .options {margin-bottom:16px}
  footer,.field + .field {margin-top:14px}
}
@media(prefers-reduced-motion:no-preference){
  .entry::after{transition:transform .36s ease-out}
  .scan::before{animation:breathe 4s ease-in-out infinite alternate}
  @keyframes breathe{from{opacity:.32;transform:scale(.78)}to{opacity:1;transform:scale(1)}}
  .panel::before{animation:edge 9s ease-in-out infinite}
  @keyframes edge{0%,100%{opacity:0;transform:translateX(0)}15%,52%{opacity:1}65%,99%{transform:translateX(177%);opacity:0}}
  .submit:is(:hover,:focus-visible):not(:disabled)::before{animation:shine .83s cubic-bezier(.22,.58,.44,1)}
  .splash{animation:spread .73s cubic-bezier(.18,.56,.48,1)}
  @keyframes spread{from{scale:.025;opacity:1}45%{opacity:.74}to{scale:1.1;opacity:0}}
  @keyframes shine{to{transform:translateX(335%) skewX(-29deg)}}
  .departing :is(.hero,.panel,small){opacity:0;translate:0 -6px;transition:opacity .32s .14s,translate .32s .14s}
  .submit{transition:box-shadow .25s,transform .25s}
  .submit:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 9px 24px #07574644}
}
</style>
