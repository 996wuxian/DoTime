<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/dotime-wordmark-dark.png" />
    <img src="public/brand/dotime-wordmark.png" width="260" alt="doTime" />
  </picture>
</h1>

<p align="center"><strong>把每日待办、倒计时、复盘与桌面便签装进一个本地优先的轻量窗口。</strong></p>

<p align="center">
  <a href="https://github.com/996wuxian/DoTime/releases/latest"><img src="https://img.shields.io/badge/Windows-下载%20EXE%20%2F%20MSI-2563EB?style=for-the-badge" alt="下载 Windows 安装包" /></a>
  <a href="https://github.com/996wuxian/DoTime/releases/latest"><img src="https://img.shields.io/badge/macOS%2013.3%2B-下载通用%20DMG-18181B?style=for-the-badge&logo=apple&logoColor=white" alt="下载 macOS 通用 DMG" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Local--First-离线存储-475569?style=for-the-badge" alt="本地优先离线存储" />
  <img src="https://img.shields.io/badge/Tauri-2-FFC131?style=for-the-badge&logo=tauri&logoColor=black" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/React-19-087EA4?style=for-the-badge&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Theme-浅色%20%2F%20暗夜-0F172A?style=for-the-badge" alt="浅色与暗夜双主题" />
</p>

<p align="center">
  <a href="https://github.com/996wuxian/DoTime/releases/latest">最新版本</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#快速开始"><strong>快速开始</strong></a> ·
  <a href="#核心能力">核心能力</a> ·
  <a href="#数据与备份">数据与备份</a> ·
  <a href="#从源码运行">从源码运行</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="https://github.com/996wuxian/DoTime/issues">反馈与建议</a>
</p>

## 界面预览

**doTime** 是一款基于 **Tauri 2 + React 19 + TypeScript** 的本地桌面待办与计时应用。它把每日待办、实时倒计时、耗时统计、周月计划、日复盘、全局搜索、顶部迷你条、独立便签与自动备份整合在一个轻量窗口里，适合需要持续掌控工作节奏的人。

<p align="center">
  <a href="docs/images/01-daily-todos.png"><img src="docs/images/01-daily-todos.png" width="100%" alt="doTime 浅色主题主界面，包含胶囊导航、左侧 Dock、每日固定栏、今日进度卡片、两级子待办与实时倒计时" /></a>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/08-dark-theme.png"><img src="docs/images/08-dark-theme.png" width="100%" alt="doTime 暗夜主题主界面，深色画布配高对比度卡片、反色词标与进行中倒计时" /></a>
      <p><strong>暗夜主题</strong><br />一键切换浅色与暗夜外观，低眩光深色画布配清晰层级与计时微光，夜间专注更省眼。</p>
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/02-statistics.png"><img src="docs/images/02-statistics.png" width="100%" alt="耗时统计中心，包含周期总览、全年待办热力图、每日趋势柱状图与耗时排行" /></a>
      <p><strong>耗时统计与待办热力图</strong><br />按周或自然月查看任务数、完成率、累计耗时与每日趋势，全年热力图一览长期投入分布。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/03-plan-overview.png"><img src="docs/images/03-plan-overview.png" width="100%" alt="计划视图月历总览，展示自然月内每日待办数量、完成状态与跨日期批量复制入口" /></a>
      <p><strong>周计划与月计划</strong><br />按周视图、自然月或全部待办铺开排期，支持跨日期批量复制，点击日期直接跳回当天列表。</p>
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/04-daily-review.png"><img src="docs/images/04-daily-review.png" width="100%" alt="日复盘页面，汇总当日完成率、累计耗时、未完成事项、耗时最多任务、异常关注与评论记录" /></a>
      <p><strong>日复盘</strong><br />自动汇总当日完成率、累计耗时、未完成项、耗时排行、异常关注与评论记录，收工前快速闭环。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/05-global-search.png"><img src="docs/images/05-global-search.png" width="100%" alt="全局搜索面板，支持关键词高亮、状态与紧急程度筛选、快捷日期范围及一键复制搜索结果" /></a>
      <p><strong>全局搜索</strong><br />跨日期检索全部待办，支持按状态、紧急程度与快捷日期筛选，可一键复制结果或高亮定位原任务。</p>
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/07-reminder.png"><img src="docs/images/07-reminder.png" width="100%" alt="新建待办与定时提醒表单，支持倒计时预设、更多设置折叠区、紧急程度与滚轮时间选择器" /></a>
      <p><strong>新建与定时提醒</strong><br />常用项直接输入，紧急程度、提醒时间、备注、子待办、重复规则与图片收进「更多设置」，到点弹出提醒窗口。</p>
    </td>
  </tr>
