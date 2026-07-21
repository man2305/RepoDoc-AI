import re
import llm as llm_module
from prompts import chat_question_messages, chat_modify_messages

LLM_FAILURE_COUNT = 0
LLM_BACKOFF_THRESHOLD = 5


def detect_intent(instruction):
    lower = instruction.lower().strip()
    ends_with_question = lower.endswith("?")
    q_patterns = r"\b(what|how|why|which|where|when|who|can you|could you|tell me|explain|describe|summarize|list|show|give me|do we|does|is there|are there|is the|are the)\b"
    mod_patterns = r"\b(add|remove|delete|replace|change|rename|reorder|move|put|shorten|rewrite|edit|update|make|fix|improve|expand|elaborate|add more|include|tone|style|formal|casual|friendl|professional)\b"

    if ends_with_question or re.search(q_patterns, lower):
        return "question"
    if re.search(mod_patterns, lower):
        return "modification"
    return "modification"


def answer_question_fallback(readme, question):
    lower = question.lower()
    lines = readme.split("\n")
    headers = []
    sections = {}

    current_section = None
    for line in lines:
        header_match = re.match(r"^(#{1,3})\s+(.+)", line)
        if header_match:
            current_section = header_match.group(2).strip()
            headers.append(current_section)
            sections[current_section] = []
        elif current_section:
            sections[current_section].append(line)

    target_section = next((h for h in headers if h.lower() in lower), None)
    if target_section:
        content = "\n".join(sections[target_section]).strip()
        return f"**{target_section}**\n\n{content or '_Section is empty._'}"

    if re.search(r"(?:what|which)\s+(?:section|part)", lower) or re.search(r"list\s+(?:all\s+)?(?:section|part)", lower):
        header_list = "\n".join(f"{i+1}. {h}" for i, h in enumerate(headers))
        return f"**Sections in this README:**\n\n{header_list}\n\nTotal: {len(headers)} sections."

    if re.search(r"(?:what|which)\s+(?:tech|stack|framework|library|dependencies|language)", lower):
        tech_lines = [l for l in lines if re.search(r"(?:tech|stack|framework|language|built with|using)", l, re.I)]
        if tech_lines:
            return "**Tech mentions found:**\n\n" + "\n".join(f"- {l.strip()}" for l in tech_lines)

    if re.search(r"(?:what|which)\s+(?:file|folder|directory)", lower):
        tree_start = next((i for i, l in enumerate(lines) if re.search(r"(?:project\s+)?structure", l, re.I)), -1)
        if tree_start >= 0:
            tree_lines = [l for l in lines[tree_start + 1:] if l.strip() and not l.startswith("#")]
            return "**Project Structure:**\n\n" + "\n".join(tree_lines)

    if re.search(r"(?:summary|overview|what is (?:this|it)|about)", lower):
        overview_idx = next((i for i, l in enumerate(lines) if re.search(r"(?:overview|about|description)", l, re.I) and l.startswith("##")), -1)
        if overview_idx >= 0:
            content = "\n".join(l for l in lines[overview_idx + 1:] if l.strip() and not l.startswith("##")).strip()
            return f"**Overview:**\n\n{content or '_No overview section found._'}"

    if re.search(r"count|how many", lower):
        word_count = len([l for l in lines if l.strip()])
        code_blocks = len(re.findall(r"```", readme)) // 2
        links = len(re.findall(r"\[.*?\]\(.*?\)", readme))
        return f"**README Stats:**\n\n- {len(headers)} sections\n- {word_count} lines\n- {code_blocks} code blocks\n- {links} links"

    word_count = len([l for l in lines if l.strip()])
    return f"**README Summary:**\n\n- {len(headers)} sections: {', '.join(headers)}\n- {word_count} lines total\n\n> _For richer answers, the AI needs Gemini API access. Try again when quota is available._"


