// =========================================================================
// Local-Cast Module: QuickPad Markdown Preview Parser (js/markdown.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- Markdown Preview Parser ---
function renderMarkdownToHtml(md) {
    if (!md) return '<div style="color: var(--text-muted); font-style: italic; padding: 12px 0;">(Empty file)</div>';
    let html = md
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const placeholders = [];
    // A per-render random token prefix prevents literal note text from colliding
    // with the internal placeholder names.
    const tokenPrefix = `@@LC_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}_`;
    // Extract fenced code blocks
    html = html.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (match, lang, code) => {
        const idx = placeholders.length;
        placeholders.push(`<pre class="pad-code-block"><code>${code.trim()}</code></pre>`);
        return `${tokenPrefix}${idx}@@`;
    });

    // Extract inline code
    html = html.replace(/`([^`\n]+)`/g, (match, code) => {
        const idx = placeholders.length;
        placeholders.push(`<code class="pad-inline-code">${code}</code>`);
        return `${tokenPrefix}${idx}@@`;
    });

    // Headings
    html = html.replace(/^###### (.*$)/gim, '<h6 class="pad-md-h6">$1</h6>');
    html = html.replace(/^##### (.*$)/gim, '<h5 class="pad-md-h5">$1</h5>');
    html = html.replace(/^#### (.*$)/gim, '<h4 class="pad-md-h4">$1</h4>');
    html = html.replace(/^### (.*$)/gim, '<h3 class="pad-md-h3">$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2 class="pad-md-h2">$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1 class="pad-md-h1">$1</h1>');

    // Blockquote (match HTML-escaped &gt;)
    html = html.replace(/^&gt; (.*$)/gim, '<blockquote class="pad-md-quote">$1</blockquote>');

    // Horizontal rules
    html = html.replace(/^(?:---|\*\*\*|___)\s*$/gim, '<hr class="pad-md-hr">');

    // Checklists
    html = html.replace(/^\s*-\s*\[x\]\s*(.*$)/gim, '<div class="pad-checklist-item"><input type="checkbox" checked disabled> <span>$1</span></div>');
    html = html.replace(/^\s*-\s*\[ \]\s*(.*$)/gim, '<div class="pad-checklist-item"><input type="checkbox" disabled> <span>$1</span></div>');

    // Unordered lists
    html = html.replace(/^\s*[-*]\s+(.*$)/gim, '<li class="pad-md-li">$1</li>');
    html = html.replace(/(?:<li class="pad-md-li">.*?<\/li>\n?)+/g, (m) => `<ul class="pad-md-ul">${m.replace(/\n/g, '')}</ul>`);

    // Extract links into placeholders BEFORE bold/italic/strikethrough so URLs
    // containing *, ~, or code placeholder tokens can never corrupt href attributes.
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, label, url) => {
        if (url.includes(tokenPrefix)) return m;
        const idx = placeholders.length;
        placeholders.push(`<a href="${url}" target="_blank" rel="noopener noreferrer" class="pad-md-link">${label}</a>`);
        return `${tokenPrefix}${idx}@@`;
    });

    // Bold / italic
    html = html.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    // Paragraphs & breaks
    html = html.replace(/\n\n+/g, '</p><p class="pad-md-p">');
    html = html.replace(/\n/g, '<br>');

    // Re-insert placeholders (reverse order handles links that wrap inline code)
    for (let i = placeholders.length - 1; i >= 0; i--) {
        html = html.replace(`${tokenPrefix}${i}@@`, () => placeholders[i]);
    }

    return `<div class="pad-rendered-markdown"><p class="pad-md-p">${html}</p></div>`;
}

function renderPadPreview() {
    if (!padPreviewPane) return;
    const cur = getActivePadFile();
    padPreviewPane.innerHTML = renderMarkdownToHtml(cur.content || '');
}
