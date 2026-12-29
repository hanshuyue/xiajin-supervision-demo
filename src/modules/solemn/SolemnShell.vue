<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowRight, ChevronRight, Lock, MonitorPlay, Sparkles,
  Sun, Moon, LayoutDashboard, RotateCcw,
} from 'lucide-vue-next'
import BrandMark from '@/app/BrandMark.vue'
import AssistantPanel from '@/app/AssistantPanel.vue'
import Toaster from '@/app/Toaster.vue'
import { dossierRequest } from '@/app/useDossierAgent'
import { toast } from '@/app/toast'
import { modules, moduleOf, featureOf } from '@/app/modules'
import { roles, canVisit } from '@/app/permissions'
import { useSystemStore } from '@/stores/system'
import { useOpinionStore } from '@/stores/opinion'
import { useCluesStore } from '@/stores/clues'
import { useSupervisionStore } from '@/stores/supervision'
import { useBankFlowStore } from '@/stores/bankflow'
import { useInspectionStore } from '@/stores/inspection'
import { useCasesStore } from '@/stores/cases'
import { useArchiveStore } from '@/stores/outreach'
import type { ModuleKey, RoleKey } from '@/types'

const route = useRoute()
const router = useRouter()
const system = useSystemStore()
const opinion = useOpinionStore()
useCluesStore(); useSupervisionStore(); useBankFlowStore(); useInspectionStore(); useCasesStore(); useArchiveStore()

const themeStyle = ref<'celadon' | 'parchment'>('celadon')
const aiOpen = ref(false)
const resetOpen = ref(false)
watch(dossierRequest, v => { if (v) aiOpen.value = true })

const activeModule = computed(() => moduleOf(String(route.meta.module || '')))
const activeFeature = computed(() => featureOf(String(route.meta.module || ''), String(route.meta.feature || '')))
const navModule = computed(() => activeModule.value || moduleOf('clues')!)
const topbarModules = computed(() => modules.filter(m => !m.hideInTopbar && m.key !== 'home'))

const seats: { key: RoleKey; label: string }[] = [
  { key: 'leader', label: '委领导统筹' },
  { key: 'xinfang', label: '信访室受理' },
  { key: 'jiandu', label: '监督检查室' },
  { key: 'xuncha', label: '巡察办整改' },
  { key: 'shenli', label: '案件审理室' },
]

function selectSeat(key: RoleKey) {
  system.setRole(key)
  const m = route.meta.module as ModuleKey | undefined
  if (m && !canVisit(key, m)) void router.push('/solemn/workbench')
  toast(`已切换至「${roles[key].name}」视角`, 'info')
}

function doResetDemo() {
  system.reset()
  resetOpen.value = false
  toast('已恢复全县初始演示数据', 'ok')
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (resetOpen.value) resetOpen.value = false
    else if (aiOpen.value) aiOpen.value = false
  }
}
onMounted(() => window.addEventListener('keydown', onKeyDown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown))
</script>

