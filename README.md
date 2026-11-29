# FE Rigging Buddy（个人定制版）

基于 [kskdmcph58-lgtm/FE_Rigging_Buddy](https://github.com/kskdmcph58-lgtm/FE_Rigging_Buddy)（上游 `8fa9b5b`）Fork 并定制的《火焰纹章：万缕千丝》升级凹点与种子记录工具。

- 在线使用：<https://maple5233.github.io/FE_Rigging_Buddy/>
- 上游原版：<https://kskdmcph58-lgtm.github.io/FE_Rigging_Buddy/>

## 相对上游的主要不同

- **属性加权评分**：在保留原有条件期望的基础上，新增按属性权重计算得分（`+2` 计两份）、常用预设以及自定义及格/优秀百分比阈值；调整期望默认仅影响后续记录，保留历史处理结果。
- **按需种子评价**：新增「评价种子」功能，支持放养评判法（同培养条件抽样对比）与凹点评判法（计算达成最终目标所需的考试等成本），并支持同条件随机分位展示。
- **多职业、坐骑与 DLC 开关**：每条升级尝试独立记录对应职业与坐骑，支持管理最近使用职业；新增 DLC 职业开关（默认关闭，不影响已有 DLC 记录）。
- **进度管理与校准**：
  - 支持标记「已升级 / 已跳过」、折叠与展开「已处理」记录（操作后 10 秒暂留）。
  - 支持按记录回档后续进度、单人重新记录，以及校正当前等级（仅平移初始等级，保留种子与处理标记）。
  - 隐藏了人物操作栏中的「考试推荐」按钮入口。
- **大列表性能优化**：展开/收起已处理仅切换显示状态，单人操作改为局部渲染与 DOM 同步，并为更优职业推荐标记增加布尔快速路径与缓存（详见 [docs/frontend-performance-2026-11-27.md](docs/frontend-performance-2026-11-27.md)）。
- **本地服务与项目备份**：新增 `dev-server.py` 本地服务，支持将项目 JSON 备份保存到 `.local-backups/` 并从页面弹窗恢复（在 GitHub Pages 等纯静态环境下会自动回退为浏览器下载 JSON）。
- **多路线存档槽与救世主跨线选种**：支持在同一个 `version: 3` 备份文件内管理多个路线槽（新建槽位可选「凯伊 / 迪特里希 / 赛奥多拉 / 蕾达 / 救世主」）；进入「救世主」槽后可为各角色先配置期望权重（默认全属性 1 分）与第三部评价职业，横向对比四线推进后种子的 S/A/B/C/D 评级，并一键仅继承初始种子、当前等级与所设期望。

## 本地运行与测试

```sh
# 启动本地服务（默认 http://127.0.0.1:8765，备份目录 .local-backups）
python3 dev-server.py

# 可选参数 / 环境变量：RIGGING_BUDDY_HOST、RIGGING_BUDDY_PORT、RIGGING_BUDDY_BACKUP_DIR
python3 dev-server.py --host 127.0.0.1 --port 8765 --backup-dir .local-backups

# 运行自动化测试
node --test *.test.cjs
python3 backup.test.py
```
