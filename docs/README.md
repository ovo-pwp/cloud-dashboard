# 界面预览

[仓库首页](../README.md) · [启动](快速开始.md) · [业务规则](业务与维护.md) · [部署](配置与部署.md) · [交接](交接检查表.md)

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

| 页面源码 | 相关逻辑 |
| --- | --- |
| [数据总览](../src/views/Home.vue "Home.vue") | [回款分类](../server/services/paymentBreakdown.js) |
| [客户欠款](../src/views/CustomerDebt.vue "CustomerDebt.vue") | [客户追溯](../server/services/customerTrace.js) |
| [催款跟进](../src/views/CollectionOverview.vue "CollectionOverview.vue") | [跟进指标](../src/utils/collectionMetrics.js) |
| [单号追溯](../src/views/TraceDoc.vue "TraceDoc.vue") | [查询逻辑](../src/composables/useTraceQuery.js) |
| [回款简报](../src/views/Briefing.vue "Briefing.vue") | [图片导出](../src/components/ReportImageActions.vue) |
