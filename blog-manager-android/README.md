# 博客管理器 · Blog Manager for Android

一个纯原生 Android 客户端，给自己的 Hexo / 静态博客用：手机上读文章、写文章、改文章、管评论、管私信、管注册用户、触发部署，并且自带检查更新。**一套 APK 同时是读者端和管理端**，按登录账号的角色自动切换，不套 WebView，不做网页跳转。

界面是纸墨朱红的「升卿」风格（纸色 `#FBFAF6`、墨色 `#18181B`、朱红 `#B3342B`），三套预置主题 + 日间/夜间，字号四档独立调节。

## 功能

**读者端**

- 文章列表：按文集分组、关键词搜索、下拉刷新
- 阅读页：原生 Markdown 渲染（标题、列表、引用、代码块、图片、链接、音视频跳转）
- 评论：和站点共用同一套评论数据，可发表、可回复、可在「我的 → 评论」里看历史
- 消息：底栏有未读红点与数量角标，评论回复、私信、投稿结果都在这里
- 私信：文字、图片直接在气泡里显示（点击可看大图），文件与位置用图标卡片展示
- 注册 / 登录：同一个博客账号体系，登录后可改昵称、头像与密码

**管理端**（博主账号登录后自动出现）

- 写文章：新建 / 修改，本地草稿自动保存，Markdown 实时预览
- 站点设置：评论管理、投稿审核、注册用户（可设为博主、拉黑、删号）、友链、站点与仓库、云服务到期状态
- 软件设置：主题、字号、检查更新
- 部署：触发 GitHub Actions 构建，查看最近构建记录

## 关于签名

**仓库里不包含任何密钥。** 你需要自己生成一份签名密钥，否则编译出来的是未签名包，装不上也发不了版：

```bash
mkdir -p keystore
keytool -genkeypair -keystore keystore/blogadmin-release.jks -alias blogadmin \
  -keyalg RSA -keysize 4096 -validity 10950 \
  -storepass "换成你自己的密码" -keypass "同上" \
  -dname "CN=Your Name, OU=Android, O=YourOrg, C=CN"
```

然后建一个 `local.properties`（已在 `.gitignore` 里，不会入库）：

```properties
sdk.dir=/你的/Android/Sdk
blogadmin.keystore.path=../keystore/blogadmin-release.jks
blogadmin.keystore.password=你自己的密码
blogadmin.key.alias=blogadmin
# 你的站点与评论后端，换成自己的
blogadmin.owner=你的GitHub用户名
blogadmin.repo=你的用户名.github.io
blogadmin.site=https://你的用户名.github.io
blogadmin.comments.api=https://你的云函数地址/comments
```

签名口令也可以走环境变量 `BLOGADMIN_KEYSTORE_PASSWORD`，脚本优先读它。

> 换签名密钥意味着包名相同但签名不同，已经装过旧包的手机必须先卸载再装，否则系统会拒绝覆盖安装。

## 构建

要求：JDK 17、Android SDK（compileSdk 34、build-tools 34）。

```bash
./build.sh            # 用当前版本号打包
./build.sh 1.44.0     # 升版本（versionCode 自动 +1）再打包
```

产物在工程上一级目录：`博客管理器_v<版本>.apk`。脚本会检查环境、缺密钥时提示生成、自动递增 `versionCode`。

## 检查更新是怎么工作的

检查地址固定为：

```
https://api.github.com/repos/<UPDATE_OWNER>/<UPDATE_REPO>/releases/latest
```

`UPDATE_OWNER` / `UPDATE_REPO` 是 `app/build.gradle` 里的 `BuildConfig` 字段，**Fork 之后改成你自己的仓库**，否则会去查这个项目的更新。

发布新版本：

1. 递增 `versionCode` / `versionName`
2. 打 tag（如 `v1.44.0`）并创建 Release
3. 把签好名的 `.apk` 作为 Release 资产上传（文件名以 `.apk` 结尾即可）

下载器会用 8 条连接按 `Range` 分段并行写同一个文件；直连 GitHub 不通或过慢时，自动切换 `ghfast.top` / `gh-proxy.com` / `ghproxy.net` 镜像重试；服务器不支持分段时回退单连接。下完会校验文件头是 ZIP，再拉起系统安装器。启动时静默检查一次，6 小时内不重复打扰。

## 评论 / 私信后端（必需，仓库里没有）

这个仓库**不包含任何可用的后端地址**，也没有内置任何令牌。`BuildConfig.COMMENTS_API` 默认为空字符串，站点地址默认也是空——别人拿到源码直接 `assembleRelease` 编译出来，评论、私信、注册登录、投稿这些联网功能会统一提示「这个包没有配置评论后端」，**不会连到本项目作者的任何服务器**。

要让这些功能跑起来，得自己准备一个后端，并在 `local.properties` 里填地址：

```properties
blogadmin.comments.api=https://你的域名/comments
```

接口约定是单个 POST 端点，用 `action` 区分动作，返回 `{"ok":true,"data":…}` 或 `{"ok":false,"error":"…"}`。客户端用到的 action 大致分四组：

- 评论：`list` / `all` / `add` / `delete` / `pin` / `card`
- 账号：`register` / `login` / `logout` / `me` / `profile` / `password`
- 消息与私信：`notices` / `readnotice` / `mycomments` / `dmsend` / `dmpeers` / `dmthreads` / `dmthread` / `dmfile*`
- 管理与其他：`users` / `block` / `blocklist` / `submitsend` / `submitlist` / `submitreview` / `submitdelete`

全部调用集中在 `Comments.java`，照着实现一份自己的服务端即可（Node、Go、Java 都行）。管理动作靠登录会话的角色（`role=admin`）授权，`COMMENTS_TOKEN` 默认为空。

`GH_TOKEN` 同样默认为空，GitHub 写操作需要 App 内走设备码授权，仓库信息也是授权后自动识别的。

## 目录结构

```
app/src/main/java/io/github/zxcv10336/blogadmin/
├── MainActivity.java          底栏四个 Tab，角色切换
├── LoginActivity.java         首次启动的登录入口
├── Comments.java              评论 / 私信 / 账号 / 投稿 的统一客户端
├── UpdateManager.java         Release 检查 + 八线程多线路下载
├── Account.java               账号态与角色
├── Prefs.java                 本地配置（站点、主题、字号、套餐到期日…）
├── Skin.java                  主题色取值
├── ui/                        各二级页：我的、站点设置、主题、字号、部署…
└── ...
app/src/main/res/              布局、主题、图标
```

## 许可

MIT，见 [LICENSE](LICENSE)。代码可以随便用，但请把 `UPDATE_OWNER` / `UPDATE_REPO`、站点地址、评论后端换成你自己的。
