import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))

GEMINI_API_KEY = os.getenv('GEMINI_API_KEY', '')
OPENROUTER_API_KEY = os.getenv('OPENROUTER_API_KEY', '')
PYTHON_PORT = int(os.getenv('PYTHON_PORT', '3002'))
LLM_PROVIDER = os.getenv('LLM_PROVIDER', 'gemini')
