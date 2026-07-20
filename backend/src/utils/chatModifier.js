const { HumanMessage, SystemMessage } = require('@langchain/core/messages');
const { StringOutputParser } = require('@langchain/core/output_parsers');
const { getModel } = require('../utils/llmClient');

const parser = new StringOutputParser();

let llmAvailable = true;

function applyFallback(readme, instruction) {
  const lower = instruction.toLowerCase();
  const lines = readme.split('\n');

  if (/add\s+(?:a\s+)?badge/i.test(lower)) {
    const badges = `# Project\n\n[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)\n[![Version](https://img.shields.io/badge/version-1.0.0-green.svg)](VERSION)\n\n`;
    const withoutTitle = lines.filter(l => !l.startsWith('# ')).join('\n').trimStart();
    return badges + withoutTitle;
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
      return filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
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
        return lines.join('\n');
      }
    }
  }

  if (/short(er|en)|concise|more?\s+brief/i.test(lower)) {
    return lines.filter(l => /^\s*$/.test(l) || /^#+\s+/.test(l) || /^[-*]\s+/.test(l) || /^\|/.test(l) || /^```/.test(l) || l.length > 10).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  if (/add\s+(?:a\s+)?(?:new\s+)?section\s+(?:called\s+|titled\s+|named\s+)?["']?(.+?)["']?\s*$/i.test(lower)) {
    const match = lower.match(/add\s+(?:a\s+)?(?:new\s+)?section\s+(?:called\s+|titled\s+|named\s+)?["']?(.+?)["']?\s*$/i);
    const sectionName = match?.[1]?.trim() || 'New Section';
    const titleCase = sectionName.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    return readme.trim() + `\n\n## ${titleCase}\n\nTODO: Add content for this section.\n`;
  }

  if (/(?:replace|change|rename)\s+["'](.+?)["']\s+(?:to|with)\s+["'](.+?)["']/i.test(lower)) {
    const match = lower.match(/(?:replace|change|rename)\s+["'](.+?)["']\s+(?:to|with)\s+["'](.+?)["']/i);
    if (match) return readme.replace(new RegExp(match[1], 'gi'), match[2]);
  }

  if (/shorten|concise|brief|make\s+(it\s+)?short/i.test(lower)) {
    return lines.filter(l => /^\s*$/.test(l) || /^#+\s+/.test(l) || /^[-*]\s+/.test(l) || /^\|/.test(l) || /^```/.test(l) || l.length > 10).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  return readme + `\n\n---\n*Note: Could not process instruction "${instruction}" automatically. Please try the Edit tab to make manual changes.*\n`;
}

async function modifyReadme(readme, instruction, context = {}) {
  if (!llmAvailable) {
    return applyFallback(readme, instruction);
  }

  try {
    let model;
    try {
      model = getModel();
    } catch (e) {
      llmAvailable = false;
      return applyFallback(readme, instruction);
    }

    const chain = model.pipe(parser);
    const messages = [
      new SystemMessage(`You are a documentation editor. The user will give you instructions to modify a README.md file.

RULES:
- Apply the user's instruction precisely
- Return the COMPLETE modified README.md — do not omit any sections
- Preserve all existing markdown formatting (headers, tables, code blocks, lists)
- If the user asks to add a section, write it in appropriate markdown and insert it in a logical place
- If the user asks to remove a section, remove it entirely
- If the user asks to rewrite a section, replace it completely
- Keep the overall structure and tone consistent
- Return ONLY the modified markdown — no explanations, no wrapping
- Do NOT invent features or code that doesn't exist in the project`),
      new HumanMessage(`Current README.md:
${readme}

User instruction: ${instruction}

Return the complete modified README.md:`)
    ];

    const result = await Promise.race([
      chain.invoke(messages),
      new Promise((_, reject) => setTimeout(() => reject(new Error('LLM timeout')), 8000)),
    ]);

    return result;
  } catch (err) {
    console.error('LLM error, using fallback:', err.message);
    llmAvailable = false;
    return applyFallback(readme, instruction);
  }
}

module.exports = { modifyReadme };
