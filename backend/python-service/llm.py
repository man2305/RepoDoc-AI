from config import GEMINI_API_KEY, OPENROUTER_API_KEY, LLM_PROVIDER

_gemini_model = None


def get_gemini_model():
    global _gemini_model
    if _gemini_model is None:
        from langchain_google_genai import ChatGoogleGenerativeAI
        _gemini_model = ChatGoogleGenerativeAI(
            model='gemini-2.0-flash',
            google_api_key=GEMINI_API_KEY,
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


def call_openrouter(messages, max_tokens=4096):
    from openai import OpenAI
    client = OpenAI(
        base_url='https://openrouter.ai/api/v1',
        api_key=OPENROUTER_API_KEY,
        timeout=45.0,
    )

    response = client.chat.completions.create(
        model='meta-llama/llama-4-scout-17b-16e-instruct',
        messages=format_messages(messages),
        max_tokens=max_tokens,
        temperature=0.3,
    )
    return response.choices[0].message.content


def stream_openrouter(messages, max_tokens=4096):
    from openai import OpenAI
    client = OpenAI(
        base_url='https://openrouter.ai/api/v1',
        api_key=OPENROUTER_API_KEY,
        timeout=60.0,
    )

    stream = client.chat.completions.create(
        model='meta-llama/llama-4-scout-17b-16e-instruct',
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

    if provider == 'openrouter' and OPENROUTER_API_KEY:
        last_error = None
        for i in range(attempts + 1):
            try:
                return call_openrouter(messages, max_tokens=max_tokens)
            except Exception as e:
                last_error = e
                if '429' in str(e) or 'quota' in str(e).lower():
                    raise
                if i < attempts:
                    import time
                    time.sleep(1)
        raise last_error

    model = get_gemini_model()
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
