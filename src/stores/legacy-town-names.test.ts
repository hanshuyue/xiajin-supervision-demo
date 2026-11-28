import { expect, it } from 'vitest'
import { townName } from '@/mock/geo'
import { replaceLegacyTownNames } from './legacy-town-names'

it('migrates legacy anonymized town labels (乡镇A-N) in saved records to official Xiajin township names without losing data', () => {
  const legacyOrder = [
    ['乡镇A', 'chengxi'], ['乡镇B', 'beichen'], ['乡镇C', 'chengdong'], ['乡镇D', 'xilin'],
    ['乡镇E', 'sangyuan'], ['乡镇F', 'donghe'], ['乡镇G', 'qinghe'], ['乡镇H', 'maixiang'],
    ['乡镇I', 'baita'], ['乡镇J', 'xinqiao'], ['乡镇K', 'qingyuan'], ['乡镇L', 'baimahu'],
    ['乡镇M', 'liuwan'], ['乡镇N', 'tianzhuang'],
  ] as const
  const records = (pairs: readonly (readonly [string, string])[]) => Object.fromEntries(pairs.map(([name, id]) => [
    `部门-${name}纪委`, { town: id, text: `核对${name}台账，保留人工备注`, status: '已完成' },
  ]))
  const expected = records(legacyOrder.map(([, id]) => [townName(id), id] as const))
  const migrated = replaceLegacyTownNames(JSON.stringify(records(legacyOrder)))
  expect(JSON.parse(migrated)).toEqual(expected)
  expect(replaceLegacyTownNames(migrated)).toBe(migrated)
})
