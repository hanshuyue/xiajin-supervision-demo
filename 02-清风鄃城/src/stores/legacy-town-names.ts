// 将旧版浏览器缓存中的脱敏代称（乡镇A–乡镇N）自动迁移为夏津县官方真实乡镇街道名称，保留办理进度与人工备注。
const aliasToReal: Record<string, string> = {
  乡镇A: '银城街道',
  乡镇B: '北城街道',
  乡镇C: '南城镇',
  乡镇D: '新盛店镇',
  乡镇E: '苏留庄镇',
  乡镇F: '雷集镇',
  乡镇G: '东李镇',
  乡镇H: '香赵庄镇',
  乡镇I: '宋楼镇',
  乡镇J: '双庙镇',
  乡镇K: '郑保屯镇',
  乡镇L: '白马湖镇',
  乡镇M: '渡口驿乡',
  乡镇N: '田庄乡',
}

export function replaceLegacyTownNames(text: string) {
  return text.replace(/乡镇[A-N]/g, m => aliasToReal[m] || m)
}
