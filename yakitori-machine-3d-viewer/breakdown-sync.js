(function () {
    'use strict';

    let lastGood = null;
    let inFlight = false;
    let timer = null;
    let failures = 0;
    const MACHINES = ['M1', 'M2', 'M3', 'M4'];
    const REFRESH_INTERVAL_MS = 60 * 1000;

    function getMachineCode(record) {
        const station = String(record?.station || '').trim().toUpperCase();
        if (MACHINES.includes(station)) return station;

        const text = [record?.machineArea, record?.machine, record?.conveyorPosition]
            .filter(Boolean)
            .join(' ')
            .toUpperCase();
        const match = text.match(/\bM([1-4])\b/);
        return match ? `M${match[1]}` : '';
    }

    function getEventTime(record) {
        const created = Date.parse(record?.startedAt || record?.updatedAt || record?.createdAt || '');
        if (Number.isFinite(created)) return created;

        const local = Date.parse(`${record?.breakdownDate || ''}T${record?.startTime || '00:00'}`);
        return Number.isFinite(local) ? local : 0;
    }

    function formatEventTime(record) {
        const date = new Date(getEventTime(record));
        if (!Number.isFinite(date.getTime()) || date.getTime() === 0) return '-';
        return date.toLocaleString('th-TH', {
            day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok'
        });
    }

    function normalizeStatus(record) {
        const value = String(record?.breakdownStatus || record?.status || 'Open').trim().toLowerCase();
        if (value === 'closed') return 'closed';
        if (value === 'monitoring') return 'monitoring';
        return value === 'open' ? 'open' : 'unknown';
    }

    async function readBreakdowns() {
        const url = window.YakitoriRuntime.buildApiUrl('MachineBreakdownLog', { action: 'read_breakdown', ts: Date.now() });

        try {
            const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const payload = await response.json();
            if (payload.status !== 'success' || !Array.isArray(payload._records)) throw new Error('Invalid breakdown feed');
            lastGood = { records: payload._records, source: 'Google Sheet', asOf: payload.asOf || new Date().toISOString() };
            failures = 0;
            return { ...lastGood, stale: false };
        } catch (_) {
            failures++;
            return { records: lastGood?.records || [], source: lastGood ? 'ข้อมูลเก่า — อ่านล่าสุดไม่สำเร็จ' : 'อ่านข้อมูลไม่ได้', asOf: lastGood?.asOf, stale: true };
        }
    }

    function latestByMachine(records) {
        const result = Object.fromEntries(MACHINES.map(machine => [machine, null]));
        records.forEach(record => {
            if (record.voidedAt || record.isHistorical === true || record.isHistorical === 'true' || record.isMachineStop === false || record.isMachineFailure === false) return;
            const machine = getMachineCode(record);
            if (!machine) return;
            const current = result[machine];
            const priority = r => !r ? 9 : normalizeStatus(r) === 'open' ? 0 : normalizeStatus(r) === 'monitoring' ? 1 : 2;
            if (!current || priority(record) < priority(current) || (priority(record) === priority(current) && getEventTime(record) > getEventTime(current))) {
                result[machine] = record;
            }
        });
        return result;
    }

    const MACHINE_IDS = { M1: 'YK-101', M2: 'YK-102', M3: 'YK-103', M4: 'YK-104' };
    let stageObserver = null;

    function injectStyles() {
        if (document.getElementById('breakdown-sync-style')) return;
        const style = document.createElement('style');
        style.id = 'breakdown-sync-style';
        style.textContent = `
            .machine-marker.bd-open { background:#cf334f !important; border-color:#ff91a4 !important; box-shadow:0 0 0 3px rgba(241,65,108,.24),0 0 18px rgba(241,65,108,.82) !important; }
            .machine-marker.bd-monitoring { background:#b58000 !important; border-color:#ffe07a !important; box-shadow:0 0 0 3px rgba(255,199,0,.22),0 0 18px rgba(255,199,0,.7) !important; }
            .machine-marker.bd-closed { background:#177a59 !important; border-color:#7bf0be !important; }
            .breakdown-status-panel { width:100%; padding:10px 18px 12px; border:0; border-bottom:1px solid rgba(148,163,184,.12); border-radius:0; background:rgba(13,18,28,.94); color:#e2e8f0; font:12px/1.35 Inter,Segoe UI,Noto Sans Thai,system-ui,sans-serif; }
            .breakdown-status-panel__head { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; }
            .breakdown-status-panel__title { display:flex; align-items:center; gap:10px; min-width:0; }
            .breakdown-status-panel__title strong { font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:#94a3b8; }
            .breakdown-status-panel__meta { color:#64748b; font-size:11px; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
            .breakdown-status-panel__head button { border:0; border-radius:6px; padding:3px 8px; background:transparent; color:#94a3b8; font-size:11px; font-weight:500; cursor:pointer; transition:color .15s,background .15s; }
            .breakdown-status-panel__head button:hover { color:#f8fafc; background:rgba(255,255,255,.06); }
            .breakdown-status-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; }
            .breakdown-status-card { appearance:none; position:relative; width:100%; padding:8px 12px; border:1px solid rgba(148,163,184,.14); border-radius:8px; background:rgba(255,255,255,.025); color:inherit; text-align:left; cursor:pointer; display:grid; gap:3px; transition:border-color .16s,background .16s,transform .16s; }
            .breakdown-status-card:hover { border-color:rgba(148,163,184,.34); background:rgba(255,255,255,.05); }
            .breakdown-status-card.is-selected { border-color:rgba(85,240,167,.58); background:rgba(85,240,167,.07); }
            .breakdown-status-card__top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
            .breakdown-status-card__id { display:inline-flex; align-items:center; gap:7px; font-size:13px; font-weight:700; letter-spacing:-.01em; color:#f8fafc; font-variant-numeric:tabular-nums; }
            .breakdown-status-dot { width:7px; height:7px; border-radius:999px; background:#64748b; flex:none; }
            .breakdown-status-dot.is-running { background:#55f0a7; }
            .breakdown-status-dot.is-idle { background:#38bdf8; }
            .breakdown-status-dot.is-maintenance { background:#fbbf24; }
            .breakdown-status-dot.is-fault { background:#f87171; }
            .breakdown-status-card__detail { display:block; color:#cbd5e1; font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums; }
            .breakdown-status-card em { display:inline-flex; align-items:center; width:fit-content; max-width:100%; padding:2px 7px; border-radius:999px; background:rgba(85,240,167,.1); color:#86efac; font-style:normal; font-size:10px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
            .breakdown-status-card.status-stale em { background:rgba(251,191,36,.14); color:#fde68a; }
            .breakdown-status-card.status-open { border-color:rgba(244,63,94,.42); background:rgba(244,63,94,.08); }
            .breakdown-status-card.status-open.is-selected { border-color:rgba(244,63,94,.75); background:rgba(244,63,94,.13); }
            .breakdown-status-card.status-open em { background:rgba(244,63,94,.2); color:#fda4af; }
            .breakdown-status-card.status-monitoring { border-color:rgba(251,191,36,.36); }
            .breakdown-status-card.status-monitoring em { background:rgba(251,191,36,.18); color:#fde68a; }
            .breakdown-status-card.status-closed em { background:rgba(85,240,167,.12); color:#86efac; }
            @media (max-width: 900px) { .breakdown-status-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } .breakdown-status-panel { padding:10px 12px; } }
        `;
        document.head.appendChild(style);
    }

    function statusLabel(status) {
        return { open: 'Breakdown เปิดอยู่', monitoring: 'ทดลองเดิน/เฝ้าติดตาม', closed: 'ปิดงานแล้ว' }[status] || 'สถานะไม่ทราบ';
    }

    function syncSelectionAndDots() {
        const stage = document.querySelector('.viewer-stage');
        const selectedId = stage?.dataset.selectedMachine || '';
        const markers = new Map();
        document.querySelectorAll('.machine-marker').forEach(marker => {
            const code = String(marker.textContent || '').trim().toUpperCase();
            if (MACHINES.includes(code)) markers.set(code, marker);
        });
        document.querySelectorAll('.breakdown-status-card').forEach(card => {
            const machine = card.dataset.breakdownMachine;
            card.classList.toggle('is-selected', MACHINE_IDS[machine] === selectedId);
            const dot = card.querySelector('.breakdown-status-dot');
            const marker = markers.get(machine);
            if (dot && marker) {
                dot.className = 'breakdown-status-dot';
                for (const st of ['running', 'idle', 'maintenance', 'fault']) {
                    if (marker.classList.contains('is-status-' + st)) dot.classList.add('is-' + st);
                }
            }
        });
    }

    function observeStage() {
        const stage = document.querySelector('.viewer-stage');
        if (!stage || stageObserver) return;
        stageObserver = new MutationObserver(syncSelectionAndDots);
        stageObserver.observe(stage, { attributes: true, attributeFilter: ['data-selected-machine', 'class'], subtree: true, childList: true });
    }

    function decorateMarkers(latest) {
        document.querySelectorAll('.machine-marker').forEach(marker => {
            const machine = String(marker.textContent || '').trim().toUpperCase();
            if (!MACHINES.includes(machine)) return;
            marker.classList.remove('bd-open', 'bd-monitoring', 'bd-closed');
            const record = latest[machine];
            if (!record) {
                delete marker.dataset.breakdownStatus;
                marker.title = `${machine}: ไม่มีรายการ Breakdown`;
                return;
            }
            const status = normalizeStatus(record);
            marker.dataset.breakdownStatus = status;
            marker.title = `${machine}: ${statusLabel(status)} — ${record.symptom || record.rootCause || record.eventType || 'Breakdown'}`;
        });
        syncSelectionAndDots();
    }

    function selectMachine(machine) {
        const buttons = Array.from(document.querySelectorAll('.machine-marker'));
        const marker = buttons.find(button => String(button.textContent || '').trim().toUpperCase() === machine);
        if (marker) {
            marker.click();
            return;
        }
        const select = document.querySelector('.machine-select');
        const id = MACHINE_IDS[machine];
        if (select && id) {
            const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
            if (setter) setter.call(select, id);
            else select.value = id;
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    function renderPanel(latest, source, stale, asOf) {
        const host = document.getElementById('breakdown-strip-host') || document.querySelector('.viewer-stage');
        if (!host) return;
        let panel = document.getElementById('breakdown-status-panel');
        if (!panel) {
            panel = document.createElement('section');
            panel.id = 'breakdown-status-panel';
            panel.className = 'breakdown-status-panel';
            host.appendChild(panel);
        } else if (panel.parentElement !== host) {
            host.appendChild(panel);
        }

        panel.replaceChildren();
        const node = (tag, text, className) => { const el = document.createElement(tag); el.textContent = text; if (className) el.className = className; return el; };
        const head = node('div', '', 'breakdown-status-panel__head');
        const titleWrap = node('div', '', 'breakdown-status-panel__title');
        titleWrap.appendChild(node('strong', 'เครื่องจักร & สถานะ Breakdown'));
        const metaText = source + (asOf ? ' · ' + new Date(asOf).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) : '');
        titleWrap.appendChild(node('span', metaText, 'breakdown-status-panel__meta'));
        head.appendChild(titleWrap);
        const retry = node('button', 'รีเฟรช'); retry.type = 'button'; retry.id = 'breakdown-refresh'; retry.addEventListener('click', refresh); head.appendChild(retry);
        panel.appendChild(head);

        const grid = node('div', '', 'breakdown-status-grid');
        MACHINES.forEach(machine => {
            const record = latest[machine];
            const status = record ? normalizeStatus(record) : (stale ? 'stale' : 'none');
            const button = node('button', '', 'breakdown-status-card status-' + status); button.type = 'button'; button.dataset.breakdownMachine = machine;
            const top = node('div', '', 'breakdown-status-card__top');
            const idWrap = node('span', '', 'breakdown-status-card__id');
            idWrap.appendChild(node('span', '', 'breakdown-status-dot'));
            idWrap.appendChild(document.createTextNode(machine));
            top.appendChild(idWrap);
            top.appendChild(node('em', record ? statusLabel(status) : (stale ? 'ข้อมูลเก่า' : 'ปกติ')));
            button.appendChild(top);
            if (record) {
                button.appendChild(node('span', (record.symptom || record.rootCause || record.eventType || 'Breakdown') + ' · ' + formatEventTime(record), 'breakdown-status-card__detail'));
            }
            button.addEventListener('click', () => selectMachine(machine));
            grid.appendChild(button);
        });
        panel.appendChild(grid);
        observeStage();
        syncSelectionAndDots();
    }

    async function refresh() {
        if (inFlight || document.hidden) return;
        inFlight = true;
        try {
            const { records, source, stale, asOf } = await readBreakdowns();
            const latest = latestByMachine(records);
            renderPanel(latest, source, stale, asOf);
            decorateMarkers(latest);
        } finally {
            inFlight = false;
            clearTimeout(timer);
            if (!document.hidden) timer = window.setTimeout(refresh, REFRESH_INTERVAL_MS * Math.min(4, Math.pow(2, failures)));
        }
    }

    function start() {
        injectStyles();
        refresh();
        document.addEventListener('visibilitychange', () => { clearTimeout(timer); if (!document.hidden) refresh(); });
        window.addEventListener('pagehide', () => clearTimeout(timer));
    }

    window.addEventListener('load', start, { once: true });
})();
