from config import GEMINI_API_KEY, OPENROUTER_API_KEY, LLM_PROVIDER

_gemini_model = None
OPENROUTER_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct'
GEMINI_MODEL = 'gemini-2.0-flash'


def get_gemini_model(api_key=None):
    global _gemini_model
    key = api_key or GEMINI_API_KEY
    if not key:
        raise ValueError('No Google Gemini API key provided. Set GEMINI_API_KEY or use your own key.')
    if api_key is not None:
        from langchain_google_genai import ChatGoogleGenerativeAI
        return ChatGoogleGenerativeAI(
            model=GEMINI_MODEL,
            google_api_key=key,
            max_output_tokens=4096,
            temperature=0.3,
        )
    if _gemini_model is None:
        from langchain_google_genai import ChatGoogleGenerativeAI
        _gemini_model = ChatGoogleGenerativeAI(
            model=GEMINI_MODEL,
            google_api_key=key,
            max_output_tokens=4096,
            temperature=0.3,
        )
    return _gemini_model


def format_messages(messages):
    formatted = []
    for msg in messages:
        if hasattr(msg, 'content'):
            role = 'system' if msg.__class__.__name__ == 'SystemMessage' else 'user'
            formatted.append({'role': role, 'content': msg.content})
        else:
            formatted.append(msg)
    return formatted


def call_openrouter(messages, max_tokens=4096, api_key=None):
    key = api_key or OPENROUTER_API_KEY
    if not key:
        raise ValueError('No OpenRouter API key provided. Set OPENROUTER_API_KEY or use your own key.')
    from openai import OpenAI
    client = OpenAI(
        base_url='https://openrouter.ai/api/v1',
        api_key=key,
        timeout=45.0,
    )

    response = client.chat.completions.create(
        model=OPENROUTER_MODEL,
        messages=format_messages(messages),
        max_tokens=max_tokens,
        temperature=0.3,
    )
    return response.choices[0].message.content


def stream_openrouter(messages, max_tokens=4096, api_key=None):
    key = api_key or OPENROUTER_API_KEY
    if not key:
        raise ValueError('No OpenRouter API key provided. Set OPENROUTER_API_KEY or use your own key.')
    from openai import OpenAI
    client = OpenAI(
        base_url='https://openrouter.ai/api/v1',
        api_key=key,
        timeout=60.0,
    )

    stream = client.chat.completions.create(
        model=OPENROUTER_MODEL,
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


def invoke_with_retry(messages, attempts=1, max_tokens=4096, provider=None, api_key=None):
    provider = (provider or LLM_PROVIDER).lower()

    if provider == 'openrouter':
        last_error = None
        for i in range(attempts + 1):
            try:
                return call_openrouter(messages, max_tokens=max_tokens, api_key=api_key)
            except Exception as e:
                last_error = e
                if '429' in str(e) or 'quota' in str(e).lower():
                    raise
                if i < attempts:
                    import time
                    time.sleep(1)
        raise last_error

    model = get_gemini_model(api_key=api_key)
    chain = model | (lambda x: x.content)
    last_error = None

    for i in range(attempts + 1):
        try:
            return chain.invoke(messages)
        except Exception as e:
            last_error = e
            if '429' in str(e) or 'quota' in str(e).lower():
                raise
            if i < attempts:
                import time
                time.sleep(1)

    raise last_error
