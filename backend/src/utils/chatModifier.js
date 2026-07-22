const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:3002';

let llmFailureCount = 0;
const LLM_BACKOFF_THRESHOLD = 5;

function detectIntent(instruction) {
  const lower = instruction.toLowerCase();
  const endsWithQuestion = /\?\s*$/.test(instruction.trim());
  const qPatterns = /\b(what|how|why|which|where|when|who|can you|could you|tell me|explain|describe|summarize|list|show|give me|do we|does|is there|are there|is the|are the)\b/i;
  const modPatterns = /\b(add|remove|delete|replace|change|rename|reorder|move|put|shorten|rewrite|edit|update|make|fix|improve|expand|elaborate|add more|include|tone|style|formal|casual|friendl|professional)\b/i;

  if (endsWithQuestion || qPatterns.test(lower)) return 'question';
  if (modPatterns.test(lower)) return 'modification';
  return 'modification';
}

function cleanForChat(text, maxLines = 15) {
  return text
    .split('\n')
    .filter(l => {
      if (l.startsWith('|')) return false;
      if (l.startsWith('```')) return false;
      if (/^\|[-:]+\|$/.test(l.trim())) return false;
      return true;
    })
    .map(l => l.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`([^`]+)`/g, '$1'))
    .filter(l => l.trim())
    .slice(0, maxLines)
    .join('\n')
    .trim();
}

function answerQuestionFallback(readme, question) {
  const lower = question.toLowerCase();
  const lines = readme.split('\n');
  const headers = [];
  const sections = {};

  let currentSection = null;
  for (const line of lines) {
    if (/^##\s+/.test(line) && !/^###/.test(line)) {
      const headerMatch = line.match(/^##\s+(.+)/);
      currentSection = headerMatch[1].trim();
      headers.push(currentSection);
      sections[currentSection] = [];
    } else if (currentSection && !line.startsWith('#')) {
      sections[currentSection].push(line);
    }
  }

  const targetSection = headers.find(h => lower.includes(h.toLowerCase()));
  if (targetSection) {
    const content = cleanForChat(sections[targetSection].join('\n'));
    if (!content) return `**${targetSection}**\n\n_Section exists but has no readable content._`;
    return `**${targetSection}**\n\n${content}`;
  }

  if (/(?:what|which)\s+(?:section|part)/.test(lower) || /list\s+(?:all\s+)?(?:section|part)/.test(lower)) {
    const display = headers.slice(0, 15);
    const list = display.map((h, i) => `${i + 1}. ${h}`).join('\n');
    const more = headers.length > 15 ? `\n\n_...and ${headers.length - 15} more sections_` : '';
    return `**${headers.length} sections in this README:**\n\n${list}${more}`;
  }

  if (/(?:what|which)\s+(?:tech|stack|framework|library|dependencies|language)/.test(lower)) {
    const techIdx = lines.findIndex(l => /^##\s+.*tech/i.test(l));
    if (techIdx >= 0) {
      const content = cleanForChat(lines.slice(techIdx + 1, techIdx + 20).join('\n'));
      if (content) return `**Tech Stack:**\n\n${content}`;
    }
    return `_Tech stack info not found in README. The generated README should include a Tech Stack section._`;
  }

  if (/(?:what|which)\s+(?:file|folder|directory)/.test(lower)) {
    const treeStart = lines.findIndex(l => /(?:project\s+)?structure/i.test(l) && /^##/.test(l));
    if (treeStart >= 0) {
      const treeLines = lines.slice(treeStart + 1)
        .filter(l => l.trim() && !l.startsWith('#') && !l.startsWith('|'))
        .slice(0, 20);
      if (treeLines.length) return `**Project Structure:**\n\n\`\`\`\n${treeLines.join('\n')}\n\`\`\``;
    }
    return `_Project structure not found in README._`;
  }

  if (/(?:summary|overview|what is (?:this|it)|about)/.test(lower)) {
    const overviewIdx = lines.findIndex(l => /^##\s+.*(?:overview|about|description)/i.test(l));
    if (overviewIdx >= 0) {
      const content = cleanForChat(lines.slice(overviewIdx + 1, overviewIdx + 15).join('\n'));
      if (content) return `**Overview:**\n\n${content}`;
    }
    return `_Overview section not found._`;
  }

  if (/count|how many/.test(lower)) {
    const wordCount = lines.filter(l => l.trim()).length;
    const codeBlocks = (readme.match(/```/g) || []).length / 2;
    const links = (readme.match(/\[.*?\]\(.*?\)/g) || []).length;
    return `**README Stats:**\n\n- ${headers.length} sections\n- ${wordCount} lines\n- ${Math.round(codeBlocks)} code blocks\n- ${links} links`;
  }

  if (headers.length > 0) {
    const wordCount = lines.filter(l => l.trim()).length;
    const shortList = headers.slice(0, 8).join(', ');
    return `**README Summary:**\n\n- **${headers.length} sections:** ${shortList}${headers.length > 8 ? ', ...' : ''}\n- ${wordCount} lines total\n\n_Try asking about a specific section, like "What is in the Features section?" or "What tech is used?"_`;
  }

  return null;
}

function applyModificationFallback(readme, instruction) {
  const lower = instruction.toLowerCase();
  const lines = readme.split('\n');

  if (/add\s+(?:a\s+)?badge/i.test(lower)) {
    const badges = '# Project\n\n[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)\n[![Version](https://img.shields.io/badge/version-1.0.0-green.svg)](VERSION)\n\n';
    const withoutTitle = lines.filter(l => !l.startsWith('# ')).join('\n').trimStart();
    return { type: 'readme', content: badges + withoutTitle };
  }

  if (/remove\s+(?:the\s+)?(.+?)\s+section/i.test(lower)) {
    const match = lower.match(/remove\s+(?:the\s+)?(.+?)\s+section/i);
    const sectionName = match?.[1]?.trim();
    if (sectionName) {
      const headerRegex = new RegExp(`^##?\\s+.*${sectionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
      let remove = false;
      const filtered = [];
      for (const line of lines) {
        if (headerRegex.test(line)) { remove = true; continue; }
        if (remove && /^##?\s+/.test(line)) remove = false;
        if (!remove) filtered.push(line);
      }
      return { type: 'readme', content: filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
    }
  }

  if (/put\s+(.+?)\s+before\s+(.+)/i.test(lower)) {
    const match = lower.match(/put\s+(.+?)\s+before\s+(.+)/i);
    if (match) {
      const moveName = match[1].trim();
      const beforeName = match[2].trim();
      const moveIdx = lines.findIndex(l => l.toLowerCase().includes(moveName));
      const beforeIdx = lines.findIndex(l => l.toLowerCase().includes(beforeName));
      if (moveIdx >= 0 && beforeIdx >= 0 && moveIdx !== beforeIdx) {
        const moved = lines.splice(moveIdx, 1)[0];
        const targetIdx = lines.findIndex(l => l.toLowerCase().includes(beforeName));
        lines.splice(targetIdx, 0, moved);
        return { type: 'readme', content: lines.join('\n') };
      }
    }
  }

  if (/(?:shorten|concise|brief|make\s+(it\s+)?short)/i.test(lower)) {
    return { type: 'readme', content: lines.filter(l => /^\s*$/.test(l) || /^#+\s+/.test(l) || /^[-*]\s+/.test(l) || /^\|/.test(l) || /^```/.test(l) || l.length > 10).join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  if (/add\s+(?:a\s+)?(?:new\s+)?section\s+(?:called\s+|titled\s+|named\s+)?["']?(.+?)["']?\s*$/i.test(lower)) {
    const match = lower.match(/add\s+(?:a\s+)?(?:new\s+)?section\s+(?:called\s+|titled\s+|named\s+)?["']?(.+?)["']?\s*$/i);
    const sectionName = match?.[1]?.trim() || 'New Section';
    const titleCase = sectionName.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    return { type: 'readme', content: readme.trim() + `\n\n## ${titleCase}\n\nTODO: Add content for this section.\n` };
  }

  if (/(?:replace|change|rename)\s+["'](.+?)["']\s+(?:to|with)\s+["'](.+?)["']/i.test(lower)) {
    const match = lower.match(/(?:replace|change|rename)\s+["'](.+?)["']\s+(?:to|with)\s+["'](.+?)["']/i);
    if (match) return { type: 'readme', content: readme.replace(new RegExp(match[1], 'gi'), match[2]) };
  }

  if (/(?:make|add|include)\s+(?:it\s+)?(?:more?\s+)?detail|expand|elaborate|more?\s+info/i.test(lower)) {
    const sectionMatch = lower.match(/(?:section|part)\s+(?:called\s+|titled\s+|named\s+)?["']?(.+?)["']?\s*$/i);
    if (sectionMatch) {
      const name = sectionMatch[1].trim();
      const headerRegex = new RegExp(`^##?\\s+.*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
      let inSection = false;
      const updated = [];
      for (const line of lines) {
        if (headerRegex.test(line)) { inSection = true; updated.push(line); continue; }
        if (inSection && /^##?\s+/.test(line)) inSection = false;
        if (inSection && line.trim() === '') { updated.push(line); continue; }
        if (inSection && /^[-*]\s+/.test(line.trim())) {
          updated.push(line);
          const item = line.trim().replace(/^[-*]\s+/, '');
          if (!item.includes('.') && item.length < 60) {
            updated.push(`  - *Description: ${item.toLowerCase()}*`);
          }
        } else {
          updated.push(line);
        }
      }
      return { type: 'readme', content: updated.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
    }
    return { type: 'answer', content: 'Try being specific, like *"expand the Installation section"* or *"add details to Features"*.' };
  }

  return null;
}

async function callPythonModify(readme, instruction, intent) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);

  try {
    const response = await fetch(`${PYTHON_SERVICE_URL}/api/llm/modify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ readme, instruction, intent }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (response.status === 429) {
      throw new Error('LLM quota exceeded');
    }
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Python service error: ${response.status}`);
    }

    return await response.json();
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

async function modifyReadme(readme, instruction, context = {}) {
  const intent = detectIntent(instruction);

  if (intent === 'question') {
    const fallback = answerQuestionFallback(readme, instruction);
    if (fallback) return { type: 'answer', content: fallback };
  }

  if (intent === 'modification') {
    const fallback = applyModificationFallback(readme, instruction);
    if (fallback) return fallback;
  }

  if (llmFailureCount < LLM_BACKOFF_THRESHOLD) {
    try {
      const result = await callPythonModify(readme, instruction, intent);
      llmFailureCount = Math.max(0, llmFailureCount - 1);
      return result;
    } catch (err) {
      console.error('Python LLM error:', err.message);
      llmFailureCount++;
    }
  }

  if (intent === 'question') {
    return { type: 'answer', content: answerQuestionFallback(readme, instruction) || '**Available commands:**\n\n**Ask:**\n- What sections are there?\n- What tech is used?\n- What is in the Features section?' };
  }
  return applyModificationFallback(readme, instruction) || { type: 'answer', content: '**Available commands:**\n\n**Modify:**\n- Add a badges section\n- Remove the [section] section\n- Put [A] before [B]\n- Replace "old" with "new"\n- Add a section called [name]\n- Make it shorter\n- Expand the [section] section' };
}

module.exports = { modifyReadme };
