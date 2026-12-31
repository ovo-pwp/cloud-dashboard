# 拉取、修改和提交代码

| 你想做什么 | 从这里开始 |
| --- | --- |
| 在浏览器里改代码或文档 | 登录 GitHub，打开 [网页版 VS Code](https://github.dev/ovo-pwp/cloud-dashboard)，或在仓库首页按 `.` |
| 在本机运行、调试、预览页面 | 使用下方命令克隆项目和安装依赖 |
| 将改动交给维护者 | 选择有写权限的分支或自己的 Fork，提交合并请求 |

网页编辑器能编辑和提交文件。需要启动 Node.js、运行数据库或查看页面效果时，请使用本机开发环境。[GitHub 网页编辑器说明](https://docs.github.com/zh/codespaces/the-githubdev-web-based-editor)

## 一、从 GitHub 取最新代码

安装 Git 和 Node.js 24，在存放项目的目录打开终端。下面的命令只取默认分支的最新快照，适合第一次接手。

```sh
git clone --depth 1 https://github.com/ovo-pwp/cloud-dashboard.git
cd cloud-dashboard
git switch -c feature/my-change
npm ci
```

在 VS Code、Codex 或其他编辑器中打开 `cloud-dashboard` 文件夹。第一次使用的分支名称可以改为本次任务的简短描述。

## 二、运行并修改

只改文档或运行离线测试，可直接执行 `npm run verify`。要验证涉及登录、金额或图表的改动，需要演示数据库。

- **首次运行，使用 Docker**　启动 Docker 后运行 `npm run demo:setup`。脚本自动生成 `.env`，无需先复制空模板。它会保留已经存在的配置，建表前请确认数据库是独立的空开发库。
- **首次运行，使用本机 PostgreSQL**　按 [本机 PostgreSQL 步骤](docs/快速开始.md#使用本机-postgresql) 创建演示库。
- **已初始化**　使用 Docker 的环境运行 `docker compose up -d --wait db`。本机已有 PostgreSQL 时，确认服务已启动即可。

运行 `npm run dev`，打开 [本机工作台](http://127.0.0.1:5173)。登录口令在本机 `.env` 的 `LOGIN_USERS` 中。修改 Vue 文件会触发热更新，修改服务端代码会触发开发服务重新加载。

| 改动位置 | 可以从哪个文件入手 |
| --- | --- |
| 数据总览和群报导出 | `src/views/Home.vue`、`src/components/ReportImageActions.vue` |
| 客户欠款表格和列设置 | `src/views/CustomerDebt.vue`、`src/composables/useDebtColumns.js` |
| 催款进度 | `src/views/CollectionOverview.vue`、`server/services/collectionNotes.js` |
| 未开票同步、当日回款 | `scripts/kdocs_pull.py`、`server/services/paymentBreakdown.js` |

在新分支上尝试一个小改动。例如把 `src/views/Home.vue` 中「部门账龄」改为「部门账龄分布」，保存后在「数据总览」查看。提交前去掉无关的试验性改动。

## 三、把改动提交给维护者

在项目根目录检查改动。以下示例只提交改过的首页，其他任务请换成实际文件名。

```sh
npm run verify
git status --short
git diff
git add src/views/Home.vue
git diff --cached
git commit -m "调整部门账龄表标题"
```

**有原仓库写权限**时，可以将新分支推送到原仓库。

```sh
git push -u origin HEAD
```

**没有写权限**时，可以先在 GitHub 上[创建自己的 Fork](https://github.com/ovo-pwp/cloud-dashboard/fork)。将下方的 `YOUR_USERNAME` 换成自己的 GitHub 用户名。已有名为 `fork` 的远端时，只需执行推送命令。

```sh
git remote add fork https://github.com/YOUR_USERNAME/cloud-dashboard.git
git push -u fork HEAD
```

在 GitHub 打开刚推送的分支，点击 **Compare & pull request**，目标选择 `ovo-pwp/cloud-dashboard` 的 `master`。说明改动、验证方法及是否涉及数据库。提交前排除真实客户信息、导出报表、令牌和本机配置。[GitHub 合并请求说明](https://docs.github.com/zh/get-started/exploring-projects-on-github/contributing-to-a-project)

如果只想私下交付自己的本次提交，可用 `git format-patch -1 HEAD -o ../changes` 生成补丁，检查内容后再交给维护者。

## 四、开始下一次改动

确认当前改动已提交或另行保存，再更新本机主分支。以下命令假设 `origin` 指向本项目。

```sh
git switch master
git pull --ff-only origin master
git switch -c feature/next-change
```

合并请求和部署是两个步骤。生产发布、数据源配置和备份见[配置与部署](docs/配置与部署.md)。
