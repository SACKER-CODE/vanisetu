"""Run: python -m unittest discover -s tests   (from backend/)"""
from __future__ import annotations

import json
import unittest

from fastapi.testclient import TestClient

from app import assistant, quality_gate
from app.main import app
from app.providers.base import FAILED, ProviderError

LINES = {
    "L1": ("id-a", "The appointment is on Friday at 3 pm."),
    "L2": ("id-b", "OK, I will bring the reports."),
    "L3": ("id-c", "The fee is 500 rupees."),
}


def reply(**kw) -> str:
    base = {"answer": "It is on Friday at 3 pm.", "source_ids": ["L1"], "extracted_value": None, "uncertain": False}
    base.update(kw)
    return json.dumps(base)


class QualityGateTests(unittest.TestCase):
    def test_valid_answer_maps_labels_to_ids(self):
        g = quality_gate.apply(reply(source_ids=["L1", "L3"]), "SUMMARIZE", LINES)
        self.assertTrue(g.ok)
        self.assertEqual(g.source_ids, ["id-a", "id-c"])
        self.assertFalse(g.uncertain)

    def test_unknown_sources_are_dropped(self):
        g = quality_gate.apply(reply(source_ids=["L1", "L9", "id-x"]), "SUMMARIZE", LINES)
        self.assertEqual(g.source_ids, ["id-a"])
        self.assertIn("dropped_unknown_source", g.reasons)

    def test_no_valid_sources_marks_uncertain(self):
        g = quality_gate.apply(reply(source_ids=["L42"]), "SUMMARIZE", LINES)
        self.assertTrue(g.ok)
        self.assertEqual(g.source_ids, [])
        self.assertTrue(g.uncertain)

    def test_label_variants_accepted_and_deduplicated(self):
        g = quality_gate.apply(reply(source_ids=["[L2]", "l2", 3, "1"]), "SUMMARIZE", LINES)
        self.assertEqual(g.source_ids, ["id-b", "id-c", "id-a"])

    def test_extract_value_must_appear_in_cited_line(self):
        ok = quality_gate.apply(reply(extracted_value="friday at  3 PM"), "EXTRACT_DETAIL", LINES)
        self.assertFalse(ok.uncertain)
        bad = quality_gate.apply(reply(extracted_value="Saturday"), "EXTRACT_DETAIL", LINES)
        self.assertTrue(bad.uncertain)
        self.assertIn("value_not_in_cited_line", bad.reasons)

    def test_extract_value_in_uncited_line_is_uncertain(self):
        g = quality_gate.apply(reply(extracted_value="500 rupees", source_ids=["L1"]), "EXTRACT_DETAIL", LINES)
        self.assertTrue(g.uncertain)

    def test_extract_without_value_is_uncertain(self):
        g = quality_gate.apply(reply(extracted_value=None), "EXTRACT_DETAIL", LINES)
        self.assertTrue(g.uncertain)

    def test_model_uncertain_flag_is_kept(self):
        g = quality_gate.apply(reply(uncertain=True), "ANSWER_FROM_TRANSCRIPT", LINES)
        self.assertTrue(g.uncertain)

    def test_missing_uncertain_flag_is_treated_as_uncertain(self):
        raw = json.dumps({"answer": "Friday.", "source_ids": ["L1"]})
        self.assertTrue(quality_gate.apply(raw, "SUMMARIZE", LINES).uncertain)

    def test_code_fenced_json_is_parsed(self):
        g = quality_gate.apply("```json\n" + reply() + "\n```", "SUMMARIZE", LINES)
        self.assertTrue(g.ok)

    def test_garbage_is_rejected(self):
        self.assertFalse(quality_gate.apply("I think it's Friday", "SUMMARIZE", LINES).ok)
        self.assertFalse(quality_gate.apply("[1, 2]", "SUMMARIZE", LINES).ok)
        self.assertFalse(quality_gate.apply(reply(answer="  "), "SUMMARIZE", LINES).ok)

    def test_inline_labels_are_removed_from_answer(self):
        g = quality_gate.apply(reply(answer="It is on Friday [L1]. The fee is 500 (L2, L3)."), "SUMMARIZE", LINES)
        self.assertEqual(g.answer, "It is on Friday. The fee is 500.")

    def test_long_answer_is_truncated(self):
        g = quality_gate.apply(reply(answer="word " * 400), "SUMMARIZE", LINES)
        self.assertLessEqual(len(g.answer), quality_gate.MAX_ANSWER_CHARS + 3)


class FakeLlm:
    def __init__(self, raw: str | None = None, error: ProviderError | None = None):
        self.raw, self.error, self.prompts = raw, error, []

    async def complete_json(self, system, user, schema):
        self.prompts.append(user)
        if self.error:
            raise self.error
        return self.raw


TRANSCRIPT = [
    {"id": "id-a", "speaker": "Asha", "text": "The appointment is on Friday at 3 pm.", "ts": "2026-11-30T10:00:00Z"},
    {"id": "id-b", "speaker": "Ravi", "text": "OK.", "ts": "2026-11-30T10:00:05Z"},
]


class AssistantRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self._orig = assistant._llm

    def tearDown(self):
        assistant._llm = self._orig

    def post(self, **body):
        return self.client.post("/api/assistant", json=body).json()

    def test_not_configured(self):
        assistant._llm = None
        res = self.post(action="SUMMARIZE", transcript=TRANSCRIPT)
        self.assertEqual(res["status"], "not_configured")
        self.assertEqual(res["message"], assistant.NOT_CONFIGURED_MSG)

    def test_empty_transcript_does_not_call_llm(self):
        fake = FakeLlm(reply())
        assistant._llm = fake
        res = self.post(action="SUMMARIZE", transcript=[])
        self.assertEqual(res["status"], "failed")
        self.assertEqual(fake.prompts, [])

    def test_question_required(self):
        assistant._llm = FakeLlm(reply())
        res = self.post(action="EXTRACT_DETAIL", transcript=TRANSCRIPT, question=" ")
        self.assertEqual(res["status"], "failed")

    def test_success_returns_original_ids(self):
        fake = FakeLlm(reply(extracted_value="Friday at 3 pm"))
        assistant._llm = fake
        res = self.post(action="EXTRACT_DETAIL", transcript=TRANSCRIPT, question="When is the appointment?")
        self.assertEqual(res["status"], "success")
        self.assertEqual(res["source_ids"], ["id-a"])
        self.assertFalse(res["uncertain"])
        self.assertIn("[L1] Asha: The appointment is on Friday at 3 pm.", fake.prompts[0])
        self.assertIn("When is the appointment?", fake.prompts[0])

    def test_provider_error_is_reported(self):
        assistant._llm = FakeLlm(error=ProviderError(FAILED, "The assistant is busy.", "http_503"))
        res = self.post(action="SUMMARIZE", transcript=TRANSCRIPT)
        self.assertEqual(res["status"], "failed")
        self.assertEqual(res["message"], "The assistant is busy.")

    def test_unreadable_reply_is_failed_not_shown(self):
        assistant._llm = FakeLlm("not json at all")
        res = self.post(action="SUMMARIZE", transcript=TRANSCRIPT)
        self.assertEqual(res["status"], "failed")
        self.assertEqual(res["answer"], "")


if __name__ == "__main__":
    unittest.main()