<template>
  <div class="ss-system" :class="`theme-${themeStyle}`">
    <!-- 第二套系统专属顶栏（青黛玉瓷 / 宣瓷红头） -->
    <header class="ss-topbar">
      <RouterLink to="/solemn/workbench" class="ss-brand">
        <span class="ss-seal"><BrandMark :size="22" /></span>
        <div>
          <div class="ss-brow">
            <strong class="serif">夏津县纪委监委 · 业务专办系统</strong>
            <em class="ss-chop serif">清风鄃城</em>
          </div>
          <small>第二套独立业务系统</small>
        </div>
      </RouterLink>

      <nav class="ss-modnav" aria-label="第二套业务模块">
        <template v-for="m in topbarModules" :key="m.key">
          <RouterLink
            v-if="canVisit(system.role, m.key)"
            :to="`/solemn/app/${m.key}`"
            class="smn-item"
            :class="{ on: activeModule?.key === m.key }"
          >
            <component :is="m.icon" :size="14" />
            <span>{{ m.short }}</span>
            <i v-if="m.key === 'opinion' && opinion.pendingTopics.length" class="smn-dot num">{{ opinion.pendingTopics.length }}</i>
          </RouterLink>
          <span v-else class="smn-item locked" :title="`${roles[system.role].name}无权访问`">
            <Lock :size="12" />{{ m.short }}
          </span>
        </template>
      </nav>

      <div class="ss-actions">
        <button type="button" class="ss-btn" @click="themeStyle = themeStyle === 'celadon' ? 'parchment' : 'celadon'">
          <Sun v-if="themeStyle === 'celadon'" :size="13" />
          <Moon v-else :size="13" />
          <span>{{ themeStyle === 'celadon' ? '宣瓷红头' : '青黛玉瓷' }}</span>
        </button>
        <button type="button" class="ss-btn gold" :class="{ on: aiOpen }" @click="aiOpen = !aiOpen">
          <Sparkles :size="13" /><span>纪法智脑</span>
        </button>
        <button type="button" class="ss-btn" @click="router.push('/solemn/workbench')">
          <LayoutDashboard :size="13" /><span>返回工作台</span>
        </button>
        <button type="button" class="ss-btn pri" @click="router.push('/solemn')">
          <MonitorPlay :size="13" /><span>执纪指挥屏</span><ArrowRight :size="12" />
        </button>
        <button type="button" class="ss-icon" title="恢复初始演示数据" @click="resetOpen = true">
          <RotateCcw :size="13" />
        </button>
      </div>
    </header>

    <!-- 第二套次级席位条 -->
    <div class="ss-seatbar">
      <span class="ssb-lbl serif">执纪席位</span>
      <div class="ssb-list">
        <button
          v-for="s in seats"
          :key="s.key"
          type="button"
          :class="{ on: system.role === s.key }"
          @click="selectSeat(s.key)"
        >{{ s.label }}</button>
      </div>
      <button type="button" class="ssb-orig" @click="router.push('/home/dashboard')">切换第一套原版 ›</button>
    </div>

    <div class="ss-body">
      <aside v-if="activeModule && route.name !== 'solemn.forbidden'" class="ss-rail">
        <div class="sr-head">
          <span class="srh-ic"><component :is="navModule.icon" :size="16" /></span>
          <div>
            <strong>{{ navModule.title }}</strong>
            <small class="num">{{ navModule.features.length }} 项专业功能</small>
          </div>
        </div>

        <nav class="sr-nav">
          <RouterLink
            v-for="f in navModule.features"
            :key="f.key"
            :to="`/solemn/app/${navModule.key}/${f.key}`"
            class="srn-item"
            active-class="on"
          >
            <span class="srn-ic"><component :is="f.icon" :size="15" /></span>
            <span class="srn-txt">{{ f.title }}</span>
          </RouterLink>
        </nav>

        <div class="sr-foot">
          <RouterLink to="/solemn/workbench" class="srf-btn">返回清风工作台</RouterLink>
          <RouterLink to="/solemn" class="srf-btn pri">三维指挥中心</RouterLink>
        </div>
      </aside>

      <main class="ss-main" :class="{ 'with-ai': aiOpen }">
        <div v-if="activeModule" class="ss-pagehead">
          <div class="ssp-crumb">
            <RouterLink to="/solemn/workbench">清风工作台</RouterLink>
            <ChevronRight :size="12" />
            <RouterLink :to="`/solemn/app/${activeModule.key}`">{{ activeModule.title }}</RouterLink>
            <template v-if="activeFeature">
              <ChevronRight :size="12" />
              <span>{{ activeFeature.title }}</span>
            </template>
          </div>
          <h2 class="serif">{{ activeFeature?.title || activeModule.title }}</h2>
          <p v-if="activeFeature?.desc">{{ activeFeature.desc }}</p>
        </div>

        <RouterView v-slot="{ Component, route: r }">
          <KeepAlive :max="20"><component :is="Component" :key="String(r.name)" /></KeepAlive>
        </RouterView>

        <footer class="ss-foot">
          <span>清风鄃城 · 夏津县纪委监委第二套独立业务系统</span>
          <span>智能引擎输出仅为疑点参考，定性、量纪、审批与处置权由纪检干部行使</span>
        </footer>
      </main>
    </div>

    <div v-if="resetOpen" class="ss-mask" @click.self="resetOpen = false">
      <article class="ss-modal">
        <h3 class="serif">确认恢复全县初始演示数据？</h3>
        <p>将恢复所有初始样例线索、核查任务与巡察销号状态。</p>
        <div>
          <button type="button" class="ss-mbtn" @click="resetOpen = false">取消</button>
          <button type="button" class="ss-mbtn pri" @click="doResetDemo">确认重置</button>
        </div>
      </article>
    </div>

    <AssistantPanel v-model:open="aiOpen" />
    <Toaster />
  </div>
</template>

