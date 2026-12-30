# MIRROR · 00 — 行为镜面档案

一个基于微信与 AI 对话双轨记录构建的纯静态、端侧加密可交互人物画像页。

## 隐私架构
- 原始数据仅保留在本地 `data/dossier.private.json`（已加入 `.gitignore`，永不进入 Git 仓库）。
- 仓库中仅包含 `encrypted-payload.js`（使用 `PBKDF2-SHA256` 150,000 轮 + `AES-256-GCM` 加密的密文）。
- 输入口令后，仅在浏览器内存中即时解密渲染；页面内置「完整原味 ⇄ 晒图脱敏」一键切换开关与重新锁定按钮。

## 修改口令或重新生成密文
```bash
MIRROR_PASSPHRASE="你的新口令" node scripts/build-encrypted.mjs
```
