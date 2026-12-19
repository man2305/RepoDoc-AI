"""LLM provider calls. Keys stay in server-side environment variables."""
import json
import os
import re
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from config import GEMINI_API_KEY, OPENROUTER_API_KEY, LLM_PROVIDER


def format_messages(messages):
    formatted = []
    for msg in messages:
        if hasattr(msg, "content"):
            role = "system" if msg.__class__.__name__ == "SystemMessage" else "user"
            formatted.append({"role": role, "content": str(msg.content)})
        else:
            formatted.append(msg)
    return formatted


def call_gemini(messages, max_tokens=4096):
    """Use Gemini's maintained REST API, independent of older LangChain adapters."""
    if not GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    model = os.getenv("GEMINI_CHAT_MODEL", "gemini-3.5-flash-lite").strip()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", model):
        raise RuntimeError("Invalid GEMINI_CHAT_MODEL")

    system = []
    content = []
    for msg in format_messages(messages):
        if msg["role"] == "system":
            system.append(msg["content"])
        else:
            content.append({"role": "user", "parts": [{"text": msg["content"]}]})
    if not content:
        raise RuntimeError("Gemini generation requires a user message")

    payload = {
        "contents": content,
        "generationConfig": {"temperature": 0.3, "maxOutputTokens": max_tokens},
    }
    if system:
        payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system)}]}

    endpoint = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        + model + ":generateContent"
    )
    request = Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY},
    )
    try:
        with urlopen(request, timeout=60) as response:
            result = json.load(response)
    except HTTPError as error:
        # Never include raw upstream errors, as they can expose project details.
        if error.code == 429:
            raise RuntimeError("Gemini API quota exceeded (429)") from None
        raise RuntimeError("Gemini generation API HTTP " + str(error.code)) from None
    except URLError:
        raise RuntimeError("Gemini API network connection failed") from None

    try:
        parts = result["candidates"][0]["content"]["parts"]
        text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
    except (KeyError, IndexError, TypeError):
        text = ""
    if not text.strip():
        raise RuntimeError("Gemini returned no answer text")
    return text


def call_openrouter(messages, max_tokens=4096):
    from openai import OpenAI

    client = OpenAI(
        base_url="https://openrouter.ai/api/v1",
        api_key=OPENROUTER_API_KEY,
        timeout=45.0,
    )
    response = client.chat.completions.create(
        model="meta-llama/llama-4-scout-17b-16e-instruct",
        messages=format_messages(messages),
        max_tokens=max_tokens,
        temperature=0.3,
    )
    return response.choices[0].message.content


def stream_openrouter(messages, max_tokens=4096):
    from openai import OpenAI

    client = OpenAI(
        base_url="https://openrouter.ai/api/v1",
        api_key=OPENROUTER_API_KEY,
        timeout=60.0,
    )
    stream = client.chat.completions.create(
        model="meta-llama/llama-4-scout-17b-16e-instruct",
        messages=format_messages(messages),
        max_tokens=max_tokens,
        temperature=0.3,
        stream=True,
    )
    for chunk in stream:
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta
        if delta and delta.content:
            yield delta.content


def invoke_with_retry(messages, attempts=1, max_tokens=4096):
    provider = LLM_PROVIDER.lower()
    if provider == "openrouter" and OPENROUTER_API_KEY:
        invoke = call_openrouter
    else:
        invoke = call_gemini

    last_error = None
    for attempt in range(attempts + 1):
        try:
            return invoke(messages, max_tokens=max_tokens)
        except Exception as error:
            last_error = error
            if "429" in str(error) or "quota" in str(error).lower():
                raise
            if attempt < attempts:
                time.sleep(1)
    raise last_error
