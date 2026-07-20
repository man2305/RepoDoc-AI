const { HumanMessage, SystemMessage } = require('@langchain/core/messages');
const { StringOutputParser } = require('@langchain/core/output_parsers');
const { getModel } = require('../utils/llmClient');

const parser = new StringOutputParser();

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

function answerQuestionFallback(readme, question) {
  const lower = question.toLowerCase();
  const lines = readme.split('\n');
  const headers = [];
  const sections = {};

  let currentSection = null;
  for (const line of lines) {
    const headerMatch = line.match(/^(#{1,3})\s+(.+)/);
    if (headerMatch) {
      currentSection = headerMatch[2].trim();
      headers.push(currentSection);
      sections[currentSection] = [];
    } else if (currentSection) {
      sections[currentSection].push(line);
    }
  }

  const targetSection = headers.find(h => lower.includes(h.toLowerCase()));
  if (targetSection) {
    const content = sections[targetSection].join('\n').trim();
    return `**${targetSection}**\n\n${content || '_Section is empty._'}`;
  }

  if (/(?:what|which)\s+(?:section|part)/.test(lower) || /list\s+(?:all\s+)?(?:section|part)/.test(lower)) {
    return `**Sections in this README:**\n\n${headers.map((h, i) => `${i + 1}. ${h}`).join('\n')}\n\nTotal: ${headers.length} sections.`;
  }

  if (/(?:what|which)\s+(?:tech|stack|framework|library|dependencies|language)/.test(lower)) {
    const techLines = lines.filter(l => /(?:tech|stack|framework|language|built with|using)/i.test(l));
    if (techLines.length) return `**Tech mentions found:**\n\n${techLines.map(l => `- ${l.trim()}`).join('\n')}`;
  }

  if (/(?:what|which)\s+(?:file|folder|directory)/.test(lower)) {
    const treeStart = lines.findIndex(l => /(?:project\s+)?structure/i.test(l));
    if (treeStart >= 0) {
      const treeLines = lines.slice(treeStart + 1).filter(l => l.trim() && !l.startsWith('#'));
      return `**Project Structure:**\n\n${treeLines.join('\n')}`;
    }
  }

  if (/(?:summary|overview|what is (?:this|it)|about)/.test(lower)) {
    const overviewIdx = lines.findIndex(l => /(?:overview|about|description)/i.test(l) && /^##/.test(l));
    if (overviewIdx >= 0) {
      const content = lines.slice(overviewIdx + 1).filter(l => l.trim() && !l.startsWith('##')).join('\n').trim();
      return `**Overview:**\n\n${content || '_No overview section found._'}`;
    }
  }

  if (/count|how many/.test(lower)) {
    const wordCount = lines.filter(l => l.trim()).length;
    const codeBlocks = (readme.match(/```/g) || []).length / 2;
    const links = (readme.match(/\[.*?\]\(.*?\)/g) || []).length;
    return `**README Stats:**\n\n- ${headers.length} sections\n- ${wordCount} lines\n- ${Math.round(codeBlocks)} code blocks\n- ${links} links`;
  }

  const wordCount = lines.filter(l => l.trim()).length;
  return `**README Summary:**\n\n- ${headers.length} sections: ${headers.join(', ')}\n- ${wordCount} lines total\n\n> _For richer answers, the AI needs Gemini API access. Try again when quota is available._`;
}

function applyModificationFallback(readme, instruction) {
  const lower = instruction.toLowerCase();
  const lines = readme.split('\n');

  if (/add\s+(?:a\s+)?badge/i.test(lower)) {
    const badges = `# Project\n\n[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)\n[![Version](https://img.shields.io/badge/version-1.0.0-green.svg)](VERSION)\n\n`;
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
    return { type: 'answer', content: `To add more detail, try being specific: e.g. *"add details to the Installation section"* or *"expand the Features section"*.` };
  }

  return { type: 'answer', content: `_AI is temporarily unavailable due to API limits. Try these commands instead:_\n\n**Modifications:**\n- "add a badges section at the top"\n- "remove the [section name] section"\n- "put [A] before [B]"\n- "replace 'old text' with 'new text'"\n- "add a section called [name]"\n- "make it shorter"\n- "expand the [section name] section"\n\n**Questions:**\n- "what sections are there?"\n- "what's in the Features section?"\n- "what tech is used?"\n\n_Or try again in a few minutes when API quota refreshes._` };
}

function shouldSkipLLM() {
  return llmFailureCount >= LLM_BACKOFF_THRESHOLD;
}

async function modifyReadme(readme, instruction, context = {}) {
  const intent = detectIntent(instruction);

  if (!shouldSkipLLM()) {
    try {
      const model = getModel();
      const chain = model.pipe(parser);

      if (intent === 'question') {
        const messages = [
          new SystemMessage(`You are a helpful documentation assistant. The user will ask questions about a README.md file.

RULES:
- Answer based ONLY on the content of the README provided
- Be concise and direct
- Use markdown formatting for clarity
- If the information is not in the README, say so honestly
- Do NOT invent information not present in the document
- You may reference line numbers or sections when helpful`),
          new HumanMessage(`README.md content:
${readme}

User question: ${instruction}

Answer the question based on the README content:`)
        ];

        const result = await Promise.race([
          chain.invoke(messages),
          new Promise((_, reject) => setTimeout(() => reject(new Error('LLM timeout')), 20000)),
        ]);

        llmFailureCount = Math.max(0, llmFailureCount - 1);
        return { type: 'answer', content: result };
      }

      const messages = [
        new SystemMessage(`You are a documentation editor. The user will give you instructions to modify a README.md file.

RULES:
- Apply the user's instruction precisely
- Return the COMPLETE modified README.md — do not omit any sections
- Preserve all existing markdown formatting (headers, tables, code blocks, lists)
- If the user asks to add a section, write it in appropriate markdown and insert it in a logical place
- If the user asks to remove a section, remove it entirely
- If the user asks to rewrite a section, replace it completely
- If the user asks to change tone, style, or wording — rewrite accordingly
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
        new Promise((_, reject) => setTimeout(() => reject(new Error('LLM timeout')), 15000)),
      ]);

      llmFailureCount = Math.max(0, llmFailureCount - 1);
      return { type: 'readme', content: result };
    } catch (err) {
      console.error('LLM error:', err.message);
      llmFailureCount++;
      if (intent === 'question') {
        return { type: 'answer', content: answerQuestionFallback(readme, instruction) };
      }
      return applyModificationFallback(readme, instruction);
    }
  }

  if (intent === 'question') {
    return { type: 'answer', content: answerQuestionFallback(readme, instruction) };
  }
  return applyModificationFallback(readme, instruction);
}

module.exports = { modifyReadme };
