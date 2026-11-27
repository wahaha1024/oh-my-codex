# Oh My Codex

Codex CLI 的状态栏与主题美化插件。资产全部放在 `CODEX_HOME` 下，通过官方扩展点
安装，不改 Codex 二进制；Codex 升级不会覆盖。安装脚本默认把仓库链接到
`CODEX_HOME`，之后只改仓库文件，重启 TUI 即生效。

## 已实现的样式

### 状态栏

- 单行右对齐，浅灰底色 `#e0e0e0`。
- 字段顺序：
  `会话名 · 缓存命中率 · 输入 token · 输出 token · tok/s · 缓存读取 · 费用 · 上下文 · 耗时 · 时钟`
- 使用 Nerd Font 图标，不是 emoji：

| 字段 | 图标码点 |
|---|---|
| 缓存命中 / 缓存读取 | `U+F1C0` |
| 输入 token | `U+F090` |
| 输出 token | `U+F08B` |
| tok/s | `U+F0E4` |
| 上下文 | `U+E70F` |
| auto-compact | `U+F0068` |
| 耗时 / 时钟 | `U+F017` |

- 缓存命中率 = `cache_read / total_input`，两位小数。
- 输入 token 使用非缓存输入 `other_input_tokens`。
- `tok/s` 使用 5 秒滑动窗口，流式输出时显示，空闲时隐藏。
- 上下文 ≥70% 变黄、≥90% 变红。
- 费用、限额缺失时自动隐藏。
- `OHMY_STATUSLINE_FULL=1` 切换完整模式（host/model/path/git 在左侧）。

### 主题

| 主题 | 用途 |
|---|---|
| `ohmy-light` | 默认浅色主题，浅色编辑器风格语法色 |
| `ohmy-dark` | 深色紫调主题，适配深色终端 |
| `ohmy-light-soft` | 低对比浅色变体 |

`ohmy-light` 关键颜色：

- 前景 `#3b3b3b`，背景 `#f8f8f8`
- 注释 `#008000`、关键字 `#0000ff`、函数 `#795e26`、字符串 `#a31515`
- 数字 `#098658`、类型 `#267f99`
- Markdown 标题 `#9a7326`、链接 `#547da7`、行内代码 `#5a8080`

状态栏颜色由 provider 直接控制，不依赖主题文件；主题只影响语法、Markdown、diff
等文本区域。

### 工程化

- `statusline/ohmy-statusline.mjs`：无依赖 Node MCP provider（JSONL stdio），
  读取 `com.openai/codex-statusline-state` 快照并输出 UI tree。
- `statusline/doctor.ps1`：9 项自检（版本、feature、MCP、脚本语法、协议回放、
  主题 XML、config 选择）。升级后跑一次即可定位问题。
- 安装脚本默认 junction/symlink，仓库即插件源。

## 安装

要求：

- Codex CLI ≥ 0.173.0（`justify` 支持）
- Node.js 18+
- 终端使用 Nerd Font

```powershell
git clone https://github.com/wahaha1024/oh-my-codex.git
cd oh-my-codex
.\install.ps1
```

默认安装 `ohmy-light`。切换主题：

```powershell
.\install.ps1 -Theme ohmy-dark
.\install.ps1 -Theme ohmy-light-soft
```

默认创建目录链接；需要独立副本时：

```powershell
.\install.ps1 -Copy
```

安装脚本会：

1. 备份 `config.toml`、`statusline`、`themes` 到 `CODEX_HOME/.oh-my-codex-backup-*`。
2. 链接或复制 `statusline/`、`themes/`。
3. 注册 MCP server `ohmy-statusline`。
4. 启用 `tui_extensions_statusline`。
5. 写入 `[tui] theme`、`status_line_provider`、`show_raw_agent_reasoning`。
6. 运行 `doctor.ps1`。

安装后退出当前 TUI，重新运行 `codex`。

## 让其他电脑的 Codex 复刻

把仓库地址交给那台电脑的 Codex，让它执行：

```text
读取 https://github.com/wahaha1024/oh-my-codex 的 README.md，
按安装步骤运行 install.ps1，重启 Codex 后运行 doctor.ps1 验证。
```

不需要人工复制文件；安装脚本会处理链接、MCP 注册和配置合并。

## 本地开发

链接模式下，仓库就是插件源：

- 改 `statusline/ohmy-statusline.mjs`：重启 Codex TUI 后生效。
- 改 `themes/*.tmTheme`：在 `/theme` 重新选择或重启 TUI。
- 改完先跑：

```powershell
.\statusline\doctor.ps1
```

## 卸载

```powershell
.\uninstall.ps1
```

恢复安装前备份：

```powershell
.\uninstall.ps1 -RestoreBackup
```

## 已知限制

- Codex footer 只有一行，无法做两行状态栏。
- Codex 的 UI chrome（accent、边框、消息背景、布局）是硬编码/终端背景控制，
  `.tmTheme` 覆盖不到。
- 第三方模型没有 pricing 时，`$cost` 段隐藏。
- Codex 0.174 的 TUI 不渲染 `reasoning.summary`；`show_raw_agent_reasoning`
  只对 raw reasoning content 生效。
- 状态栏 `tok/s`、`elapsed` 是 provider 进程内近似值，TUI 重启后计时重置。

## 目录

```
oh-my-codex/
├─ install.ps1
├─ uninstall.ps1
├─ statusline/
│  ├─ ohmy-statusline.mjs
│  └─ doctor.ps1
└─ themes/
   ├─ ohmy-light.tmTheme
   ├─ ohmy-dark.tmTheme
   └─ ohmy-light-soft.tmTheme
```

## License

MIT
