import json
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
from schemas import (
    extract_json_objects,
    validate_features,
    validate_improvements,
    validate_routes,
)
from langchain_core.messages import SystemMessage, HumanMessage

app = Flask(__name__)
CORS(app)


def get_llm_config(data):
    provider = (data.get('provider') or LLM_PROVIDER).lower()
    api_key = data.get('apiKey') or ''
    return provider, api_key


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
    provider, api_key = get_llm_config(data)

    if not readme or not instruction:
        return jsonify({'error': 'readme and instruction are required'}), 400

    try:
        if intent == 'question':
            messages = chat_question_messages(readme, instruction)
            result = invoke_with_retry(messages, max_tokens=1024, provider=provider, api_key=api_key)
            return jsonify({'type': 'answer', 'content': result})
        else:
            messages = chat_modify_messages(readme, instruction)
            result = invoke_with_retry(messages, max_tokens=8192, provider=provider, api_key=api_key)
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
    provider, api_key = get_llm_config(data)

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

            if provider == 'openrouter':
                for token in stream_openrouter(messages, max_tokens=max_tokens, api_key=api_key):
                    yield f"data: {json.dumps({'token': token})}\n\n"
            else:
                result = invoke_with_retry(messages, max_tokens=max_tokens, provider=provider, api_key=api_key)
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
    provider, api_key = get_llm_config(data)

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
            result = invoke_with_retry(messages, max_tokens=4096, provider=provider, api_key=api_key)
            return jsonify({'result': result})

        elif section == 'features':
            messages = [
                SystemMessage(content=FEATURES_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nExtract all features as a JSON array of {{title, description}} objects."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096, provider=provider, api_key=api_key)
            features = validate_features(result)[:25]
            if features:
                return jsonify({'result': features})
            return jsonify({'result': result})

        elif section == 'usage':
            messages = [
                SystemMessage(content=USAGE_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nGenerate comprehensive usage documentation."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096, provider=provider, api_key=api_key)
            return jsonify({'result': result})

        elif section == 'improvements':
            messages = [
                SystemMessage(content=IMPROVEMENTS_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nSuggest improvements."),
            ]
            result = invoke_with_retry(messages, max_tokens=2048, provider=provider, api_key=api_key)
            improvements = validate_improvements(result)[:12]
            if improvements:
                return jsonify({'result': improvements})
            return jsonify({'result': result})

        elif section == 'architecture':
            messages = [
                SystemMessage(content=ARCHITECTURE_SYSTEM),
                HumanMessage(content=f"Project: {context.get('projectName', 'Unknown')}\nTech Stack: {json.dumps(tech_stack)}\n\nFull project context:\n\n{rich_context}\n\nGenerate the detailed architecture guide."),
            ]
            result = invoke_with_retry(messages, max_tokens=4096, provider=provider, api_key=api_key)
            parsed = extract_json_objects(result)
            if parsed and isinstance(parsed[0], list):
                return jsonify({'result': parsed[0]})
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
    provider, api_key = get_llm_config(data)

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
        result = invoke_with_retry(messages, max_tokens=2048, provider=provider, api_key=api_key)
        parsed = validate_routes(result, routes)
        if parsed:
            return jsonify({'result': parsed})
        return jsonify({'result': routes})
    except Exception as e:
        error_msg = str(e)
        if '429' in error_msg or 'quota' in error_msg.lower():
            return jsonify({'error': 'LLM quota exceeded', 'retryable': True}), 429
        return jsonify({'error': error_msg}), 500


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
    return jsonify({
        'status': 'ok',
        'llm_configured': bool(GEMINI_API_KEY or OPENROUTER_API_KEY),
        'provider': LLM_PROVIDER,
    })


if __name__ == '__main__':
    print(f"Python LLM service starting on port {PYTHON_PORT}")
    app.run(host='0.0.0.0', port=PYTHON_PORT, debug=False)