</table>

<p align="center">
  <a href="docs/images/06-mini-mode.png"><img src="docs/images/06-mini-mode.png" width="560" alt="顶部迷你模式悬浮条，展示当前任务标题、紧急标识、计划与已用时长、提醒时间及进度条" /></a>
</p>

<p align="center"><strong>顶部迷你模式</strong> — 收进屏幕顶部置顶显示，滚轮切换未完成待办，支持不透明度调节、展开子待办与顶部自动收起。</p>

<sub>点击任意截图查看原图。功能介绍以浅色主题为主，并附暗夜主题对照；图中待办与统计数据仅作界面演示。</sub>

## 快速开始

从 [GitHub Releases](https://github.com/996wuxian/DoTime/releases/latest) 下载对应系统的最新版本安装包。

| 平台 | 安装包 | 说明 |
| --- | --- | --- |
| Windows | `doTime_<版本>_x64-setup.exe` / `.msi` | 已有用户建议继续使用原来的安装包类型（NSIS 选 EXE，MSI 选 MSI）。支持应用内自动更新。 |
| macOS 13.3 及以上 | `doTime_<版本>_universal.dmg` | 单一通用包同时支持 Apple Silicon 与 Intel。打开 DMG 后将 doTime 拖入「应用程序」。 |

> [!NOTE]
> macOS 安装包目前使用临时签名。首次打开如系统提示无法验证开发者，确认来自官方发布页后，可在「系统设置 → 隐私与安全性」中选择「仍要打开」。剪贴板历史与悬浮窗口不透明度调节目前仅支持 Windows。

1. **快捷录入与拆解。** 在列表顶部输入任务按 `Enter` 连续添加；需要倒计时、提醒、重复规则、模板或图片附件时，点左侧 `+` 打开完整表单。
2. **专注计时与置顶。** 点击卡片开始倒计时或正计时，支持多个待办同时计时；专注时可切入顶部迷你模式，或将单个待办独立置顶悬浮。
3. **跨日期整理与桌面便签。** 通过左侧 Dock 随时呼出独立多窗口便签、收藏列表与剪贴板；利用「计划」和「全局搜索」跨日期筛选、批量移动或复制任务文本。
4. **日复盘与数据留存。** 收工前切到「复盘」和「统计」核对当天投入，应用会按天在本地自动轮换备份，随时可导出 JSON 备份或 TXT 归档文档。

## 核心能力

| 场景 | 能力说明 |
| --- | --- |
| **每日待办与排序** | 按日期管理任务，支持顶部快捷录入、分类分隔栏、手动拖拽排序、左侧「每日固定」常驻栏、两级子待办、叠层图片附件与已完成详情自动折叠。 |
| **倒计时与计时** | 支持普通待办、记录时间、倒计时及「仅倒计时（到点自动完成）」；允许多个任务同时计时，完成时结算实际耗时。 |
| **模板与重复规则** | 保存常用任务配置为模板并支持排序与重命名；重复任务覆盖每天、工作日、每周指定星期、每月指定日期。 |
| **专注悬浮与便签** | 顶部迷你模式支持置顶、滚轮切任务、子待办浮窗与自动收起；支持单待办独立置顶窗、多窗口桌面便签（7 色切换与独立持久化）及 Windows 剪贴板历史。 |
| **高效整理与恢复** | 跨日期全局搜索与结果复制；支持单条/批量/跨日期复制，以及批量完成、移动日期、收藏、固定与删除；删除 10 秒内可撤销，回收站保留 30 天并支持搜索恢复。 |
| **外观与桌面体验** | 浅色 / 暗夜主题一键切换，支持字体与字号调节、单实例唤醒（从托盘或最小化恢复）、表单与图片草稿自动保留，以及设置内签名检查更新与一键安装。 |

## 数据与备份

doTime 采用**本地优先**架构，不依赖 MySQL、PostgreSQL、SQLite 或任何远程云服务，所有数据仅保存在当前电脑与当前系统用户目录中。

- **多副本主存储**：主数据以版本化结构保存在本地 `localStorage` 并镜像到数据文件；主数据异常时自动尝试从最近 3 份有效快照恢复。
- **自动文件备份**：桌面端默认每天在数据目录的 `auto-backups` 下自动备份 1 次（内嵌图片），默认保留最近 7 份，可在数据管理中切换为 30 份、修改目录、关闭或立即重试；仅在新备份写入成功后轮换旧文件，不清理其他文件。应用关闭期间错过的备份会在下次启动时补做，失败后每 30 分钟重试。
- **可恢复备份与导入回退**：「导出可恢复备份」生成独立 JSON 文件（内嵌图片、待办、子待办、模板、分类与排序，不含草稿、外观设置与剪贴板历史），可跨设备恢复；「从备份恢复」导入前会展示数量与日期范围确认，并保留一份导入前完整快照，支持一键回退，恢复失败时自动回滚。
- **归档导出与回收站**：支持导出当前日期或全部日期的 UTF-8 TXT 阅读文档（仅归档阅读，不用于恢复）。回收站随主数据与 JSON 备份保存，删除期间不计时不提醒，超过 30 天或永久删除后清理关联图片；恢复子待办前需先恢复其上级任务。
- **草稿与提醒一致性**：未提交的表单与图片草稿保存在本机 IndexedDB，提交后自动清除；提醒弹窗仅派发操作，由主窗口统一落盘状态。

## 从源码运行

准备 Node.js、npm 与 Rust 工具链。Windows 还需要 Visual Studio C++ Build Tools 与 WebView2；macOS 需要 Xcode 命令行工具。

```bash
npm install
npm run tauri:dev
```

只预览前端界面（不启动 Tauri 桌面壳）可运行：

```bash
npm run dev
```

仓库中的 Cargo 配置使用官方 crates.io sparse 源，供 CI 与发布构建使用。本地如需镜像或代理，请配置在 `$CARGO_HOME/config.toml`（默认 `~/.cargo/config.toml`），不要将本机网络配置提交到仓库。

### 验证与构建

```bash
npm test
npm run build

cd src-tauri
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
```

构建当前平台安装包：

```bash
npm run tauri:build
```

在 macOS 上构建本地通用 DMG（同时包含 Apple Silicon 与 Intel）：

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri:build -- --target universal-apple-darwin --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

<details>
<summary>发布安装包与应用内签名更新（维护者说明）</summary>

GitHub Actions 会读取 `package.json` 的版本号，自动构建 Windows EXE / MSI 与 macOS 通用 DMG，并生成两平台更新签名及 `latest.json`。工作流在校验草稿 Release 的全部安装包与更新清单无误后再公开；发布新版本前需递增版本号，已公开版本会自动跳过。

- 应用内更新公钥已写入 `src-tauri/tauri.conf.json`，后续发布需持续使用同一把私钥以便旧客户端验签。
- 在 [DoTime Actions Secrets](https://github.com/996wuxian/DoTime/settings/secrets/actions) 配置 `TAURI_SIGNING_PRIVATE_KEY`（私钥文件内容）；若私钥设有密码，同时配置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`，并在仓库外妥善备份私钥。
- 本地构建带更新签名的产物时，将 `TAURI_SIGNING_PRIVATE_KEY` 指向本机私钥文件（如有密码一并设置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）后运行 `npm run tauri:build`。应用内更新签名独立于 macOS 开发者签名与 Apple 公证。

</details>

<details>
<summary>技术栈</summary>

| 层 | 技术 |
| --- | --- |
| 桌面壳 | Tauri 2 (Rust) |
| 前端 | React 19 + TypeScript + Vite |
| 图标与动效 | Tabler Icons + GSAP |
| 状态与存储 | React Hooks + 版本化本地存储 + IndexedDB 草稿 |
| 测试与检查 | Vitest + TypeScript + Cargo Clippy |

</details>

## 常见问题

| 现象 | 检查与处理 |
| --- | --- |
| macOS 首次打开提示无法验证开发者 | 安装包使用临时签名。确认下载自官方 Release 后，前往「系统设置 → 隐私与安全性」点击「仍要打开」。 |
| 旧版本无法在应用内直接更新 | 早期未签名版本需先从 GitHub Releases 手动下载并覆盖安装一次首个签名版本（保持原 EXE 或 MSI 类型一致），之后即可在「设置」中一键下载并安装。 |
| 误删待办或需要回滚导入 | 删除后 10 秒内可直接点撤销；超时后在左侧 Dock 打开「回收站」（保留 30 天）搜索恢复。刚导入备份想撤销，可在「数据管理」中点「恢复上次导入前的数据」。 |
| 剪贴板历史或悬浮窗不透明度不可用 | 这两项能力依赖 Windows 原生接口，目前仅在 Windows 平台提供。 |
| 自动备份没有按时生成 | 自动备份仅在应用运行时检查；关闭期间错过的备份会在下次启动时自动补做，也可在「数据管理」中点击立即备份查看结果。 |

## 反馈

欢迎在 [GitHub Issues](https://github.com/996wuxian/DoTime/issues) 提交问题或建议。反馈时请附上操作系统版本、doTime 版本号与复现步骤；分享截图前注意遮挡个人待办与隐私内容。
