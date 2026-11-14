# 发票服务维护源码恢复

用户已无法提供原始源码目录。已检查本地NanoKVM部署目录、VPS服务目录及早期备份目录清单，尚未找到原始TypeScript源码或source map。

`src/fpgl-invoice-sync.js`是从2026-11-13当前运行的`/opt/stcw-license-server/dist/fpgl-invoice-sync.js`恢复的JavaScript维护副本，**不是找回的原始TypeScript源码**。初始化字节与运行模块完全一致，SHA256为`02e231fa8e99efea5a155a14c85f51df170df203c540934573c74c975f5690f9`；Node语法检查通过。没有复制生产数据库、环境文件或附件。

后续改本目录src中的维护源，再执行：

```
node web-services/license-server/scripts/build.cjs app/.codex-dev/license-server-build
```

当前为CommonJS源，构建仅确定性复制；无需新依赖、反编译猜测或重写业务逻辑。生成物不手改。部署必须先对比线上模块哈希、用临时库做HTTP和兼容回归、停服务备份并留回滚。不能直接整目录覆盖授权服务，授权主程序和其他模块仍使用现有版本。

当前只完成源码恢复，未修改或发布任何发票功能。后续待实现项见仓库的VPS网页统一与开发计划验收清单。

## 隔离兼容验证
执行 node web-services/license-server/test-compatibility.cjs <现有授权服务依赖目录>。脚本只从该目录解析 Express/better-sqlite3；数据库和附件目录始终使用新建系统临时目录，监听127.0.0.1随机端口，不读取服务环境文件，不连接真实查验服务。已于2026-11-13在VPS Node20.20.2验证通过，临时证据目录/tmp/fpgl-compatibility-kTIRRF。覆盖认证、学校隔离、技术去重、只读版本不变、回传旧版本冲突、原始金额与财务结果分存；尚不代表终审锁定或双方冲突保留已实现。
