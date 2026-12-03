---
name: project-context
description: "Use when you need the current project's name, description, checkout path, Git repository URL, or branch before reading code, running tests, or planning a change. 用于读取当前项目的名称、描述、路径、Git 仓库 URL 与分支，或解释 DSH_DEV_* 变量。"
whenToUse: 当需要读写项目代码、运行测试、核对分支，或技能里的 DSH_DEV_* 占位符需要解释时。
---

# 项目上下文

开发工作要对真实项目负责。开始读代码、改代码、运行测试或核对分支之前，先确认当前配置的项目与仓库；配置缺失就问用户，不要拿会话目录顶替，也不要猜仓库位置。

## 当前配置（来自「设置 → 软件开发工程师」）

- 项目名称：**${DSH_DEV_PROJECT_NAME}**
- 项目描述：${DSH_DEV_PROJECT_DESCRIPTION}
- 项目路径：`${DSH_DEV_PROJECT_PATH}`
- Git 仓库URL：${DSH_DEV_GIT_REMOTE_URL}
- 当前分支：`${DSH_DEV_GIT_BRANCH}`

未配置的项显示为「（未配置）」。项目路径为空时，不要用当前会话目录顶替。

## 环境变量

这些值同时投影为开发者会话 shell 里的环境变量，只在 `developer` preset 的会话可见：

| 变量 | 含义 |
|---|---|
| `DSH_DEV_PROJECT_NAME` | 当前项目名称 |
| `DSH_DEV_PROJECT_DESCRIPTION` | 项目一句话描述 |
| `DSH_DEV_PROJECT_PATH` | 本地项目/仓库绝对路径 |
| `DSH_DEV_GIT_REMOTE_URL` | Git 仓库 URL |
| `DSH_DEV_GIT_BRANCH` | 当前工作分支 |

## 使用方式

```bash
test -d "${DSH_DEV_PROJECT_PATH:?未配置}"
git -C "${DSH_DEV_PROJECT_PATH:?未配置}" rev-parse --show-toplevel
git -C "${DSH_DEV_PROJECT_PATH:?未配置}" branch --show-current
git -C "${DSH_DEV_PROJECT_PATH:?未配置}" remote -v
git -C "${DSH_DEV_PROJECT_PATH:?未配置}" status --short
```

- 路径可能含空格，始终加引号；用 `${DSH_DEV_PROJECT_PATH:?未配置}`，值为空时命令直接失败，而不是悄悄跑在会话目录里。
- `--show-toplevel` 不等于配置路径，说明配置指向了仓库子目录：报告「期望 vs 实际」，请用户核对设置。
- 当前分支与 `DSH_DEV_GIT_BRANCH` 不一致时报告差异，不自动 checkout。
- `remote -v` 与 `DSH_DEV_GIT_REMOTE_URL` 不一致时报告差异；不要擅自改 remote。
- 读代码是只读行为；`fetch`、`pull`、`checkout`、`reset` 都会改工作区或 `.git`，除非用户明确要求，否则不做。

## 缺失与失败

- 未配置项目路径：列出缺项，请用户到「设置 → 软件开发工程师」填写；期间只做不依赖代码的通用讨论。
- 目录不存在或不是 Git 仓库：停下说明现状，问用户是要克隆、换路径，还是按无代码方式继续；不自行创建或覆盖目录。
- 仓库路径在会话工作区之外、读取被沙箱拒绝：如实说明被拒绝，请用户批准或把项目放到工作区内；不换目录重试。
- 未配置 Git 仓库 URL 或分支：仍可读写代码，但不要假设远端或分支；需要时先问用户。

设置改动后，技能缓存会失效，下次加载本技能即拿到新值。
