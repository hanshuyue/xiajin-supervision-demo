<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LockKeyhole, UserCheck } from 'lucide-vue-next'
import { UiButton, UiCard } from '@/design/ui'
import { useSystemStore } from '@/stores/system'
import { roles } from './permissions'
import { modules } from './modules'
import type { RoleKey } from '@/types'

const route = useRoute(), router = useRouter(), system = useSystemStore()
const isSolemn = computed(() => route.path.startsWith('/solemn'))
const fromPath = computed(() => String(route.query.from || ''))
const normalizedFrom = computed(() => fromPath.value.replace(/^\/solemn\/app/, ''))
const target = computed(() => modules.find(m => normalizedFrom.value.startsWith(`/${m.key}`)))
const allowed = computed(() => (Object.keys(roles) as RoleKey[]).filter(r => target.value && roles[r].modules.includes(target.value.key)))

function switchAndOpen(role: RoleKey) {
  system.setRole(role)
  const dest = fromPath.value && fromPath.value.startsWith('/') ? fromPath.value : (isSolemn.value ? '/solemn/workbench' : '/home/dashboard')
  void router.replace(dest)
}
</script>
<template>
  <div class="page forbidden">
    <UiCard>
      <div class="box">
        <span class="lock"><LockKeyhole :size="26" /></span>
        <h1>当前角色无权访问「{{ target?.title || '该页面' }}」</h1>
        <p>您当前是 <strong>{{ roles[system.role].name }}</strong>。按细粒度权限设置，该模块仅对以下角色开放：{{ allowed.map(r => roles[r].name).join('、') || '—' }}。</p>
        <div v-if="allowed.length" class="quick-roles">
          <span class="qr-lbl">演示快捷切换角色并访问：</span>
          <div class="qr-list">
            <UiButton v-for="r in allowed" :key="r" size="sm" variant="secondary" :icon="UserCheck" @click="switchAndOpen(r)">切换为 {{ roles[r].name }}</UiButton>
          </div>
        </div>
        <p class="muted">正式部署时由统一身份认证系统按岗位自动授予对应模块权限。</p>
        <UiButton variant="primary" @click="router.push(isSolemn ? '/solemn/workbench' : '/home/dashboard')">返回工作台</UiButton>
      </div>
    </UiCard>
  </div>
</template>
<style scoped>
.box{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;padding:48px 20px}
.lock{width:60px;height:60px;border-radius:18px;background:var(--red-50);color:var(--red);display:flex;align-items:center;justify-content:center;margin-bottom:6px}
h1{font-size:20px}
p{max-width:560px;color:var(--text-2)}
.quick-roles{display:flex;flex-direction:column;align-items:center;gap:8px;margin:4px 0}
.qr-lbl{font-size:12.5px;color:var(--text-3)}
.qr-list{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
</style>
