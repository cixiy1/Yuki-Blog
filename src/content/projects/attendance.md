---
title: "软件 2615 · 班级考勤"
published: 2026-12-30
draft: false
order: 105
description: "按教学周登记考勤，按连续节次自动拆分记录，预览后导出符合学校模板的 Excel 周表。"
image: "/assets/projects/attendance.svg"
status: "published"
tags: ["校园", "Excel", "离线应用"]
link:
  - label: "打开考勤"
    icon: "material-symbols:open-in-new"
    value: "https://kaoqin.yiyu14.top/"
  - label: "班级应用"
    icon: "material-symbols:menu-book-outline"
    value: "/projects/yuki-blog-app/"
---

## 一次登记如何变成周表

选择教学周后，可以从 Excel 导入姓名，也可以直接填写。按当天课表选中节次、登记类型，再在预览中核对每个人的节数。连续节次会合并，譬如同一天请假第 1 至 4 节和第 7、8 节，导出时会分成两行，共计 6 节。

导出沿用学校工作簿的表头、列宽和打印设置。明细使用 A 至 K 列，最后一列是「备注」，不含学号。

## 数据保存在何处

网页版和 Flutter 客户端使用相同的填表规则，各自在本机存储。手机浏览器和主屏幕入口可能保留不同记录。更换设备或清理数据前，请先导出 JSON 备份。提交周表时只需使用 Excel 文件。
