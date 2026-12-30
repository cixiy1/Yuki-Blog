---
title: "ChestSmartDiagnosis · 胸片分类"
published: 2026-12-30
draft: false
order: 97
description: "从随机初始化开始训练胸片十类多标签分类模型，按检查聚合多张影像的结果，并生成评测文件。"
image: "/assets/projects/chest.svg"
status: "developing"
tags: ["PyTorch", "医学影像", "多标签分类"]
link:
  - label: "工程文档"
    icon: "material-symbols:menu-book-outline"
    value: "/posts/chest-smart-diagnosis/"
---

## 从单张影像到一次检查

一次检查可能包含多张胸片。训练阶段逐张读取图像，评估时按检查编号聚合预测结果，最后为每次检查输出十类概率。主指标采用检查级 Macro-AUC，另记录 F1。

## 训练任务如何运行

命令行和浏览器共用任务队列。主服务根据设备状态分配任务，由训练进程保存日志、模型检查点和评测结果。模型约有 696 万个参数，训练从随机初始化开始。

[工程文档](/posts/chest-smart-diagnosis/)详细记录了训练流水线、推理、提交文件格式及已知限制。该项目用于模型训练与离线评测，未提供临床诊断服务。
