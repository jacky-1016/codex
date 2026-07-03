# 沃选库

一个不依赖商品 API、按 Walmart SKU 采集并管理资料的本地工具。

## 当前功能

- SKU 页面采集与重复检查
- 商品主图自动下载到本机
- 商品标题、价格、图片和描述编辑
- 本地 JSON 文件存储
- 商品搜索、排序、列表与详情页
- JSON 数据导出
- Walmart 商品页快捷入口
- 最多 50 个 SKU 的批量采集队列
- 8–15 秒随机间隔、进度统计和失败重试

## 本地运行

在项目目录执行：

```bash
npm install
npm start
```

然后访问 `http://localhost:8000`。

也可以双击 `启动沃选库.command` 立即启动管理页面。

自动采集需要先双击一次 `安装采集组件.command`。如果 npm 网络暂时不可用，管理页面仍可正常启动和编辑本地商品。

批量采集建议使用 `chrome-extension` 扩展。先在软件中创建批量任务，再从 Chrome 扩展点击“开始批量采集”。

## 本地文件位置

- 商品资料：`data/products/<SKU>/product.json`
- 商品图片：`data/products/<SKU>/images/`

## 采集说明

脚本通过 Playwright 控制本机 Google Chrome，读取 Walmart 公开商品页面，不使用商品 API，也不绕过登录、验证码或访问限制。首次遇到验证时，请在打开的 Chrome 中手动完成，再重新采集。页面结构变化时，可能需要更新 `server.js` 中的解析规则。

## 云端部署模式

- 云端设置 `LOCAL_BROWSER_COLLECT_ENABLED=false`，不在服务器运行 Chrome。
- 本地 Chrome 扩展填写云端 HTTPS 地址和“采集密钥”，商品采集后同步到云端。
- 采集密钥在沃选库的“B 品客户邀请码”页面中复制或重新生成。
- 生产环境应使用 HTTPS，并参考 `deploy/nginx.conf.example` 和
  `deploy/woxuanku.service.example`。
- 通过 Nginx 部署时设置 `TRUST_PROXY=true`，以真实访客 IP 执行登录限流。
- 系统每天自动备份到 `backups/`，默认保留 14 天。

## 安全说明

- 商品管理、订单管理、批量任务和账号管理接口均要求登录。
- 本地采集接口要求独立采集密钥。
- `data/auth.json`、订单 JSON 和分享 JSON 禁止通过静态网址读取。
- 登录、注册和赠品领取均有限流保护。
- 请求体最大为 6MB，并启用了 CSP、禁止 iframe、禁止 MIME 嗅探等响应头。
