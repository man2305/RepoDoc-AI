import json
import os
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.modules["config"] = types.SimpleNamespace(
    GEMINI_API_KEY="local-test-only-key",
    OPENROUTER_API_KEY="",
    LLM_PROVIDER="gemini",
)
import llm


class SystemMessage:
    def __init__(self, content):
        self.content = content


class HumanMessage:
    def __init__(self, content):
        self.content = content


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self, *_):
        return json.dumps(self.payload).encode("utf-8")


class GeminiRESTTests(unittest.TestCase):
    def test_sends_key_server_side_and_preserves_system_prompt(self):
        answer = {"candidates": [{"content": {"parts": [{"text": "See src/auth.js:L1-L8"}]}}]}
        with patch.object(llm, "urlopen", return_value=FakeResponse(answer)) as fetch:
            result = llm.call_gemini(
                [SystemMessage("Never invent citations"), HumanMessage("Find auth")],
                max_tokens=900,
            )
        self.assertEqual(result, "See src/auth.js:L1-L8")
        request = fetch.call_args.args[0]
        self.assertEqual(request.get_method(), "POST")
        self.assertTrue(request.full_url.endswith(":generateContent"))
        data = json.loads(request.data)
        self.assertEqual(data["systemInstruction"]["parts"][0]["text"], "Never invent citations")
        self.assertEqual(data["contents"][0]["parts"][0]["text"], "Find auth")
        self.assertEqual(data["generationConfig"]["maxOutputTokens"], 900)
        self.assertEqual(request.get_header("X-goog-api-key"), "local-test-only-key")

    def test_refuses_empty_model_response(self):
        with patch.object(llm, "urlopen", return_value=FakeResponse({"candidates": []})):
            with self.assertRaisesRegex(RuntimeError, "no answer text"):
                llm.call_gemini([HumanMessage("Explain auth")])

    def test_gemini_provider_dispatches_without_openrouter(self):
        with patch.object(llm, "call_gemini", return_value="Gemini answer") as call:
            self.assertEqual(
                llm.invoke_with_retry([HumanMessage("Explain auth")]),
                "Gemini answer",
            )
            call.assert_called_once()


if __name__ == "__main__":
    unittest.main()
