<div align="center">

<img src="docs/assets/cover.svg" alt="云端看板 · 应收回款工作台" width="100%">

**[快速启动](#第一次运行)** · [预览](docs/README.md) · [在线编辑](https://github.dev/ovo-pwp/cloud-dashboard) · [部署](docs/配置与部署.md) · [下载源码](https://github.com/ovo-pwp/cloud-dashboard/archive/refs/heads/master.zip)

</div>

<p align="center">从 WPS 同步发货、开票和回款记录，按部门核对账龄，按客户跟进欠款。</p>

<a href="docs/assets/overview.png" title="查看数据总览原图">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/overview-dark.png">
  <img src="docs/assets/overview.png" alt="数据总览演示：未回款余额、部门账龄、当日回款和当日新增未回款" width="100%">
</picture>
</a>

<p align="center"><sub>演示数据　·　</sub><a href="docs/README.md#催款跟进">查看催款跟进</a>　·　<a href="docs/README.md#回款简报">查看回款简报</a></p>

## 第一次运行

安装 **Git、Node.js 24 和 Docker Compose**，启动 Docker。演示使用独立的 PostgreSQL 16 数据库，无需连接 WPS。

```sh
git clone --depth 1 https://github.com/ovo-pwp/cloud-dashboard.git
cd cloud-dashboard
npm ci
npm run demo:setup
npm run dev
```

打开 [本机工作台](http://127.0.0.1:5173)，在本机 `.env` 的 `LOGIN_USERS` 中查看随机生成的密码。管理员账号为 `demo_admin`，成员账号为 `demo_member`。

> **只在新开发库运行一次 `demo:setup`。** 已有配置会被保留，运行前请确认 `DATABASE_URL` 指向独立空库。再次启动只需运行 `docker compose up -d --wait db` 和 `npm run dev`。

[本机 PostgreSQL](docs/快速开始.md#使用本机-postgresql) · [演示验收](docs/快速开始.md#登录并验收) · [换设备开发](CONTRIBUTING.md)

## 开发与维护

| 任务 | 常用入口 |
| --- | --- |
| 界面 | [页面源码](src/views) · [公共组件](src/components) · [路由](src/router/index.js) |
| 数据 | [统计口径](docs/业务与维护.md) · [数据源](server/services/syncSources.js) · [定时任务](server/scheduler.js) |
| 部署 | [环境变量](.env.example) · [配置示例](config/business.example.json) · [部署手册](docs/配置与部署.md) |
| 协作 | [交接清单](docs/交接检查表.md) · [提交指南](CONTRIBUTING.md) · [测试](server/test) |

运行 `npm run verify` 检查建表脚本、执行离线测试并构建前端。更多测试命令见[开发验证](docs/配置与部署.md#开发验证)。

---

**前端**　Vue 3 · Vite · Element Plus · Pinia<br>
**后端**　Express 5 · PostgreSQL · Python
