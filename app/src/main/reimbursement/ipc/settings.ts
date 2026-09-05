import { ipcMain } from 'electron'
import { getSetting, setSetting } from '../services/settingsService'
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
      return { success: true, data: getSetting(key) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:set', async (_event, key: string, value: string) => {
    try {
      setSetting(key, value);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:getBatch', async (_event, keys: string[]) => {
    try {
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
