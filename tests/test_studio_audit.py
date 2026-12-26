"""The report and rule engine run without a browser or GitHub credentials."""
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from browser.studio_audit import findings, report


class StudioAuditTests(unittest.TestCase):
    def test_rounding_tolerance_only_applies_to_layout(self):
        signals = {"layout": 1, "labels": 1, "panel": 0}
        self.assertEqual(findings(signals, 320, "notes"), [
            {"rule": "labels", "width": 320, "panel": "notes", "value": 1}
        ])

    def test_ci_summary_keeps_worst_case_and_json_keeps_every_case(self):
        problems = findings({"layout": 20}, 768, "analysis")
        problems += findings({"layout": 45}, 741, "backing")
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "summary.md"
            target.write_text("Earlier result\n", encoding="utf-8")
            with patch.dict(os.environ, GITHUB_STEP_SUMMARY=str(target)):
                with redirect_stdout(io.StringIO()) as out, self.assertRaises(AssertionError):
                    report(problems, 24)
            result = json.loads(out.getvalue())
            self.assertFalse(result["ok"])
            self.assertEqual(result["findings"], problems)
            self.assertEqual(list(result["actions"]), ["layout"])
            summary = target.read_text(encoding="utf-8")
            self.assertTrue(summary.startswith("Earlier result"))
            self.assertEqual(summary.count("**layout**"), 1)
            self.assertIn("741 px", summary)
            self.assertIn("45 px", summary)

    def test_success_writes_json_without_requiring_ci(self):
        with patch.dict(os.environ, GITHUB_STEP_SUMMARY=""):
            with redirect_stdout(io.StringIO()) as out:
                report([], 24)
        self.assertEqual(json.loads(out.getvalue()), {
            "ok": True, "views": 24, "findings": [], "actions": {}
        })
