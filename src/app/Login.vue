<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Eye, EyeOff, LockKeyhole, UserRound, ArrowRight, Radar, Scale, ShieldCheck, Sparkles, Check } from 'lucide-vue-next'
import BrandMark from './BrandMark.vue'
import { theme, themes, applyTheme } from './theme'
import { useSessionStore } from '@/stores/session'
import { useSystemStore } from '@/stores/system'
import { xiajinProfile } from '@/mock/geo'
import { countyOutline, townLayout, hqPoint, waterways, MAP_W, MAP_H } from '@/mock/xiajin-map'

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
/** 登录成功后的过渡：ok 按钮变为成功态，wipe 从按钮处展开品牌色幕布，随后进入工作台 */
const phase = ref<'' | 'ok' | 'wipe'>('')
const origin = ref('50% 50%')
const submitBtn = ref<HTMLButtonElement>()
const wait = (ms: number) => new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms))

/** 背景精绘线描：夏津县界、示意水系、县纪委枢纽与 14 乡镇光轨。 */
const outlinePath = 'M' + countyOutline.map(p => `${p[0]},${p[1]}`).join('L') + 'Z'
const seats = Object.values(townLayout)
const links = seats.flatMap((a, i) => seats.slice(i + 1).filter(b => Math.hypot(a[0] - b[0], a[1] - b[1]) < 95).map(b => [a, b] as const))
const hqLinks = seats.filter((_, i) => i % 2 === 0).map(p => {
  const mx = (hqPoint[0] + p[0]) / 2, my = (hqPoint[1] + p[1]) / 2 - 22
  return `M${hqPoint[0]},${hqPoint[1]} Q${mx.toFixed(1)},${my.toFixed(1)} ${p[0]},${p[1]}`
})

const highlights = [
  { icon: Radar, title: '问题发现', text: '信访研判、大数据穿透、智能巡察' },
  { icon: Scale, title: '审查审理', text: '资金流水穿透、要素抽取、文书校核' },
  { icon: Sparkles, title: '纪检智能体', text: '全景研判，引用溯源、人工把关' },
]

const baselineStats = [
  { value: '10镇2乡2街', label: '+1省级经济开发区' },
  { value: `${xiajinProfile.villagesCount}村/${xiajinProfile.communitiesCount}社`, label: `总面积 ${xiajinProfile.areaKm2} km²` },
  { value: `${xiajinProfile.residentPopWan}万`, label: `常住（总人口${xiajinProfile.totalPopWan}万）` },
  { value: xiajinProfile.partyMembers.toLocaleString(), label: `党员 · ${xiajinProfile.partyOrgs}党组织` },
]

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
  const b = submitBtn.value?.getBoundingClientRect()
  if (b) origin.value = `${b.left + b.width / 2}px ${b.top + b.height / 2}px`
  phase.value = 'ok'
  await wait(520)
  phase.value = 'wipe'
  await wait(640)
  const next = route.query.redirect
  const target = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//')
    ? router.resolve(next) : undefined
  const returnTo = target && (target.meta.module || target.name === 'forbidden' || target.name === 'cockpit') ? target.fullPath : '/cockpit'
  void router.replace(returnTo)
}
</script>

