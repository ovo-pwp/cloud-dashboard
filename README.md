# 云端看板 · 应收回款工作台

按部门和客户核对已开票未回款、已发货未开票和平台未回款，跟踪催款进度，追溯到单据并导出报表。

**接手从这里开始**　[业务与维护](docs/业务与维护.md) · [配置与部署](docs/配置与部署.md) · [交接检查表](docs/交接检查表.md)

这个版本包括 Web 前端、接口、数据库结构、同步脚本、测试和虚构示例数据。演示环境可以脱离 WPS 运行。生产凭据、真实客户、交易明细、备份及本机隧道配置由原维护者通过私有渠道另行交接。

## 从 GitHub 直接修改

[打开网页编辑器](https://github.dev/ovo-pwp/cloud-dashboard) · [本地开发和提交改动](CONTRIBUTING.md)

在浏览器中登录 GitHub 即可打开网页编辑器。需要运行项目时，在本机执行

```sh
git clone --depth 1 https://github.com/ovo-pwp/cloud-dashboard.git
cd cloud-dashboard
git switch -c feature/my-change
```

用编辑器打开当前文件夹，按下方步骤运行演示。没有原仓库写权限也能修改本地代码，可通过[自己的 Fork 和合并请求](CONTRIBUTING.md#三把改动提交给维护者)交回修改。

## 第一次运行

推荐 Node.js 24、npm 11 和 PostgreSQL 16。以下命令都在克隆或解压后的项目根目录运行。Windows 可将 `npm` 换成 `npm.cmd`。先选一种建库方式。

### 方式一　Docker Compose 提供本地数据库

先启动 Docker，确保 Compose 支持 `up --wait`。首次运行由脚本生成配置，不必提前复制 `.env.example`。已经初始化过的环境请跳到「再次启动」。

```sh
npm ci
npm run demo:setup
npm run dev
```

`demo:setup` 会生成本地配置，启动绑定到 `127.0.0.1:55432` 的 PostgreSQL，建表并导入两天虚构业务。已有 `.env` 时会沿用其内容。**如果环境中已有 DATABASE_URL，先确认它指向独立的空开发库**，因为环境变量优先于文件。

### 方式二　使用本机 PostgreSQL

在本机新建一个独立的空开发库，给开发账号在 public 下的建表权限。无需启动 Docker。

```sh
npm ci
npm run setup:local
```

打开刚生成的 `.env`，将 `DATABASE_URL` 改成开发库的实际连接串。保留本地随机生成的登录口令，再执行

```sh
npm run db:init
npm run db:demo
npm run dev
```

`db:init` 遇到非空库会停止。`db:demo` 仅在首次启动接口前对空白本地开发库使用。已有数据库的升级方式见[配置与部署](docs/配置与部署.md)。

## 登录并验收

访问 [本机工作台](http://127.0.0.1:5173)，后端健康检查在 [本机 API](http://127.0.0.1:3000/api/health)。账号与本机随机生成的密码见 `.env` 中的 `LOGIN_USERS`。密码取每个账号等号之后、角色冒号之前的部分。

| 账号 | 首次登录后 | 演示验收 |
| --- | --- | --- |
| `demo_admin` | 财务小组件 | 可查看数据同步、登录日志等管理功能 |
| `demo_member` | 客户欠款总览 | 可查询、导出、填写反馈，无法执行管理员同步 |

打开「数据总览」核对演示数据。已开票未回款应为 **3,951.25 元**，已发货未开票为 **1,400.25 元**，当日正常回款为 **1,200.00 元**。可从「客户欠款总览」打开客户账款追溯，再从「明细查询」验证反馈。演示库默认不连接 WPS。

**再次启动**　使用 Compose 的环境先运行 `docker compose up -d --wait db`，再运行 `npm run dev`。本机已有 PostgreSQL 时只需确保数据库服务运行。停止开发服务用 Ctrl+C，停止演示数据库用 `docker compose stop db`，保留数据卷。

## 开发入口

| 路径 | 用途 |
| --- | --- |
| `src/views/Home.vue`、`CustomerDebt.vue` | 数据总览、客户欠款、合计和导出 |
| `src/api/`、`src/router/` | 请求、鉴权和页面入口 |
| `server/index.js`、`server/routes/` | Express、登录、查询和追溯 |
| `server/db/` | 空库初始化、示例数据、迁移 |
| `scripts/kdocs_pull.py`、`sync.js` | WPS 抓取、文件导出和入库 |
| `server/services/syncSources.js`、`server/scheduler.js` | 关联来源、批次校验和同步频率 |
| `server/test/` | Node 与 Python 回归测试 |

## 检查与构建

```sh
npm run verify
```

这会检查初始化 SQL、运行离线单元及调度测试、检查组件注册并构建 `dist/`。数据库集成测试及 Python 测试见[配置与部署](docs/配置与部署.md)。要在单个端口查看构建后的应用，先停止开发服务，再运行 `npm run api`，访问 [本机 3000 端口](http://127.0.0.1:3000)。

## 版本交接

持续开发请跟踪 `master`。需要固定版本时可在[版本标签](https://github.com/ovo-pwp/cloud-dashboard/tags)中下载对应的源码包。
