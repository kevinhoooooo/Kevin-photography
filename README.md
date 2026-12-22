# KEVIN / PHOTOGRAPHY

个人摄影作品集网站与私有 NAS 照片管理系统（极空间 Z4 Pro / x86 Docker 部署版）。

## 1. 上传到 GitHub 自动打包镜像

仓库已内置 `.github/workflows/docker-publish.yml`。推送到 `main` 分支后，GitHub Actions 会自动构建 `linux/amd64` 镜像并推送到 **GitHub Container Registry (GHCR)**：

```text
ghcr.io/<你的GitHub用户名小写>/<你的仓库名小写>:latest
```

### 首次设置检查
1. 确认不要上传本地 `data/`、`.env` 等运行数据（已在 `.gitignore` 中排除）。
2. 在 GitHub 仓库页面进入 **Settings → Actions → General → Workflow permissions**，勾选 **Read and write permissions**。
3. 推送代码后，在 **Actions** 页面等待 `Build and Push Docker Image` 运行完成。
4. 在仓库右侧 **Packages** 中找到生成的镜像：
   - 可将 Package 设为 **Public**（极空间可直接免密拉取），或
   - 保持 Private，并在极空间 Docker 中登录 GHCR（使用含 `read:packages` 权限的 GitHub PAT）。

## 2. 极空间 Z4 Pro 部署

在极空间中新建目录，例如 `PhotographyPortfolio/`，准备以下结构：

```text
PhotographyPortfolio/
├── docker-compose.yml
├── .env
├── database/
├── cache/
└── backups/
```

### `.env` 示例（与 `docker-compose.yml` 放在同一目录）

```env
GITHUB_REPO=your-username/kevin-photography
APP_PORT=3080
PHOTO_ROOT=/极空间真实宿主机路径/Kevin Media Archive/02-Personal
ADMIN_USERNAME=admin
ADMIN_PASSWORD=请换成强密码（留空则首次访问后台网页自行初始化）
TIMEZONE=Asia/Shanghai
SCAN_CRON=0 3 * * *
```

> 使用极空间 Docker Compose 的「查询路径」功能确认 `PHOTO_ROOT` 真实宿主机路径。

### 启动与自动更新

- **普通启动（手动更新镜像）**：
  ```bash
  docker compose pull && docker compose up -d
  ```
- **启用 Watchtower 每小时自动检查并拉取新镜像**：
  ```bash
  docker compose --profile autoupdate up -d
  ```

启动后访问：`http://<NAS局域网IP>:3080`，点击右上角 **Admin** 进入后台管理。
