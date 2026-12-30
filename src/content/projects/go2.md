---
title: "Go2 · 四足机器人视觉导航"
published: 2026-12-30
draft: false
order: 107
description: "追踪相机帧从采集到运动指令的全过程，分析视觉推理延迟对四足机器人导航的影响。"
image: "../posts/images/go2/go2-fig1.webp"
status: "developing"
tags: ["Go2", "机器人", "Jetson", "VLA"]
link:
  - label: "控制架构"
    icon: "material-symbols:menu-book-outline"
    value: "/posts/go2-controller-structure/"
  - label: "时延分析"
    icon: "material-symbols:menu-book-outline"
    value: "/posts/go2-jetson-local-vlm/"
---

## 一条指令依据的是哪一帧画面

机器人在等待视觉模型返回结果时仍可能移动。即使模型判断对了目标方向，收到指令时目标的相对位置也可能已经变化。项目从真机运行日志入手，比较采集、推理和控制之间的时间差。

[模块化架构设计](/posts/go2-modular-embodied-agent/)讨论了感知、任务规划与运动控制各自负责什么。[视觉语言动作模型分析](/posts/go2-vla-structure-and-inference-bottleneck/)进一步说明哪些计算会影响控制周期。

## 下一步验证

端侧方案拟在 Jetson Orin NX 上测试目标方位识别，同时记录观测年龄、识别准确率和控制周期波动。现有时延分析引用了真机日志和公开基准，模型在目标板上的运行速度仍需实测。