<style scoped>
.ss-system{
  --bg:#EAEFF0;--surface:#FAFCFC;--surface-2:#EEF4F4;--surface-3:#E4EDED;
  --chrome:#163C3D;--chrome-2:#1E4D4E;--chrome-ink:#F2F7F6;
  --red:#163C3D;--red-600:#113031;--red-50:#E7F0F0;--red-25:#F3F8F8;--red-line:rgba(22,60,61,.24);
  --gold:#B68936;--gold-soft:#DFC07D;--gold-line:rgba(182,137,54,.38);--crimson:#AE1922;
  --text:#1B2C2D;--text-2:#4B6162;--text-3:#6B8182;--text-4:#7D9293;
  --line:rgba(22,60,61,.14);--line-2:rgba(22,60,61,.24);
  --card-bg:#FAFCFC;--card-border:rgba(22,60,61,.14);
  width:100vw;height:100vh;overflow:hidden;background:var(--bg);color:var(--text);
  display:flex;flex-direction:column;font-family:var(--font);
}
.ss-system.theme-parchment{
  --bg:#EFEAE1;--surface:#FCF9F3;--surface-2:#F4EEE4;--surface-3:#EAE1D3;
  --chrome:#6B131A;--chrome-2:#821922;--chrome-ink:#FFF9EE;
  --red:#6B131A;--red-600:#560E14;--red-50:#F6EAEA;--red-25:#FBF5F5;--red-line:rgba(107,19,26,.24);
  --gold:#A87A28;--gold-soft:#F0D395;--crimson:#9E121B;
  --text:#241A18;--text-2:#5A4B45;--text-3:#82726A;
  --line:rgba(130,25,34,.16);--line-2:rgba(130,25,34,.28);
  --card-bg:#FCF9F3;--card-border:rgba(130,25,34,.16);
}

