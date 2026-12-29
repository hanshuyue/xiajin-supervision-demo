<script setup lang="ts">
import { inject, ref } from 'vue'
import { useRouter } from 'vue-router'
import { LogOut } from 'lucide-vue-next'
import { useSessionStore } from '@/stores/session'
import { toast } from '@/app/toast'

const session = useSessionStore()
const router = useRouter()
const playScene = inject<(exit: boolean) => Promise<void>>('playScene')
const hideScene = inject<() => void>('hideScene')
const pending = ref(false)

async function logout() {
  if (pending.value) return
  pending.value = true
  try {
    await session.signOut()
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    const scene = matchMedia('(prefers-reduced-motion: reduce)').matches ? undefined : playScene?.(true)
    try {
      await Promise.all([router.replace({ name: 'login' }), scene])
    } finally {
      hideScene?.()
    }
  } catch {
    toast('退出失败，请检查连接后重试', 'warn')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <button type="button" class="logout" title="退出登录" aria-label="退出登录" :disabled="pending" @click="logout">
    <LogOut :size="15" /><span>{{ pending ? '退出中' : '退出登录' }}</span>
  </button>
</template>

<style scoped>
.logout {flex:none;white-space:nowrap}
@media(max-width:1250px){.logout span{display:none}}
</style>
