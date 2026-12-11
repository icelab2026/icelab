# ICE LAB · 数字城市与人居环境实验室

官网和内容管理页使用同一套页面。首页沿用原站的导航、新闻区、成果与课程等栏目，手机可通过菜单访问全部栏目。

## 访问地址

- [实验室首页](https://icelab2026.github.io/icelab/)
- [内容管理](https://icelab2026.github.io/icelab/admin.html)

这两个地址在首次启用 GitHub Pages 并成功部署后生效。

## 日常维护

1. 进入内容管理，打开要维护的栏目。例如从首页点进新闻动态，直接点一条新闻旁的「编辑」，或点「新增新闻」。可编辑标题、栏目分类、正文、图片和链接。
2. 点「预览效果」查看这条稿件在官网中的样子。点「保存草稿」后，还可以切换到「预览草稿」浏览整个网站。草稿及回收站保存在当前浏览器，在发布前可以继续修改。
3. 移除内容时点该条旁的「删除」。误删后进入「回收站」恢复，再发布即可在官网显示。
4. 在「实验室相册」新增相册，可选取多张照片并添加图注。在「课程教学」为一门课添加多份资料，逐项填写资料名和文件链接。自有课件可先上传至仓库的 materials 目录，然后填写对应的相对路径，例如 materials/lecture-01.pdf。
5. 点「连接 GitHub」，输入有此仓库写入权限的细粒度个人访问令牌，再点「发布更改」。网站会将草稿提交到仓库。Pages 部署完成后，访客可看到更新。如果另一位管理员先发布了修改，请先导出本机草稿，再载入远端最新版，按需合并改动。

管理员可在 GitHub 的 Settings → Developer settings → Personal access tokens → Fine-grained tokens 中创建令牌，在 Repository access 中只选 icelab，在 Repository permissions 中给 Contents 选择 Read and write。连接仅在当前打开的管理页中有效。访问官网、查看栏目和预览本机草稿均无需令牌。请仅在自己部署的 HTTPS 管理页中输入令牌。

## 首次部署

将本目录内的文件放在 icelab2026/icelab 仓库 main 分支的根目录。首页 index.html、管理页 admin.html 和 content、assets 目录应在同一层。进入 Settings → Pages，在 Build and deployment 的 Source 选择 Deploy from a branch，选择 main 和 /(root)，保存。仓库使用 GitHub Free 时须设为公开。可在 Actions 或 Pages 设置查看部署结果。

若以后迁移仓库或更换发布分支，请同步修改 site-config.js。使用独立域名时，先在 GitHub 验证域名，按 Pages 设置完成域名绑定和 DNS 配置；网站支持部署在项目子路径或域名根目录。

## 内容与版本

公开记录存放于 content/site.json，包括新闻、成果、研究成员、课题、课程、会议、工具、实验室介绍、简报、联系方式和友情链接。实验室相册保留原有年份入口。已核对的标题、日期、介绍和文件链接来自原站，一些历史条目保留原站详情链接。图片可以使用 assets 中的相对路径，管理员上传的照片会压缩后随网站内容提交。内容文件上限为 8 MiB，大批量照片可先存入 assets 目录，再在相册中填写图片路径。

线上历史版本可在 GitHub 文件记录中查看。源码使用原生 HTML、CSS 和 JavaScript，可使用静态 HTTP 服务进行本机预览，例如在本目录运行 python3 -m http.server 8000 后打开 http://localhost:8000/。
