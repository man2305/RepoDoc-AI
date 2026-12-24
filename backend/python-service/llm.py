"""Groq generation via its OpenAI-compatible REST API (no extra SDK)."""
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from config import GROQ_API_KEY, GROQ_CHAT_MODEL


def _request(messages, max_tokens, stream):
    if not GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not configured")
    payload = {
        "model": GROQ_CHAT_MODEL,
        "messages": messages,
        "max_completion_tokens": max_tokens,
        "temperature": 0.3,
        "stream": stream,
    }
    return Request(
        "https://api.groq.com/openai/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + GROQ_API_KEY,
            "User-Agent": "RepoDoc-AI/1.0 (repository documentation assistant)",
        },
        method="POST",
    )


def _http_error(error):
    return RuntimeError("Groq API HTTP " + str(error.code))


def invoke(messages, max_tokens=4096):
    """One bounded request. Quota and provider errors surface to the caller."""
    try:
        with urlopen(_request(messages, max_tokens, False), timeout=60) as response:
            choice = json.load(response)["choices"][0]
            text = choice["message"]["content"]
            if choice["finish_reason"] != "stop" or not isinstance(text, str) or not text.strip():
                raise RuntimeError("Groq returned an incomplete response")
            return text
    except HTTPError as error:
        raise _http_error(error) from None
    except (URLError, TimeoutError):
        raise RuntimeError("Groq network request failed") from None
    except (ValueError, KeyError, IndexError, TypeError):
        raise RuntimeError("Invalid Groq response") from None


def stream_groq(messages, max_tokens=4096):
    finished = False
    done = False
    try:
        with urlopen(_request(messages, max_tokens, True), timeout=60) as response:
            for raw_line in response:
                line = raw_line.decode("utf-8").strip()
                if not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if payload == "[DONE]":
                    done = True
                    break
                choices = json.loads(payload).get("choices", [])
                if not choices:
                    continue
                choice = choices[0]
                token = choice.get("delta", {}).get("content")
                if token:
                    if not isinstance(token, str):
                        raise RuntimeError("Invalid Groq token")
                    yield token
                if choice.get("finish_reason") == "stop":
                    finished = True
        if not (done and finished):
            raise RuntimeError("Groq stream incomplete")
    except HTTPError as error:
        raise _http_error(error) from None
    except (URLError, TimeoutError):
        raise RuntimeError("Groq network request failed") from None
    except (ValueError, KeyError, IndexError, TypeError):
        raise RuntimeError("Invalid Groq stream") from None
