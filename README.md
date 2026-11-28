# Oh My Codex

把 Oh My Pi 的状态栏、配色和几个自动化钩子搬进 Codex CLI。所有资产都通过官方扩展点
（MCP status line provider、`tui.*` 配置、`hooks.json`）装进 `CODEX_HOME`，不 patch
二进制，Codex 升级不会覆盖。

```text
󰵗 ·   auto/deepseek-v4.1-flash · 󰪣 high ·   Full Access ·  E:\CODING · 󰁑 回复 OK ·  99.47% ·  111 ·  3 ·  20.9K ·  ▱▱▱▱▱▱ 7.7%/272K ·  48s ·  21:29
```

单行状态栏，右侧对齐，OMP 同款字段顺序、Nerd Font 图标、obsidian / light-catppuccin 配色。

## 安装

需要 Codex CLI `0.172.0+`（`tui_extensions_statusline`），Node 18+，以及一款 Nerd Font。

```powershell
git clone https://github.com/wshhaa1024/oh-my-codex.git
cd oh-my-codex
./install.ps1            # Windows；默认 link 模式 + light-catppuccin + omp 状态栏
```

```bash
./install.sh             # macOS / Linux
./install.sh -t obsidian # 暗色
```

装完重启一次 Codex TUI。安装脚本做的事：

1. 把 `statusline/`、`themes/` 链接进 `CODEX_HOME`（`-Copy` 则复制）。
2. `codex mcp add omp-statusline -- node …/omp-statusline.mjs`。
3. 写 `config.toml`：`features.tui_extensions_statusline`、`tui.theme`、
   `tui.status_line_provider`、`tui.terminal_title`、`tui.show_raw_agent_reasoning`。
4. 把 `hooks/*.mjs` 复制到 `CODEX_HOME/omp/hooks`，合并进 `hooks.json`（保留已有条目）。
5. 首次启动 Codex 会提示 review 新 hooks：选 **Trust all and continue**。

`./install.ps1 -StatusLine ohmy` 或 `-Theme ohmy-light` 可回到原版 Oh My 状态栏 / 主题；
`./statusline/doctor.ps1` 检查安装状态。

## 状态栏字段

```text
 banner · agent state · model · thinking · permissions · cwd · git · 会话名 · 缓存%
 · 输入 · 输出 · tok/s · 缓存读取 · 费用 · 上下文条 · 限额 · 耗时 · 时钟
```

| 字段 | 说明 |
|---|---|
| 上下文条 | `▰▰▰▱▱▱` 六格 + 百分比 + 窗口大小；≥70% 变黄，≥90% 变红 |
| git | `分支 *未暂存 +已暂存 ?未跟踪`，干净绿、脏黄；10s 缓存 |
| tok/s | 5 秒滑动窗口，只在流式输出时出现 |
| 限额 | `account.rate_limits[0].primary_limit.used_percent`，≥80% 变红 |
| 费用 | `usage.cost.total_cost_usd`，0 时隐藏 |
| 耗时 | 从该会话首次采样算起；挂机不涨 |

配色取 OMP 的 `statusLine*` token：`OMP_PALETTE=dark` 用 obsidian 一组，否则用
light-catppuccin。安装脚本按主题自动写入 `mcp_servers.omp-statusline.env`。

## 主题

| 主题 | 说明 |
|---|---|
| `light-catppuccin` | OMP 亮色，默认 |
| `obsidian` | OMP 暗色，暖灰底 |
| `dark-catppuccin` | catppuccin Mocha 暗色 |
| `ohmy-light` / `ohmy-light-soft` / `ohmy-dark` | 原版 Oh My 配色 |

OMP 内置 100 套主题，任何一个都能导出：

```bash
node tools/omp-theme.mjs dark-dracula > themes/dark-dracula.tmTheme   # 需 pi-tui 安装
node tools/omp-theme.mjs --list                                      # 列出全部
```

## 钩子

| 文件 | 事件 | 作用 |
|---|---|---|
| `user-prompt.mjs` | UserPromptSubmit | 把 `CODEX_HOME/omp-rules.md` 全文注入本轮上下文（OMP 的规则文件等价物） |
| `gate.mjs` | PreToolUse | 每条 shell 命令追加到 `omp-audit.log`；命中 `rm -rf /`、`mkfs`、`diskpart`、fork bomb 等模式时 block |
| `stop-log.mjs` | Stop | 每回合结束追加一行到 `omp-turns.log` |

关闭 gate：在 `config.toml` 的 `mcp_servers.omp-statusline.env` 旁给 hooks 设
`OMP_GATE=off`（或直接卸载对应条目）。规则文件不存在时 `user-prompt.mjs` 是空操作。

## 反向验证过的边界

这些是 Codex `0.172` 的硬限制，不是没做完：

| 想做 | 结果 |
|---|---|
| 多行状态栏 / 左右分列 / powerline | 根节点只能是单行 `row`；`col`、`justify` 直接 `Status line failed` |
| 状态栏内 badge / link 节点 | 树被拒绝；只用 `text` 才能稳定渲染 |
| transcript 里画工具卡、思考框、SVG、图表 | 无渲染钩子，只有状态栏 MCP + 7 个控制流事件 |
| MCP App 在 CLI 内联渲染 | `codex-rs/tui` 没有 `mcp_app` 代码 |

## 仓库结构

```text
statusline/omp-statusline.mjs   OMP 复刻状态栏（MCP stdio server，单文件零依赖）
statusline/ohmy-statusline.mjs  原版 Oh My 状态栏
statusline/doctor.ps1           安装体检
hooks/                          UserPromptSubmit / PreToolUse / Stop 钩子
scripts/merge-hooks.mjs         幂等合并 hooks.json，保留第三方条目
themes/*.tmTheme                syntect 主题
tools/omp-theme.mjs             任意 OMP 主题 → tmTheme
install.ps1 / install.sh        安装
uninstall.ps1                   移除 provider、链接与配置项
```

## 卸载

```powershell
./uninstall.ps1
```

或手动：`codex mcp remove omp-statusline`，删掉 `config.toml` 里的
`tui.status_line_provider`、`tui.terminal_title`，以及 `CODEX_HOME/omp/`。

## 兼容性

| Codex | 状态栏 | 主题 | hooks |
|---|---|---|---|
| 0.172.x | ✅ | ✅ | ✅ |
| < 0.172 | ❌ 无 status line provider | ✅ | ✅ |

Windows 走 `conhost` / Windows Terminal 都测过；Linux/macOS 用 `install.sh`。

## License

MIT