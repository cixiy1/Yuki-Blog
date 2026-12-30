---
title: "CTM · 持续计算实验"
published: 2026-12-30
draft: false
order: 108
description: "输入结束后，模型还保留了哪些判断？通过训练顺序对照、内部状态读出和注意力实验追踪答案的变化。"
image: "/assets/research/ctm-training-order/retention.png"
status: "developing"
tags: ["CTM", "机器学习", "实验"]
link:
  - label: "训练顺序"
    icon: "material-symbols:menu-book-outline"
    value: "/posts/ctm-training-order/"
  - label: "交互实验"
    icon: "material-symbols:menu-book-outline"
    value: "/posts/ctm-head-learning/"
---

## 把持续活动与判断能力分开测量

[文本实验](/posts/ctm-autonomous-dynamics/)记录了撤除输入后神经元活动和字符预测能力的变化。后续实验改用四格表任务，每张表有四个问题，只有四项都答对才记为整表正确。

在一组训练顺序对照中，两份模型在第 128 步答对了相同的 48 张表。到第 4096 步，原序模型仍答对这 48 张，逆序模型的整表正确数降到零。这组结果描述了已有判断能否保持，尚不足以证明延长计算会带来新的推理结果。

## 如何复核

- 从[注意力头交互教程](/posts/ctm-head-learning/)观察一次参数更新如何改变两个头的分工。
- 阅读[研究问题与对照设计](/posts/ctm-after-the-conversation/)，了解长期活动、自我纠错与主动表达各自需要什么证据。
- 下载[训练顺序实验材料](/assets/research/ctm-training-order/ctm-training-order.zip)，对照文章中的统计口径检查结果。