def apply_modification_fallback(readme, instruction):
    lower = instruction.lower()
    lines = readme.split("\n")

    if re.search(r"add\s+(?:a\s+)?badge", lower):
        badges = "# Project\n\n[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)\n[![Version](https://img.shields.io/badge/version-1.0.0-green.svg)](VERSION)\n\n"
        without_title = "\n".join(l for l in lines if not l.startswith("# ")).lstrip()
        return {"type": "readme", "content": badges + without_title}

    remove_match = re.search(r"remove\s+(?:the\s+)?(.+?)\s+section", lower)
    if remove_match:
        section_name = remove_match.group(1).strip()
        if section_name:
            escaped = re.escape(section_name)
            header_regex = re.compile(rf"^##?\s+.*{escaped}", re.I)
            remove = False
            filtered = []
            for line in lines:
                if header_regex.search(line):
                    remove = True
                    continue
                if remove and re.match(r"^##?\s+", line):
                    remove = False
                if not remove:
                    filtered.append(line)
            return {"type": "readme", "content": re.sub(r"\n{3,}", "\n\n", "\n".join(filtered)).strip()}

    reorder_match = re.search(r"put\s+(.+?)\s+before\s+(.+)", lower)
    if reorder_match:
        move_name = reorder_match.group(1).strip()
        before_name = reorder_match.group(2).strip()
        move_idx = next((i for i, l in enumerate(lines) if move_name in l.lower()), -1)
        before_idx = next((i for i, l in enumerate(lines) if before_name in l.lower()), -1)
        if move_idx >= 0 and before_idx >= 0 and move_idx != before_idx:
            moved = lines.pop(move_idx)
            target_idx = next((i for i, l in enumerate(lines) if before_name in l.lower()), -1)
            if target_idx >= 0:
                lines.insert(target_idx, moved)
            return {"type": "readme", "content": "\n".join(lines)}

    if re.search(r"(?:shorten|concise|brief|make\s+(it\s+)?short)", lower):
        filtered = [l for l in lines if l.strip() == "" or l.startswith("#") or l.startswith("-") or l.startswith("*") or l.startswith("|") or l.startswith("```") or len(l) > 10]
        return {"type": "readme", "content": re.sub(r"\n{3,}", "\n\n", "\n".join(filtered)).strip()}

    add_section_match = re.search(r'add\s+(?:a\s+)?(?:new\s+)?section\s+(?:called\s+|titled\s+|named\s+)?["\']?(.+?)["\']?\s*$', lower)
    if add_section_match:
        section_name = add_section_match.group(1).strip() or "New Section"
        title_case = " ".join(w.capitalize() for w in section_name.split())
        return {"type": "readme", "content": readme.strip() + f"\n\n## {title_case}\n\nTODO: Add content for this section.\n"}

    replace_match = re.search(r'(?:replace|change|rename)\s+["\'](.+?)["\']\s+(?:to|with)\s+["\'](.+?)["\']', lower)
    if replace_match:
        old, new = replace_match.group(1), replace_match.group(2)
        return {"type": "readme", "content": re.sub(re.escape(old), new, readme, flags=re.I)}

    if re.search(r"(?:make|add|include)\s+(?:it\s+)?(?:more?\s+)?detail|expand|elaborate|more?\s+info", lower):
        section_match = re.search(r'(?:section|part)\s+(?:called\s+|titled\s+|named\s+)?["\']?(.+?)["\']?\s*$', lower)
        if section_match:
            name = section_match.group(1).strip()
            escaped = re.escape(name)
            header_regex = re.compile(rf"^##?\s+.*{escaped}", re.I)
            in_section = False
            updated = []
            for line in lines:
                if header_regex.search(line):
                    in_section = True
                    updated.append(line)
                    continue
                if in_section and re.match(r"^##?\s+", line):
                    in_section = False
                if in_section and line.strip() == "":
                    updated.append(line)
                    continue
                if in_section and re.match(r"^[-*]\s+", line.strip()):
                    updated.append(line)
                    item = re.sub(r"^[-*]\s+", "", line.strip())
                    if "." not in item and len(item) < 60:
                        updated.append(f"  - *Description: {item.lower()}*")
                else:
                    updated.append(line)
            return {"type": "readme", "content": re.sub(r"\n{3,}", "\n\n", "\n".join(updated)).strip()}
        return {"type": "answer", "content": "To add more detail, try being specific: e.g. *\"add details to the Installation section\"* or *\"expand the Features section\"*."}

    return {"type": "answer", "content": "_AI is temporarily unavailable due to API limits. Try these commands instead:_\n\n**Modifications:**\n- \"add a badges section at the top\"\n- \"remove the [section name] section\"\n- \"put [A] before [B]\"\n- \"replace 'old text' with 'new text'\"\n- \"add a section called [name]\"\n- \"make it shorter\"\n- \"expand the [section name] section\"\n\n**Questions:**\n- \"what sections are there?\"\n- \"what's in the Features section?\"\n- \"what tech is used?\"\n\n_Or try again in a few minutes when API quota refreshes._"}


def call_llm_modify(readme, instruction, intent):
    try:
        if intent == "question":
            messages = chat_question_messages(readme, instruction)
            result = llm_module.invoke_with_retry(messages)
            return {"type": "answer", "content": result}
        else:
            messages = chat_modify_messages(readme, instruction)
            result = llm_module.invoke_with_retry(messages)
            return {"type": "readme", "content": result}
    except Exception as e:
        raise e


def modify_readme(readme, instruction):
    global LLM_FAILURE_COUNT
    intent = detect_intent(instruction)

    if LLM_FAILURE_COUNT < LLM_BACKOFF_THRESHOLD:
        try:
            result = call_llm_modify(readme, instruction, intent)
            LLM_FAILURE_COUNT = max(0, LLM_FAILURE_COUNT - 1)
            return result
        except Exception as e:
            LLM_FAILURE_COUNT += 1
            print(f"LLM error: {e}")

    if intent == "question":
        return {"type": "answer", "content": answer_question_fallback(readme, instruction)}
    return apply_modification_fallback(readme, instruction)
