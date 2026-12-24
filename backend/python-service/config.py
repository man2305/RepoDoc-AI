import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))

GROQ_API_KEY = os.getenv('GROQ_API_KEY', '')
GROQ_CHAT_MODEL = os.getenv('GROQ_CHAT_MODEL', 'openai/gpt-oss-120b')
# Optional local testing with any OpenAI-compatible server (Ollama, LM Studio).
# Example: LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=qwen3:4b LLM_API_KEY=ollama
LLM_BASE_URL = os.getenv('LLM_BASE_URL', 'https://api.groq.com/openai/v1').rstrip('/')
LLM_API_KEY = os.getenv('LLM_API_KEY') or GROQ_API_KEY
LLM_MODEL = os.getenv('LLM_MODEL') or GROQ_CHAT_MODEL
PYTHON_PORT = int(os.getenv('PYTHON_PORT', '3002'))
