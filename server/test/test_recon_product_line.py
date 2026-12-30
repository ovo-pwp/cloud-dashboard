"""用模拟 WPS 记录验证客户对账的产品线映射，不需要联网或登录。"""
import sys
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import kdocs_pull as pull


def contract(fields, amount=100):
    return {"fields": {"业务员": "测试人员", "已发货未开票": amount, **fields}}


@patch.object(pull, "log", lambda *_: None)
class ProductLineTest(unittest.TestCase):
    def setUp(self):
        self.spec = deepcopy(pull.TABLES["客户对账"])

    def test_export_keeps_category_names_and_legacy_header(self):
        rows = [
            contract({"产品线": "立减金"}),
            contract({"产品线大类": "营销礼品", "产品线细分": "平台礼品"}),
            contract({"产品线大类": "权益商城项目组-营销礼品"}),
            contract({"产品线大类": "线上平台拓展项目组-营销礼品"}),
            contract({"产品线细分": "平台礼品"}),
        ]
        pull.materialize_aliases(rows, self.spec)
        self.assertTrue(pull.sanity_check(rows, self.spec))
        with tempfile.TemporaryDirectory() as folder:
            filename = str(Path(folder) / "recon.xlsx")
            pull.write_xlsx(rows, self.spec, filename)
            book = openpyxl.load_workbook(filename, read_only=True)
            try:
                data = book.active.values
                column = list(next(data)).index("产品线")
                self.assertEqual([row[column] or "" for row in data], [
                    "立减金", "营销礼品", "权益商城项目组-营销礼品", "线上平台拓展项目组-营销礼品", "",
                ])
            finally:
                book.close()

    def test_empty_categories_block_overwrite_even_if_settled_rows_have_values(self):
        rows = [contract({"产品线": "立减金"}, 0), contract({"产品线细分": "平台礼品"}),
                contract({"产品线大类": "  "})]
        self.assertFalse(pull.sanity_check(rows, self.spec))
        self.assertTrue(pull.sanity_check([contract({}, 0)], self.spec))

    def test_sync_reuses_raw_records_only_within_one_run(self):
        def read(_mcp, sheet_id, _cols, _tag):
            return [contract({"客户经理": "测试经理", "销售战队": "测试部门",
                              "来源": [sheet_id], "产品线大类": "营销礼品"})]

        with patch.object(pull, "fetch_records", side_effect=read) as fetch:
            for _ in range(2):
                shared = {}
                pull.build_dept_map(None, shared)
                for key in ("未回款", "未开票", "客户平台", "客户开票", "客户对账"):
                    view = pull.fetch_view(None, key, shared)
                    self.assertEqual(view[0]["fields"]["来源"], [pull.TABLES[key]["sheet_id"]])
                    view[0]["fields"]["来源"].clear()
            # 部门映射和五个视图每轮只读三份原表。
            self.assertEqual(fetch.call_count, 6)


if __name__ == "__main__":
    unittest.main()
