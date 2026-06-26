import { BrowserWindow, dialog, ipcMain, shell, type OpenDialogOptions } from 'electron';
import { runMigrations } from '../db/migrate';
import { runSeed } from '../db/seed';
import { getSetting, setSetting } from '../services/settingsService';
import { createDatabaseBackup, createGlobalBackup, getGlobalBackupDir, restoreGlobalBackup } from '../services/globalBackupService';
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

  ipcMain.handle('settings:createGlobalBackup', async () => {
    try {
      const result = await createGlobalBackup();
      return { success: true, data: result };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:createDatabaseBackup', async () => {
    try {
      const result = await createDatabaseBackup(false);
      return { success: true, data: result };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:restoreGlobalBackup', async (event) => {
    try {
      const options: OpenDialogOptions = {
        title: '选择全部备份压缩包',
        properties: ['openFile'],
        filters: [
          { name: '账务辅助全部备份', extensions: ['zip'] },
          { name: '所有文件', extensions: ['*'] },
        ],
      };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const picked = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      const filePath = picked.filePaths[0];
      if (picked.canceled || !filePath) return { success: true, data: { canceled: true } };

      const result = await restoreGlobalBackup(filePath);
      runMigrations();
      runSeed();
      return { success: true, data: { canceled: false, ...result } };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('settings:openBackupDir', async () => {
    try {
      const error = await shell.openPath(getGlobalBackupDir());
      if (error) throw new Error(error);
      return { success: true };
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
