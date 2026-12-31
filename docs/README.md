# 界面预览

[仓库首页](../README.md) · [快速开始](快速开始.md) · [业务与维护](业务与维护.md) · [部署指南](配置与部署.md) · [交接检查表](交接检查表.md)

以下截图使用虚构的客户、单据和演示跟进记录。点击图片查看原图。

## 数据总览

按部门比较账龄，把当日实收和新增未回款放在同一屏。补录与退票会单独标注。切换到未开票视图，可核对发货后尚未开票的余额。

[![浅色数据总览](assets/overview.png)](assets/overview.png)

<details>
<summary>深色模式预览</summary>

[![深色数据总览](assets/overview-dark.png)](assets/overview-dark.png)

</details>

## 催款跟进

从未填写反馈、超期未更新或承诺回款已逾期的单据开始，按业务员查看待跟进金额和具体单号。

[![催款跟进、业务员填写率和单据反馈](assets/collections.png)](assets/collections.png)

## 回款简报

按时间范围查看余额变化、部门账龄和跟进进度，可复制汇报文字或导出图片。

[![回款简报与部门账龄汇总](assets/briefing.png)](assets/briefing.png)

## 代码位置

| 功能 | 页面 | 相关逻辑 |
| --- | --- | --- |
| 数据总览 | [Home.vue](../src/views/Home.vue) | [回款分类](../server/services/paymentBreakdown.js) |
| 客户欠款 | [CustomerDebt.vue](../src/views/CustomerDebt.vue) | [客户追溯](../server/services/customerTrace.js) |
| 催款跟进 | [CollectionOverview.vue](../src/views/CollectionOverview.vue) | [跟进指标](../src/utils/collectionMetrics.js) |
| 单号追溯 | [TraceDoc.vue](../src/views/TraceDoc.vue) | [查询逻辑](../src/composables/useTraceQuery.js) |
| 回款简报 | [Briefing.vue](../src/views/Briefing.vue) | [图片导出](../src/components/ReportImageActions.vue) |
