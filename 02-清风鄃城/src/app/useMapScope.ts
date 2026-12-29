import { onActivated, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { towns, townName } from '@/mock/geo'

export const MAP_RETURN_KEY = 'xiajin-v2:mapReturn'
/** URL 保存镇街、当前问题与村社筛选，跨模块回看和刷新不丢失。 */
export function useMapScope() {
  const route = useRoute(), router = useRouter(), path = route.path
  const sharedScreen = path === '/cockpit' || !!route.meta.screen
  const active = () => sharedScreen ? route.path === '/cockpit' || !!route.meta.screen : route.path === path
  const town = ref(''), focus = ref(''), village = ref('')
  function read() {
    if (!active()) return
    const found = towns.find(t => t.id === route.query.town || t.name === route.query.town)
    town.value = found?.id || ''
    focus.value = typeof route.query.focus === 'string' ? route.query.focus : ''
    village.value = typeof route.query.village === 'string' ? route.query.village : ''
  }
  watch(() => route.fullPath, read, { immediate: true })
  onActivated(read)
  watch([town, focus, village], () => {
    if (!active()) return
    const query = { ...route.query, town: town.value || undefined, focus: focus.value || undefined, village: village.value || undefined }
    if ((route.query.town || '') === town.value && (route.query.focus || '') === focus.value && (route.query.village || '') === village.value) return
    void router.replace({ path: route.path, query })
  })
  function selectTown(id: string) { town.value = id; focus.value = ''; village.value = '' }
  function selectVillage(name: string) { village.value = name; focus.value = '' }
  onBeforeRouteLeave(to => {
    if (to.meta.screen || to.path === '/login' || to.path === '/cockpit' || to.path === '/solemn' || to.path === '/supervision/riskmap') return
    try { sessionStorage.setItem(MAP_RETURN_KEY, JSON.stringify({ to: route.fullPath, label: town.value ? `${townName(town.value)}${village.value ? ` · ${village.value}` : ''}问题地图` : '镇街总览' })) } catch { /* 浏览器未允许持久化时仍可正常导航 */ }
  })
  return { town, focus, village, selectTown, selectVillage }
}
