import json
import re
import sys
from flask import Flask, request, jsonify, Response
from flask_cors import CORS

from config import PYTHON_PORT, GEMINI_API_KEY, OPENROUTER_API_KEY, LLM_PROVIDER
from llm import invoke_with_retry, stream_openrouter
from prompts import (
    chat_question_messages,
    chat_modify_messages,
    chat_modify_section_messages,
    OVERVIEW_SYSTEM,
    FEATURES_SYSTEM,
    USAGE_SYSTEM,
    IMPROVEMENTS_SYSTEM,
    ARCHITECTURE_SYSTEM,
    ENROUTES_SYSTEM,
)
from langchain_core.messages import SystemMessage, HumanMessage

app = Flask(__name__)
CORS(app)


def extract_json_array(text):
    match = re.search(r'\[[\s\S]*\]', text)
    if match:
        try:
            return json.loads(match.group())
        except json.JSONDecodeError:
            pass
    return None


def strip_code_fences(text):
    text = text.strip()
    if text.startswith('```markdown'):
        text = text[len('```markdown'):].strip()
    elif text.startswith('```md'):
        text = text[len('```md'):].strip()
    elif text.startswith('```'):
        text = text[len('```'):].strip()
    if text.endswith('```'):
        text = text[:-3].strip()
    return text


@app.route('/api/llm/modify', methods=['POST'])
def modify_readme():
    data = request.get_json()
    readme = data.get('readme', '')
    instruction = data.get('instruction', '')
    intent = data.get('intent', 'modification')

    if not readme or not instruction:
        return jsonify({'error': 'readme and instruction are required'}), 400

    try:
        if intent == 'question':
            messages = chat_question_messages(readme, instruction)
            result = invoke_with_retry(messages, max_tokens=1024)
            return jsonify({'type': 'answer', 'content': result})
        else:
            messages = chat_modify_messages(readme, instruction)
            result = invoke_with_retry(messages, max_tokens=8192)
            result = strip_code_fences(result)
            return jsonify({'type': 'readme', 'content': result})
    except Exception as e:
        error_msg = str(e)
        if '429' in error_msg or 'quota' in error_msg.lower():
            return jsonify({'error': 'LLM quota exceeded', 'retryable': True}), 429
        return jsonify({'error': error_msg}), 500


@app.route('/api/llm/chat-stream', methods=['POST'])
def chat_stream():
    data = request.get_json()
    readme = data.get('readme', '')
    instruction = data.get('instruction', '')
    intent = data.get('intent', 'question')
    mode = data.get('mode', 'full')
    file_context = data.get('fileContext', {})

    if not readme or not instruction:
        return jsonify({'error': 'readme and instruction are required'}), 400

    def generate():
        try:
            if intent == 'question':
                messages = chat_question_messages(readme, instruction, file_context)
                max_tokens = 1024
                resp_type = 'answer'
            elif mode == 'section':
                messages = chat_modify_section_messages(readme, instruction)
                max_tokens = 4096
                resp_type = 'readme'
            else:
                messages = chat_modify_messages(readme, instruction)
                max_tokens = 8192
                resp_type = 'readme'

            yield f"data: {json.dumps({'type': resp_type})}\n\n"

            if LLM_PROVIDER.lower() == 'openrouter' and OPENROUTER_API_KEY:
                for token in stream_openrouter(messages, max_tokens=max_tokens):
                    yield f"data: {json.dumps({'token': token})}\n\n"
            else:
                result = invoke_with_retry(messages, max_tokens=max_tokens)
                yield f"data: {json.dumps({'token': result})}\n\n"

            yield "data: [DONE]\n\n"
        except Exception as e:
            error_msg = str(e)
            print(f"[stream error] {error_msg}")
            if '429' in error_msg or 'quota' in error_msg.lower():
                yield f"data: {json.dumps({'error': 'AI quota exhausted. Try again later.'})}\n\n"
            else:
                yield f"data: {json.dumps({'error': error_msg})}\n\n"

    return Response(
        generate(),
        mimetype='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
            'Connection': 'keep-alive',
        },
    )


