// Hover preview card for local tree links
// Shows a small card with tree content when hovering over links to local trees.

(function () {
  const HOVER_DELAY = 300;  // ms before showing
  const TAXON_COLORS = {
    'Definition': '#3498db',
    'Theorem': '#e74c3c',
    'Claim': '#e74c3c',
    'Proof': '#2ecc71',
    'Evidence': '#2ecc71',
    'Lemma': '#9b59b6',
    'Context': '#9b59b6',
    'Corollary': '#1abc9c',
    'Implication': '#1abc9c',
    'Remark': '#95a5a6',
    'Note': '#95a5a6',
    'Algorithm': '#34495e',
    'Axiom': '#e67e22',
    'Section': '#666',
  };

  // Cache fetched tree data: treeId -> { title, taxon, bodyHtml }
  const cache = {};

  // Create the hover card element
  const card = document.createElement('div');
  card.id = 'tree-hover-card';
  card.innerHTML = '<div class="hover-card-header"></div><div class="hover-card-body"></div>';
  document.body.appendChild(card);

  let hoverTimer = null;
  let currentLink = null;

  function extractBaseUrl() {
    const html = document.querySelector('html');
    return html ? html.getAttribute('data-base-url') || '/' : '/';
  }

  // Serialize an XML node to HTML, preserving formatting and LaTeX.
  // Mirrors the serializeNode function used by graph.js for concept cards.
  function serializeNode(node) {
    var name = node.nodeName ? node.nodeName.toLowerCase() : '';

    // Skip transcluded trees
    if (name === 'fr:tree' || name === 'tree') return '';

    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;

    if (node.nodeType === Node.ELEMENT_NODE) {
      // Preserve LaTeX
      if (name === 'f:tex' || name === 'fr:tex') {
        var isBlock = node.getAttribute('display') === 'block';
        return isBlock ? '\\[' + node.textContent + '\\]' : '\\(' + node.textContent + '\\)';
      }

      if (name === 'html:p' || name === 'p') {
        var html = '<p>';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</p>';
      }

      if (name === 'html:em' || name === 'em') {
        var html = '<em>';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</em>';
      }

      if (name === 'html:strong' || name === 'strong') {
        var html = '<strong>';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</strong>';
      }

      if (name === 'html:mark' || name === 'mark') {
        var html = '<mark>';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</mark>';
      }

      if (name === 'html:ul' || name === 'ul') {
        var html = '<ul style="margin-top:0;padding-left:20px;">';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</ul>';
      }

      if (name === 'html:ol' || name === 'ol') {
        var html = '<ol style="margin-top:0;padding-left:20px;">';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</ol>';
      }

      if (name === 'html:li' || name === 'li') {
        var html = '<li style="margin-bottom:5px;">';
        for (var i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
        return html + '</li>';
      }

      // Fallback: recurse into children
      var inner = '';
      for (var i = 0; i < node.childNodes.length; i++) inner += serializeNode(node.childNodes[i]);
      return inner;
    }
    return '';
  }

  // Fetch and parse the XML for a tree, extracting title, taxon, and body HTML.
  async function fetchTreeData(treeId) {
    if (cache[treeId]) return cache[treeId];

    const baseUrl = extractBaseUrl();
    const url = `${baseUrl}${treeId}/index.xml`;

    try {
      const res = await fetch(url);
      if (!res.ok) return null;

      const text = await res.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, 'application/xml');

      const ns = 'http://www.forester-notes.org';

      // Extract title
      const titleEl = doc.getElementsByTagNameNS(ns, 'title')[0];
      const title = titleEl ? (titleEl.getAttribute('text') || titleEl.textContent) : treeId;

      // Extract taxon
      const taxonEl = doc.getElementsByTagNameNS(ns, 'taxon')[0];
      const taxon = taxonEl ? taxonEl.textContent.trim() : '';

      // Serialize mainmatter to HTML (preserving formatting & LaTeX delimiters)
      const mainmatter = doc.getElementsByTagNameNS(ns, 'mainmatter')[0];
      let bodyHtml = '';
      if (mainmatter) {
        for (let i = 0; i < mainmatter.childNodes.length; i++) {
          bodyHtml += serializeNode(mainmatter.childNodes[i]);
        }
      }

      const data = { title, taxon, bodyHtml };
      cache[treeId] = data;
      return data;
    } catch (e) {
      return null;
    }
  }

  function showCard(link, data) {
    const header = card.querySelector('.hover-card-header');
    const body = card.querySelector('.hover-card-body');
    const treeId = link.getAttribute('data-tree-id');

    const color = TAXON_COLORS[data.taxon] || '#999';
    card.style.setProperty('--hover-taxon-color', color);

    let headerHtml = '';
    if (data.taxon) {
      headerHtml += `<span class="hover-card-taxon">${data.taxon}</span>`;
    }
    headerHtml += `<span class="hover-card-title">${escapeHtml(data.title)}</span>`;
    headerHtml += `<span class="hover-card-id">[${treeId}]</span>`;
    header.innerHTML = headerHtml;

    if (data.bodyHtml && data.bodyHtml.trim()) {
      body.innerHTML = data.bodyHtml;
    } else {
      body.innerHTML = '<p style="color:#999;font-style:italic;">No content available.</p>';
    }

    // Render KaTeX math in the card body
    if (window.renderMathInElement) {
      renderMathInElement(body, {
        delimiters: [
          {left: '\\[', right: '\\]', display: true},
          {left: '\\(', right: '\\)', display: false}
        ]
      });
    }

    // Position the card near the link
    positionCard(link);
    card.classList.add('visible');
  }

  function positionCard(link) {
    const rect = link.getBoundingClientRect();
    const cardWidth = 360;
    const cardHeight = card.offsetHeight || 200;

    // Default: show below the link
    let top = rect.bottom + window.scrollY + 6;
    let left = rect.left + window.scrollX;

    // If the card would overflow the right edge, shift left
    if (left + cardWidth > window.innerWidth - 10) {
      left = window.innerWidth - cardWidth - 10;
    }
    // Keep it from going off the left edge
    if (left < 10) {
      left = 10;
    }

    // If the card would overflow the bottom, show above the link
    if (rect.bottom + cardHeight + 10 > window.innerHeight) {
      top = rect.top + window.scrollY - cardHeight - 6;
    }

    card.style.left = left + 'px';
    card.style.top = top + 'px';
  }

  function hideCard() {
    card.classList.remove('visible');
    currentLink = null;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function onMouseEnter(e) {
    const link = e.target.closest('a[data-tree-id]');
    if (!link) return;

    currentLink = link;
    clearTimeout(hoverTimer);

    hoverTimer = setTimeout(async () => {
      if (currentLink !== link) return;

      const treeId = link.getAttribute('data-tree-id');
      const data = await fetchTreeData(treeId);
      if (data && currentLink === link) {
        showCard(link, data);
      }
    }, HOVER_DELAY);
  }

  function onMouseLeave(e) {
    const link = e.target.closest('a[data-tree-id]');
    if (!link) return;

    clearTimeout(hoverTimer);
    hideCard();
  }

  // Use event delegation on the document body
  document.addEventListener('mouseover', onMouseEnter);
  document.addEventListener('mouseout', onMouseLeave);
})();
