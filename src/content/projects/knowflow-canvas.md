---
title: "知流 · 可交互架构画布"
published: 2026-12-30
draft: false
order: 98
description: "让架构图中的卡片可以拖动、缩放和重新排版，同时保持三栏结构与连接关系。"
image: "../posts/images/arch-canvas/02-large.webp"
status: "published"
tags: ["Vue", "交互设计", "布局算法"]
link:
  - label: "实现详解"
    icon: "material-symbols:menu-book-outline"
    value: "/posts/knowflow-arch-canvas/"
---

## 拖动一张卡片会发生什么

知流的架构画布分为信息流、处理中枢和决策三栏。用户拖动卡片时，画布需要同时回答两个问题。目标位置能否容纳这张卡片，其他卡片要为它留出多少空间。

拖动时，卡片暂时离开原来的布局，槽位显示可能的落点。缩放时，邻近卡片和栏边界共同限制可用空间。自动排版则通过调整尺寸和间距，让同一组内容适配不同的展示尺度。

[技术文章](/posts/knowflow-arch-canvas/)附有默认、放大和缩小状态的截图，以及槽位计算与碰撞判断的实现过程。
