# 可选的独立部署

首次接手请先走[本地演示](../README.md)。本目录是另一套 Compose 项目，分别运行数据库、API 和 Caddy，使用独立的 deploy/.env。正式库升级前先验证备份及恢复，禁止加载演示数据。

1. 进入 deploy 目录，在受控终端运行 bash gen-env.sh 或复制 .env.example 后填写独立数据库密码、签名密钥、登录账号和 SITE_ADDRESS。站点使用已配置 DNS 的域名。数据库密码请使用 URL 安全字符。
2. 运行 docker compose config -q，再执行 docker compose build。首次使用独立空库时运行 bash init-db.sh。已有库按[配置与部署](../docs/配置与部署.md)核对增量迁移。
3. 运行 docker compose up -d，检查 docker compose ps、/api/health 和登录权限。Caddy 使用 80 和 443 端口。数据库和 API 仅在容器网络暴露。
4. 接入 WPS 时，业务映射和令牌分别放在 kdocs/business.local.json 与 kdocs/kdocs_token.txt。脚本内置于 API 镜像。先验证手动同步再开启定时器。
5. 备份脚本为 backup.sh，备份保留在授权的私有存储。切换或回退时保留数据库卷，先在独立环境演练。

发布包已验证 Compose 配置解析。生产域名、证书、真实 WPS 和完整容器运行需在目标环境联调。
