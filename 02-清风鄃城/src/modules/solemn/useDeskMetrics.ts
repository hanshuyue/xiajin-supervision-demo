import { computed } from 'vue'
import { useSystemStore } from '@/stores/system'
import { useCluesStore } from '@/stores/clues'
import { useOpinionStore } from '@/stores/opinion'
import { canVisit } from '@/app/permissions'

// 两个视图以同一份台账计算待办，只有人工确认合并的信访件才从待办中排除。
export function useDeskMetrics(county = false) {
  const system = useSystemStore()
  const clues = useCluesStore()
  const opinion = useOpinionStore()
  const canSee = (key: Parameters<typeof canVisit>[1]) => canVisit(system.role, key)
  const pendingClues = computed(() => clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto))
  const overdueClues = computed(() => !county && !canSee('clues') ? [] : pendingClues.value.filter(c => c.dl.state === '已超期'))
  const doneTasks = computed(() => system.tasks.filter(t => t.status === '已完成'))
  const doingTasks = computed(() => system.tasks.filter(t => t.status === '处理中'))
  const closureRate = computed(() => system.tasks.length ? Math.round((doneTasks.value.length / system.tasks.length) * 100) : 100)
  const overdueTotal = computed(() => system.overdue.length + overdueClues.value.length)
  const isOpinionDisposed = (t: typeof opinion.activeTopics[number]) => Boolean(t.disposition) || t.statusBucket === 'handled'
  const opinionPendingCount = computed(() => opinion.activeTopics.filter(t => !isOpinionDisposed(t)).length)
  const opinionHighPendingCount = computed(() => opinion.activeTopics.filter(t => !isOpinionDisposed(t) && t.level === 'high').length)
  const opinionDisposedCount = computed(() => opinion.activeTopics.filter(isOpinionDisposed).length)
  return { pendingClues, overdueClues, doneTasks, doingTasks, closureRate, overdueTotal, isOpinionDisposed, opinionPendingCount, opinionHighPendingCount, opinionDisposedCount }
}
