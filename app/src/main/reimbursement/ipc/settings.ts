import { ipcMain } from 'electron'
import { getSetting, setSetting } from '../services/settingsService'
import { assertRendererSettingKey, assertRendererSettingKeys } from '../security/settingsAccess'
import {
  exportAutoVoucherGenerateRuleLibrary,
  importAutoVoucherGenerateRuleLibrary,
  readAutoVoucherGenerateRuleLibrary,
  resetAutoVoucherGenerateRuleLibrary,
  writeAutoVoucherGenerateRuleLibrary
} from '../services/autoVoucherGenerateRules';

export function setupSettingsIpc() {
  ipcMain.handle('settings:get', async (_event, key: string) => {
    try {
      assertRendererSettingKey(key)
      return { success: true, data: getSetting(key) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:set', async (_event, key: string, value: string) => {
    try {
      assertRendererSettingKey(key)
      if (typeof value !== 'string') throw new Error('设置值必须是文本')
      setSetting(key, value);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:getBatch', async (_event, keys: string[]) => {
    try {
      assertRendererSettingKeys(keys)
      const result: Record<string, string> = {};
      for (const key of keys) result[key] = getSetting(key);
      return { success: true, data: result };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:getAutoVoucherGenerateRuleLibrary', async () => {
    try {
      return { success: true, data: readAutoVoucherGenerateRuleLibrary() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:setAutoVoucherGenerateRuleLibrary', async (_event, library) => {
    try {
      return { success: true, data: writeAutoVoucherGenerateRuleLibrary(library) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:resetAutoVoucherGenerateRuleLibrary', async () => {
    try {
      return { success: true, data: resetAutoVoucherGenerateRuleLibrary() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:exportAutoVoucherGenerateRuleLibrary', async () => {
    try {
      return { success: true, data: await exportAutoVoucherGenerateRuleLibrary() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:importAutoVoucherGenerateRuleLibrary', async () => {
    try {
      return { success: true, data: await importAutoVoucherGenerateRuleLibrary() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
}
