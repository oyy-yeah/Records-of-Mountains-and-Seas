# 山海记 Records of Mountains and Seas

讲述驱动的旅行影像叙事系统（全国大学生软件创新大赛 · AI+影像）。

## 运行
1. 安装 Node.js 与 FFmpeg 并加入 PATH
2. 在本目录执行：`npm start`（或 node server.mjs）
3. 浏览器打开 http://localhost:3210 ，用手机模式查看

## 结构
- `server.mjs` 服务端（素材导入/打标/讲述对齐/分镜/FFmpeg 成片）
- `public/index.html` 移动端 UI（旅程/素材/创作/我的/问AI）
- `uploads/` 导入素材，`output/` 缩略图与成片
