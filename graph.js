// Helper function to robustly extract the Tree ID from any Forester URL or path
function extractIdFromPath(path) {
    if (!path) return '';
    
    // Remove hash and query parameters
    const cleanPath = path.split('#')[0].split('?')[0];
    
    // Split by slash and remove any empty strings (handles trailing slashes)
    const segments = cleanPath.split('/').filter(Boolean);
    if (segments.length === 0) return '';
    
    let lastSegment = segments[segments.length - 1];
    
    // If the last segment is the index file, the ID is the parent directory
    if (lastSegment === 'index.html' || lastSegment === 'index.xml') {
        if (segments.length > 1) {
            return segments[segments.length - 2];
        } else {
            return '';
        }
    }
    
    // Otherwise, the ID is the last segment (remove .html if present)
    return lastSegment.replace(/\.html$/, '');
}

document.addEventListener('DOMContentLoaded', () => {
    const graphContainer = document.getElementById('graph-panel');
    if (!graphContainer) return;

    const baseUrl = document.documentElement.getAttribute('data-base-url') || './';

    // 1. Use the new helper to extract the current page ID
    const currentTreeId = extractIdFromPath(window.location.pathname);

    fetch(baseUrl + 'graph.json')
        .then(response => {
            if (!response.ok) throw new Error("Could not load graph.json");
            return response.json();
        })
        .then(data => {
            initGraph(data.edges, data.nodes, currentTreeId, graphContainer, baseUrl, data.weights);
        })
        .catch(error => {
            console.warn("Graph initialization failed:", error);
            graphContainer.innerHTML = "<p style='padding: 1rem; color: #888;'>Graph data not available.</p>";
        });
});