.ss-topbar{
  height:56px;padding:0 14px;flex:none;display:flex;align-items:center;gap:10px;
  background:radial-gradient(circle at 12% 50%,rgba(223,192,125,.14) 0%,transparent 38%),linear-gradient(105deg,var(--chrome) 0%,var(--chrome-2) 55%,var(--chrome) 100%);
  border-bottom:1.5px solid var(--gold);color:var(--chrome-ink);
}
.ss-brand{display:flex;align-items:center;gap:9px;text-decoration:none;color:inherit;flex:none}
.ss-seal{width:34px;height:34px;border-radius:6px;background:linear-gradient(145deg,#BD1822,#7E0C14);border:1.5px solid rgba(240,211,149,.86);display:grid;place-items:center}
.ss-brow{display:flex;align-items:center;gap:6px}
.ss-brow strong{font-size:15px;letter-spacing:.06em;color:var(--chrome-ink)}
.ss-chop{font-style:normal;padding:1px 5px;border-radius:3px;font-size:9.5px;font-weight:700;background:rgba(189,24,34,.94);color:#FFF6E0;border:1px solid rgba(240,211,149,.82)}
.ss-brand small{display:block;font-size:10px;color:var(--gold-soft);opacity:.9}

.ss-modnav{display:flex;align-items:center;gap:3px;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none}
.ss-modnav::-webkit-scrollbar{display:none}
.smn-item{
  height:30px;padding:0 6px;border-radius:5px;display:inline-flex;align-items:center;gap:3.5px;
  font-size:11.5px;color:rgba(242,247,246,.82);text-decoration:none;white-space:nowrap;flex:none;
}
.smn-item:hover{background:rgba(255,255,255,.12);color:#fff}
.smn-item.on{background:rgba(255,255,255,.18);color:#fff;font-weight:700;box-shadow:inset 0 0 0 1px rgba(240,211,149,.55)}
.smn-item.locked{opacity:.48;cursor:not-allowed}
.smn-dot{font-style:normal;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:#AE1922;color:#FFF8EB;font-size:10px;font-weight:700;display:grid;place-items:center}

.ss-actions{display:flex;align-items:center;gap:5px;flex:none}
.ss-btn{
  height:28px;padding:0 9px;border-radius:4px;border:1px solid rgba(255,255,255,.22);
  background:rgba(255,255,255,.10);color:var(--chrome-ink);font-size:11.5px;font-weight:600;
  display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;
}
.ss-btn:hover{border-color:var(--gold-soft);background:rgba(255,255,255,.18)}
.ss-btn.gold{border-color:rgba(240,211,149,.72);background:rgba(240,211,149,.16);color:#FFF4D6}
.ss-btn.pri{background:linear-gradient(135deg,#C41C26,#94111A);border-color:rgba(236,204,136,.65);color:#FFF8EB}
.ss-icon{width:28px;height:28px;border-radius:4px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.10);color:var(--chrome-ink);display:grid;place-items:center;cursor:pointer}

.ss-seatbar{
  height:36px;padding:0 18px;flex:none;display:flex;align-items:center;gap:12px;
  background:var(--surface);border-bottom:1px solid var(--line);
}
.ssb-lbl{font-size:11.5px;font-weight:700;color:var(--chrome);padding-right:10px;border-right:1px solid var(--line)}
.ssb-list{display:flex;align-items:center;gap:4px;flex:1}
.ssb-list button{height:26px;padding:0 10px;border-radius:4px;font-size:12px;font-weight:600;color:var(--text-2);cursor:pointer;background:transparent}
.ssb-list button.on{background:var(--surface-2);color:var(--crimson);box-shadow:inset 0 -2px 0 var(--crimson)}
.ssb-orig{font-size:11.5px;font-weight:600;color:var(--text-3);cursor:pointer}
.ssb-orig:hover{color:var(--crimson)}

.ss-body{flex:1;min-height:0;display:flex;overflow:hidden}
.ss-rail{
  width:214px;flex:none;padding:12px 10px;background:linear-gradient(180deg,var(--surface) 0%,var(--surface-2) 100%);
  border-right:1px solid var(--line);display:flex;flex-direction:column;gap:10px;overflow-y:auto;
}
.sr-head{display:flex;align-items:center;gap:9px;padding:6px 6px 10px;border-bottom:1px solid var(--line)}
.srh-ic{width:30px;height:30px;border-radius:6px;background:var(--chrome);color:#FFF8EB;display:grid;place-items:center;flex:none}
.sr-head strong{display:block;font-size:13.5px;color:var(--text)}
.sr-head small{font-size:11px;color:var(--text-3)}
.sr-nav{display:flex;flex-direction:column;gap:4px}
.srn-item{
  display:flex;align-items:center;gap:8px;padding:8px 9px;border-radius:5px;
  color:var(--text-2);font-size:12.5px;text-decoration:none;border-left:3px solid transparent;
}
.srn-item:hover{background:var(--surface-2);color:var(--text)}
.srn-item.on{background:var(--surface-2);border-left-color:var(--crimson);color:var(--crimson);font-weight:700}
.srn-ic{width:24px;height:24px;border-radius:4px;background:rgba(22,60,61,.08);color:var(--chrome);display:grid;place-items:center;flex:none}
.srn-item.on .srn-ic{background:var(--crimson);color:#FFF8EB}

.sr-foot{margin-top:auto;display:grid;grid-template-columns:1fr;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.srf-btn{
  padding:7px 10px;border-radius:5px;text-align:center;font-size:12px;font-weight:700;text-decoration:none;
  border:1px solid var(--line-2);background:var(--surface);color:var(--chrome);
}
.srf-btn.pri{background:var(--crimson);border-color:transparent;color:#FFF8EB}

.ss-main{flex:1;min-width:0;overflow-y:auto;padding:18px 24px 24px}
.ss-pagehead{margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.ssp-crumb{display:flex;align-items:center;gap:4px;font-size:11.5px;color:var(--text-3);margin-bottom:4px}
.ssp-crumb a{color:var(--chrome);text-decoration:none;font-weight:600}
.ss-pagehead h2{margin:0;font-size:18px;color:var(--chrome)}
.ss-pagehead p{margin:3px 0 0;font-size:12.5px;color:var(--text-3)}
.ss-foot{margin-top:20px;padding-top:10px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-size:11px;color:var(--text-3)}

.ss-mask{position:fixed;inset:0;z-index:300;background:rgba(16,32,34,.5);display:grid;place-items:center}
.ss-modal{width:min(420px,92vw);padding:18px 20px;border-radius:8px;background:var(--surface);border:1px solid var(--line-2);border-top:3px solid var(--chrome)}
.ss-modal h3{margin:0 0 8px;font-size:16px;color:var(--chrome)}
.ss-modal p{margin:0 0 14px;font-size:12.5px;color:var(--text-2);line-height:1.6}
.ss-modal>div{display:flex;justify-content:flex-end;gap:8px}
.ss-mbtn{height:30px;padding:0 12px;border-radius:4px;border:1px solid var(--line-2);background:var(--surface-2);font-size:12px;font-weight:600;cursor:pointer}
.ss-mbtn.pri{background:var(--crimson);border-color:transparent;color:#FFF8EB}

@media(max-width:1420px){
  .ss-topbar{padding:0 10px;gap:7px}
  .ss-brand small,.ss-chop{display:none}
  .ss-brow strong{font-size:14px;letter-spacing:.03em}
  .smn-item{padding:0 5px;font-size:11px}
  .ss-btn{padding:0 7px;font-size:11px}
}
@media(max-width:1300px){
  .smn-item>svg{display:none}
  .ss-rail{width:190px;padding:10px 8px}
  .ss-main{padding:14px 16px 20px}
}
</style>