<template>
  <main class="login" :class="phase && `is-${phase}`">
    <!-- 礼仪装饰框线（借鉴政务宣瓷仪式感） -->
    <div class="lg-frame" aria-hidden="true" />

    <!-- 夏津县域精绘矢量底图（含水系与监督光轨） -->
    <svg class="county" :viewBox="`0 0 ${MAP_W} ${MAP_H}`" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <defs><clipPath id="lg-clip"><path :d="outlinePath" /></clipPath></defs>
      <path :d="outlinePath" class="c-fill" />
      <g clip-path="url(#lg-clip)">
        <path v-for="w in waterways" :key="w.id" :d="w.d" class="c-water" />
      </g>
      <line v-for="(l, i) in links" :key="i" :x1="l[0][0]" :y1="l[0][1]" :x2="l[1][0]" :y2="l[1][1]" class="c-link" />
      <path v-for="(d, i) in hqLinks" :key="'hq'+i" :d="d" class="c-arc" />
      <path :d="outlinePath" class="c-edge" />
      <g v-for="(p, i) in seats" :key="`s${i}`"><circle :cx="p[0]" :cy="p[1]" r="6.5" class="c-halo" /><circle :cx="p[0]" :cy="p[1]" r="2.5" class="c-dot" /></g>
      <g :transform="`translate(${hqPoint[0]},${hqPoint[1]})`">
        <circle r="13" class="c-hq-ring" />
        <circle r="5.5" class="c-hq-core" />
      </g>
    </svg>
    <div class="rings" aria-hidden="true" />

    <section class="intro">
      <header class="brand">
        <BrandMark :size="52" />
        <div><strong>夏津县纪检监察</strong><span>夏津县纪委监委 · 演示平台</span></div>
      </header>
      <div class="headline">
        <span class="hl-badge">智慧监督 · 执纪办案 · 全程留痕</span>
        <h1 class="serif">智能监督与执纪办案<br>一体化平台</h1>
        <p>以纪检大模型和规则引擎为支撑，贯通发现问题、审查审理、日常监督全流程。<br>智能引擎出疑点与初稿，纪检干部作判断与决定，全程审计留痕。</p>
      </div>

      <div class="base-stats">
        <div v-for="s in baselineStats" :key="s.label">
          <strong class="num">{{ s.value }}</strong>
          <span>{{ s.label }}</span>
        </div>
      </div>

      <ul class="points">
        <li v-for="h in highlights" :key="h.title"><span class="pi"><component :is="h.icon" :size="18" /></span><div><strong>{{ h.title }}</strong><small>{{ h.text }}</small></div></li>
      </ul>
      <footer class="intro-foot">建议使用新版浏览器，屏幕分辨率 1440×900 及以上 · 离线可用</footer>
    </section>

    <section class="panel" aria-labelledby="login-title">
      <form class="card" novalidate @submit.prevent="submit" @input="clearError">
        <div class="card-top">
          <span class="card-badge"><ShieldCheck :size="14" />统一安全登录</span>
          <div class="lg-themes" role="group" aria-label="切换页面配色">
            <button
              v-for="t in themes"
              :key="t.key"
              type="button"
              class="lt-dot"
              :class="{ on: theme === t.key }"
              :title="t.name"
              :aria-label="`切换${t.name}配色`"
              :style="{ background: `linear-gradient(135deg, ${t.swatch[0]} 0 55%, ${t.swatch[1]} 55%)` }"
              @click="applyTheme(t.key)"
            />
          </div>
        </div>
        <div class="card-head">
          <h2 id="login-title" class="serif">欢迎登录</h2>
          <p>请输入账号和密码进入监督工作台与驾驶舱</p>
        </div>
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
        <p v-if="error" id="login-error" class="error" role="alert">{{ error }}</p>
        <label class="remember">
          <input v-model="remember" type="checkbox" @change="!remember && session.forgetUsername()">
          记住账号
        </label>
        <button ref="submitBtn" class="submit" :class="{ ok: phase }" type="submit" :disabled="Boolean(phase) || submitting">
          <template v-if="phase"><span class="ok-mark"><Check :size="16" :stroke-width="3" aria-hidden="true" /></span>登录成功，正在进入</template>
          <template v-else-if="submitting">正在登录</template>
          <template v-else>登 录<ArrowRight :size="18" aria-hidden="true" /></template>
        </button>
        <p class="card-foot">登录后支持委领导、信访室、监督检查室、巡察办、审理室五种角色视角切换</p>
      </form>
    </section>
    <div v-if="phase === 'wipe'" class="wipe" :style="{ '--o': origin }" aria-hidden="true"><BrandMark :size="64" /></div>
  </main>
</template>