@app.route('/api/llm/generate', methods=['POST'])
def generate_section():
    data = request.get_json()
    section = data.get('section', '')
    context = data.get('context', {})
    tech_stack = data.get('techStack', {})

    if not section:
        return jsonify({'error': 'section is required'}), 400

    tech_list = []
    for cat in ['frontend', 'backend', 'database', 'auth', 'other']:
        for t in tech_stack.get(cat, []):
            tech_list.append(f"{cat.title()}: {t}")
    tech_str = ', '.join(tech_list)

    rich_context = build_rich_context(context)

    try:
        if section == 'overview':
            messages = [
                SystemMessage(content=OVERVIEW_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\n\nTech Stack: {tech_str}\n\nFull project context:\n\n{rich_context}\n\nGenerate the detailed overview now."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096)
            return jsonify({'result': result})

        elif section == 'features':
            messages = [
                SystemMessage(content=FEATURES_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nExtract all features as a JSON array of {{title, description}} objects."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096)
            parsed = extract_json_array(result)
            if parsed and isinstance(parsed, list):
                features = [f for f in parsed if f and f.get('title') and f.get('description')][:25]
                return jsonify({'result': features})
            return jsonify({'result': result})

        elif section == 'usage':
            messages = [
                SystemMessage(content=USAGE_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nGenerate comprehensive usage documentation."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096)
            return jsonify({'result': result})

        elif section == 'improvements':
            messages = [
                SystemMessage(content=IMPROVEMENTS_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nSuggest improvements."),
            ]
            result = invoke_with_retry(messages, max_tokens=2048)
            parsed = extract_json_array(result)
            if parsed and isinstance(parsed, list):
                improvements = [f for f in parsed if f and f.get('area') and f.get('description')][:12]
                return jsonify({'result': improvements})
            return jsonify({'result': result})

        elif section == 'architecture':
            messages = [
                SystemMessage(content=ARCHITECTURE_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nGenerate the detailed architecture guide."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096)
            parsed = extract_json_array(result)
            if parsed and isinstance(parsed, list):
                return jsonify({'result': parsed})
            if '## ' in result:
                return jsonify({'result': [result]})
            return jsonify({'result': result})

        else:
            return jsonify({'error': f'Unknown section: {section}'}), 400

    except Exception as e:
        error_msg = str(e)
        if '429' in error_msg or 'quota' in error_msg.lower():
            return jsonify({'error': 'LLM quota exceeded', 'retryable': True}), 429
        return jsonify({'error': error_msg}), 500


@app.route('/api/llm/enrich-routes', methods=['POST'])
def enrich_routes():
    data = request.get_json()
    routes = data.get('routes', [])
    context = data.get('context', {})

    if not routes:
        return jsonify({'result': []})

    route_list = '\n'.join(f"{r.get('method', 'GET')} {r.get('endpoint', '')}" for r in routes)
    src_context = '\n\n'.join(
        f"[{f.get('path', '')}]\n{f.get('content', '')[:2500]}"
        for f in context.get('routeFiles', [])
    )

    try:
        messages = [
            SystemMessage(content=ENROUTES_SYSTEM),
            HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\n\nRoutes:\n{route_list}\n\nSource code context:\n{src_context}\n\nGenerate detailed descriptions for each route."),
        ]
        result = invoke_with_retry(messages, max_tokens=2048)
        parsed = extract_json_array(result)

        if parsed and isinstance(parsed, list):
            purpose_map = {}
            for item in parsed:
                if item.get('endpoint') and item.get('purpose'):
                    purpose_map[item['endpoint']] = item['purpose']
            enriched = []
            for r in routes:
                enriched.append({
                    **r,
                    'purpose': purpose_map.get(r.get('endpoint', ''), guess_route_purpose(r.get('endpoint', ''))),
                })
            return jsonify({'result': enriched})

        return jsonify({'result': routes})
    except Exception as e:
        error_msg = str(e)
        if '429' in error_msg or 'quota' in error_msg.lower():
            return jsonify({'error': 'LLM quota exceeded', 'retryable': True}), 429
        return jsonify({'error': error_msg}), 500


def guess_route_purpose(endpoint):
    if not endpoint:
        return ''
    lower = endpoint.lower()

    auth_patterns = {
        r'/login|/signin': 'Authenticate user credentials and return JWT token',
        r'/register|/signup': 'Register a new user account with email and password',
        r'/logout': 'Terminate user session and invalidate refresh token',
        r'/forgot-password': 'Send password reset email to user',
        r'/reset-password': 'Set new password using reset token from email',
        r'/verify-email': 'Verify user email address via token',
        r'/refresh-token': 'Generate new access token from refresh token',
    }
    for pattern, desc in auth_patterns.items():
        if re.search(pattern, lower):
            return desc

    if 'posts' in lower.split('/'):
        if re.search(r'/:id/like', lower): return 'Increment like count on a post'
        if re.search(r'/:id/unlike', lower): return 'Decrement like count on a post'
        if re.search(r'/:id/comments|/:postid/comments', lower): return 'Get or add comments on a specific post'
        if re.search(r'/:id', lower): return 'Get, update, or delete a specific post by ID'
        if re.search(r'/(search|tag|tags)', lower): return 'Search or filter posts by tag or query'
        if re.search(r'post$', lower): return 'Create a new post or list all published posts'

    if 'users' in lower.split('/'):
        if re.search(r'/:id', lower): return 'Get, update, or delete a specific user by ID'
        if re.search(r'user$', lower): return 'List all users or create a new user'

    if 'auth' in lower.split('/'):
        if re.search(r'/login', lower): return 'Authenticate user credentials and return JWT token'
        if re.search(r'/register|/signup', lower): return 'Register a new user account'
        if re.search(r'/logout', lower): return 'Terminate user session'

    if re.search(r'/:id/like', lower): return 'Like or upvote a resource'
    if re.search(r'/:id/unlike', lower): return 'Unlike or remove upvote from a resource'
    if re.search(r'/:id/comments', lower): return 'Get or add comments on a resource'
    if re.search(r'/:id', lower): return 'Get, update, or delete a specific resource by ID'

    if re.search(r'/upload', lower): return 'Upload file with validation'
    if re.search(r'/search', lower): return 'Search resources by query parameters'
    if re.search(r'/admin', lower): return 'Admin-only operation requiring elevated privileges'
    if re.search(r'/health', lower): return 'Health check endpoint for monitoring'
    if re.search(r'/status', lower): return 'Service status check'

    return ''


def build_rich_context(context):
    parts = []

    config_files = context.get('configFiles', {})
    if config_files.get('package.json'):
        try:
            pkg = json.loads(config_files['package.json'])
            parts.append(f"package.json: name={pkg.get('name', '')}, description=\"{pkg.get('description', 'none')}\", scripts={json.dumps(pkg.get('scripts', {}))}")
        except (json.JSONDecodeError, TypeError):
            pass
    if config_files.get('README.md'):
        parts.append(f"Existing README:\n{config_files['README.md'][:4000]}")
    if config_files.get('.env.example'):
        parts.append(f".env.example:\n{config_files['.env.example'][:2000]}")

    for f in context.get('routeFiles', []):
        parts.append(f"[ROUTE] {f.get('path', '')}:\n{f.get('content', '')[:3000]}")

    for f in context.get('modelFiles', []):
        parts.append(f"[MODEL] {f.get('path', '')}:\n{f.get('content', '')[:2500]}")

    for f in context.get('sourceFiles', [])[:15]:
        parts.append(f"[SOURCE] {f.get('path', '')}:\n{f.get('content', '')[:2000]}")

    return '\n\n---\n\n'.join(parts)


@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'llm_configured': bool(GEMINI_API_KEY)})


if __name__ == '__main__':
    print(f"Python LLM service starting on port {PYTHON_PORT}")
    app.run(host='0.0.0.0', port=PYTHON_PORT, debug=False)
