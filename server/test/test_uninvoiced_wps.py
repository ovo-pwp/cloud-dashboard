"""用离线 WPS 响应核对未开票筛选、跨页匹配和导出精度。"""
import json
import sys
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import Mock, patch

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import kdocs_pull as pull


def shown(key, amount="1,234.57", salesperson="示例人员甲", note=""):
    return {"id": key, "fields": {"合同执行编号": "TEST-" + key, "业务员": salesperson,
                                  "已发货未开票": amount, "备注2": note}}


def raw(key, amount="1234.567899999999999", contract=None):
    fields = json.dumps({"合同执行编号": contract or "TEST-" + key})
    return {"id": key, "fields": fields[:-1] + ', "已发货未开票": ' + amount + '}'}


def page(*rows, token=""):
    return {"data": {"records": list(rows), "page_token": token}}


@patch.object(pull, "log", lambda *_: None)
class UninvoicedWpsTest(unittest.TestCase):
    def test_only_shipped_and_recon_restore_salesperson(self):
        rows = [shown("a"), shown("b", salesperson="财务平台开票"),
                shown("c", note="无效订单"), shown("d", amount=0)]
        for key, expected in (("未开票", ["a"]), ("客户对账", ["a", "c", "d"])):
            kept = pull.apply_view_filter(rows, deepcopy(pull.TABLES[key]), key)
            self.assertEqual([row["id"] for row in kept], expected)
        for key in ("未回款", "客户开票"):
            self.assertIn("财务", pull.TABLES[key]["exclude_keywords"])
        for key, spec in pull.TABLES.items():
            self.assertEqual("WPS未开票原值" in spec["cols"], key == "未开票")

    def test_pages_align_by_id_and_only_extra_column_is_text(self):
        mcp = Mock()
        mcp.call.side_effect = [page(raw("b", "2.004999999999"), raw("other"), token="next"),
                                page(raw("a"))]
        rows = [shown("a"), shown("b", 2.01)]
        spec = pull.TABLES["未开票"]
        pull.compute_aging(rows, spec["aging"])
        pull.attach_uninvoiced_raw(mcp, rows)
        first, second = mcp.call.call_args_list
        self.assertEqual(first.args, ("dbsheet.records_list", {
            "file_id": pull.FILE_ID, "sheet_id": pull.TABLES["未开票"]["sheet_id"],
            "fields": ["合同执行编号", "已发货未开票"], "page_size": 1000,
        }))
        self.assertEqual(second.args[1], {**first.args[1], "page_token": "next"})
        with tempfile.TemporaryDirectory() as folder:
            filename = str(Path(folder) / "test.xlsx")
            pull.write_xlsx(rows, spec, filename)
            book = openpyxl.load_workbook(filename)
            try:
                ws = book.active
                self.assertEqual(ws.max_column, 17)
                self.assertEqual(ws["Q1"].value, "WPS未开票原值")
                self.assertEqual((ws["Q2"].value, ws["Q2"].data_type), ("1234.567899999999999", "s"))
                self.assertEqual(ws["Q3"].value, "2.004999999999")
                self.assertEqual((ws["G2"].value, ws["H2"].value), (1234.57, 1234.57))
            finally:
                book.close()

    def test_missing_changed_or_broken_pages_reject_entire_export(self):
        for pages in ([page(raw("other"))], [page(raw("a", "1234.58"))],
                      [page(raw("a", contract="OTHER"))], [page(raw("a"), raw("a"))],
                      [page(raw("a"), token="same"), page(raw("b"), token="same")],
                      [page(raw("a"), token="later"), RuntimeError("offline")]):
            with self.subTest(pages=pages):
                mcp = Mock()
                mcp.call.side_effect = pages
                rows = [shown("a")]
                with self.assertRaises((ValueError, RuntimeError)):
                    pull.attach_uninvoiced_raw(mcp, rows)
                self.assertNotIn("WPS未开票原值", rows[0]["fields"])


if __name__ == "__main__":
    unittest.main()