<style scoped>
.login{position:relative;overflow:hidden;width:100%;min-height:100vh;min-height:100dvh;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(440px,1fr);background:var(--brand-grad);color:var(--on-brand);color-scheme:light}
.login::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 22% 16%,rgba(255,220,162,.20),transparent 46%),radial-gradient(circle at 72% 108%,rgba(0,0,0,.32),transparent 58%);z-index:0}
.login::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:.32;background-image:radial-gradient(rgba(255,255,255,.22) 1px,transparent 1.2px);background-size:22px 22px;-webkit-mask-image:linear-gradient(100deg,#000 0%,transparent 60%);mask-image:linear-gradient(100deg,#000 0%,transparent 60%);z-index:0}
.lg-frame{position:fixed;inset:18px;z-index:0;border-radius:14px;border:1px solid rgba(255,226,174,.24);pointer-events:none}
.lg-frame::before{content:"";position:absolute;inset:5px;border-radius:10px;border:1px dashed rgba(255,226,174,.12)}

.county{position:absolute;z-index:0;left:15vw;top:52%;width:min(44vw,780px);transform:translateY(-50%);opacity:.82;pointer-events:none}
.c-fill{fill:rgba(255,230,184,.06)}
.c-water{fill:none;stroke:rgba(255,236,204,.16);stroke-width:3;stroke-linecap:round}
.c-edge{fill:none;stroke:rgba(255,214,150,.62);stroke-width:1.5;stroke-linejoin:round}
.c-link{stroke:rgba(255,214,150,.20);stroke-width:.8;stroke-dasharray:2 3}
.c-arc{fill:none;stroke:rgba(255,218,148,.48);stroke-width:1.1;stroke-dasharray:4 6;animation:lgFlow 4s linear infinite}
.c-halo{fill:rgba(255,214,150,.18)}
.c-dot{fill:var(--brand-accent-ink)}
.c-hq-ring{fill:rgba(255,214,150,.15);stroke:rgba(255,214,150,.65);stroke-width:1;transform-box:fill-box;transform-origin:center;animation:lgPulse 2.8s ease-out infinite}
.c-hq-core{fill:#FFE2A4;stroke:#fff;stroke-width:1.2}
@keyframes lgFlow{from{stroke-dashoffset:30}to{stroke-dashoffset:0}}
@keyframes lgPulse{0%{opacity:.9;transform:scale(.7)}75%{opacity:0;transform:scale(2)}100%{opacity:0}}

.rings{position:absolute;z-index:0;right:-260px;top:-260px;width:760px;height:760px;border-radius:50%;border:1px solid rgba(255,255,255,.1);box-shadow:0 0 0 70px rgba(255,255,255,.025),0 0 0 140px rgba(255,255,255,.02);pointer-events:none}

.intro{position:relative;z-index:1;display:flex;flex-direction:column;padding:46px 56px 34px 64px;min-width:0}
.brand{display:flex;align-items:center;gap:14px}
.brand strong{display:block;font-size:23px;font-weight:700;letter-spacing:.12em;line-height:1.3}
.brand span{display:block;font-size:12.5px;letter-spacing:.22em;opacity:.92;margin-top:2px}
.headline{margin-top:auto}
.hl-badge{display:inline-flex;align-items:center;padding:3px 12px;border-radius:999px;background:rgba(255,232,190,.14);border:1px solid rgba(255,222,164,.32);color:#FFE6B8;font-size:12px;letter-spacing:.12em;margin-bottom:14px}
.headline h1{font-size:clamp(36px,3.3vw,54px);line-height:1.22;font-weight:800;letter-spacing:.06em;text-shadow:0 2px 18px rgba(60,0,0,.25)}
.headline p{margin-top:16px;font-size:14.5px;line-height:1.85;opacity:.92;max-width:560px}

.base-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;max-width:560px;margin-top:24px}
.base-stats div{padding:11px 12px;border-radius:10px;background:rgba(255,255,255,.09);border:1px solid rgba(255,226,174,.20);backdrop-filter:blur(6px)}
.base-stats strong{display:block;font-size:19px;line-height:1.2;color:#FFE6B8;font-weight:800;white-space:nowrap}
.base-stats span{font-size:11.5px;opacity:.90}

.points{list-style:none;margin:18px 0 0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;max-width:740px}
.points li{display:flex;align-items:flex-start;gap:10px;padding:13px;border-radius:11px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);backdrop-filter:blur(4px)}
.pi{width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;flex:none;background:rgba(255,214,150,.18);color:var(--brand-accent-ink)}
.points strong{display:block;font-size:13.5px;font-weight:600}
.points small{display:block;font-size:12px;opacity:.90;line-height:1.45;margin-top:2px}
.intro-foot{margin-top:auto;padding-top:28px;font-size:12px;opacity:.88;letter-spacing:.04em}

.panel{position:relative;z-index:1;display:grid;place-items:center;padding:40px 56px 40px 24px}
.card{position:relative;z-index:2;width:min(100%,440px);padding:34px 38px 26px;border-radius:18px;background:#FFFDFB;color:#262321;border:1px solid rgba(255,232,190,.48);box-shadow:0 30px 80px rgba(40,0,0,.35),0 2px 0 rgba(255,255,255,.7) inset;animation:rise .5s var(--ease) both;transition:transform .5s var(--ease),box-shadow .5s var(--ease),opacity .4s}
.card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
.card-badge{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;color:var(--red-600);background:var(--red-50);padding:3px 10px;border-radius:12px}
.lg-themes{display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border-radius:999px;background:#F3EFE9;border:1px solid #E5DDD2}
.lt-dot{width:15px;height:15px;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.14) inset;transition:transform 150ms,box-shadow 150ms}
.lt-dot:hover{transform:scale(1.15)}
.lt-dot.on{box-shadow:0 0 0 2px #fff,0 0 0 3.5px #B81C28}

.card-head{margin-bottom:24px}
.card h2{font-size:28px;font-weight:700;letter-spacing:.06em;line-height:1.3}
.card-head p{font-size:13.5px;color:#6B655F;margin-top:4px}
.field+.field{margin-top:16px}
.field>label{display:block;font-size:13.5px;font-weight:600;color:#4a4440;margin-bottom:7px}
.entry{display:flex;align-items:center;gap:10px;height:48px;padding:0 6px 0 14px;border-radius:10px;background:#f8f5f1;border:1px solid #e6dfd5;color:#9a928a;transition:border-color var(--dur),background var(--dur),box-shadow var(--dur)}
.entry:hover{border-color:#d8cdc0}
.entry:focus-within{background:#fff;border-color:var(--red);box-shadow:0 0 0 4px var(--red-50);color:var(--red)}
.entry.invalid{border-color:var(--red);background:#fff}
.entry>svg,.visibility svg{width:19px;height:19px;stroke-width:1.8;flex:none}
.entry input{flex:1;min-width:0;height:100%;padding:0;border:0;background:transparent;color:#262321;outline:none;font-size:15px}
.entry input::placeholder{color:#776E65}
.visibility{display:grid;place-items:center;width:38px;height:38px;border-radius:8px;color:#9a928a}
.visibility:hover{color:var(--red);background:var(--red-25)}
.login :is(button,input[type="checkbox"]):focus-visible{outline:2px solid var(--red);outline-offset:2px}
.error{margin-top:10px;font-size:13px;color:var(--red-600)}
.remember{display:flex;align-items:center;gap:8px;width:fit-content;margin-top:15px;cursor:pointer;font-size:13.5px;color:#5b5550}
.remember input{width:16px;height:16px;margin:0;accent-color:var(--red);cursor:pointer}
.submit{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:50px;margin-top:20px;border-radius:10px;background:var(--brand-grad);color:var(--on-brand);font-size:16.5px;font-weight:700;letter-spacing:.1em;box-shadow:var(--shadow-red);transition:transform var(--dur),box-shadow var(--dur),filter var(--dur)}
.submit:hover{filter:brightness(1.06);transform:translateY(-1px)}
.submit:active{transform:translateY(0)}
.submit svg{transition:transform var(--dur)}
.submit:hover svg{transform:translateX(3px)}
.submit.ok{background:linear-gradient(140deg,#2C7A57,#1F5E42);box-shadow:0 8px 24px rgba(44,122,87,.3);cursor:default;transform:none;filter:none}
.ok-mark{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.22);animation:pop .4s var(--ease) both}
.card-foot{margin-top:16px;padding-top:12px;border-top:1px dashed #E8E1D8;font-size:12px;color:#78716A;text-align:center;line-height:1.5}
.is-ok .card,.is-wipe .card{transform:translateY(-4px);box-shadow:0 40px 90px rgba(60,0,0,.4)}
.intro,.county{transition:transform .9s var(--ease),opacity .6s}
.is-wipe .intro{opacity:0;transform:translateX(-24px)}
.is-wipe .county{opacity:0}
.is-wipe .card{opacity:0;transform:scale(.96)}
.wipe{position:fixed;inset:0;z-index:50;display:grid;place-items:center;background:var(--brand-grad);clip-path:circle(0 at var(--o));animation:wipe .64s cubic-bezier(.7,0,.25,1) forwards}
.wipe svg{opacity:0;animation:mark .5s .25s var(--ease) forwards}
@keyframes wipe{to{clip-path:circle(150vmax at var(--o))}}
@keyframes mark{from{opacity:0;transform:scale(.8)}to{opacity:1;transform:none}}
@keyframes pop{from{transform:scale(.4);opacity:0}to{transform:none;opacity:1}}
@media(prefers-reduced-motion:reduce){.wipe,.wipe svg,.ok-mark,.card,.c-arc,.c-hq-ring{animation:none}.wipe{clip-path:none}}
@keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@media(max-width:1100px){
  .login{grid-template-columns:1fr}
  .lg-frame{display:none}
  .intro{padding:32px 28px 8px}
  .headline{margin-top:24px}
  .points,.intro-foot,.base-stats{display:none}
  .panel{padding:24px 16px 48px}
  .county{left:50%;top:22%;width:120vw;transform:translate(-50%,-40%);opacity:.48}
}
@media(max-width:600px){.login{grid-template-columns:minmax(0,1fr)}.intro,.panel,.card{min-width:0}.intro{padding:24px 20px 0}.headline h1{font-size:clamp(26px,7vw,36px);overflow-wrap:anywhere}.brand strong{font-size:20px;letter-spacing:.04em}.brand span{letter-spacing:.04em}.card{padding:26px 22px}.card-top{flex-wrap:wrap}.panel{padding:20px 12px 32px}.headline p{font-size:14px}}
</style>