function initGraph(allEdges, allNodesData, currentId, container, baseUrl, allWeightsData) {
    allEdges = allEdges || [];
    allNodesData = allNodesData || {};
    allWeightsData = allWeightsData || {};

    // Deduplicate edges: for any unordered pair {A, B}, keep only one edge.
    // This prevents both (1) multiple relations on the same directed pair
    // and (2) redundant inverse pairs like A->B "contains" + B->A "is-part-of".
    {
        const seenPairs = new Map(); // canonical key -> edge
        const deduped = [];
        allEdges.forEach(edge => {
            const a = edge.source;
            const b = edge.target;
            const key = a < b ? `${a}|||${b}` : `${b}|||${a}`;
            if (seenPairs.has(key)) {
                const kept = seenPairs.get(key);
                console.warn(
                    `[Graph] Duplicate relation dropped: "${edge.source}" -[${edge.relation}]-> "${edge.target}"` +
                    ` (keeping: "${kept.source}" -[${kept.relation}]-> "${kept.target}")`
                );
            } else {
                seenPairs.set(key, edge);
                deduped.push(edge);
            }
        });
        if (deduped.length < allEdges.length) {
            console.warn(`[Graph] Deduplicated ${allEdges.length - deduped.length} redundant edge(s) (${allEdges.length} -> ${deduped.length})`);
        }
        allEdges = deduped;
    }

    const nodeLabels = new Map();
    const precomputedWeights = new Map();

    Object.entries(allNodesData).forEach(([nodeId, value]) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            const label = value.label || value.title || value.name || nodeId;
            nodeLabels.set(nodeId, String(label));
            if (Number.isFinite(value.weight)) {
                precomputedWeights.set(nodeId, Number(value.weight));
            }
        } else {
            nodeLabels.set(nodeId, String(value || nodeId));
        }
    });

    Object.entries(allWeightsData).forEach(([nodeId, value]) => {
        if (Number.isFinite(value)) {
            precomputedWeights.set(nodeId, Number(value));
        }
    });

    const getNodeLabel = (nodeId) => nodeLabels.get(nodeId) || nodeId;

    const isNodeInGraph = allEdges.some(edge => edge.source === currentId || edge.target === currentId);
    let filteredEdges = [];
    let highlightNodeId = null;

    if (isNodeInGraph) {
        console.log(`[Graph] State 2: Modular Learning for ${currentId}`);
        filteredEdges = allEdges.filter(edge => edge.source === currentId || edge.target === currentId);
        highlightNodeId = currentId;
    } else {
        console.log(`[Graph] State 1: Default State for ${currentId}`);
        
        const transcludedIds = new Set();
        const localLinks = document.querySelectorAll('article a.link.local, article a.slug');
        
        localLinks.forEach(link => {
            const href = link.getAttribute('href');
            const cleanId = extractIdFromPath(href);
            if (cleanId) {
                transcludedIds.add(cleanId);
                // Dynamically harvest the text from the link to use as the title if it isn't in JSON
                if (!nodeLabels.has(cleanId)) {
                    // Remove brackets if it's a slug, otherwise take text content
                    nodeLabels.set(cleanId, link.textContent.replace(/^\[|\]$/g, '').trim());
                }
            }
        });

        if (transcludedIds.size === 0) {
            container.innerHTML = "<p style='padding: 1rem; color: #888; font-style: italic; text-align: center; margin-top: 2rem;'>No graph relations or transclusions found for this page.</p>";
            return;
        }

        allEdges.forEach(edge => {
            if (transcludedIds.has(edge.source) || transcludedIds.has(edge.target)) {
                filteredEdges.push(edge);
            }
        });

        if (filteredEdges.length === 0) {
            container.innerHTML = "<p style='padding: 1rem; color: #888; font-style: italic; text-align: center; margin-top: 2rem;'>Transclusions found, but they have no defined relations.</p>";
            return;
        }
    }

    function toSafeString(value, fallback = '') {
        if (value === null || value === undefined) return fallback;
        return String(value);
    }

    function buildCleanElements(edges) {
        const elements = [];
        const uniqueNodes = new Set();

        edges.forEach((edge, index) => {
            const sourceId = toSafeString(edge.source).trim();
            const targetId = toSafeString(edge.target).trim();
            if (!sourceId || !targetId) {
                console.warn('[Graph] Skipping malformed edge:', edge);
                return;
            }

            if (!uniqueNodes.has(sourceId)) {
                uniqueNodes.add(sourceId);
                elements.push({
                    group: 'nodes',
                    data: { id: sourceId, label: toSafeString(getNodeLabel(sourceId), sourceId) }
                });
            }
            if (!uniqueNodes.has(targetId)) {
                uniqueNodes.add(targetId);
                elements.push({
                    group: 'nodes',
                    data: { id: targetId, label: toSafeString(getNodeLabel(targetId), targetId) }
                });
            }

            const relationText = toSafeString(edge.relation || edge.label || '');
            elements.push({
                group: 'edges',
                data: {
                    id: `e_${index}`,
                    source: sourceId,
                    target: targetId,
                    relation: relationText,
                    label: relationText
                }
            });
        });

        return elements;
    }

    function sanitizeElements(elements) {
        const sanitizedNodes = [];
        const sanitizedEdges = [];
        const nodeIds = new Set();
        const edgeIds = new Set();
        const pendingEdges = [];

        elements.forEach((element, index) => {
            const data = element && element.data ? element.data : null;
            if (!data) {
                console.warn('[Graph] Skipping malformed element without data:', element);
                return;
            }

            const isEdge = Object.prototype.hasOwnProperty.call(data, 'source');
            if (isEdge) {
                pendingEdges.push({ element: element, index: index });
                return;
            }

            const nodeId = toSafeString(data.id).trim();
            if (!nodeId) {
                console.warn('[Graph] Skipping node with invalid id:', element);
                return;
            }
            if (nodeIds.has(nodeId)) return;
            nodeIds.add(nodeId);

            const nodeElement = {
                group: 'nodes',
                data: {
                    id: nodeId,
                    label: toSafeString(data.label, nodeId)
                }
            };
            if (element.classes) nodeElement.classes = element.classes;
            sanitizedNodes.push(nodeElement);
        });

        pendingEdges.forEach(({ element, index }) => {
            const data = element.data;
            const sourceId = toSafeString(data.source).trim();
            const targetId = toSafeString(data.target).trim();
            if (!sourceId || !targetId) {
                console.warn('[Graph] Skipping edge with invalid endpoints:', element);
                return;
            }
            if (!nodeIds.has(sourceId) || !nodeIds.has(targetId)) {
                console.warn('[Graph] Skipping edge with missing node endpoint:', element);
                return;
            }

            let edgeId = toSafeString(data.id).trim();
            if (!edgeId) edgeId = `edge_auto_${index}`;
            while (edgeIds.has(edgeId)) {
                edgeId = `${edgeId}__dup`;
            }
            edgeIds.add(edgeId);

            const relationText = toSafeString(data.relation || data.label || '');
            const edgeElement = {
                group: 'edges',
                data: {
                    id: edgeId,
                    source: sourceId,
                    target: targetId,
                    relation: relationText,
                    label: toSafeString(data.label, relationText)
                }
            };
            if (element.classes) edgeElement.classes = element.classes;
            sanitizedEdges.push(edgeElement);
        });

        return sanitizedNodes.concat(sanitizedEdges);
    }

    function buildGraphStyles(safeMode = false) {
        const styles = [];

        styles.push({
            selector: 'node',
            style: safeMode ? {
                'shape': 'round-rectangle',
                'background-color': '#ffffff',
                'border-width': 2,
                'border-color': '#4a90e2',
                'width': 'label',
                'height': 'label',
                'padding': '10px',
                'label': 'data(label)',
                'color': '#000000',
                'text-valign': 'center',
                'text-halign': 'center',
                'font-family': '"Inria Sans", sans-serif',
                'font-size': '17px',
                'font-weight': 'bold',
                'text-wrap': 'wrap',
                'text-max-width': '150px'
            } : {
                'shape': 'round-rectangle',
                'background-color': '#ffffff',
                'border-width': 2,
                'border-color': '#4a90e2',
                'width': 'label',
                'height': 'label',
                'padding': '10px',
                'label': 'data(label)',
                'color': '#000000',
                'text-valign': 'center',
                'text-halign': 'center',
                'font-family': '"Inria Sans", sans-serif',
                'font-size': '17px',
                'font-weight': 'bold',
                'text-wrap': 'wrap',
                'text-max-width': '150px',
                'transition-property': 'border-color, border-width',
                'transition-duration': '0.2s'
            }
        });

        styles.push({
            selector: 'edge',
            style: {
                'width': 2,
                'line-color': '#ccc',
                'target-arrow-color': '#ccc',
                'target-arrow-shape': 'triangle',
                'curve-style': 'bezier',
                'label': '',
                'font-family': '"Inria Sans", sans-serif',
                'font-size': '16px',
                'font-weight': 'normal',
                'color': '#444444',
                'text-rotation': 'none',
                'text-background-opacity': 1,
                'text-background-color': '#ffffe0',
                'text-background-padding': '3px',
                'text-border-opacity': 1,
                'text-border-width': 1,
                'text-border-color': '#ccc'
            }
        });

        styles.push({
            selector: 'node.dummy',
            style: {
                'width': 1,
                'height': 1,
                'padding': 0,
                'border-width': 0,
                'opacity': 0,
                'label': '',
                'events': 'no'
            }
        });

        styles.push({
            selector: 'edge.dummy-edge',
            style: {
                'width': 2,
                'line-color': '#ccc',
                'target-arrow-shape': 'none',
                'curve-style': 'straight',
                'line-cap': 'round',
                'label': '',
                'font-family': '"Inria Sans", sans-serif',
                'font-size': '16px',
                'font-weight': 'normal',
                'color': '#444',
                'text-rotation': 'none',
                'text-background-opacity': 1,
                'text-background-color': '#ffffe0',
                'text-background-padding': '3px'
            }
        });

        styles.push({
            selector: 'edge.dummy-terminal',
            style: {
                'target-arrow-shape': 'triangle',
                'target-arrow-color': '#ccc'
            }
        });

        if (highlightNodeId) {
            styles.push({
                selector: `node[id = "${highlightNodeId}"]`,
                style: {
                    'border-color': '#e74c3c',
                    'border-width': 3
                }
            });
        }

        styles.push({
            selector: 'node.selected',
            style: {
                'border-color': '#2ecc71',
                'border-width': 3
            }
        });

        styles.push({
            selector: 'edge.show-label',
            style: {
                'label': 'data(relation)',
                'line-color': '#2ecc71',
                'target-arrow-color': '#2ecc71'
            }
        });

        return styles;
    }

    function createCyInstance(styles) {
        return cytoscape({
            container: container,
            elements: [],
            minZoom: 0.6,
            maxZoom: 1.2,
            autoungrabify: true,
            style: styles,
            layout: { name: 'preset' }
        });
    }

    function createCyWithFallback(initialElements) {
        let firstCy = null;
        try {
            firstCy = createCyInstance(buildGraphStyles(false));
            firstCy.add(initialElements);
            return { instance: firstCy, safeMode: false };
        } catch (error) {
            console.warn('[Graph] Primary Cytoscape style failed; retrying with safe style:', error);
            if (firstCy) {
                try {
                    firstCy.destroy();
                } catch (_destroyError) {
                    // ignore cleanup errors
                }
            }
        }

        const fallbackCy = createCyInstance(buildGraphStyles(true));
        fallbackCy.add(initialElements);
        return { instance: fallbackCy, safeMode: true };
    }

    const allCleanElements = sanitizeElements(buildCleanElements(filteredEdges));
    if (allCleanElements.length === 0) {
        container.innerHTML = "<p style='padding: 1rem; color: #888; font-style: italic; text-align: center; margin-top: 2rem;'>No valid graph elements found for this page.</p>";
        return;
    }

    let cleanElements = allCleanElements;

    let cy;
    let usingSafeGraphStyle = false;
    try {
        const cyInit = createCyWithFallback(cleanElements);
        cy = cyInit.instance;
        usingSafeGraphStyle = cyInit.safeMode;
    } catch (error) {
        console.warn('[Graph] Graph rendering failed after fallback:', error);
        container.innerHTML = "<p style='padding: 1rem; color: #888;'>Graph rendering failed for this page.</p>";
        return;
    }

    if (usingSafeGraphStyle) {
        console.warn('[Graph] Running in safe graph style mode.');
    }

    const allCleanNodeIds = allCleanElements
        .filter(element => !Object.prototype.hasOwnProperty.call(element.data, 'source'))
        .map(element => element.data.id);
    const allCleanEdgeData = allCleanElements
        .filter(element => Object.prototype.hasOwnProperty.call(element.data, 'source'))
        .map(element => ({
            id: element.data.id,
            source: element.data.source,
            target: element.data.target,
            relation: element.data.relation || ''
        }));
    let cleanNodeIds = allCleanNodeIds;
    let cleanEdgeData = allCleanEdgeData;

    function stableHash(value, seed = 0) {
        const text = String(value || '');
        let hash = 2166136261 ^ seed;
        for (let i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return hash >>> 0;
    }

    function computeNodeDegrees(nodeIds, edges) {
        const degrees = new Map();
        nodeIds.forEach(nodeId => {
            degrees.set(nodeId, { in: 0, out: 0, total: 0 });
        });

        edges.forEach(edge => {
            if (!degrees.has(edge.source)) {
                degrees.set(edge.source, { in: 0, out: 0, total: 0 });
            }
            if (!degrees.has(edge.target)) {
                degrees.set(edge.target, { in: 0, out: 0, total: 0 });
            }
            const sourceDegree = degrees.get(edge.source);
            const targetDegree = degrees.get(edge.target);
            sourceDegree.out += 1;
            sourceDegree.total += 1;
            targetDegree.in += 1;
            targetDegree.total += 1;
        });

        return degrees;
    }

    function computeNodeWeights(nodeIds, edges, optionalWeights) {
        const nodeSet = new Set(nodeIds);
        const outNeighbors = new Map();
        const inNeighbors = new Map();

        nodeIds.forEach(nodeId => {
            outNeighbors.set(nodeId, []);
            inNeighbors.set(nodeId, []);
        });

        edges.forEach(edge => {
            if (!nodeSet.has(edge.source) || !nodeSet.has(edge.target)) return;
            outNeighbors.get(edge.source).push(edge.target);
            inNeighbors.get(edge.target).push(edge.source);
        });

        const n = Math.max(nodeIds.length, 1);
        const damping = 0.85;
        let pr = new Map();
        nodeIds.forEach(nodeId => {
            pr.set(nodeId, 1 / n);
        });

        for (let iter = 0; iter < 30; iter++) {
            let danglingMass = 0;
            nodeIds.forEach(nodeId => {
                if ((outNeighbors.get(nodeId) || []).length === 0) {
                    danglingMass += pr.get(nodeId) || 0;
                }
            });

            const next = new Map();
            nodeIds.forEach(nodeId => {
                let incomingMass = 0;
                (inNeighbors.get(nodeId) || []).forEach(sourceId => {
                    const outDegree = (outNeighbors.get(sourceId) || []).length;
                    if (outDegree > 0) {
                        incomingMass += (pr.get(sourceId) || 0) / outDegree;
                    }
                });

                const score = ((1 - damping) / n)
                    + damping * (incomingMass + (danglingMass / n));
                next.set(nodeId, score);
            });
            pr = next;
        }

        const degrees = computeNodeDegrees(nodeIds, edges);
        let maxPr = 0;
        let maxDegree = 0;
        nodeIds.forEach(nodeId => {
            maxPr = Math.max(maxPr, pr.get(nodeId) || 0);
            maxDegree = Math.max(maxDegree, (degrees.get(nodeId) || { total: 0 }).total);
        });
        maxPr = Math.max(maxPr, 1e-9);
        maxDegree = Math.max(maxDegree, 1);

        const weights = new Map();
        nodeIds.forEach(nodeId => {
            if (optionalWeights instanceof Map && Number.isFinite(optionalWeights.get(nodeId))) {
                weights.set(nodeId, Number(optionalWeights.get(nodeId)));
                return;
            }

            const prNorm = (pr.get(nodeId) || 0) / maxPr;
            const degreeNorm = ((degrees.get(nodeId) || { total: 0 }).total) / maxDegree;
            weights.set(nodeId, (0.7 * prNorm) + (0.3 * degreeNorm));
        });

        return weights;
    }

    const allNodeDegrees = computeNodeDegrees(allCleanNodeIds, allCleanEdgeData);
    const allNodeWeights = computeNodeWeights(allCleanNodeIds, allCleanEdgeData, precomputedWeights);
    let realNodeDegrees = allNodeDegrees;
    let nodeWeights = allNodeWeights;

    // --- Core Concept Filter (State 1 only) ---
    function renderGraphWithLimit(limit) {
        const sorted = [...allCleanNodeIds].sort((a, b) =>
            (allNodeWeights.get(b) || 0) - (allNodeWeights.get(a) || 0)
        );
        const topN = new Set(sorted.slice(0, limit));

        const limitedEdges = filteredEdges.filter(edge =>
            topN.has(edge.source) && topN.has(edge.target)
        );

        const edgeElements = buildCleanElements(limitedEdges);
        const presentNodes = new Set(
            edgeElements
                .filter(e => !Object.prototype.hasOwnProperty.call(e.data, 'source'))
                .map(e => e.data.id)
        );
        topN.forEach(nodeId => {
            if (!presentNodes.has(nodeId)) {
                edgeElements.push({
                    group: 'nodes',
                    data: { id: nodeId, label: toSafeString(getNodeLabel(nodeId), nodeId) }
                });
            }
        });

        cleanElements = sanitizeElements(edgeElements);
        cleanNodeIds = cleanElements
            .filter(e => !Object.prototype.hasOwnProperty.call(e.data, 'source'))
            .map(e => e.data.id);
        cleanEdgeData = cleanElements
            .filter(e => Object.prototype.hasOwnProperty.call(e.data, 'source'))
            .map(e => ({
                id: e.data.id,
                source: e.data.source,
                target: e.data.target,
                relation: e.data.relation || ''
            }));

        realNodeDegrees = computeNodeDegrees(cleanNodeIds, cleanEdgeData);
        nodeWeights = computeNodeWeights(cleanNodeIds, cleanEdgeData, precomputedWeights);

        applyLayout();
    }

    let isLayeredMode = true;

    function applyLayout() {
        // Reset Graph: Clear dirty state (dummy nodes) and restore clean data

        cy.elements().remove();
        cy.add(cleanElements);

        const rootId = highlightNodeId || (cy.nodes().length > 0 ? cy.nodes()[0].id() : null);

        // Stage 2, modular study mode
        if (isLayeredMode) {
            // --- MODE A: Layered Crossing + HCA ---
            cy.one('layoutstop', () => {
                if (rootId) {
                    const mainNode = cy.getElementById(rootId);
                    if (mainNode.length > 0) {
                        if (highlightNodeId) {
                            getFullPolylineEdges(mainNode).addClass('show-label');
                            cy.center(mainNode);
                        } else {
                            cy.fit(cy.elements(), 40);
                        }
                    }
                } else {
                    cy.fit(cy.elements(), 40);
                }
            });
            runLayeredCrossingHcaLayout(rootId, nodeWeights, realNodeDegrees);

        } else {
            // --- MODE B: Spring-Mass (Force Directed) ---
            cy.layout({
                name: 'cose',
                animate: true,
                animationDuration: 800,
                padding: 50,
                // Physics settings
                nodeRepulsion: 400000,
                idealEdgeLength: 150,
                edgeElasticity: 100,
                nestingFactor: 5,
                gravity: 80,
                numIter: 1000,
                initialTemp: 200,
                coolingFactor: 0.95,
                minTemp: 1.0
            }).run();

            // Simple highlight for root (no chain traversal needed here)
            if (rootId) {
                const mainNode = cy.getElementById(rootId);
                if (highlightNodeId) {
                    mainNode.connectedEdges().addClass('show-label');
                }
                cy.center(mainNode);
            }
        }
    }

    if (!isNodeInGraph) {
        renderGraphWithLimit(Math.min(15, allCleanNodeIds.length));
    } else {
        applyLayout();
    }

    // --- Card Stack Initialization ---
    let cardStack = document.getElementById('graph-card-stack');
    let closeAllBtn = document.getElementById('close-all-cards');
    let layoutToggleBtn = document.getElementById('layout-toggle');

    if (!cardStack) {
        cardStack = document.createElement('div');
        cardStack.id = 'graph-card-stack';
        container.appendChild(cardStack);
        
        // Event delegation for closing individual cards
        cardStack.addEventListener('click', (e) => {
            if (e.target.classList.contains('close-card')) {
                const card = e.target.closest('.graph-card');
                if (card) {
                    card.remove();
                    updateCloseAllBtn();
                    // Re-enable panning/zooming since mouseleave won't fire
                    // on a removed element
                    cy.userZoomingEnabled(true);
                    cy.userPanningEnabled(true);
                }
            }
        });

        // fixes the "clicking through to nodes behind" issue.
        const stopEvents = [
            'mousedown'
        ];
        stopEvents.forEach(evt => {
            cardStack.addEventListener(evt, (e) => {
                e.stopPropagation();
            });
        });
    }

    if (!closeAllBtn) {
        closeAllBtn = document.createElement('button');
        closeAllBtn.id = 'close-all-cards';
        closeAllBtn.textContent = 'Close All Documents';
        container.appendChild(closeAllBtn);

        // Logic to close all cards at once
        closeAllBtn.addEventListener('click', closeAllCardsAction);

        // Prevent zooming when hovering the Close All button
        closeAllBtn.addEventListener('mouseenter', () => {
            cy.userZoomingEnabled(false);
            cy.userPanningEnabled(false);
        });
        closeAllBtn.addEventListener('mouseleave', () => {
            cy.userZoomingEnabled(true);
            cy.userPanningEnabled(true);
        });
    }

    if (!layoutToggleBtn) {
        layoutToggleBtn = document.createElement('button');
        layoutToggleBtn.id = 'layout-toggle';
        layoutToggleBtn.innerHTML = isLayeredMode ? 'Switch to <b>Force</b>' : 'Switch to <b>Layered</b>';
        
        // CSS for the button
        Object.assign(layoutToggleBtn.style, {
            position: 'absolute',
            bottom: '20px',
            left: '20px',
            padding: '8px 12px',
            background: '#fff',
            border: '1px solid #ccc',
            borderRadius: '8px',
            cursor: 'pointer',
            zIndex: '101',
            fontSize: '0.9em',
            boxShadow: '0 2px 8px rgba(0,0,0,0.1)'
        });

        // Hover effect logic
        layoutToggleBtn.onmouseenter = () => layoutToggleBtn.style.background = '#f0f0f0';
        layoutToggleBtn.onmouseleave = () => layoutToggleBtn.style.background = '#fff';

        // Toggle Logic
        layoutToggleBtn.onclick = () => {
            isLayeredMode = !isLayeredMode; // Flip state
            layoutToggleBtn.innerHTML = isLayeredMode ? 'Switch to <b>Force</b>' : 'Switch to <b>Layered</b>';
            applyLayout(); // Re-render
        };

        container.appendChild(layoutToggleBtn);
    }

    // --- Core Concept Slider (State 1 only) ---
    if (!isNodeInGraph && allCleanNodeIds.length > 5) {
        const totalNodes = allCleanNodeIds.length;
        const defaultLimit = Math.min(15, totalNodes);
        const maxSlider = Math.min(totalNodes, 80);

        const sliderContainer = document.createElement('div');
        sliderContainer.id = 'core-slider-container';
        Object.assign(sliderContainer.style, {
            position: 'absolute',
            bottom: '20px',
            left: '200px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 12px',
            background: '#fff',
            border: '1px solid #ccc',
            borderRadius: '8px',
            zIndex: '101',
            fontSize: '0.9em',
            boxShadow: '0 2px 8px rgba(0,0,0,0.1)'
        });

        const sliderLabel = document.createElement('span');
        sliderLabel.id = 'core-slider-label';
        sliderLabel.textContent = 'Core: ' + defaultLimit + ' / ' + totalNodes;
        sliderLabel.style.whiteSpace = 'nowrap';

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.id = 'core-slider';
        slider.min = '5';
        slider.max = String(maxSlider);
        slider.value = String(defaultLimit);
        slider.style.width = '120px';
        slider.style.cursor = 'pointer';

        slider.addEventListener('input', function() {
            var limit = parseInt(slider.value, 10);
            sliderLabel.textContent = 'Core: ' + limit + ' / ' + totalNodes;
            renderGraphWithLimit(limit);
        });

        sliderContainer.addEventListener('mouseenter', function() {
            cy.userZoomingEnabled(false);
            cy.userPanningEnabled(false);
        });
        sliderContainer.addEventListener('mouseleave', function() {
            cy.userZoomingEnabled(true);
            cy.userPanningEnabled(true);
        });
        ['mousedown', 'pointerdown', 'touchstart',
         'mousemove', 'pointermove', 'touchmove'].forEach(function(evt) {
            sliderContainer.addEventListener(evt, function(e) {
                e.stopPropagation();
            });
        });

        sliderContainer.appendChild(sliderLabel);
        sliderContainer.appendChild(slider);
        container.appendChild(sliderContainer);
    }

    // --- Global Shortcut for Closing All ---
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && cardStack.children.length > 0) {
            // Trigger the same cleanup logic as the button
            closeAllCardsAction();
        }
    });

    // Extracted "Close All" logic to reuse for Button and Esc key
    function closeAllCardsAction() {
        cardStack.innerHTML = ''; 
        updateCloseAllBtn();
        cy.elements().removeClass('selected show-label'); 
        
        // Restore State 2 defaults (Smart Center not needed here, use default)
        if (highlightNodeId) {
            const mainNode = cy.getElementById(highlightNodeId);
            if (mainNode.length > 0) {
                if (isLayeredMode) {
                    getFullPolylineEdges(mainNode).addClass('show-label');
                } else {
                    mainNode.connectedEdges().addClass('show-label');
                }
                cy.animate({ center: { eles: mainNode }, duration: 300 });
            }
        }
    }

    // Helper to sync button visibility with stack count
    function updateCloseAllBtn() {
        if (cardStack.children.length > 0) {
            closeAllBtn.style.display = 'block';
        } else {
            closeAllBtn.style.display = 'none';
        }
    }

    // --- Smart Centering Logic ---
    function smartCenter(node) {
        // Calculate the width of the card stack (350px width + 20px right margin = 370px)
        // We assume the stack is open if we are calling this function during a tap
        const stackOffset = 370; 
        
        const w = cy.width();
        const h = cy.height();
        
        // The target "center" x-coordinate is the middle of the remaining free space
        const targetX = (w - stackOffset) / 2;
        const targetY = h / 2;

        // Calculate the pan required to move the node to that screen position
        // Formula: Pan = TargetScreenPos - (NodeModelPos * Zoom)
        const zoom = cy.zoom();
        const pos = node.position();
        
        const finalPan = {
            x: targetX - (pos.x * zoom),
            y: targetY - (pos.y * zoom)
        };

        cy.animate({
            pan: finalPan,
            zoom: zoom, // Keep zoom level constant or set a specific level
            duration: 300
        });
    }

    // Recursive function to extract text and structure while skipping transclusions
    function serializeNode(node) {
        const name = node.nodeName ? node.nodeName.toLowerCase() : '';
        
        // Explicitly ignore transcluded trees
        if (name === 'fr:tree' || name === 'tree') return '';
        
        if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
        
        if (node.nodeType === Node.ELEMENT_NODE) {
            // Preserve LaTeX formatting
            if (name === 'f:tex' || name === 'fr:tex') {
                const isBlock = node.getAttribute('display') === 'block';
                return isBlock ? '\\[' + node.textContent + '\\]' : '\\(' + node.textContent + '\\)';
            }
            
            // Format paragraphs
            if (name === 'html:p' || name === 'p') {
                let html = '<p>';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</p>';
            }

            // <html:em>
            if (name === 'html:em' || name === 'em') {
                let html = '<em>';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</em>';
            }

            // <html:strong>
            if (name === 'html:strong' || name === 'strong') {
                let html = '<strong>';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</strong>';
            }

            // <html:mark>
            if (name === 'html:mark' || name === 'mark') {
                let html = '<mark>';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</mark>';
            }

            // Format Unordered Lists
            if (name === 'html:ul' || name === 'ul') {
                let html = '<ul style="margin-top: 0; padding-left: 20px;">';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</ul>';
            }

            // Format Ordered Lists
            if (name === 'html:ol' || name === 'ol') {
                let html = '<ol style="margin-top: 0; padding-left: 20px;">';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</ol>';
            }

            // Format List Items
            if (name === 'html:li' || name === 'li') {
                let html = '<li style="margin-bottom: 5px;">';
                for (let i = 0; i < node.childNodes.length; i++) html += serializeNode(node.childNodes[i]);
                return html + '</li>';
            }
            
            // Fallback: extract inner content of other unrecognized tags
            let innerHTML = '';
            for (let i = 0; i < node.childNodes.length; i++) innerHTML += serializeNode(node.childNodes[i]);
            return innerHTML;
        }
        return '';
    }

    // --- LAYERED CROSSING + HCA LAYOUT ---
    function runLayeredCrossingHcaLayout(rootId, weights, degreeMap) {
        const nodeElements = cy.nodes().toArray();
        const edgeElements = cy.edges().toArray();
        if (nodeElements.length === 0) return;

        const labelById = new Map();
        const realNodes = nodeElements.map(node => {
            labelById.set(node.id(), node.data('label') || node.id());
            return node.id();
        });
        const realEdges = edgeElements.map(edge => ({
            id: edge.id(),
            source: edge.source().id(),
            target: edge.target().id(),
            relation: edge.data('relation') || edge.data('label') || ''
        }));

        const compareNode = (a, b) => String(a).localeCompare(String(b));

        function getWeaklyConnectedComponents(nodeIds, edgeList) {
            const adjacency = new Map();
            nodeIds.forEach(nodeId => adjacency.set(nodeId, new Set()));
            edgeList.forEach(edge => {
                if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
                if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
                adjacency.get(edge.source).add(edge.target);
                adjacency.get(edge.target).add(edge.source);
            });

            const visited = new Set();
            const components = [];
            const sortedNodeIds = [...nodeIds].sort(compareNode);

            sortedNodeIds.forEach(startId => {
                if (visited.has(startId)) return;
                const stack = [startId];
                visited.add(startId);
                const componentNodes = [];

                while (stack.length > 0) {
                    const currentId = stack.pop();
                    componentNodes.push(currentId);
                    const neighbors = [...(adjacency.get(currentId) || [])].sort(compareNode);
                    neighbors.forEach(neighborId => {
                        if (!visited.has(neighborId)) {
                            visited.add(neighborId);
                            stack.push(neighborId);
                        }
                    });
                }

                componentNodes.sort(compareNode);
                const nodeSet = new Set(componentNodes);
                const componentEdges = edgeList.filter(edge => (
                    nodeSet.has(edge.source) && nodeSet.has(edge.target)
                ));
                components.push({
                    nodeIds: componentNodes,
                    nodeSet: nodeSet,
                    edges: componentEdges
                });
            });

            return components;
        }

        function chooseComponentRoot(component, preferredRootId) {
            if (preferredRootId && component.nodeSet.has(preferredRootId)) {
                return preferredRootId;
            }
            const ranked = [...component.nodeIds];
            ranked.sort((a, b) => {
                const weightDiff = (weights.get(b) || 0) - (weights.get(a) || 0);
                if (Math.abs(weightDiff) > 1e-9) return weightDiff;
                const degreeDiff = (degreeMap.get(b)?.total || 0) - (degreeMap.get(a)?.total || 0);
                if (degreeDiff !== 0) return degreeDiff;
                return compareNode(a, b);
            });
            return ranked[0] || null;
        }

        function assignComponentLayers(component, componentRootId) {
            const ranks = new Map();
            if (!componentRootId) return ranks;

            const outAdj = new Map();
            const inAdj = new Map();
            const undirectedAdj = new Map();
            component.nodeIds.forEach(nodeId => {
                outAdj.set(nodeId, []);
                inAdj.set(nodeId, []);
                undirectedAdj.set(nodeId, []);
            });
            component.edges.forEach(edge => {
                outAdj.get(edge.source)?.push(edge.target);
                inAdj.get(edge.target)?.push(edge.source);
                undirectedAdj.get(edge.source)?.push(edge.target);
                undirectedAdj.get(edge.target)?.push(edge.source);
            });

            const queue = [componentRootId];
            ranks.set(componentRootId, 0);

            while (queue.length > 0) {
                const currentId = queue.shift();
                const currentRank = ranks.get(currentId);

                (outAdj.get(currentId) || []).forEach(targetId => {
                    if (!ranks.has(targetId)) {
                        ranks.set(targetId, currentRank + 1);
                        queue.push(targetId);
                    }
                });

                (inAdj.get(currentId) || []).forEach(sourceId => {
                    if (!ranks.has(sourceId)) {
                        ranks.set(sourceId, currentRank - 1);
                        queue.push(sourceId);
                    }
                });
            }

            const unresolved = component.nodeIds.filter(nodeId => !ranks.has(nodeId));
            if (unresolved.length > 0) {
                let changed = true;
                while (changed) {
                    changed = false;
                    unresolved.forEach(nodeId => {
                        if (ranks.has(nodeId)) return;
                        const neighborRanks = (undirectedAdj.get(nodeId) || [])
                            .map(neighborId => ranks.get(neighborId))
                            .filter(rank => Number.isFinite(rank));
                        if (neighborRanks.length === 0) return;

                        const rankCounts = new Map();
                        neighborRanks.forEach(rank => {
                            rankCounts.set(rank, (rankCounts.get(rank) || 0) + 1);
                        });
                        const bestRank = [...rankCounts.entries()]
                            .sort((a, b) => {
                                if (b[1] !== a[1]) return b[1] - a[1];
                                if (Math.abs(a[0]) !== Math.abs(b[0])) return Math.abs(a[0]) - Math.abs(b[0]);
                                return a[0] - b[0];
                            })[0][0];
                        ranks.set(nodeId, bestRank);
                        changed = true;
                    });
                }
            }

            component.nodeIds.forEach(nodeId => {
                if (!ranks.has(nodeId)) ranks.set(nodeId, 0);
            });

            let minRank = Infinity;
            ranks.forEach(rank => {
                minRank = Math.min(minRank, rank);
            });
            if (!Number.isFinite(minRank)) minRank = 0;
            if (minRank !== 0) {
                ranks.forEach((rank, nodeId) => {
                    ranks.set(nodeId, rank - minRank);
                });
            }

            return ranks;
        }

        function buildProperComponentGraph(component, baseRanks) {
            const properNodes = component.nodeIds.map(nodeId => ({
                id: nodeId,
                label: labelById.get(nodeId) || nodeId,
                isDummy: false
            }));
            const properEdges = [];
            const ranks = new Map(baseRanks);

            component.edges.forEach(edge => {
                const sourceRank = ranks.get(edge.source) || 0;
                const targetRank = ranks.get(edge.target) || 0;
                const diff = targetRank - sourceRank;
                const relationText = edge.relation || '';

                if (Math.abs(diff) <= 1) {
                    properEdges.push({
                        id: edge.id,
                        source: edge.source,
                        target: edge.target,
                        relation: relationText,
                        classes: ''
                    });
                    return;
                }

                let currentSource = edge.source;
                const direction = diff > 0 ? 1 : -1;
                const totalSegments = Math.abs(diff);
                const middleSegmentIndex = Math.floor(totalSegments / 2);

                for (let i = 1; i < totalSegments; i++) {
                    const dummyId = `dummy_${edge.id}_${i}`;
                    properNodes.push({
                        id: dummyId,
                        label: '',
                        isDummy: true
                    });

                    const dummyRank = sourceRank + (i * direction);
                    ranks.set(dummyId, dummyRank);

                    const segmentIndex = i - 1;
                    properEdges.push({
                        id: `${edge.id}__seg_${segmentIndex}`,
                        source: currentSource,
                        target: dummyId,
                        relation: segmentIndex === middleSegmentIndex ? relationText : '',
                        classes: 'dummy-edge'
                    });

                    currentSource = dummyId;
                }

                const lastSegmentIndex = totalSegments - 1;
                properEdges.push({
                    id: `${edge.id}__seg_${lastSegmentIndex}`,
                    source: currentSource,
                    target: edge.target,
                    relation: lastSegmentIndex === middleSegmentIndex ? relationText : '',
                    classes: 'dummy-edge dummy-terminal'
                });
            });

            return { nodes: properNodes, edges: properEdges, ranks: ranks };
        }

        function buildAdjacentLayerMaps(edges, ranks) {
            const pairEdges = new Map();
            const neighborsByRank = new Map();

            const addNeighbor = (fromId, rankKey, toId) => {
                if (!neighborsByRank.has(fromId)) neighborsByRank.set(fromId, new Map());
                const rankMap = neighborsByRank.get(fromId);
                if (!rankMap.has(rankKey)) rankMap.set(rankKey, []);
                rankMap.get(rankKey).push(toId);
            };

            edges.forEach(edge => {
                const sourceRank = ranks.get(edge.source);
                const targetRank = ranks.get(edge.target);
                if (!Number.isFinite(sourceRank) || !Number.isFinite(targetRank)) return;
                if (Math.abs(sourceRank - targetRank) !== 1) return;

                const upperRank = Math.min(sourceRank, targetRank);
                const upperNode = sourceRank <= targetRank ? edge.source : edge.target;
                const lowerNode = sourceRank <= targetRank ? edge.target : edge.source;

                if (!pairEdges.has(upperRank)) pairEdges.set(upperRank, []);
                pairEdges.get(upperRank).push({ upperNode: upperNode, lowerNode: lowerNode });

                addNeighbor(edge.source, targetRank, edge.target);
                addNeighbor(edge.target, sourceRank, edge.source);
            });

            return { pairEdges: pairEdges, neighborsByRank: neighborsByRank };
        }

        function countPairCrossings(orders, pairEdges, upperRank) {
            if (!pairEdges.has(upperRank)) return 0;
            const upperLayer = orders.get(upperRank) || [];
            const lowerLayer = orders.get(upperRank + 1) || [];
            if (upperLayer.length < 2 || lowerLayer.length < 2) return 0;

            const upperIndex = new Map();
            const lowerIndex = new Map();
            upperLayer.forEach((nodeId, idx) => upperIndex.set(nodeId, idx));
            lowerLayer.forEach((nodeId, idx) => lowerIndex.set(nodeId, idx));

            const layerEdges = pairEdges.get(upperRank)
                .map(edge => ({
                    u: upperIndex.get(edge.upperNode),
                    l: lowerIndex.get(edge.lowerNode)
                }))
                .filter(item => Number.isFinite(item.u) && Number.isFinite(item.l));

            let crossings = 0;
            for (let i = 0; i < layerEdges.length; i++) {
                for (let j = i + 1; j < layerEdges.length; j++) {
                    const a = layerEdges[i];
                    const b = layerEdges[j];
                    if ((a.u - b.u) * (a.l - b.l) < 0) crossings += 1;
                }
            }
            return crossings;
        }

        function countTotalCrossings(orders, pairEdges, sortedRanks) {
            let total = 0;
            for (let i = 0; i < sortedRanks.length - 1; i++) {
                const upperRank = sortedRanks[i];
                total += countPairCrossings(orders, pairEdges, upperRank);
            }
            return total;
        }

        function layerMedian(values) {
            if (values.length === 0) return 0;
            const sorted = [...values].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            if (sorted.length % 2 === 0) {
                return (sorted[mid - 1] + sorted[mid]) / 2;
            }
            return sorted[mid];
        }

        function buildInitialOrders(ranks, runIndex) {
            const orders = new Map();
            ranks.forEach((rank, nodeId) => {
                if (!orders.has(rank)) orders.set(rank, []);
                orders.get(rank).push(nodeId);
            });

            orders.forEach((nodeIds, rank) => {
                nodeIds.sort((a, b) => {
                    const weightDiff = (weights.get(b) || 0) - (weights.get(a) || 0);
                    if (Math.abs(weightDiff) > 1e-9) return weightDiff;
                    const degreeDiff = (degreeMap.get(b)?.total || 0) - (degreeMap.get(a)?.total || 0);
                    if (degreeDiff !== 0) return degreeDiff;
                    return compareNode(a, b);
                });

                if (runIndex > 0 && nodeIds.length > 1) {
                    const shift = stableHash(`${rank}-${runIndex}`) % nodeIds.length;
                    if (shift > 0) {
                        nodeIds.push(...nodeIds.splice(0, shift));
                    }
                    if (runIndex % 2 === 1 && nodeIds.length > 2) {
                        nodeIds.reverse();
                    }
                }
            });

            return orders;
        }

        function reorderLayer(layerRank, neighborRank, orders, neighborsByRank) {
            const currentLayer = [...(orders.get(layerRank) || [])];
            const neighborLayer = orders.get(neighborRank) || [];
            const neighborIndex = new Map();
            neighborLayer.forEach((nodeId, index) => {
                neighborIndex.set(nodeId, index);
            });

            const scored = currentLayer.map((nodeId, originalIndex) => {
                const neighbors = ((neighborsByRank.get(nodeId) || new Map()).get(neighborRank) || [])
                    .map(neighborId => neighborIndex.get(neighborId))
                    .filter(value => Number.isFinite(value));

                if (neighbors.length === 0) {
                    return {
                        nodeId: nodeId,
                        originalIndex: originalIndex,
                        hasNeighbors: false,
                        median: Number.POSITIVE_INFINITY,
                        barycenter: Number.POSITIVE_INFINITY
                    };
                }

                const sum = neighbors.reduce((acc, value) => acc + value, 0);
                return {
                    nodeId: nodeId,
                    originalIndex: originalIndex,
                    hasNeighbors: true,
                    median: layerMedian(neighbors),
                    barycenter: sum / neighbors.length
                };
            });

            scored.sort((a, b) => {
                if (a.hasNeighbors !== b.hasNeighbors) return a.hasNeighbors ? -1 : 1;
                if (a.hasNeighbors) {
                    if (a.median !== b.median) return a.median - b.median;
                    if (a.barycenter !== b.barycenter) return a.barycenter - b.barycenter;
                }
                return a.originalIndex - b.originalIndex;
            });

            orders.set(layerRank, scored.map(item => item.nodeId));
        }

        function runCrossingReduction(ranks, edges) {
            const sortedRanks = [...new Set([...ranks.values()])].sort((a, b) => a - b);
            const layerMaps = buildAdjacentLayerMaps(edges, ranks);
            const pairEdges = layerMaps.pairEdges;
            const neighborsByRank = layerMaps.neighborsByRank;

            let bestOrders = null;
            let bestCrossingCount = Number.POSITIVE_INFINITY;

            for (let runIndex = 0; runIndex < 4; runIndex++) {
                const orders = buildInitialOrders(ranks, runIndex);

                for (let sweepRound = 0; sweepRound < 6; sweepRound++) {
                    for (let i = 1; i < sortedRanks.length; i++) {
                        const currentRank = sortedRanks[i];
                        const prevRank = sortedRanks[i - 1];
                        reorderLayer(currentRank, prevRank, orders, neighborsByRank);
                    }

                    for (let i = sortedRanks.length - 2; i >= 0; i--) {
                        const currentRank = sortedRanks[i];
                        const nextRank = sortedRanks[i + 1];
                        reorderLayer(currentRank, nextRank, orders, neighborsByRank);
                    }
                }

                for (let transposeRound = 0; transposeRound < 12; transposeRound++) {
                    let improved = false;

                    sortedRanks.forEach(rank => {
                        const layerNodes = orders.get(rank) || [];
                        for (let idx = 0; idx < layerNodes.length - 1; idx++) {
                            const localBefore = countPairCrossings(orders, pairEdges, rank - 1)
                                + countPairCrossings(orders, pairEdges, rank);

                            const nextLayerNodes = orders.get(rank) || [];
                            const tmp = nextLayerNodes[idx];
                            nextLayerNodes[idx] = nextLayerNodes[idx + 1];
                            nextLayerNodes[idx + 1] = tmp;
                            orders.set(rank, nextLayerNodes);

                            const localAfter = countPairCrossings(orders, pairEdges, rank - 1)
                                + countPairCrossings(orders, pairEdges, rank);

                            if (localAfter < localBefore) {
                                improved = true;
                            } else {
                                const revertedLayer = orders.get(rank) || [];
                                const revertTmp = revertedLayer[idx];
                                revertedLayer[idx] = revertedLayer[idx + 1];
                                revertedLayer[idx + 1] = revertTmp;
                                orders.set(rank, revertedLayer);
                            }
                        }
                    });

                    if (!improved) break;
                }

                const totalCrossings = countTotalCrossings(orders, pairEdges, sortedRanks);
                if (totalCrossings < bestCrossingCount || bestOrders === null) {
                    bestCrossingCount = totalCrossings;
                    bestOrders = new Map();
                    orders.forEach((nodeIds, rank) => {
                        bestOrders.set(rank, [...nodeIds]);
                    });
                }
            }

            return bestOrders || buildInitialOrders(ranks, 0);
        }

        function runHcaAssignment(orders, ranks, edges) {
            const sortedRanks = [...orders.keys()].sort((a, b) => a - b);
            const layerMaps = buildAdjacentLayerMaps(edges, ranks);
            const neighborsByRank = layerMaps.neighborsByRank;

            function assignBiased(verticalDirection, horizontalDirection) {
                const traversalRanks = verticalDirection === 'down'
                    ? sortedRanks
                    : [...sortedRanks].reverse();
                const x = new Map();

                traversalRanks.forEach((rank, rankIndex) => {
                    const layerOrder = orders.get(rank) || [];
                    const iterOrder = horizontalDirection === 'left'
                        ? [...layerOrder]
                        : [...layerOrder].reverse();

                    let prevX = null;
                    iterOrder.forEach((nodeId, idx) => {
                        let desiredX = idx;
                        const neighborRank = verticalDirection === 'down' ? rank - 1 : rank + 1;
                        if (rankIndex > 0 && orders.has(neighborRank)) {
                            const neighborXs = ((neighborsByRank.get(nodeId) || new Map()).get(neighborRank) || [])
                                .filter(neighborId => x.has(neighborId))
                                .map(neighborId => x.get(neighborId));
                            if (neighborXs.length > 0) {
                                desiredX = layerMedian(neighborXs);
                            }
                        }

                        if (prevX === null) {
                            x.set(nodeId, desiredX);
                            prevX = desiredX;
                        } else {
                            const compactX = Math.max(desiredX, prevX + 1);
                            x.set(nodeId, compactX);
                            prevX = compactX;
                        }
                    });

                });

                if (horizontalDirection === 'right') {
                    x.forEach((value, nodeId) => {
                        x.set(nodeId, -value);
                    });
                }

                let minX = Infinity;
                x.forEach(value => { minX = Math.min(minX, value); });
                if (!Number.isFinite(minX)) minX = 0;
                x.forEach((value, nodeId) => {
                    x.set(nodeId, value - minX);
                });
                return x;
            }

            function assignmentStats(assignment) {
                let minX = Infinity;
                let maxX = -Infinity;
                assignment.forEach(value => {
                    minX = Math.min(minX, value);
                    maxX = Math.max(maxX, value);
                });
                if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
                    return { minX: 0, maxX: 0, width: 0, center: 0 };
                }
                return {
                    minX: minX,
                    maxX: maxX,
                    width: maxX - minX,
                    center: (minX + maxX) / 2
                };
            }

            const assignments = [
                assignBiased('down', 'left'),
                assignBiased('down', 'right'),
                assignBiased('up', 'left'),
                assignBiased('up', 'right')
            ];

            const stats = assignments.map(assignment => assignmentStats(assignment));
            let smallestWidthIndex = 0;
            for (let i = 1; i < stats.length; i++) {
                if (stats[i].width < stats[smallestWidthIndex].width) {
                    smallestWidthIndex = i;
                }
            }
            const baseCenter = stats[smallestWidthIndex].center;

            const alignedAssignments = assignments.map((assignment, idx) => {
                const shift = baseCenter - stats[idx].center;
                const aligned = new Map();
                assignment.forEach((value, nodeId) => {
                    aligned.set(nodeId, value + shift);
                });
                return aligned;
            });

            const combined = new Map();
            const nodeIds = new Set();
            alignedAssignments.forEach(assignment => {
                assignment.forEach((_, nodeId) => nodeIds.add(nodeId));
            });

            nodeIds.forEach(nodeId => {
                const values = alignedAssignments
                    .map(assignment => assignment.get(nodeId))
                    .filter(value => Number.isFinite(value))
                    .sort((a, b) => a - b);

                if (values.length === 0) {
                    combined.set(nodeId, 0);
                } else if (values.length % 2 === 1) {
                    combined.set(nodeId, values[Math.floor(values.length / 2)]);
                } else {
                    const mid = values.length / 2;
                    combined.set(nodeId, (values[mid - 1] + values[mid]) / 2);
                }
            });

            return combined;
        }

        function getBoundingBox(positionsMap) {
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;

            positionsMap.forEach(position => {
                minX = Math.min(minX, position.x);
                minY = Math.min(minY, position.y);
                maxX = Math.max(maxX, position.x);
                maxY = Math.max(maxY, position.y);
            });

            if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
                return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 1, height: 1 };
            }

            return {
                minX: minX,
                minY: minY,
                maxX: maxX,
                maxY: maxY,
                width: Math.max(1, maxX - minX),
                height: Math.max(1, maxY - minY)
            };
        }

        const components = getWeaklyConnectedComponents(realNodes, realEdges)
            .map(component => ({
                ...component,
                hasHighlight: Boolean(highlightNodeId && component.nodeSet.has(highlightNodeId))
            }))
            .sort((a, b) => {
                if (a.hasHighlight !== b.hasHighlight) return a.hasHighlight ? -1 : 1;
                const aRoot = chooseComponentRoot(a, rootId);
                const bRoot = chooseComponentRoot(b, rootId);
                return compareNode(aRoot || '', bRoot || '');
            });

        const componentLayouts = [];
        components.forEach((component, componentIndex) => {
            const componentRoot = chooseComponentRoot(component, rootId);
            const baseRanks = assignComponentLayers(component, componentRoot);
            const properGraph = buildProperComponentGraph(component, baseRanks);
            const orders = runCrossingReduction(properGraph.ranks, properGraph.edges);
            const xCoordinates = runHcaAssignment(orders, properGraph.ranks, properGraph.edges);

            const localPositions = new Map();
            properGraph.nodes.forEach(node => {
                localPositions.set(node.id, {
                    x: (xCoordinates.get(node.id) || 0) * 210,
                    y: (properGraph.ranks.get(node.id) || 0) * 160
                });
            });

            componentLayouts.push({
                index: componentIndex,
                hasHighlight: component.hasHighlight,
                root: componentRoot,
                nodes: properGraph.nodes,
                edges: properGraph.edges,
                positions: localPositions,
                bbox: getBoundingBox(localPositions)
            });
        });

        const targetRowWidth = Math.max(1000, cy.width() * 1.8);
        const xGap = 180;
        const yGap = 180;
        let cursorX = 0;
        let cursorY = 0;
        let currentRowHeight = 0;

        const packedPositions = new Map();
        componentLayouts.forEach(layout => {
            const bbox = layout.bbox;
            if (cursorX > 0 && (cursorX + bbox.width) > targetRowWidth) {
                cursorX = 0;
                cursorY += currentRowHeight + yGap;
                currentRowHeight = 0;
            }

            const offsetX = cursorX - bbox.minX;
            const offsetY = cursorY - bbox.minY;
            layout.positions.forEach((position, nodeId) => {
                packedPositions.set(nodeId, {
                    x: position.x + offsetX,
                    y: position.y + offsetY
                });
            });

            cursorX += bbox.width + xGap;
            currentRowHeight = Math.max(currentRowHeight, bbox.height);
        });

        const packedBbox = getBoundingBox(packedPositions);
        const centerX = (packedBbox.minX + packedBbox.maxX) / 2;
        const centerY = (packedBbox.minY + packedBbox.maxY) / 2;

        const finalElements = [];
        const positions = {};
        componentLayouts.forEach(layout => {
            layout.nodes.forEach(node => {
                const nodeElement = {
                    group: 'nodes',
                    data: {
                        id: node.id,
                        label: node.label
                    }
                };
                if (node.isDummy) nodeElement.classes = 'dummy';
                finalElements.push(nodeElement);
            });

            layout.edges.forEach(edge => {
                const edgeElement = {
                    group: 'edges',
                    data: {
                        id: edge.id,
                        source: edge.source,
                        target: edge.target,
                        relation: edge.relation || '',
                        label: edge.relation || ''
                    }
                };
                if (edge.classes) edgeElement.classes = edge.classes;
                finalElements.push(edgeElement);
            });
        });

        packedPositions.forEach((position, nodeId) => {
            positions[nodeId] = {
                x: position.x - centerX,
                y: position.y - centerY
            };
        });

        const safeFinalElements = sanitizeElements(finalElements);
        cy.elements().remove();
        cy.add(safeFinalElements);
        cy.layout({
            name: 'preset',
            positions: positions,
            animate: false,
            padding: 50
        }).run();
    }

    // Helper: Traverse dummy nodes to find all segments of a polyline
    function getFullPolylineEdges(node) {
        let allEdges = cy.collection();
        const immediateEdges = node.connectedEdges();

        immediateEdges.forEach(edge => {
            allEdges = allEdges.add(edge);

            // 1. Forward Traversal (Source -> Target -> Dummy...)
            if (edge.source().id() === node.id()) {
                let currNode = edge.target();
                while (currNode.hasClass('dummy')) {
                    const nextEdges = currNode.outgoers('edge');
                    if (nextEdges.length > 0) {
                        const nextEdge = nextEdges[0]; // Dummy nodes usually have 1 outgoing
                        allEdges = allEdges.add(nextEdge);
                        currNode = nextEdge.target();
                    } else {
                        break;
                    }
                }
            }

            // 2. Backward Traversal (Target -> Source -> Dummy...)
            else if (edge.target().id() === node.id()) {
                let currNode = edge.source();
                while (currNode.hasClass('dummy')) {
                    const prevEdges = currNode.incomers('edge');
                    if (prevEdges.length > 0) {
                        const prevEdge = prevEdges[0]; // Dummy nodes usually have 1 incoming
                        allEdges = allEdges.add(prevEdge);
                        currNode = prevEdge.source();
                    } else {
                        break;
                    }
                }
            }
        });
        return allEdges;
    }

    // --- STATE 3 LOGIC: Event Listeners & Content Fetching ---
    cy.on('tap', 'node', function(evt) {
        const node = evt.target;
        const nodeId = node.id();
        const nodeTitle = node.data('label') || nodeId;

        cy.elements().removeClass('selected show-label'); 
        node.addClass('selected');

        if (isLayeredMode) { 
            getFullPolylineEdges(node).addClass('show-label');
        } else {
            node.connectedEdges().addClass('show-label');
        }
        
        smartCenter(node);

        // Goal 1: Check if card already exists in the stack
        const existingCard = cardStack.querySelector(`.graph-card[data-node-id="${nodeId}"]`);
        if (existingCard) {
            // Reinserting an existing node moves it to the bottom of the flex container automatically
            cardStack.appendChild(existingCard);
            return; // Stop here. Do not create a new card or fetch data again.
        }

        // Feature 4: FIFO Limit to 3 cards
        if (cardStack.children.length >= 3) {
            cardStack.removeChild(cardStack.firstElementChild);
        }

        // Create the new card UI
        const targetUrl = baseUrl + nodeId + '/index.xml';
        const card = document.createElement('div');
        card.className = 'graph-card';
        card.dataset.nodeId = nodeId;
        
        card.innerHTML = `
            <div class="card-header">
                <h3>${nodeTitle}</h3>
                <button class="close-card">×</button>
            </div>
            <div class="card-body">
                <p><em>Loading definition...</em></p>
            </div>
            <div class="card-footer">
                <a href="${baseUrl}${nodeId}/index.html">Read full note →</a>
            </div>
        `;

        // Directly tell Cytoscape to stop listening when mouse is over this specific card
        card.addEventListener('mouseenter', () => {
            cy.userZoomingEnabled(false);
            cy.userPanningEnabled(false); // Also stops drag-panning
        });
        card.addEventListener('mouseleave', () => {
            cy.userZoomingEnabled(true);
            cy.userPanningEnabled(true);
        });

        cardStack.appendChild(card);

        // Goal 2: Ensure button becomes visible
        updateCloseAllBtn();

        // Fetch XML content
        fetch(targetUrl)
            .then(response => {
                if (!response.ok) throw new Error("Document not found");
                return response.text();
            })
            .then(xmlText => {
                const parser = new DOMParser();
                const doc = parser.parseFromString(xmlText, 'text/xml');
                
                const mainmatter = doc.getElementsByTagName('fr:mainmatter')[0] || doc.getElementsByTagName('mainmatter')[0];
                let contentHTML = "<p>No summary available.</p>";
                
                if (mainmatter) {
                    contentHTML = '';
                    for (let i = 0; i < mainmatter.childNodes.length; i++) {
                        contentHTML += serializeNode(mainmatter.childNodes[i]);
                    }
                    if (!contentHTML.trim()) contentHTML = "<p>No summary available.</p>";
                }

                const cardBody = card.querySelector('.card-body');
                cardBody.innerHTML = contentHTML;

                // Render KaTeX for this specific card
                if (window.renderMathInElement) {
                    renderMathInElement(cardBody, {
                        delimiters: [
                            {left: '\\[', right: '\\]', display: true},
                            {left: '\\(', right: '\\)', display: false}
                        ]
                    });
                }
            })
            .catch(err => {
                card.querySelector('.card-body').innerHTML = `<p>Cannot load content details.</p>`;
                console.error(err);
            });
    });

    // Deselection: Click background to restore defaults (but do not delete cards)
    cy.on('tap', function(evt){
        if( evt.target === cy ){
            cy.elements().removeClass('selected show-label');
            
            if (highlightNodeId) {
                const mainNode = cy.getElementById(highlightNodeId);
                if (mainNode.length > 0) {
                    if (isLayeredMode) {
                        getFullPolylineEdges(mainNode).addClass('show-label');
                    } else {
                        mainNode.connectedEdges().addClass('show-label');
                    }
                }
            }
        }
    });
}
