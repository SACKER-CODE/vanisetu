"""Quality gate for assistant answers (SPEC section 6).

After the LLM responds: parse JSON safely; drop any source ids not present in the transcript;
if no valid sources remain, mark uncertain; for EXTRACT_DETAIL, the extracted value must appear
(case-insensitive, whitespace-normalised) in at least one cited line, else mark uncertain.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

MAX_ANSWER_CHARS = 600


@dataclass
class GateResult:
    ok: bool
    answer: str = ""
    source_ids: list[str] = field(default_factory=list)  # original transcript ids, in cited order
    extracted_value: str | None = None
    uncertain: bool = True
    reasons: list[str] = field(default_factory=list)  # for tests/debugging, never logged with text


def normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().casefold()


def _parse_object(raw: str) -> dict | None:
    text = raw.strip()
    fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    try:
        data = json.loads(text)
    except ValueError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            return None
        try:
            data = json.loads(text[start:end + 1])
        except ValueError:
            return None
    return data if isinstance(data, dict) else None


def _label(raw_id: object) -> str | None:
    """Accept "L3", "[L3]", "l3" or 3 as the label L3."""
    if isinstance(raw_id, bool):
        return None
    if isinstance(raw_id, int):
        return f"L{raw_id}"
    if not isinstance(raw_id, str):
        return None
    s = raw_id.strip().strip("[]()").strip().upper()
    if s.isdigit():
        s = f"L{s}"
    return s if re.fullmatch(r"L\d{1,4}", s) else None


def apply(raw: str, action: str, lines: dict[str, tuple[str, str]]) -> GateResult:
    """`lines` maps label ("L1") -> (original transcript id, English text of that line)."""
    data = _parse_object(raw)
    if data is None:
        return GateResult(ok=False, reasons=["unparseable"])

    answer = data.get("answer")
    if not isinstance(answer, str) or not answer.strip():
        return GateResult(ok=False, reasons=["no_answer"])
    # Sources are shown separately; remove inline "[L3]" / "(L3, L4)" markers from the prose.
    answer = re.sub(r"\s*[\[(]\s*L\d{1,4}(?:\s*,\s*L\d{1,4})*\s*[\])]", "", answer)
    answer = re.sub(r"\s+([.,;:!?])", r"\1", answer).strip()
    reasons: list[str] = []
    if not answer:
        return GateResult(ok=False, reasons=["no_answer"])
    if len(answer) > MAX_ANSWER_CHARS:
        answer = answer[:MAX_ANSWER_CHARS].rsplit(" ", 1)[0] + "..."
        reasons.append("truncated")

    raw_ids = data.get("source_ids")
    if not isinstance(raw_ids, list):
        raw_ids = []
    labels: list[str] = []
    for r in raw_ids:
        lab = _label(r)
        if lab is None or lab not in lines:
            reasons.append("dropped_unknown_source")
            continue
        if lab not in labels:
            labels.append(lab)

    model_uncertain = data.get("uncertain")
    uncertain = model_uncertain is True or not isinstance(model_uncertain, bool)
    if not isinstance(model_uncertain, bool):
        reasons.append("uncertain_missing")
    if not labels:
        uncertain = True
        reasons.append("no_valid_sources")

    value = data.get("extracted_value")
    extracted: str | None = value.strip() if isinstance(value, str) and value.strip() else None
    if action == "EXTRACT_DETAIL":
        if extracted is None:
            uncertain = True
            reasons.append("no_extracted_value")
        elif not any(normalise(extracted) in normalise(lines[lab][1]) for lab in labels):
            uncertain = True
            reasons.append("value_not_in_cited_line")

    return GateResult(
        ok=True,
        answer=answer,
        source_ids=[lines[lab][0] for lab in labels],
        extracted_value=extracted,
        uncertain=uncertain,
        reasons=reasons,
    )
