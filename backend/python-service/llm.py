from langchain_google_genai import ChatGoogleGenerativeAI
from config import GEMINI_API_KEY

_model = None


def get_model():
    global _model
    if _model is None:
        if not GEMINI_API_KEY:
            raise ValueError('GEMINI_API_KEY is required')
        _model = ChatGoogleGenerativeAI(
            model='gemini-2.0-flash',
            google_api_key=GEMINI_API_KEY,
            max_output_tokens=16384,
            temperature=0.3,
        )
    return _model


def invoke_with_retry(messages, attempts=2):
    model = get_model()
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
                time.sleep(2 * (i + 1))

    raise last_error
