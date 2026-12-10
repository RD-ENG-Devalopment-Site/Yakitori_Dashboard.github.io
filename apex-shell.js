// Only public HTML documents may be opened through the portal.
const publicPages = new Set([
    "index.html",
    "BB Skin 30G R15 Dashboard.html",
    "BB Skin 35G F15 Dashboard.html",
    "BB Skin Dashboard.html",
    "BL23g_All new Idel Prodution time.html",
    "BlockTracker.html",
    "BlockTrackerRecord.html",
    "CycleTime_Throughput_Comment.html",
    "DataRecordingApproval.html",
    "DataRecordingHub.html",
    "MachineBreakdownEventDetail.html",
    "MachineBreakdownEvents.html",
    "MachineBreakdownLog.html",
    "Neck Skin 40G R15 Dashboard.html",
    "ProductionSummaryTop5Focus.html",
    "YakitoriSpeedCost.html",
    "YakitoriSpecSummary.html",
    "ProposedLayout.html",
    "BL23g Dashboard/BL23gM1_Main Dashboard_Yakitori.html",
    "BL23g Dashboard/BL23g_Main Dashboard_Yakitori.html",
    "Gizzard Main Dashboard/GizzardS18_Main DashBoard_Yakitori.html",
    "GizzardR15 Main Dashboard/GizzardR15_Main DashBoard_Yakitori.html",
    "yakitori-machine-3d-viewer/index.html",
    "MachineConfiguration.html"
]);
const base = new URL('.', location.href);
const compact = matchMedia('(max-width: 900px)');
const byId = id => document.getElementById(id);
const menuLinks = () => Array.from(document.querySelectorAll('#appSidebar a[href]'));
function pagePath(url) {
    if (url.origin !== base.origin || url.protocol !== base.protocol || url.host !== base.host ||
        url.username || url.password || !url.pathname.startsWith(base.pathname)) return null;
    try {
        const path = decodeURIComponent(url.pathname.slice(base.pathname.length));
        return publicPages.has(path) ? path : null;
    } catch { return null; }
}
function safeURL(value, root = base) {
    try { return new URL(value, root); } catch { return null; }
}
function navigateClick(event) {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey || link.hasAttribute('download') ||
        link.getAttribute('href').startsWith('#')) return;
    const url = safeURL(link.href);
    if (!url || !pagePath(url)) return;
    event.preventDefault();
    openAppPage(url.href);
}
function highlight(path) {
    let label = path.split('/').pop().replace(/\.html$/i, '').replace(/([a-z])([A-Z])/g,'$1 $2');
    for (const link of menuLinks()) {
        const active = pagePath(new URL(link.href)) === path && !link.getAttribute('href').startsWith('#');
        link.classList.toggle('app-route-active', active);
        if (!active) { link.removeAttribute('aria-current'); continue; }
        link.setAttribute('aria-current', 'page');
        label = link.textContent.trim() || link.title || label;
        const group = link.closest('.sidebar-dropdown');
        if (group && !group.classList.contains('open') && !document.body.classList.contains('sidebar-collapsed'))
            group.previousElementSibling.click();
    }
    byId('currentPage').textContent = path === 'index.html' ? 'Main Summary' : label;
    byId('homeCrumb').hidden = path === 'index.html';
}
function openAppPage(value, options = {}) {
    const url = safeURL(value || 'index.html');
    const path = url && pagePath(url);
    const home = !path || path === 'index.html';
    const route = home ? '' : path + url.search + url.hash;
    const next = new URL(location.href);
    if (route) next.searchParams.set('view', route);
    else next.searchParams.delete('view');
    if (next.href !== location.href) {
        history[options.skipHistory || !path || options.replaceState ? 'replaceState' : 'pushState']({appView:route}, '', next);
    }
    byId('appHomeView').classList.toggle('hidden', !home);
    byId('appPageView').classList.toggle('hidden', home);
    highlight(home ? 'index.html' : path);
    if (compact.matches) setSidebarCollapsed(true);
    byId('menuSearch').value = '';
    byId('menuResults').replaceChildren();
    byId('menuResults').hidden = true;
    byId('menuList').hidden = false;
    const old = byId('appPageFrame');
    if (old.dataset.route !== route) {
        // A new browsing context avoids a second history entry for the iframe.
        const frame = old.cloneNode(false);
        frame.removeAttribute('src');
        frame.dataset.route = route;
        frame.title = byId('currentPage').textContent;
        if (!home) {
            frame.addEventListener('load', () => {
                const doc = frame.contentDocument;
                if (!doc || !frame.isConnected) return;
                // Login, logout and session expiry can redirect inside the frame.
                const actual = new URL(doc.URL);
                const current = pagePath(actual);
                if (current && current !== pagePath(new URL(frame.dataset.route,base))) {
                    const parentURL = new URL(location.href);
                    frame.dataset.route = current + actual.search + actual.hash;
                    parentURL.searchParams.set('view',frame.dataset.route);
                    history.replaceState({appView:frame.dataset.route},'',parentURL);
                    highlight(current);
                }
                doc.addEventListener('click', navigateClick);
                if (doc.title) frame.title = doc.title;
            });
            frame.src = url.href;
        }
        old.replaceWith(frame);
    }
    if (home && dashboardReady && (!lastDashboardRefreshAt || Date.now()-lastDashboardRefreshAt.getTime()>30000))
        renderDashboardData();
}
function initializeAppRouter() {
    const restore = () => openAppPage(new URL(location.href).searchParams.get('view'), {skipHistory:true});
    addEventListener('popstate', restore);
    document.addEventListener('click', navigateClick);
    compact.addEventListener('change', initializeSidebarToggle);
    byId('menuShade').onclick = () => setSidebarCollapsed(true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && compact.matches && !document.body.classList.contains('sidebar-collapsed')) {
            setSidebarCollapsed(true);
            byId('sidebarToggle').focus();
        }
    });
    byId('menuSearch').oninput = e => {
        const q = e.target.value.trim().toLowerCase();
        const results = byId('menuResults');
        results.replaceChildren();
        results.hidden = !q;
        byId('menuList').hidden = !!q;
        if (!q) return;
        for (const link of byId('menuList').querySelectorAll('a[href]')) {
            const name = link.textContent.trim() || link.title;
            if (!pagePath(new URL(link.href)) || !name.toLowerCase().includes(q)) continue;
            const item = document.createElement('a');
            item.href = link.href;
            item.textContent = name;
            results.append(item);
        }
        if (!results.children.length) results.textContent = 'ไม่พบเมนู';
    };
    restore();
}
function csvCell(value) {
    let text = String(value).trim();
    if (/^[=+@-]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"','""') + '"';
}
function exportTable(table, name) {
    const rows = Array.from(table.rows).filter(row => row.getClientRects().length)
        .map(row => Array.from(row.cells).filter(cell => cell.getClientRects().length)
            .map(cell => csvCell(cell.innerText)).join(','));
    const url = URL.createObjectURL(new Blob(['\ufeff',rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = name.replace(/[^\p{L}\p{M}\d ._-]/gu,'_').slice(0,90)+'.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),30000);
}
function initializeTools() {
    const button = byId('toolsToggle'), panel = byId('apexOptions');
    function close() { panel.hidden = true; button.setAttribute('aria-expanded','false'); }
    document.addEventListener('click', e => { if (!byId('apexTools').contains(e.target)) close(); });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !panel.hidden) { close(); button.focus(); }
    });
    button.onclick = () => {
        if (!panel.hidden) return close();
        panel.hidden = false;
        button.setAttribute('aria-expanded','true');
        panel.replaceChildren();
        const home = byId('appPageView').classList.contains('hidden');
        if (home) {
            const note = document.createElement('p');
            note.textContent = 'Main Summary · ประสิทธิภาพ (%) = ผลผลิตต่อคนต่อชั่วโมง ÷ เป้าหมายของสินค้านั้น × 100 โดย 100% หมายถึงได้ตามเป้า';
            panel.append(note);
        }
        const root = home ? byId('appHomeView') : byId('appPageFrame').contentDocument;
        const warning = root?.querySelector('.apex-warning');
        if (warning) panel.append(warning.cloneNode(true));
        const tables = Array.from(root?.querySelectorAll('table') || []).filter(t => t.rows.length && t.getClientRects().length);
        const summary = document.createElement('p');
        summary.textContent = tables.length ? 'ดาวน์โหลด CSV เฉพาะข้อความในตารางที่แสดงในหน้านี้' : 'ไม่มีตารางที่แสดงให้ดาวน์โหลด';
        panel.append(summary);
        tables.forEach((table,i) => {
            const title = table.caption?.innerText || table.getAttribute('aria-label') ||
                table.tHead?.innerText.trim().replace(/\s+/g,' ').slice(0,55) || byId('currentPage').textContent;
            const action = document.createElement('button');
            action.className = 'apex-action';
            action.textContent = (i+1)+'. '+title;
            action.onclick = () => exportTable(table,(warning ? 'SAMPLE-' : '')+byId('currentPage').textContent+'-'+(i+1));
            panel.append(action);
        });
    };
}
