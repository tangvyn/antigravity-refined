# Antigravity Refined

[English](README.md) | 简体中文

> **Google Antigravity 一体化增强与补丁扩展**（`antigravity-refined`）——集编辑器右上角原生风开关图标、0ms 双风格切换、智能三态显隐、右侧辅助栏迁移、防闪烁、代码 ⇄ 聊天焦点闪切、Diagnostics/终端/文件树一键投喂与全自动补丁保活于一体。

> [!NOTE]
> **免责声明**：Antigravity Refined 为独立开发的非官方社区增强扩展，与 Google 无任何关联、合作或背书关系。

---

## 安装方式

- **VS Code 插件市场**：前往 [Antigravity Refined 商店页](https://marketplace.visualstudio.com/items?itemName=tangvyn.antigravity-refined) 点击安装
- **VS Code 快速打开（`Ctrl+P` / `Cmd+P`）**：
  ```text
  ext install tangvyn.antigravity-refined
  ```
- **手动安装 `.vsix`**：从 [GitHub Releases](https://github.com/tangvyn/antigravity-refined/releases) 下载安装包并执行：
  ```powershell
  code --install-extension antigravity-refined-0.1.0.vsix
  ```

---

## 核心特性

### 1. 编辑器右上角原生风入口
- 基于官方 `menus["editor/title"]` API 挂载于编辑器右上角「向右拆分编辑器」左侧，**零修改 VS Code Workbench 核心文件**，绝不触发“安装似乎已损坏”警告。
- **双风格图标 0ms 免重载切换**：
  - **单色极简线条标（默认 `monochrome`）**：深色（`#C5C5C5`）/ 浅色（`#424242`）主题自适应。
  - **四色渐变品牌标（`colorful`）**：高辨识度彩色渐变标。
- **左键智能三态显隐**：
  1. 右侧辅助栏未展开 → 展开辅助栏、激活 Antigravity 并自动聚焦聊天输入框；
  2. 右侧辅助栏已展开但当前显示其他面板（如大纲 / Codex）→ 精准切回 Antigravity 并聚焦（**绝不误关侧栏**）；
  3. Antigravity 当前已可见 → 收起右侧辅助栏并将光标焦点归还给代码编辑器。
- **`Alt + 点击` 快捷菜单**：默认呼出分组式「Antigravity Refined 控制中心」，支持配置切换为「直接新建对话」。
- **空窗口状态栏兜底**：关闭所有标签页时自动隐藏 `editor/title`，右下角状态栏入口保持随时一键可用，并实时展示补丁健康状态。

### 2. 四大底层补丁开箱即用 + 自动保活
- `antigravityRefined.patch.secondarySideBar`（默认 `true`）：迁移至右侧辅助侧边栏（VS Code 1.106+）并清理左侧活动栏残留图标。
- `antigravityRefined.patch.fixViewSwitchFlash`（默认 `true`）：锁帧防闪烁，消除切回 Antigravity 时的 `300x150` 缩略残影。
- `antigravityRefined.patch.attachSelection`（默认 `true`）：自动将当前编辑器选中代码行附加到下一条消息中。
- `antigravityRefined.patch.commentsFollowConversation`（默认 `true`）：编辑器评论线程自动跟随当前切换的对话流转。
- **安全备份与自动保活**：
  - 首次写入前自动校验并剥离已有补丁标记，生成带 SHA-256 校验的纯净基线备份；
  - 监听官方 `google.google-antigravity` 自动升级，新版本落地后自动备份并静默重打补丁；
  - 锚点异常时单点优雅降级，绝不破坏官方扩展正常运行；
  - 配置 `vscode:uninstall` 生命周期钩子，卸载本扩展时自动 100% 还原官方原版文件。

### 3. 五大高频交互增强
- **代码 ⇄ 聊天焦点闪切（`Ctrl+;` / `Cmd+;`）**：从编辑器切入聊天输入框时自动记录文件 URI、选区与分栏列；在聊天框再按 `Ctrl+;` 保持右侧面板开启并精准返回原光标位置。
- **极简右键菜单 & Diagnostics 一键投喂**：
  - `editor/context` 外层仅保留 1 个智能项「发送到 Antigravity」（仅当存在选区或光标行存在 Error/Warning 报错时显示）；
  - 二级子菜单「Antigravity 增强」收纳：修复当前文件/行报错、解释选中代码、重构/优化选中代码、仅引用文件与行号（`@path#L12-L30`）。
- **文件树与终端快捷引用**：支持 Explorer 多选文件/文件夹引用，以及终端选中报错堆栈一键投喂（优先走官方原生通道，降级时严格备份并恢复原剪贴板）。
- **右侧窄栏 UI 调优（0ms 实时生效）**：支持 `compactMode` 紧凑窄栏缩放（默认关闭时 0 变换像素级锐利，开启时在 `0.85~1.15` 安全区间缩放并与防闪烁锁帧协同）以及字体族原生透传。

---

## 快捷键一览

| 功能 | Windows / Linux | macOS |
| :--- | :--- | :--- |
| 开关右侧 Antigravity 面板 | `Ctrl+Alt+A` | `Cmd+Alt+A` |
| 代码 ⇄ 聊天焦点闪切 | `Ctrl+;` | `Cmd+;` |

---

## 主要配置项（`antigravityRefined.*`）

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `antigravityRefined.icon.style` | `"monochrome"` | 顶栏图标风格（`monochrome` / `colorful`，0ms 切换） |
| `antigravityRefined.icon.altClickBehavior` | `"controlCenter"` | `Alt + 点击` 动作（控制面板 / 新建对话） |
| `antigravityRefined.statusBar.clickBehavior` | `"controlCenter"` | 状态栏入口点击动作（控制面板 / 开关面板） |
| `antigravityRefined.patch.secondarySideBar` | `true` | 迁移至右侧辅助侧边栏 |
| `antigravityRefined.patch.fixViewSwitchFlash` | `true` | 修复视图切换 `300x150` 闪烁 |
| `antigravityRefined.patch.attachSelection` | `true` | 自动附带编辑器选中代码行 |
| `antigravityRefined.patch.commentsFollowConversation` | `true` | 编辑器评论随对话切换同步 |
| `antigravityRefined.ui.compactMode` | `false` | 紧凑窄栏排版模式（关闭时 100% 原生锐利） |
| `antigravityRefined.ui.fontSize` | `0` | 缩放基准字号（`0` 跟随原生，非 `0` 映射至 `0.85x-1.15x`） |
| `antigravityRefined.ui.fontFamily` / `codeFontFamily` | `""` | 通过 `bridge.js` 原生 `setTheme` 透传界面与代码字体族 |

> **跨源 `<iframe>` 技术说明**：官方聊天页运行在 `agy` 本地服务提供的跨源 `<iframe>` 中，外层样式无法直接穿透内部 DOM 单独覆写局部代码块字号或行高，因此核心聊天区域通过安全的容器缩放与 `setTheme` 原生字体通道生效。

---

## 补丁原理与卸载还原

1. **自可逆锚点**：所有对 `google.google-antigravity` 的修改均使用 `/*ar:...*/` 与 `<!--ar:...-->` 成对标记或 `antigravityRefined` 清单字段记录原位信息；关闭选项或卸载插件时直接剥离还原，与官方原版文件字节级一致。
2. **安全恢复与卸载自清理**：
   - 可随时通过控制中心或命令面板执行 `Antigravity Refined: 一键还原官方原版文件` 恢复原生状态；
   - 卸载本扩展时，内置 `vscode:uninstall` 生命周期脚本（`dist/uninstall.js`，无 `vscode` 依赖）会自动将已打补丁的官方扩展完整还原为未修改原版文件。

---

## 本地构建与打包

```powershell
npm install
npm run typecheck
npm test
npm run package
```

安装生成的 `.vsix` 安装包：

```powershell
code --install-extension antigravity-refined-0.1.0.vsix
```

---

## 许可证

[MIT](LICENSE)
