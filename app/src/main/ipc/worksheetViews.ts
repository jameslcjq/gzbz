import { getPersonnelStatusViews } from '../services/personnelStatus'
import type { WorksheetMeta } from '../../shared/types'

// 工作表「可见视图」顺序编排：app:get-summary 与 worksheet:list-records 共用的共享助手。

export function getVisibleViews(item: WorksheetMeta): Array<{
  viewId?: string
  name?: string
}> {
  const allOnlyWorksheetNames = new Set([
    '\u4e00\u4f53\u5316\u9000\u4f11',
    '\u4e00\u4f53\u5316\u5176\u4ed6',
    '\u7ee9\u6548\u5de5\u8d44',
    '\u4eba\u5458\u660e\u7ec6\u5bfc\u51fa',
    '\u65b0\u623f\u8865'
  ])
  if (item.name === '\u5de5\u8d44\u5e74\u62a5') {
    return getOrderedViews(item, ['\u5728\u804c'])
  }
  if (item.name === '\u5728\u804c\u5de5\u8d44') {
    return getOrderedViews(item, ['\u5168\u90e8', '\u5de5\u8d44(001)', '\u6570\u5e01(002)'])
  }
  if (allOnlyWorksheetNames.has(item.name)) {
    return getOrderedViews(item, ['\u5168\u90e8'])
  }
  if (item.name === '\u4e61\u9547\u8865\u8d34') {
    return getOrderedViews(item, ['\u5728\u804c', '\u5f53\u5e74\u5e94\u8c03\u6574', '\u5168\u90e8'])
  }
  return getPersonnelStatusViews(item).filter((view) => !view.name?.includes('\u590d\u5236'))
}

function getOrderedViews(
  item: WorksheetMeta,
  names: string[]
): Array<{ viewId?: string; name?: string }> {
  const source = [...getPersonnelStatusViews(item), ...(item.views ?? [])]
  const existingByName = new Map(source.map((view) => [view.name, view]))
  return names.map((name) => ({
    ...existingByName.get(name),
    name
  }))
}
