// @ts-nocheck
// 移植自 E:\经费年报\经费年报-electron\src\school-attributes.js（原样搬运，仅改模块导入/导出）。
// 同步基线：源项目 2026-07-15 提交 3dc3ef4。
import * as fs from 'node:fs'

// 与 report-engine.normalizeSchoolName 保持一致：去空白、去中英文括号。
function normalizeSchoolName(name) {
  return String(name || '').replace(/\s+/g, '').replace(/[（）()]/g, '').trim();
}

const ATTRIBUTE_KEYS = ['dqdm', 'dwdm', 'xxlbdm', 'lsgxdm', 'cxfldm', 'phx'];

/**
 * 读取“学校属性.json”（由 scripts/build-school-attributes.js 从教财上报包提取），
 * 返回 归一化学校名 -> { dqdm, dwdm, xxlbdm, lsgxdm, cxfldm, phx } 的映射。
 * 文件缺失或损坏时返回空映射，不影响报表生成。
 */
function loadSchoolAttributes(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return {};
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const list = Array.isArray(raw) ? raw : Object.values(raw || {});
    const map = {};
    for (const item of list) {
      const name = normalizeSchoolName(item && item.name);
      if (!name) continue;
      const attrs = {};
      for (const key of ATTRIBUTE_KEYS) {
        const value = item[key];
        if (value != null && String(value).trim() !== '') attrs[key] = String(value).trim();
      }
      if (Object.keys(attrs).length) map[name] = attrs;
    }
    return map;
  } catch {
    return {};
  }
}

export { loadSchoolAttributes, normalizeSchoolName, ATTRIBUTE_KEYS }
