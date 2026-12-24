import json
import sys
import unittest
from pathlib import Path
from importlib.util import find_spec
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
if not all(find_spec(name) for name in ("flask", "dotenv", "pydantic")):
    raise unittest.SkipTest("Install Python service requirements for Flask endpoint tests")
import app


class FlaskEndpointTests(unittest.TestCase):
    def setUp(self):
        self.client = app.app.test_client()

    def test_structured_response_never_returns_malformed_text(self):
        with patch.object(app, 'invoke', return_value='{"invalid":42}'):
            result = self.client.post('/api/llm/generate', json={'section':'features'})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json['result'], [])

    def test_sse_success_and_incomplete_error(self):
        payload = {'readme':'# Repo', 'instruction':'How does auth work?', 'intent':'question'}
        with patch.object(app, 'stream_groq', return_value=iter(['hello'])):
            result = self.client.post('/api/llm/chat-stream', json=payload)
            self.assertIn('data: [DONE]', result.get_data(as_text=True))
        def partial(*args, **kwargs):
            yield 'partial'
            raise RuntimeError('mock private error')
        with patch.object(app, 'stream_groq', side_effect=partial):
            result = self.client.post('/api/llm/chat-stream', json=payload)
            data = result.get_data(as_text=True)
            self.assertNotIn('[DONE]', data)
            self.assertNotIn('private error', data)
            self.assertIn('"error"', data)


if __name__ == '__main__':
    unittest.main()
