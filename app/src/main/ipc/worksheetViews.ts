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
    '\u65b0\u623f\u8865',
    // \u5de5\u8d44\u5e74\u62a5\u6309\u300c\u9009\u5b9a\u5386\u53f2\u6708\u4efd\u300d\u751f\u6210\uff0c\u662f\u90a3\u4e00\u5e74\u7684\u5386\u53f2\u62a5\u8868\uff1b
    // \u4eba\u5458\u72b6\u6001\u662f\u300c\u5f53\u524d\u6700\u65b0\u300d\u53e3\u5f84\uff0c\u4e24\u8005\u4e0d\u540c\u6e90\u3002\u82e5\u6309\u5f53\u524d\u72b6\u6001\u7b5b\u9009\uff0c
    // \u5f53\u5e74\u5728\u804c\u3001\u4e4b\u540e\u9000\u4f11\u7684\u4eba\u4f1a\u5728\u754c\u9762\u4e0a\u51ed\u7a7a\u6d88\u5931\uff08\u8868\u91cc\u5176\u5b9e\u6709\uff09\u3002\u6545\u53ea\u4fdd\u7559\u300c\u5168\u90e8\u300d\u3002
    '\u5de5\u8d44\u5e74\u62a5'
  ])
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
