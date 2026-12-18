const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyyAfDeE-dM6fRXXH3VkKti6Qux2aO-E4oYroaoyMgNiRNXEuJhg7PcobO7NfGhnohItw/exec';

let masterList = {};
let masterWorkers = [];
let allDepartments = [];
let step1Data = [];
let step2Data = [];
let step3Data = []; // Tech mapping
let step4Data = []; // Final comparison
let currentUploadedFileName = "accounts_summary.xlsx";
let gasApiVersion = 1;

let _activeLoadingState = null;

function setLoadingProgress(pct, etaLabel, baseLabel, stepNote) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const wrap = document.getElementById('loadingProgressWrap');
    const fill = document.getElementById('loadingProgressFill');
    const meta = document.getElementById('loadingProgressMeta');
    if (wrap) wrap.classList.remove('hidden');
    if (fill) fill.style.transform = `scaleX(${clamped / 100})`;
    const parts = [`${clamped}%`];
    if (stepNote) parts.push(stepNote);
    if (etaLabel) parts.push(etaLabel);
    const suffix = parts.join(' · ');
    if (meta) meta.textContent = suffix;
    if (baseLabel) {
        const textEl = document.getElementById('loadingText');
        if (textEl) textEl.textContent = `${baseLabel} (${suffix})`;
    }
}

function resetLoadingProgress() {
    const wrap = document.getElementById('loadingProgressWrap');
    const fill = document.getElementById('loadingProgressFill');
    const meta = document.getElementById('loadingProgressMeta');
    if (wrap) wrap.classList.add('hidden');
    if (fill) fill.style.transform = 'scaleX(0)';
    if (meta) meta.textContent = '0% · Estimating time...';
}

function formatEtaSeconds(totalSec) {
    const secs = Math.max(1, Math.ceil(totalSec));
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function getLoadingOperationMeta(rawLabel) {
    const clean = String(rawLabel || 'Loading data...').replace(/\s*\(\d+%.*?\)$/, '').trim() || 'Loading data...';
    const lower = clean.toLowerCase();
    let opKey = 'load';
    let defaultMs = 3500;
    if (lower.includes('accounts comments')) { opKey = 'acc_comments'; defaultMs = 6000; }
    else if (lower.includes('syncing previous')) { opKey = 'sync_history'; defaultMs = 10000; }
    else if (lower.includes('sts sheets') || lower.includes('comparison')) { opKey = 'compare_sts'; defaultMs = 7000; }
    else if (lower.includes('saving payroll')) { opKey = 'save_payroll'; defaultMs = 5500; }
    else if (lower.includes('payroll')) { opKey = 'load_payroll'; defaultMs = 5500; }
    else if (lower.includes('status')) { opKey = 'status'; defaultMs = 4500; }
    else if (lower.includes('verify')) { opKey = 'verify'; defaultMs = 5000; }
    else if (lower.includes('step 3') || lower.includes('step 4')) { opKey = 'save_history'; defaultMs = 4500; }
    else if (lower.includes('saving')) { opKey = 'save'; defaultMs = 4000; }
    else if (lower.includes('history') || lower.includes('saved record')) { opKey = 'history'; defaultMs = 4000; }
    else if (lower.includes('excel')) { opKey = 'excel'; defaultMs = 2500; }
    else if (lower.includes('unlock') || lower.includes('password') || lower.includes('email') || lower.includes('authenticat') || lower.includes('credential')) { opKey = 'action'; defaultMs = 2500; }
    return { clean, opKey, defaultMs };
}

function getStoredLoadingEtaMs(opKey, fallbackMs) {
    try {
        const raw = localStorage.getItem('mse_loading_eta_hist');
        if (raw) {
            const map = JSON.parse(raw);
            if (map && Number(map[opKey]) >= 800) return Number(map[opKey]);
        }
    } catch (e) {}
    return fallbackMs;
}

function recordLoadingEtaMs(opKey, elapsedMs) {
    if (!opKey || !Number.isFinite(elapsedMs) || elapsedMs < 400) return;
    const capped = Math.min(120000, Math.max(800, Math.round(elapsedMs)));
    try {
        let map = {};
        const raw = localStorage.getItem('mse_loading_eta_hist');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') map = parsed;
        }
        const prev = Number(map[opKey]) || 0;
        map[opKey] = prev > 0 ? Math.round(prev * 0.6 + capped * 0.4) : capped;
        const keys = Object.keys(map);
        if (keys.length > 25) delete map[keys[0]];
        localStorage.setItem('mse_loading_eta_hist', JSON.stringify(map));
    } catch (e) {}
}

function stopActiveLoadingTimer(recordSample) {
    if (!_activeLoadingState) return;
    if (_activeLoadingState.timerId) clearInterval(_activeLoadingState.timerId);
    if (recordSample && !_activeLoadingState.managed) {
        recordLoadingEtaMs(_activeLoadingState.opKey, Date.now() - _activeLoadingState.startMs);
    }
    _activeLoadingState = null;
}

function startTimedLoadingProgress(baseLabel, estimatedTotalMs, options) {
    const opts = options || {};
    stopActiveLoadingTimer(false);
    const meta = getLoadingOperationMeta(baseLabel);
    const estMs = Math.max(1200, Number(estimatedTotalMs) || getStoredLoadingEtaMs(meta.opKey, meta.defaultMs));
    const startMs = Date.now();
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.classList.remove('hidden');

    setLoadingProgress(0, `Est. ~${formatEtaSeconds(estMs / 1000)} left`, meta.clean);

    const timerId = setInterval(() => {
        const elapsedMs = Date.now() - startMs;
        let pct;
        let etaText;
        if (elapsedMs <= estMs * 0.92) {
            pct = Math.min(92, Math.max(1, Math.round((elapsedMs / estMs) * 100)));
            etaText = `~${formatEtaSeconds((estMs - elapsedMs) / 1000)} left`;
        } else {
            const overMs = elapsedMs - estMs * 0.92;
            pct = Math.min(98, 92 + Math.floor(6 * (1 - Math.exp(-overMs / 6000))));
            etaText = 'Almost done...';
        }
        setLoadingProgress(pct, etaText, meta.clean);
    }, 200);

    _activeLoadingState = {
        baseLabel: meta.clean,
        opKey: meta.opKey,
        startMs,
        timerId,
        managed: !!opts.managed
    };
    return _activeLoadingState;
}

function startBatchLoadingProgress(baseLabel, totalBatches) {
    const total = Math.max(1, Number(totalBatches) || 1);
    const meta = getLoadingOperationMeta(baseLabel);
    const storedTotalMs = getStoredLoadingEtaMs(meta.opKey, Math.max(3000, total * 900));
    let completed = 0;
    const startMs = Date.now();
    stopActiveLoadingTimer(false);
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.classList.remove('hidden');

    const render = () => {
        const elapsedMs = Date.now() - startMs;
        let pct;
        let etaText;
        if (completed <= 0) {
            const firstTargetMs = Math.max(1000, storedTotalMs / total);
            const maxBeforeFirst = Math.min(90, Math.max(8, Math.round((1 / total) * 85)));
            pct = elapsedMs < 300 ? 0 : Math.min(maxBeforeFirst, Math.max(1, Math.round((elapsedMs / firstTargetMs) * maxBeforeFirst)));
            const remSec = Math.max(1, (storedTotalMs - elapsedMs) / 1000);
            etaText = pct === 0 ? `Est. ~${formatEtaSeconds(remSec)} left` : `~${formatEtaSeconds(remSec)} left`;
        } else if (completed >= total) {
            pct = 100;
            etaText = 'Complete';
        } else {
            const exactPct = (completed / total) * 100;
            const avgBatchMs = elapsedMs / completed;
            const nextCapPct = Math.min(98, ((completed + 0.85) / total) * 100);
            const estCurrentBatchElapsed = Math.max(0, elapsedMs - (completed * avgBatchMs * 0.92));
            const frac = Math.min(0.85, estCurrentBatchElapsed / Math.max(600, avgBatchMs));
            pct = Math.min(Math.round(nextCapPct), Math.max(Math.round(exactPct), Math.round(((completed + frac) / total) * 100)));
            etaText = `~${formatEtaSeconds(Math.max(1, (avgBatchMs * (total - completed)) / 1000))} left`;
        }
        setLoadingProgress(pct, etaText, meta.clean, total > 1 ? `${completed}/${total}` : '');
    };

    render();
    const timerId = setInterval(render, 200);
    _activeLoadingState = { baseLabel: meta.clean, opKey: meta.opKey, startMs, timerId, managed: true };

    return {
        advance(doneCount) {
            completed = Math.max(completed, Math.min(total, Number(doneCount) || 0));
            render();
        },
        finish(success) {
            stopActiveLoadingTimer(false);
            const elapsedMs = Date.now() - startMs;
            if (success && elapsedMs >= 400) recordLoadingEtaMs(meta.opKey, elapsedMs);
            if (success) {
                completed = total;
                render();
            }
        }
    };
}

function startAccountsCommentProgress(dept, rowCount, perWorkerStats) {
    const baseLabel = 'Fetching & updating Accounts Comments...';
    const isAll = !dept || dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS';
    const activeDepts = isAll
        ? (allDepartments || []).filter(d => d !== 'Admin ID' && !d.toLowerCase().includes('accounts'))
        : [dept];
    const unitCount = 1 + Math.max(1, activeDepts.length || Math.ceil(Object.keys(perWorkerStats || {}).length / 4));
    let msPerUnit = 0;
    try { msPerUnit = parseFloat(localStorage.getItem('accCommentsSyncMsPerUnit')) || 0; } catch (e) {}
    const defaultMs = 2200 + (unitCount - 1) * 1400 + Math.min(6000, Math.round((rowCount || 0) * 3));
    const estimatedTotalMs = Math.max(3500, msPerUnit > 0 ? Math.round(msPerUnit * unitCount + Math.min(4000, (rowCount || 0) * 2)) : defaultMs);

    const state = startTimedLoadingProgress(baseLabel, estimatedTotalMs, { managed: true });
    return {
        finish(success) {
            stopActiveLoadingTimer(false);
            const elapsedMs = Date.now() - state.startMs;
            if (success && elapsedMs >= 800 && unitCount > 0) {
                const sampleRate = elapsedMs / unitCount;
                const blended = msPerUnit > 0 ? Math.round(msPerUnit * 0.6 + sampleRate * 0.4) : Math.round(sampleRate);
                try { localStorage.setItem('accCommentsSyncMsPerUnit', String(blended)); } catch (e) {}
            }
            if (success) setLoadingProgress(100, 'Complete', baseLabel);
            showLoading(false);
        }
    };
}

function showLoading(show, txt, options) {
    const overlay = document.getElementById('loadingOverlay');
    if (!show) {
        stopActiveLoadingTimer(true);
        if (overlay) overlay.classList.add('hidden');
        resetLoadingProgress();
        return;
    }
    const opts = options || {};
    const label = (typeof show === 'string' ? show : txt) || 'Loading data...';
    if (opts.skipAutoProgress) {
        const textEl = document.getElementById('loadingText');
        if (textEl) textEl.textContent = label;
        if (overlay) overlay.classList.remove('hidden');
        return;
    }
    const meta = getLoadingOperationMeta(label);
    if (_activeLoadingState && !_activeLoadingState.managed && _activeLoadingState.baseLabel === meta.clean) {
        if (overlay) overlay.classList.remove('hidden');
        return;
    }
    startTimedLoadingProgress(meta.clean, getStoredLoadingEtaMs(meta.opKey, meta.defaultMs), { managed: false });
}

function switchSection(sectionId) {
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.getElementById(sectionId).classList.add('active');
}

async function attemptLogin() {
    const id = document.getElementById('loginUserId').value.trim();
    const pwd = document.getElementById('loginPassword').value;

    if (!id || !pwd) return alert('Enter ID and Password');

    showLoading(true, 'Authenticating Accounts user...');
    try {
        const res = await fetch(`${SCRIPT_URL}?action=getAccountsData`);
        const result = await res.json();

        if (result.status === 'success') {
            if (result.apiVersion) gasApiVersion = Math.max(gasApiVersion, Number(result.apiVersion) || 1);
            const users = result.data;
            const validUser = users.find(u => u.id === id && u.password === pwd);
            if (validUser) {
                masterList = result.masterList || {};
                // Extract all worker names from master list for autocomplete/matching
                masterWorkers = [];
                allDepartments = Object.keys(masterList);
                allDepartments.forEach(dept => {
                    if (dept.toLowerCase().includes('accounts')) return;
                    masterList[dept].forEach(w => {
                        masterWorkers.push({ name: w.name || w, dept: dept });
                    });
                });

                populateDropdowns();
                document.getElementById('headerActions').classList.remove('hidden');
                showDashboard();
            } else {
                alert('Invalid Credentials or User not authorized for Accounts Portal.');
            }
        } else {
            alert('Error connecting to server.');
        }
    } catch (e) {
        alert('Network error.');
    }
    showLoading(false);
}

function populateDropdowns() {
    const sourceDepts = (Array.isArray(allDepartments) && allDepartments.length > 0)
        ? allDepartments
        : Object.keys((typeof masterList !== 'undefined' && masterList && Object.keys(masterList).length ? masterList : masterWorkerList) || {});
    const validDepts = sourceDepts.filter(d => d && d !== 'Admin ID' && !d.toLowerCase().includes('admin') && !d.toLowerCase().includes('accounts'));

    const deptSelects = [document.getElementById('summaryDept'), document.getElementById('histDept')];
    deptSelects.forEach(select => {
        if (!select) return;
        const prevVal = select.value;
        select.innerHTML = '<option value="">Select Dept</option><option value="ALL DEPARTMENT">ALL DEPARTMENT</option>';
        validDepts.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            select.appendChild(opt);
        });
        if (prevVal && Array.from(select.options).some(o => o.value === prevVal)) {
            select.value = prevVal;
        } else {
            select.value = 'ALL DEPARTMENT';
        }
    });

    const summaryDept = document.getElementById('summaryDept');
    if (summaryDept) {
        summaryDept.onchange = function () {
            const dept = this.value;
            const nameSelect = document.getElementById('summaryName');
            if (nameSelect) {
                nameSelect.innerHTML = '<option value="All">All Workers</option>';
                if (dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS') {
                    const allWorkers = [];
                    allDepartments.forEach(d => {
                        if (d !== 'Admin ID' && !d.toLowerCase().includes('accounts')) {
                            const list = (typeof masterList !== 'undefined' ? masterList[d] : null) || (typeof masterWorkerList !== 'undefined' ? masterWorkerList[d] : null) || [];
                            list.forEach(w => {
                                const workerName = w.name || w;
                                if (!allWorkers.includes(workerName)) allWorkers.push(workerName);
                            });
                        }
                    });
                    allWorkers.sort().forEach(workerName => {
                        const opt = document.createElement('option');
                        opt.value = workerName;
                        opt.textContent = workerName;
                        nameSelect.appendChild(opt);
                    });
                } else if (dept) {
                    const list = (typeof masterList !== 'undefined' ? masterList[dept] : null) || (typeof masterWorkerList !== 'undefined' ? masterWorkerList[dept] : null) || [];
                    list.forEach(w => {
                        const workerName = w.name || w;
                        const opt = document.createElement('option');
                        opt.value = workerName;
                        opt.textContent = workerName;
                        nameSelect.appendChild(opt);
                    });
                }
            }
            if (typeof selectSummaryWorker === 'function') {
                selectSummaryWorker('All');
            }
            renderStep4Table();
        };
    }

    const yearSelects = [document.getElementById('summaryYear'), document.getElementById('histYear')];
    const currentYear = new Date().getFullYear();
    yearSelects.forEach(select => {
        if (!select) return;
        const prevVal = select.value;
        select.innerHTML = '';
        for (let y = currentYear - 2; y <= currentYear + 3; y++) {
            const opt = document.createElement('option');
            opt.value = String(y);
            opt.textContent = String(y);
            select.appendChild(opt);
        }
        if (prevVal && Array.from(select.options).some(o => o.value === prevVal)) {
            select.value = prevVal;
        } else {
            select.value = String(currentYear);
        }
    });

    const monthSelects = [document.getElementById('histMonth')];
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    monthSelects.forEach(select => {
        if (!select) return;
        const prevMonth = select.value;
        select.innerHTML = '';
        months.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m;
            opt.textContent = m;
            select.appendChild(opt);
        });
        if (prevMonth && months.includes(prevMonth)) {
            select.value = prevMonth;
        } else {
            select.value = months[new Date().getMonth()];
        }
    });
}

function showDashboard() { switchSection('dashboardSection'); }
function logout() { document.getElementById('headerActions').classList.add('hidden'); switchSection('loginSection'); }
function startNewUpload() {
    switchSection('wizardSection');
    if (step3Data && step3Data.length > 0) {
        goToStep(3);
    } else if (step2Data && step2Data.length > 0) {
        goToStep(2);
    } else {
        goToStep(1);
    }
}
function showHistory() {
    const hDept = document.getElementById('histDept');
    const hYear = document.getElementById('histYear');
    if ((hDept && hDept.options.length <= 1) || (hYear && hYear.options.length === 0)) {
        populateDropdowns();
    }
    switchSection('historySection');
    loadHistory();
}

// --- WIZARD NAVIGATION ---
function goToStep(step) {
    if (step === 4) {
        const sDept = document.getElementById('summaryDept');
        const sYear = document.getElementById('summaryYear');
        if ((sDept && sDept.options.length <= 1) || (sYear && sYear.options.length === 0)) {
            populateDropdowns();
        }
    }
    document.querySelectorAll('.wizard-content').forEach(c => c.classList.add('hidden'));
    document.getElementById(`step${step}Content`).classList.remove('hidden');

    document.querySelectorAll('.step').forEach((s, idx) => {
        s.classList.remove('active', 'completed');
        if (idx + 1 < step) s.classList.add('completed');
        if (idx + 1 === step) s.classList.add('active');
    });
}
function proceedToStep2() { generateStep2Data(); goToStep(2); }
function proceedToStep3() {
    const currentSelections = getCurrentStep3Selections();
    generateStep3Data(currentSelections);
    goToStep(3);
}
function proceedToStep4() { goToStep(4); }

let selectedFiles = [];

function handleFileSelect(event) {
    const files = event.target.files;
    for (let i = 0; i < files.length; i++) {
        if (!selectedFiles.some(f => f.name === files[i].name)) {
            selectedFiles.push(files[i]);
        }
    }
    renderFileList();
    event.target.value = ''; // Reset input to allow selecting the same file again if removed
}

function renderFileList() {
    const list = document.getElementById('fileList');
    if (!list) return;
    list.innerHTML = '';
    selectedFiles.forEach((file, index) => {
        const item = document.createElement('div');
        item.style.display = 'flex';
        item.style.alignItems = 'center';
        item.style.gap = '10px';
        item.style.padding = '6px 12px';
        item.style.background = 'var(--bg-secondary)';
        item.style.borderRadius = '20px';
        item.style.border = '1px solid var(--border-color)';

        item.innerHTML = `
            <span style="font-size: 0.85rem; font-weight: 500; color: var(--text-primary);">${file.name}</span>
            <button onclick="removeFile(${index})" style="background: none; border: none; color: var(--accent-red); font-weight: bold; cursor: pointer; padding: 0 5px;" title="Remove this file">X</button>
        `;
        list.appendChild(item);
    });
}

function removeFile(index) {
    selectedFiles.splice(index, 1);
    renderFileList();
}

function clearUpload() {
    selectedFiles = [];
    renderFileList();
    document.getElementById('excelFile').value = '';
    currentUploadedFileName = "accounts_summary.xlsx";
    step1Data = [];
    step2Data = [];
    step3Data = [];
    step4Data = [];

    if (isFullscreen) toggleFullscreen();

    // Hide Step 1 Preview and clear table
    const preview = document.getElementById('step1Preview');
    if (preview) preview.classList.add('hidden');
    const tbody = document.querySelector('#step1Table tbody');
    if (tbody) tbody.innerHTML = '';

    // Reset to Step 1
    goToStep(1);
}

// --- EXCEL PROCESSING (Step 1) ---
async function processExcelUpload() {
    if (selectedFiles.length === 0) return alert('Please select at least one .xlsx file');

    currentUploadedFileName = selectedFiles.map(f => f.name).join(', ');
    if (currentUploadedFileName.length > 50) {
        currentUploadedFileName = selectedFiles.length + " files selected";
    }

    const rules = {
        'D.NO': ['TIMESHEET D NUMBER', 'D NO', 'D NO.'],
        'TIME SHEET NUMBER': ['TIME SHEET NUMBER', 'TIME SHEET NO', 'TIME SHEET NO.'],
        'DATE': ['DATE'],
        'CLIENT NAME': ['CLIENT NAME', 'CLIENT'],
        'QC NAME': ['QC NAME', 'PROJECT NAME/QC'],
        'LOCATION': ['LOCATION', 'SITE LOCATION'],
        'TEST METHOD': ['TEST METHOD'],
        'NUMBER OF MACHINE': ['NUMBER OF MACHINE', 'NUMOER OF MACHINE'],
        'LEADER': ['LEADER', 'TESTED BY TECHNICIAN 1'],
        'TECH #02': ['TECH #02', 'TESTED BY TECHNICIAN 2'],
        'TECH #03': ['TECH #03', 'TESTED BY TECHNICIAN 3'],
        'TECH #04': ['TECH #04', 'TESTED BY TECHNICIAN 4']
    };

    showLoading(true, 'Processing Excel files...');
    step1Data = [];

    const readExcelFile = (file) => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array', cellDates: true, dateNF: 'dd-mmm-yy' });
                    resolve(extractAllSheetsFromWorkbook(workbook, rules));
                } catch (err) {
                    reject(err);
                }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        });
    };

    try {
        for (let i = 0; i < selectedFiles.length; i++) {
            const extractedData = await readExcelFile(selectedFiles[i]);
            step1Data = step1Data.concat(extractedData);
        }

        renderStep1Table();
        document.getElementById('step1Preview').classList.remove('hidden');
        if (typeof showToast === 'function') {
            if (step1Data.length === 0) {
                showToast('No matching timesheet data found in the uploaded sheets.', 'info');
            } else {
                showToast(`Processed ${step1Data.length} rows from uploaded sheet(s)!`, 'success');
            }
        }
    } catch (err) {
        alert('Error processing file: ' + err.message + '\nMake sure the files are valid Excel files and not protected.');
        console.error(err);
    } finally {
        showLoading(false);
    }
}

function extractAllSheetsFromWorkbook(workbook, mappingRules) {
    const combined = [];
    const sheetNames = (workbook && Array.isArray(workbook.SheetNames)) ? workbook.SheetNames : [];
    sheetNames.forEach(sheetName => {
        const sheet = workbook.Sheets ? workbook.Sheets[sheetName] : null;
        if (!sheet) return;
        const sheetRows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
        const extracted = extractData(sheetRows, mappingRules);
        if (extracted.length > 0) {
            combined.push(...extracted);
        }
    });
    return combined;
}

function normalizeHeader(h) {
    if (!h) return '';
    return h.toString().toUpperCase().replace(/[\n\r]/g, ' ').replace(/\s+/g, ' ').trim();
}

function findColIndex(headers, possibleNames) {
    for (let i = 0; i < headers.length; i++) {
        const norm = normalizeHeader(headers[i]);
        if (possibleNames.includes(norm)) return i;
    }
    return -1;
}

function extractData(sheetData, mappingRules) {
    if (!sheetData || sheetData.length === 0) return [];

    let bestRowIdx = -1;
    let bestMatchCount = 0;
    let bestMappings = {};

    // Search the first 20 rows for the header row
    for (let r = 0; r < Math.min(sheetData.length, 20); r++) {
        const headers = sheetData[r] || [];
        let matchCount = 0;
        let mappings = {};
        for (const [targetCol, possibleNames] of Object.entries(mappingRules)) {
            const idx = findColIndex(headers, possibleNames);
            mappings[targetCol] = idx;
            if (idx >= 0) matchCount++;
        }
        if (matchCount > bestMatchCount) {
            bestMatchCount = matchCount;
            bestRowIdx = r;
            bestMappings = mappings;
        }
    }

    if (bestRowIdx === -1 || bestMatchCount < 2) return []; // Headers not found

    const result = [];
    for (let i = bestRowIdx + 1; i < sheetData.length; i++) {
        const row = sheetData[i] || [];
        let isEmpty = true;
        let rowData = {};
        for (const targetCol of Object.keys(mappingRules)) {
            const idx = bestMappings[targetCol];
            const val = idx >= 0 ? row[idx] : '';
            rowData[targetCol] = val;
            if (val !== '' && val !== null && val !== undefined) isEmpty = false;
        }
        if (!isEmpty) result.push(rowData);
    }
    return result;
}

function combineSheets(...sheetsList) {
    const rules = {
        'D.NO': ['TIMESHEET D NUMBER', 'D NO', 'D NO.'],
        'TIME SHEET NUMBER': ['TIME SHEET NUMBER', 'TIME SHEET NO', 'TIME SHEET NO.'],
        'DATE': ['DATE'],
        'CLIENT NAME': ['CLIENT NAME', 'CLIENT'],
        'QC NAME': ['QC NAME', 'PROJECT NAME/QC'],
        'LOCATION': ['LOCATION', 'SITE LOCATION'],
        'TEST METHOD': ['TEST METHOD'],
        'NUMBER OF MACHINE': ['NUMBER OF MACHINE', 'NUMOER OF MACHINE'],
        'LEADER': ['LEADER', 'TESTED BY TECHNICIAN 1'],
        'TECH #02': ['TECH #02', 'TESTED BY TECHNICIAN 2'],
        'TECH #03': ['TECH #03', 'TESTED BY TECHNICIAN 3'],
        'TECH #04': ['TECH #04', 'TESTED BY TECHNICIAN 4']
    };

    step1Data = sheetsList.reduce((acc, sheetRows) => acc.concat(extractData(sheetRows, rules)), []);
    renderStep1Table();
    document.getElementById('step1Preview').classList.remove('hidden');
}

function renderStep1Table() {
    const thead = document.querySelector('#step1Table thead tr');
    const tbody = document.querySelector('#step1Table tbody');
    thead.innerHTML = ''; tbody.innerHTML = '';

    const cols = ['D.NO', 'TIME SHEET NUMBER', 'DATE', 'CLIENT NAME', 'QC NAME', 'LOCATION', 'TEST METHOD', 'NUMBER OF MACHINE', 'LEADER', 'TECH #02', 'TECH #03', 'TECH #04'];
    cols.forEach(c => {
        const th = document.createElement('th');
        th.textContent = c;
        thead.appendChild(th);
    });

    const fragment = document.createDocumentFragment();
    step1Data.forEach(row => {
        const tr = document.createElement('tr');
        cols.forEach(c => {
            const td = document.createElement('td');
            td.textContent = row[c] || '';
            tr.appendChild(td);
        });
        fragment.appendChild(tr);
    });
    tbody.appendChild(fragment);
}

// --- STEP 2: UNPIVOT ---
function generateStep2Data() {
    step2Data = [];
    const baseCols = ['D.NO', 'TIME SHEET NUMBER', 'DATE', 'CLIENT NAME', 'QC NAME', 'LOCATION', 'TEST METHOD', 'NUMBER OF MACHINE'];
    const techCols = ['LEADER', 'TECH #02', 'TECH #03', 'TECH #04'];

    step1Data.forEach(row => {
        techCols.forEach(tc => {
            if (row[tc] && row[tc].toString().trim() !== '') {
                const newRow = {};
                baseCols.forEach(bc => newRow[bc] = row[bc]);
                newRow['TECH'] = row[tc].toString().trim();
                newRow['TECH TYPE'] = tc;
                step2Data.push(newRow);
            }
        });
    });

    renderStep2Table();
}

function renderStep2Table() {
    const thead = document.querySelector('#step2Table thead tr');
    const tbody = document.querySelector('#step2Table tbody');
    thead.innerHTML = ''; tbody.innerHTML = '';

    const cols = ['D.NO', 'TIME SHEET NUMBER', 'DATE', 'CLIENT NAME', 'QC NAME', 'LOCATION', 'TEST METHOD', 'NUMBER OF MACHINE', 'TECH', 'TECH TYPE'];
    cols.forEach(c => {
        const th = document.createElement('th'); th.textContent = c; thead.appendChild(th);
    });

    step2Data.forEach(row => {
        const tr = document.createElement('tr');
        cols.forEach(c => {
            const td = document.createElement('td'); td.textContent = row[c] || ''; tr.appendChild(td);
        });
        tbody.appendChild(tr);
    });
}

// --- STEP 3: TECH MATCHING & UNDO/REDO ---
let step3UndoStack = [];
let step3RedoStack = [];

function getCurrentStep3Selections() {
    const selections = {};
    document.querySelectorAll('#step3Table [data-tech]').forEach(el => {
        if (el.dataset.tech && !selections[el.dataset.tech]) {
            if (el.tagName === 'SELECT') {
                selections[el.dataset.tech] = el.value.replace(/\s*\(\d+%\s*match\)$/i, '').trim();
            } else if (el.tagName === 'INPUT') {
                const val = el.dataset.workerName || el.value.replace(/\s*\(\d+%\s*match\)$/i, '').trim();
                selections[el.dataset.tech] = val;
            }
        }
    });
    return selections;
}

function saveStep3CurrentStateToUndo(actionName = 'Action') {
    const state = {
        step2Data: JSON.parse(JSON.stringify(step2Data)),
        selections: getCurrentStep3Selections(),
        actionName: actionName
    };
    step3UndoStack.push(state);
    if (step3UndoStack.length > 50) step3UndoStack.shift();
    step3RedoStack = [];
    updateStep3UndoRedoButtons();
}

function saveStep3StateDirect(state) {
    step3UndoStack.push(state);
    if (step3UndoStack.length > 50) step3UndoStack.shift();
    step3RedoStack = [];
    updateStep3UndoRedoButtons();
}

function undoStep3() {
    if (step3UndoStack.length === 0) return;

    const currentState = {
        step2Data: JSON.parse(JSON.stringify(step2Data)),
        selections: getCurrentStep3Selections(),
        actionName: 'Current State'
    };
    step3RedoStack.push(currentState);

    const prevState = step3UndoStack.pop();
    step2Data = JSON.parse(JSON.stringify(prevState.step2Data));
    generateStep3Data(prevState.selections);
    updateStep3UndoRedoButtons();

    if (typeof showToast === 'function') {
        showToast(`Undo: Reverted ${prevState.actionName || 'change'}. Data restored!`, 'info');
    }
}

function redoStep3() {
    if (step3RedoStack.length === 0) return;

    const currentState = {
        step2Data: JSON.parse(JSON.stringify(step2Data)),
        selections: getCurrentStep3Selections(),
        actionName: 'Current State'
    };
    step3UndoStack.push(currentState);

    const nextState = step3RedoStack.pop();
    step2Data = JSON.parse(JSON.stringify(nextState.step2Data));
    generateStep3Data(nextState.selections);
    updateStep3UndoRedoButtons();

    if (typeof showToast === 'function') {
        showToast(`Redo: Restored ${nextState.actionName || 'change'}.`, 'info');
    }
}

function updateStep3UndoRedoButtons() {
    const btnUndo = document.getElementById('btnStep3Undo');
    const btnRedo = document.getElementById('btnStep3Redo');

    if (btnUndo) {
        const canUndo = step3UndoStack.length > 0;
        btnUndo.disabled = !canUndo;
        btnUndo.style.opacity = canUndo ? '1' : '0.5';
        btnUndo.style.cursor = canUndo ? 'pointer' : 'not-allowed';
        btnUndo.style.borderColor = canUndo ? '#4361ee' : 'var(--border-color, #cbd5e1)';
        btnUndo.style.color = canUndo ? '#4361ee' : 'var(--text-secondary, #64748b)';
        if (canUndo) {
            const lastAction = step3UndoStack[step3UndoStack.length - 1].actionName;
            btnUndo.title = `Undo: ${lastAction} (Ctrl+Z)`;
        } else {
            btnUndo.title = 'Nothing to undo (Ctrl+Z)';
        }
    }

    if (btnRedo) {
        const canRedo = step3RedoStack.length > 0;
        btnRedo.disabled = !canRedo;
        btnRedo.style.opacity = canRedo ? '1' : '0.5';
        btnRedo.style.cursor = canRedo ? 'pointer' : 'not-allowed';
        btnRedo.style.borderColor = canRedo ? '#4361ee' : 'var(--border-color, #cbd5e1)';
        btnRedo.style.color = canRedo ? '#4361ee' : 'var(--text-secondary, #64748b)';
        if (canRedo) {
            const nextAction = step3RedoStack[step3RedoStack.length - 1].actionName;
            btnRedo.title = `Redo: ${nextAction} (Ctrl+Y)`;
        } else {
            btnRedo.title = 'Nothing to redo (Ctrl+Y)';
        }
    }
}

function createSearchableWorkerDropdown(techName, scores, selectedWorker, onSelectChange) {
    const container = document.createElement('div');
    container.className = 'step3-search-container';
    container.style.position = 'relative';
    container.style.width = '100%';

    function getFormattedDisplayText(wName) {
        if (!wName) return '';
        const cleanName = wName.replace(/\s*\(\d+%\s*match\)$/i, '').trim();
        const found = scores.find(s => s.name.toLowerCase() === cleanName.toLowerCase());
        const scoreVal = found ? Math.round(found.score) : Math.round(calculateMatch(techName, cleanName));
        return `${cleanName} (${scoreVal}% match)`;
    }

    const cleanSelected = (selectedWorker || '').replace(/\s*\(\d+%\s*match\)$/i, '').trim();

    const inputWrap = document.createElement('div');
    inputWrap.style.position = 'relative';
    inputWrap.style.display = 'flex';
    inputWrap.style.alignItems = 'center';
    inputWrap.style.width = '100%';

    const searchIcon = document.createElement('span');
    searchIcon.innerHTML = '🔍';
    searchIcon.style.position = 'absolute';
    searchIcon.style.left = '10px';
    searchIcon.style.fontSize = '0.8rem';
    searchIcon.style.color = '#94a3b8';
    searchIcon.style.pointerEvents = 'none';
    searchIcon.style.userSelect = 'none';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'step3-search-input';
    input.dataset.tech = techName;
    input.dataset.workerName = cleanSelected;
    input.dataset.prevVal = cleanSelected;
    input.value = getFormattedDisplayText(cleanSelected);
    input.placeholder = 'Type to search master worker...';
    input.autocomplete = 'off';
    input.style.width = '100%';
    input.style.padding = '8px 32px 8px 30px';
    input.style.borderRadius = '6px';
    input.style.border = '1.5px solid #4361ee';
    input.style.background = '#ffffff';
    input.style.fontSize = '0.88rem';
    input.style.fontWeight = '600';
    input.style.color = '#1e293b';
    input.style.outline = 'none';
    input.style.transition = 'all 0.15s ease';

    const clearOrArrow = document.createElement('span');
    clearOrArrow.innerHTML = '▼';
    clearOrArrow.style.position = 'absolute';
    clearOrArrow.style.right = '10px';
    clearOrArrow.style.fontSize = '0.7rem';
    clearOrArrow.style.color = '#64748b';
    clearOrArrow.style.cursor = 'pointer';
    clearOrArrow.style.padding = '4px';
    clearOrArrow.style.userSelect = 'none';

    inputWrap.appendChild(searchIcon);
    inputWrap.appendChild(input);
    inputWrap.appendChild(clearOrArrow);

    // Hidden select for backward compatibility
    const hiddenSelect = document.createElement('select');
    hiddenSelect.style.display = 'none';
    hiddenSelect.dataset.tech = techName;
    scores.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.name;
        opt.textContent = `${s.name} (${Math.round(s.score)}% match)`;
        if (s.name.toLowerCase() === cleanSelected.toLowerCase()) opt.selected = true;
        hiddenSelect.appendChild(opt);
    });
    hiddenSelect.value = cleanSelected;

    // Dropdown list menu
    const dropdownList = document.createElement('div');
    dropdownList.className = 'step3-worker-dropdown-menu';
    dropdownList.style.display = 'none';
    dropdownList.style.position = 'absolute';
    dropdownList.style.top = 'calc(100% + 4px)';
    dropdownList.style.left = '0';
    dropdownList.style.right = '0';
    dropdownList.style.minWidth = '340px';
    dropdownList.style.maxHeight = '260px';
    dropdownList.style.overflowY = 'auto';
    dropdownList.style.background = '#ffffff';
    dropdownList.style.border = '1.5px solid #cbd5e1';
    dropdownList.style.borderRadius = '8px';
    dropdownList.style.boxShadow = '0 10px 25px -5px rgba(0,0,0,0.18), 0 8px 10px -6px rgba(0,0,0,0.1)';
    dropdownList.style.zIndex = '99999';

    function renderList(query = '') {
        dropdownList.innerHTML = '';
        const rawQ = (query || '').trim();
        const q = rawQ.replace(/\s*\(\d+%\s*match\)$/i, '').toLowerCase().trim();

        let filtered = scores.filter(s => {
            if (!q) return true;
            return s.name.toLowerCase().includes(q) || (s.dept && s.dept.toLowerCase().includes(q));
        });

        if (filtered.length === 0) {
            const noRes = document.createElement('div');
            noRes.style.padding = '10px 14px';
            noRes.style.color = '#94a3b8';
            noRes.style.fontSize = '0.84rem';
            noRes.style.fontStyle = 'italic';
            noRes.textContent = 'No matching master workers found';
            dropdownList.appendChild(noRes);
            return;
        }

        filtered.forEach(item => {
            const rowEl = document.createElement('div');
            rowEl.className = 'step3-dropdown-item';
            rowEl.style.padding = '8px 12px';
            rowEl.style.display = 'flex';
            rowEl.style.justifyContent = 'space-between';
            rowEl.style.alignItems = 'center';
            rowEl.style.cursor = 'pointer';
            rowEl.style.borderBottom = '1px solid #f1f5f9';
            rowEl.style.transition = 'background 0.12s ease';
            rowEl.style.fontSize = '0.85rem';

            const currentWorker = input.dataset.workerName || '';
            if (item.name.toLowerCase() === currentWorker.toLowerCase()) {
                rowEl.style.background = '#eef2ff';
                rowEl.style.borderLeft = '3px solid #4361ee';
            }

            const nameSpan = document.createElement('div');
            nameSpan.style.fontWeight = '600';
            nameSpan.style.color = '#1e293b';

            if (q) {
                const regex = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
                nameSpan.innerHTML = item.name.replace(regex, '<span style="background:#fef08a; color:#854d0e; border-radius:2px; padding:0 2px;">$1</span>');
            } else {
                nameSpan.textContent = item.name;
            }

            if (item.dept) {
                const deptTag = document.createElement('span');
                deptTag.style.fontSize = '0.72rem';
                deptTag.style.color = '#64748b';
                deptTag.style.marginLeft = '6px';
                deptTag.textContent = `[${item.dept}]`;
                nameSpan.appendChild(deptTag);
            }

            const scoreBadge = document.createElement('span');
            const scoreVal = Math.round(item.score);
            scoreBadge.textContent = `${scoreVal}% match`;
            scoreBadge.style.fontSize = '0.72rem';
            scoreBadge.style.fontWeight = '700';
            scoreBadge.style.padding = '2px 8px';
            scoreBadge.style.borderRadius = '12px';
            scoreBadge.style.whiteSpace = 'nowrap';
            scoreBadge.style.marginLeft = '8px';

            if (scoreVal >= 80) {
                scoreBadge.style.background = '#dcfce7';
                scoreBadge.style.color = '#15803d';
            } else if (scoreVal >= 40) {
                scoreBadge.style.background = '#fef3c7';
                scoreBadge.style.color = '#b45309';
            } else {
                scoreBadge.style.background = '#f1f5f9';
                scoreBadge.style.color = '#64748b';
            }

            rowEl.appendChild(nameSpan);
            rowEl.appendChild(scoreBadge);

            rowEl.onmouseover = () => {
                rowEl.style.background = '#e0e7ff';
            };
            rowEl.onmouseout = () => {
                rowEl.style.background = (item.name.toLowerCase() === currentWorker.toLowerCase()) ? '#eef2ff' : '#ffffff';
            };

            rowEl.onmousedown = (e) => {
                e.preventDefault();
                selectItem(item.name);
            };

            dropdownList.appendChild(rowEl);
        });
    }

    function selectItem(name) {
        const clean = (name || '').replace(/\s*\(\d+%\s*match\)$/i, '').trim();
        const prevVal = input.dataset.prevVal || '';
        input.dataset.workerName = clean;
        input.dataset.prevVal = clean;
        input.value = getFormattedDisplayText(clean);
        hiddenSelect.value = clean;
        dropdownList.style.display = 'none';
        input.style.borderColor = '#4361ee';
        input.style.boxShadow = 'none';

        if (prevVal !== clean) {
            onSelectChange(techName, prevVal, clean);
        }
    }

    function showDropdown() {
        document.querySelectorAll('.step3-worker-dropdown-menu').forEach(el => {
            if (el !== dropdownList) el.style.display = 'none';
        });
        renderList('');
        dropdownList.style.display = 'block';
        input.style.borderColor = '#4361ee';
        input.style.boxShadow = '0 0 0 3px rgba(67, 97, 238, 0.15)';
    }

    input.onfocus = () => {
        showDropdown();
        input.select();
    };

    input.onclick = () => {
        showDropdown();
    };

    input.oninput = (e) => {
        renderList(e.target.value);
        dropdownList.style.display = 'block';
    };

    input.onkeydown = (e) => {
        if (e.key === 'Escape') {
            dropdownList.style.display = 'none';
        } else if (e.key === 'Enter') {
            const firstItem = dropdownList.querySelector('.step3-dropdown-item');
            if (firstItem) {
                firstItem.dispatchEvent(new MouseEvent('mousedown'));
            }
        }
    };

    input.onblur = () => {
        setTimeout(() => {
            dropdownList.style.display = 'none';
            input.style.boxShadow = 'none';
            const currentText = input.value.trim();
            const cleanText = currentText.replace(/\s*\(\d+%\s*match\)$/i, '').trim();
            const matched = scores.find(s => s.name.toLowerCase() === cleanText.toLowerCase());
            if (matched) {
                selectItem(matched.name);
            } else if (cleanText) {
                selectItem(cleanText);
            } else {
                selectItem(input.dataset.prevVal || '');
            }
        }, 200);
    };

    clearOrArrow.onclick = () => {
        if (dropdownList.style.display === 'block') {
            dropdownList.style.display = 'none';
        } else {
            input.focus();
        }
    };

    container.appendChild(inputWrap);
    container.appendChild(hiddenSelect);
    container.appendChild(dropdownList);

    return container;
}

function calculateMatch(str1, str2) {
    if (!str1 || !str2) return 0;
    const s1 = str1.toLowerCase().trim();
    const s2 = str2.toLowerCase().trim();
    if (s1 === s2) return 100;

    const tokens1 = s1.split(/\s+/);
    const tokens2 = s2.split(/\s+/);
    let matchCount = 0;
    tokens1.forEach(t => { if (tokens2.includes(t)) matchCount++; });

    return (matchCount / Math.max(tokens1.length, tokens2.length)) * 100;
}

function generateStep3Data(preservedSelections = {}) {
    step3Data = [];
    const uniqueTechs = {};
    step2Data.forEach(row => {
        const tech = row['TECH'] ? String(row['TECH']).trim() : '';
        if (!tech) return;
        if (!uniqueTechs[tech]) {
            uniqueTechs[tech] = [];
        }
        uniqueTechs[tech].push(row['TIME SHEET NUMBER']);
    });

    const tbody = document.querySelector('#step3Table tbody');
    tbody.innerHTML = '';

    const techKeys = Object.keys(uniqueTechs);
    if (techKeys.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align: center; padding: 25px; color: var(--text-secondary, #64748b);">No technicians found in extracted data.</td></tr>';
        updateStep3UndoRedoButtons();
        return;
    }

    techKeys.forEach(techName => {
        let scores = masterWorkers.map(mw => {
            return { name: mw.name, dept: mw.dept || '', score: calculateMatch(techName, mw.name) };
        });

        scores.sort((a, b) => b.score - a.score);

        const tr = document.createElement('tr');

        // 1. Delete '✕' Column
        const tdDel = document.createElement('td');
        tdDel.style.textAlign = 'center';
        tdDel.style.verticalAlign = 'middle';
        tdDel.style.width = '50px';
        tdDel.style.padding = '6px 4px';

        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.title = `Delete "${techName}" and remove from data/Excel`;
        btnDel.textContent = '✕';
        btnDel.style.background = '#fee2e2';
        btnDel.style.color = '#dc2626';
        btnDel.style.border = '1px solid #fca5a5';
        btnDel.style.borderRadius = '6px';
        btnDel.style.width = '30px';
        btnDel.style.height = '30px';
        btnDel.style.fontWeight = '800';
        btnDel.style.fontSize = '0.95rem';
        btnDel.style.cursor = 'pointer';
        btnDel.style.display = 'inline-flex';
        btnDel.style.alignItems = 'center';
        btnDel.style.justifyContent = 'center';
        btnDel.style.transition = 'all 0.15s ease';
        btnDel.onmouseover = () => {
            btnDel.style.background = '#dc2626';
            btnDel.style.color = '#ffffff';
            btnDel.style.borderColor = '#b91c1c';
            btnDel.style.transform = 'scale(1.08)';
        };
        btnDel.onmouseout = () => {
            btnDel.style.background = '#fee2e2';
            btnDel.style.color = '#dc2626';
            btnDel.style.borderColor = '#fca5a5';
            btnDel.style.transform = 'scale(1)';
        };
        btnDel.onclick = () => deleteStep3Row(techName);
        tdDel.appendChild(btnDel);

        // 2. Extracted Technician (Editable)
        const tdTech = document.createElement('td');
        tdTech.style.padding = '8px 10px';
        tdTech.style.minWidth = '250px';
        const inputTech = document.createElement('input');
        inputTech.type = 'text';
        inputTech.style.width = '100%';
        inputTech.style.padding = '8px 12px';
        inputTech.style.borderRadius = '6px';
        inputTech.style.border = '1.5px solid var(--border-color, #cbd5e1)';
        inputTech.style.fontSize = '0.88rem';
        inputTech.style.fontWeight = '600';
        inputTech.style.color = '#1e293b';
        inputTech.value = techName;
        inputTech.dataset.oldTech = techName;
        inputTech.onchange = handleTechNameEdit;
        tdTech.appendChild(inputTech);

        // 3. Matched Master Worker (Searchable Dropdown with type-to-search and match %)
        const tdSts = document.createElement('td');
        tdSts.style.padding = '8px 10px';
        tdSts.style.minWidth = '380px';
        tdSts.style.position = 'relative';

        let initialSelected = '';
        if (preservedSelections[techName]) {
            initialSelected = preservedSelections[techName];
        } else if (scores.length > 0) {
            initialSelected = scores[0].name;
        }

        const searchWidget = createSearchableWorkerDropdown(
            techName,
            scores,
            initialSelected,
            (tName, prevVal, newVal) => {
                const prevSelections = getCurrentStep3Selections();
                prevSelections[tName] = prevVal;
                saveStep3StateDirect({
                    step2Data: JSON.parse(JSON.stringify(step2Data)),
                    selections: prevSelections,
                    actionName: `Changed match for "${tName}"`
                });
            }
        );

        tdSts.appendChild(searchWidget);

        // 4. Timesheet Numbers
        const tdTs = document.createElement('td');
        tdTs.style.padding = '8px 12px';
        tdTs.style.fontSize = '0.84rem';
        tdTs.style.color = '#334155';
        const tsNumbers = [...new Set(uniqueTechs[techName])].join(', ');
        tdTs.textContent = tsNumbers;

        tr.appendChild(tdDel);
        tr.appendChild(tdTech);
        tr.appendChild(tdSts);
        tr.appendChild(tdTs);
        tbody.appendChild(tr);
    });

    updateStep3UndoRedoButtons();
}

function deleteStep3Row(techName) {
    if (!confirm(`Are you sure you want to delete technician "${techName}" and all associated records from data and Excel?\n\n(Note: You can click "Undo" or press Ctrl+Z to restore if deleted by mistake).`)) {
        return;
    }

    // Save state to undo before deleting
    saveStep3CurrentStateToUndo(`Deleted "${techName}"`);

    const beforeCount = step2Data.length;
    step2Data = step2Data.filter(row => {
        const rowTech = row['TECH'] ? String(row['TECH']).trim() : '';
        return rowTech !== techName.trim();
    });

    const currentSelections = getCurrentStep3Selections();
    delete currentSelections[techName];

    generateStep3Data(currentSelections);
    if (typeof showToast === 'function') {
        showToast(`Deleted "${techName}" (${beforeCount - step2Data.length} records removed). Click "Undo" to restore.`);
    } else {
        alert(`Deleted "${techName}" (${beforeCount - step2Data.length} records removed). Click "Undo" to restore.`);
    }
}

function handleTechNameEdit(e) {
    const input = e.target;
    const oldName = input.dataset.oldTech;
    const newName = input.value.trim();

    if (!newName || newName === oldName) {
        input.value = oldName;
        return;
    }

    // Save state to undo before renaming
    saveStep3CurrentStateToUndo(`Renamed "${oldName}" to "${newName}"`);

    const currentSelections = getCurrentStep3Selections();

    step2Data.forEach(row => {
        const currentTech = row['TECH'] ? row['TECH'].trim() : '';
        if (currentTech === oldName) {
            row['TECH'] = newName;
        }
    });

    if (currentSelections[oldName]) {
        currentSelections[newName] = currentSelections[oldName];
        delete currentSelections[oldName];
    }

    generateStep3Data(currentSelections);
    if (typeof showToast === 'function') {
        showToast(`Renamed "${oldName}" to "${newName}". Click "Undo" to revert.`);
    }
}

// --- STEP 3 KEYBOARD SHORTCUTS (CTRL+Z / CTRL+Y) ---
document.addEventListener('keydown', function (e) {
    const step3Content = document.getElementById('step3Content');
    if (!step3Content || step3Content.classList.contains('hidden')) return;

    const activeEl = document.activeElement;
    const isEditingInput = activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'text';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (!e.shiftKey) {
            if (!isEditingInput) {
                e.preventDefault();
                undoStep3();
            }
        } else {
            e.preventDefault();
            redoStep3();
        }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoStep3();
    }
});

// --- STEP 4: COMPARE & SUMMARY ---
const COMPARE_FETCH_CONCURRENCY = 4;
const COMPARE_WORKER_CHUNK_SIZE = 12;
const COMPARE_BATCH_TIMEOUT_MS = 120000;
const COMPARE_MONTH_MAP = {
    'January': 0, 'February': 1, 'March': 2, 'April': 3, 'May': 4, 'June': 5,
    'July': 6, 'August': 7, 'September': 8, 'October': 9, 'November': 10, 'December': 11
};

function isExcludedCompareDept(d) {
    if (typeof d !== 'string') return true;
    const s = d.trim();
    const lower = s.toLowerCase();
    return !s || /^\[object\s+[^\]]+\]$/i.test(s) ||
        /^(undefined|null|nan|all|all\s*departments?|all\s*department|accounts|accounts\s*history|accounts_history|accounts_summaries|admin|admin\s*id|unknown|password|pwd|e-?mail|email\s*id|mail|mail\s*id)$/i.test(s) ||
        /\bmail\s*id\b/i.test(lower) || lower.includes('accounts') || lower.includes('admin');
}

function buildCompareTimeoutError(timeoutMs) {
    const err = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    err.name = 'TimeoutError';
    return err;
}

async function fetchSingleCompareUrl(url, timeoutMs = COMPARE_BATCH_TIMEOUT_MS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let didTimeout = false;
    const timeoutId = typeof setTimeout === 'function' ? setTimeout(() => {
        didTimeout = true;
        if (controller) {
            try { controller.abort(buildCompareTimeoutError(timeoutMs)); }
            catch (_) { try { controller.abort(); } catch (_2) {} }
        }
    }, timeoutMs) : null;
    try {
        const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
        if (res && typeof res.ok === 'boolean' && !res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const result = await res.json();
        if (result && result.status === 'success' && Array.isArray(result.data)) {
            return result.data;
        }
        if (result && result.status === 'error') {
            throw new Error(result.message || 'Backend error');
        }
        return [];
    } catch (err) {
        if (didTimeout || (err && err.name === 'AbortError' && controller && controller.signal && controller.signal.aborted)) {
            throw buildCompareTimeoutError(timeoutMs);
        }
        throw err;
    } finally {
        if (timeoutId && typeof clearTimeout === 'function') clearTimeout(timeoutId);
    }
}

function splitWorkersCompareUrl(url) {
    const match = String(url || '').match(/([?&])workers=([^&#]*)/);
    if (!match) return null;
    const rawWorkers = decodeURIComponent(match[2] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (rawWorkers.length <= 3) return null;
    const mid = Math.ceil(rawWorkers.length / 2);
    const makeUrl = (subset) => url.replace(match[0], `${match[1]}workers=${encodeURIComponent(subset.join(','))}`);
    return [makeUrl(rawWorkers.slice(0, mid)), makeUrl(rawWorkers.slice(mid))];
}

async function fetchCompareBatchWithRetry(url, errorTracker, maxSplitDepth = 2) {
    try {
        return await fetchSingleCompareUrl(url, COMPARE_BATCH_TIMEOUT_MS);
    } catch (firstErr) {
        if (maxSplitDepth > 0) {
            const subUrls = splitWorkersCompareUrl(url);
            if (subUrls) {
                console.warn(`Compare batch slow/failed in accounts.js (${firstErr.message || firstErr}); splitting into ${subUrls.length} smaller batches...`);
                const combined = [];
                for (const subUrl of subUrls) {
                    const part = await fetchCompareBatchWithRetry(subUrl, errorTracker, maxSplitDepth - 1);
                    combined.push(...part);
                }
                return combined;
            }
        }
        try {
            console.warn(`Retrying compare batch in accounts.js (${firstErr.message || firstErr})...`);
            return await fetchSingleCompareUrl(url, 180000);
        } catch (retryErr) {
            if (errorTracker) {
                errorTracker.failedCount++;
                errorTracker.lastError = (retryErr && retryErr.message) || String(retryErr);
            }
            console.warn('Compare batch fetch error in accounts.js:', retryErr);
            return [];
        }
    }
}

async function postAccountsJsonOnce(payload, timeoutMs = COMPARE_BATCH_TIMEOUT_MS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let didTimeout = false;
    const timeoutId = typeof setTimeout === 'function' ? setTimeout(() => {
        didTimeout = true;
        if (controller) {
            try { controller.abort(buildCompareTimeoutError(timeoutMs)); }
            catch (_) { try { controller.abort(); } catch (_2) {} }
        }
    }, timeoutMs) : null;
    try {
        const res = await fetch(SCRIPT_URL, controller ? { method: 'POST', body: JSON.stringify(payload), signal: controller.signal } : { method: 'POST', body: JSON.stringify(payload) });
        if (res && typeof res.ok === 'boolean' && !res.ok) {
            throw new Error(`HTTP ${res.status} from Apps Script`);
        }
        const rawText = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json());
        try {
            return JSON.parse(rawText);
        } catch (_) {
            throw new Error('Server returned non-JSON response (re-deploy Code.gs New version in Apps Script)');
        }
    } catch (err) {
        if (didTimeout || (err && err.name === 'AbortError' && controller && controller.signal && controller.signal.aborted)) {
            throw buildCompareTimeoutError(timeoutMs);
        }
        throw err;
    } finally {
        if (timeoutId && typeof clearTimeout === 'function') clearTimeout(timeoutId);
    }
}

async function postAccountsJsonWithRetry(payload, timeoutMs = COMPARE_BATCH_TIMEOUT_MS) {
    try {
        return await postAccountsJsonOnce(payload, timeoutMs);
    } catch (firstErr) {
        const msg = (firstErr && firstErr.message) || String(firstErr || '');
        const isRetryable = /failed to fetch|network|load failed|timed? ?out|abort|non-json|http 5\d\d/i.test(msg) ||
            (firstErr && (firstErr.name === 'TypeError' || firstErr.name === 'TimeoutError' || firstErr.name === 'AbortError'));
        if (!isRetryable) throw firstErr;
        try {
            console.warn(`Retrying Apps Script POST in accounts.js (${msg})...`);
            return await postAccountsJsonOnce(payload, Math.max(180000, timeoutMs));
        } catch (retryErr) {
            const retryMsg = (retryErr && retryErr.message) || String(retryErr || 'Network error');
            if (/failed to fetch|networkerror|load failed/i.test(retryMsg)) {
                throw new Error(`${retryMsg} (check connection and ensure latest Code.gs is deployed as a New version in Apps Script)`);
            }
            throw retryErr;
        }
    }
}
const COMPARE_DEPARTMENTS_CONFIG = {
    'RADIOGRAPHY': [
        { id: 'nightShiftIn' }, { id: 'nightShiftOut' }, { id: 'lunchIn' }, { id: 'lunchOut' },
        { id: 'standBy' }, { id: 'lunchRtClient' }, { id: 'lunchRtFilms' }, { id: 'tsNumber' },
        { id: 'loc1Client1' }, { id: 'loc1Films' }, { id: 'loc2Client2' }, { id: 'loc2Films' },
        { id: 'loc3Client3' }, { id: 'loc3Films' }, { id: 'expF4x10' }, { id: 'expF4x15' },
        { id: 'expF17x14' }, { id: 'expFReshoot' }, { id: 'expFTotal' }, { id: 'otLunchRt' },
        { id: 'otSiteToSite' }, { id: 'otXrayScar' }, { id: 'otProfile' }, { id: 'timesheetOt' },
        { id: 'sunday' }, { id: 'totalOt' }, { id: 'otRtrDrtPautAllow' }, { id: 'otRopeAllow' },
        { id: 'otWeldtestAllow' }, { id: 'busFarw' }
    ],
    'DEFAULT': [
        { id: 'clientIn' }, { id: 'clientOut' }, { id: 'tsNumber' }, { id: 'siteLoc1' },
        { id: 'siteLoc2' }, { id: 'otHrs' }, { id: 'siteAllowanceHrs' }, { id: 'travelAllowance' },
        { id: 'otherAllowance' }, { id: 'busAllowance' }, { id: 'remarks' }
    ]
};
const compareDateCache = new Map();

function getDeptWorkerNames(dept) {
    const list = (typeof masterList !== 'undefined' ? masterList[dept] : null) ||
        (typeof masterWorkerList !== 'undefined' ? masterWorkerList[dept] : null) || [];
    return list.map(w => (w && typeof w === 'object' ? w.name : w)).filter(Boolean);
}

async function runWithConcurrency(tasks, limit = COMPARE_FETCH_CONCURRENCY) {
    const results = new Array(tasks.length);
    let nextIdx = 0;
    const workerCount = Math.min(limit, tasks.length);
    const workers = Array.from({ length: workerCount }, async () => {
        while (nextIdx < tasks.length) {
            const idx = nextIdx++;
            results[idx] = await tasks[idx]();
        }
    });
    await Promise.all(workers);
    return results;
}

function findCompareDeptCols(deptName) {
    if (!deptName) return COMPARE_DEPARTMENTS_CONFIG['DEFAULT'];
    if (COMPARE_DEPARTMENTS_CONFIG[deptName]) return COMPARE_DEPARTMENTS_CONFIG[deptName];
    const targetLower = String(deptName).trim().toLowerCase();
    const key = Object.keys(COMPARE_DEPARTMENTS_CONFIG).find(k => k.toLowerCase() === targetLower);
    return key ? COMPARE_DEPARTMENTS_CONFIG[key] : COMPARE_DEPARTMENTS_CONFIG['DEFAULT'];
}

function buildDeptCompareUrls(deptName, monthYear, workersSubset) {
    const cols = findCompareDeptCols(deptName);
    const keys = ['name', 'date', 'day', ...cols.map(c => c.id)].join(',');
    const baseUrl = `${SCRIPT_URL}?action=getAllData&mode=compare&department=${encodeURIComponent(deptName)}&monthYear=${encodeURIComponent(monthYear)}&keys=${encodeURIComponent(keys)}`;

    if (gasApiVersion < 2 || !workersSubset || workersSubset.length === 0) {
        return [baseUrl];
    }

    const urls = [];
    for (let i = 0; i < workersSubset.length; i += COMPARE_WORKER_CHUNK_SIZE) {
        const chunk = workersSubset.slice(i, i + COMPARE_WORKER_CHUNK_SIZE);
        urls.push(`${baseUrl}&workers=${encodeURIComponent(chunk.join(','))}`);
    }
    return urls;
}

function buildCompareFetchUrls(dept, month, year, workersToProcess, uniqueMappedNames, isAllDept) {
    const monthYear = `${month} ${year}`;
    if (!isAllDept) {
        return buildDeptCompareUrls(dept, monthYear, workersToProcess);
    }

    const targetDepts = allDepartments.filter(d => !isExcludedCompareDept(d));
    if (targetDepts.length === 0) {
        return buildDeptCompareUrls(dept, monthYear, workersToProcess);
    }

    const masterNameSet = new Set();
    const deptWorkersMap = new Map();
    targetDepts.forEach(d => {
        const list = getDeptWorkerNames(d);
        deptWorkersMap.set(d, list);
        list.forEach(n => masterNameSet.add(String(n).trim().toLowerCase()));
    });

    const extraMappedNames = uniqueMappedNames.filter(n => n && !masterNameSet.has(String(n).trim().toLowerCase()));
    const urls = [];
    targetDepts.forEach(d => {
        const dList = deptWorkersMap.get(d) || [];
        // Fetch whole department folder in 1 unfiltered request when small (uses backend 'ALL' snapshot)
        const subset = dList.length > COMPARE_WORKER_CHUNK_SIZE
            ? [...new Set([...dList, ...extraMappedNames])]
            : null;
        urls.push(...buildDeptCompareUrls(d, monthYear, subset));
    });
    return urls;
}

function splitTimesheetTokens(list) {
    const tokens = [];
    list.forEach(ts => {
        const parts = String(ts).split(/[\s,&\/\\\|]+/);
        parts.forEach(p => {
            const norm = p.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
            if (norm && !tokens.includes(norm)) tokens.push(norm);
        });
    });
    return tokens;
}

function computeCompareSummary(dprsTsList, stsTsList) {
    const dprsTokens = splitTimesheetTokens(dprsTsList);
    const stsTokens = splitTimesheetTokens(stsTsList);
    if (dprsTokens.length === 0 && stsTokens.length === 0) {
        return 'MISMATCHED';
    }

    let matchedCount = 0;
    const remainingStsTokens = [...stsTokens];
    dprsTokens.forEach(dprsT => {
        const matchIndex = remainingStsTokens.findIndex(stsT => stsT === dprsT || stsT.includes(dprsT) || dprsT.includes(stsT));
        if (matchIndex !== -1) {
            matchedCount++;
            remainingStsTokens.splice(matchIndex, 1);
        }
    });

    const mismatchedCount = (dprsTokens.length - matchedCount) + remainingStsTokens.length;
    if (matchedCount > 0 && mismatchedCount === 0) return `${matchedCount} MATCHED`;
    if (matchedCount > 0 && mismatchedCount > 0) return `${matchedCount} MATCHED, ${mismatchedCount} MISMATCHED`;
    return `${mismatchedCount} MISMATCHED`;
}

function isLikelyClockTimeValue(val) {
    const s = String(val || '').trim();
    if (!s || s === '-') return false;
    if (/^1899-12-\d{2}T/i.test(s)) return true;
    if (/^1899[-/]\d{1,2}[-/]\d{1,2}/i.test(s)) return true;
    if (/^\d{1,2}[-/]\d{1,2}[-/]1899\b/i.test(s)) return true;
    if (/\b1899\b.*\d{1,2}:\d{2}/.test(s)) return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm|hrs?))?$/i.test(s)) return true;
    if (/^\d{1,2}\.\d{2}\s*(?:am|pm)$/i.test(s)) return true;
    return false;
}

function filterTimesheetNumberValue(rawVal) {
    const s = String(rawVal || '').trim();
    if (!s || s === '-') return '';
    const parts = s.split(/[,&|]+/).map(p => p.trim()).filter(p => p && p !== '-' && !isLikelyClockTimeValue(p));
    return parts.join(', ');
}

function formatIsoDateForDisplay(rawDate) {
    const s = String(rawDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return rawDate;
    const d = new Date(s);
    if (isNaN(d.getTime())) return rawDate;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
    if (hasOffset) {
        const ist = new Date(d.getTime() + 330 * 60 * 1000);
        return `${ist.getUTCDate()}-${months[ist.getUTCMonth()]}-${String(ist.getUTCFullYear()).slice(-2)}`;
    }
    return `${d.getDate()}-${months[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
}

function sanitizeLoadedStep4Rows(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map(r => {
        if (!r || typeof r !== 'object') return r;
        const copy = Object.assign({}, r);
        if (typeof copy.DATE === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(copy.DATE.trim())) {
            copy.DATE = formatIsoDateForDisplay(copy.DATE);
        }
        const origSts = String(copy.STS_TS || '').trim();
        if (origSts) {
            const rawTokens = origSts.split(/[,&|]+/).map(p => p.trim()).filter(p => p && p !== '-');
            const cleanTokens = rawTokens.filter(p => !isLikelyClockTimeValue(p));
            if (cleanTokens.length < rawTokens.length) {
                copy.STS_TS = cleanTokens.join(' & ');
                const dprsList = String(copy.DPRS_TS || '').split(/[,&|]+/).map(p => p.trim()).filter(p => p && p !== '-');
                copy.SUMMARY = computeCompareSummary(dprsList, cleanTokens);
            }
        }
        return copy;
    });
}

function indexTimesheetValue(indexMap, rawName, dateStr, rawTs) {
    const nameLower = String(rawName || '').trim().toLowerCase();
    const tsVal = filterTimesheetNumberValue(rawTs);
    if (!nameLower || !dateStr || !tsVal) return;
    const key = `${nameLower}\0${dateStr}`;
    let list = indexMap.get(key);
    if (!list) {
        list = [];
        indexMap.set(key, list);
    }
    if (!list.includes(tsVal)) list.push(tsVal);
}

async function fetchAndCompareData() {
    const dept = document.getElementById('summaryDept').value;
    const month = document.getElementById('summaryMonth').value;
    const year = document.getElementById('summaryYear').value;

    if (!dept || !month || !year) return alert('Select Department, Month and Year');

    // 1. Build mapped data from Step 3 selections
    const selects = document.querySelectorAll('#step3Table select');
    const mapping = {};
    selects.forEach(s => mapping[s.dataset.tech] = s.value);

    // Create flattened mapped step2 data
    const mappedStep2 = step2Data.map(r => {
        const techName = r['TECH'] ? r['TECH'].trim() : '';
        return {
            name: mapping[techName] || techName, // fallback to original if mapping fails
            date: r['DATE'],
            tsNumber: r['TIME SHEET NUMBER']
        };
    });

    showLoading(true, 'Fetching STS sheets for comparison...');
    step4Data = [];

    const uniqueMappedNames = [...new Set(mappedStep2.map(m => m.name))];
    const explicitMappedNames = [...new Set(Object.values(mapping).filter(Boolean))];
    const isAllDept = (dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS');
    let allDeptWorkers = [];
    if (isAllDept) {
        allDepartments.forEach(d => {
            if (!isExcludedCompareDept(d)) {
                getDeptWorkerNames(d).forEach(wName => {
                    if (!allDeptWorkers.includes(wName)) allDeptWorkers.push(wName);
                });
            }
        });
    } else {
        allDeptWorkers = getDeptWorkerNames(dept);
    }
    const workersToProcess = [...new Set([...allDeptWorkers, ...uniqueMappedNames])];

    let batchCtrl = null;
    try {
        const urls = buildCompareFetchUrls(dept, month, year, workersToProcess, explicitMappedNames, isAllDept);
        let completedBatches = 0;
        const totalBatches = urls.length;
        const errorTracker = { failedCount: 0, lastError: '' };
        batchCtrl = startBatchLoadingProgress('Fetching STS sheets for comparison...', totalBatches);

        const fetchTasks = urls.map(url => async () => {
            const data = await fetchCompareBatchWithRetry(url, errorTracker);
            completedBatches++;
            batchCtrl.advance(completedBatches);
            return data;
        });

        const batchResults = await runWithConcurrency(fetchTasks, COMPARE_FETCH_CONCURRENCY);
        batchCtrl.finish(errorTracker.failedCount === 0);
        if (errorTracker.failedCount > 0) {
            console.warn(`${errorTracker.failedCount} STS batch(es) failed (${errorTracker.lastError || 'timeout'}).`);
        }
        const backendData = [];
        batchResults.forEach(rows => {
            rows.forEach(r => {
                backendData.push({
                    name: r.name || r._workerName,
                    date: r.date,
                    tsNumber: r.tsNumber,
                    sheetType: r._sheetType || 'normal'
                });
            });
        });

        const monthIdx = COMPARE_MONTH_MAP[month];
        const numDays = new Date(year, monthIdx + 1, 0).getDate();
        const mm = String(monthIdx + 1).padStart(2, '0');
        const shortYear = String(year).slice(-2);
        const monthAbbr = month.substring(0, 3);

        // Pre-index DPRS and STS entries in O(N) so worker x day lookup is O(1)
        const dprsIndex = new Map();
        mappedStep2.forEach(m => {
            const stdDate = formatDateForCompare(m.date);
            indexTimesheetValue(dprsIndex, m.name, stdDate, m.tsNumber);
        });

        const stsIndex = new Map();
        backendData.forEach(b => {
            const stdDate = formatDateForCompare(b.date);
            indexTimesheetValue(stsIndex, b.name, stdDate, b.tsNumber);
        });

        // 2. Compare for full month
        workersToProcess.forEach(workerName => {
            const workerKeyPrefix = `${String(workerName || '').trim().toLowerCase()}\0`;
            for (let d = 1; d <= numDays; d++) {
                const dd = String(d).padStart(2, '0');
                const standardDateStr = `${dd}/${mm}/${year}`;
                const excelDateStr = `${d}-${monthAbbr}-${shortYear}`;

                const dprsTsList = dprsIndex.get(workerKeyPrefix + standardDateStr) || [];
                const stsTsList = stsIndex.get(workerKeyPrefix + standardDateStr) || [];

                step4Data.push({
                    NAME: workerName,
                    DATE: excelDateStr,
                    DPRS_TS: dprsTsList.join(', '),
                    STS_TS: stsTsList.join(' & '),
                    SUMMARY: computeCompareSummary(dprsTsList, stsTsList)
                });
            }
        });

        renderStep4Table();

    } catch (e) {
        if (batchCtrl) batchCtrl.finish(false);
        alert(e.message || 'Error fetching backend data for comparison.');
        console.error(e);
    }
    showLoading(false);
}

function formatDateForCompare(excelDateStr) {
    // If it's already a string like "1-May-26" try to convert to DD/MM/YYYY matching the main portal
    const cacheKey = typeof excelDateStr === 'string' ? excelDateStr : null;
    if (cacheKey && compareDateCache.has(cacheKey)) {
        return compareDateCache.get(cacheKey);
    }
    let result = excelDateStr;
    try {
        const rawStr = String(excelDateStr || '').trim();
        const dmyMatch = rawStr.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        const ymdMatch = !dmyMatch && rawStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (dmyMatch) {
            let p1 = Number(dmyMatch[1]);
            let p2 = Number(dmyMatch[2]);
            let yr = Number(dmyMatch[3]);
            if (dmyMatch[3].length === 2) yr += 2000;
            if (p2 > 12 && p1 <= 12) {
                result = `${String(p2).padStart(2, '0')}/${String(p1).padStart(2, '0')}/${yr}`;
            } else {
                result = `${String(p1).padStart(2, '0')}/${String(p2).padStart(2, '0')}/${yr}`;
            }
        } else if (ymdMatch) {
            result = `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
        } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawStr)) {
            const d = new Date(rawStr);
            if (!isNaN(d.getTime())) {
                const ist = new Date(d.getTime() + 330 * 60 * 1000);
                const dd = String(ist.getUTCDate()).padStart(2, '0');
                const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
                result = `${dd}/${mm}/${ist.getUTCFullYear()}`;
            }
        } else {
            const d = new Date(excelDateStr);
            if (!isNaN(d.getTime())) {
                const dd = String(d.getDate()).padStart(2, '0');
                const mm = String(d.getMonth() + 1).padStart(2, '0');
                result = `${dd}/${mm}/${d.getFullYear()}`;
            }
        }
    } catch (e) { }
    if (cacheKey) {
        if (compareDateCache.size > 1000) compareDateCache.clear();
        compareDateCache.set(cacheKey, result);
    }
    return result;
}

function renderStep4Table() {
    const tbody = document.querySelector('#step4Table tbody');
    tbody.innerHTML = '';

    const nameSelect = document.getElementById('summaryName');
    const nameFilter = nameSelect ? nameSelect.value : 'All';

    let filteredData = step4Data;
    if (nameFilter !== 'All') {
        filteredData = step4Data.filter(r => r.NAME === nameFilter);
    }

    let matchedCount = 0;
    let mismatchedCount = 0;
    const fragment = document.createDocumentFragment();

    filteredData.forEach(row => {
        const tr = document.createElement('tr');
        const summaryUpper = row.SUMMARY.toUpperCase();

        const match1 = summaryUpper.match(/^(\d+) MATCHED$/);
        const match2 = summaryUpper.match(/^(\d+) MATCHED, (\d+) MISMATCHED$/);
        const match3 = summaryUpper.match(/^(\d+) MISMATCHED$/);

        let summaryHTML = '';

        if (summaryUpper === 'MATCHED') {
            matchedCount++;
            summaryHTML = `<span class="tag matched">${row.SUMMARY}</span>`;
        } else if (match1) {
            matchedCount += parseInt(match1[1], 10);
            summaryHTML = `<span class="tag matched">${row.SUMMARY}</span>`;
        } else if (match2) {
            matchedCount += parseInt(match2[1], 10);
            mismatchedCount += parseInt(match2[2], 10);
            summaryHTML = `<span class="tag matched" style="margin-right: 4px;">${match2[1]} MATCHED</span><span class="tag mismatched">${match2[2]} MISMATCHED</span>`;
        } else if (match3) {
            mismatchedCount += parseInt(match3[1], 10);
            summaryHTML = `<span class="tag mismatched">${row.SUMMARY}</span>`;
        } else {
            mismatchedCount++;
            summaryHTML = `<span class="tag mismatched">${row.SUMMARY}</span>`;
        }

        tr.innerHTML = `
            <td>${row.NAME}</td>
            <td>${row.DATE}</td>
            <td>${row.DPRS_TS}</td>
            <td>${row.STS_TS}</td>
            <td>${summaryHTML}</td>
        `;
        fragment.appendChild(tr);
    });

    if (filteredData.length > 0) {
        const trTotal = document.createElement('tr');
        trTotal.style.fontWeight = 'bold';
        trTotal.style.backgroundColor = '#f8fafc';
        trTotal.innerHTML = `
            <td colspan="4" style="text-align: right; vertical-align: middle;">TOTAL</td>
            <td>
                <div style="display: flex; flex-direction: column; gap: 5px; width: fit-content;">
                    <span class="tag matched" style="display: inline-block;">matched ${matchedCount}</span>
                    <span class="tag mismatched" style="display: inline-block;">mis matched ${mismatchedCount}</span>
                </div>
            </td>
        `;
        fragment.appendChild(trTotal);
    }

    tbody.appendChild(fragment);
}

// ===== SEARCHABLE WORKER FILTER FOR STEP 4 =====
function getAllSummaryWorkers() {
    const list = new Set();
    if (typeof step4Data !== 'undefined' && Array.isArray(step4Data)) {
        step4Data.forEach(r => {
            if (r && r.NAME && String(r.NAME).trim() !== '') list.add(String(r.NAME).trim());
        });
    }
    const select = document.getElementById('summaryName');
    if (select && select.options) {
        Array.from(select.options).forEach(opt => {
            if (opt.value && opt.value !== 'All' && opt.value.trim() !== '') {
                list.add(opt.value.trim());
            }
        });
    }
    const dept = document.getElementById('summaryDept') ? document.getElementById('summaryDept').value : '';
    const mList = (typeof masterWorkerList !== 'undefined' ? masterWorkerList : (typeof masterList !== 'undefined' ? masterList : null));
    if (mList) {
        if (dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS' || !dept) {
            Object.keys(mList).forEach(d => {
                if (d !== 'Admin ID' && !d.toLowerCase().includes('accounts')) {
                    (mList[d] || []).forEach(w => {
                        const wName = typeof w === 'string' ? w : w.name;
                        if (wName) list.add(String(wName).trim());
                    });
                }
            });
        } else if (mList[dept]) {
            mList[dept].forEach(w => {
                const wName = typeof w === 'string' ? w : w.name;
                if (wName) list.add(String(wName).trim());
            });
        }
    }
    return Array.from(list).sort((a, b) => a.localeCompare(b));
}

function showSummaryWorkerDropdown() {
    filterSummaryWorkerDropdown();
    const dropdown = document.getElementById('summaryWorkerDropdown');
    if (dropdown) dropdown.classList.add('show');
}

function toggleSummaryWorkerDropdown() {
    const dropdown = document.getElementById('summaryWorkerDropdown');
    if (!dropdown) return;
    if (dropdown.classList.contains('show')) {
        dropdown.classList.remove('show');
    } else {
        const input = document.getElementById('summaryWorkerSearch');
        if (input) input.focus();
        showSummaryWorkerDropdown();
    }
}

function filterSummaryWorkerDropdown() {
    const input = document.getElementById('summaryWorkerSearch');
    const dropdown = document.getElementById('summaryWorkerDropdown');
    if (!input || !dropdown) return;

    const query = input.value.trim().toLowerCase();
    const allWorkers = getAllSummaryWorkers();
    const currentSelected = document.getElementById('summaryName') ? document.getElementById('summaryName').value : 'All';

    dropdown.innerHTML = '';

    // All Workers option
    if (!query || 'all workers'.includes(query) || 'all'.includes(query)) {
        const allItem = document.createElement('div');
        allItem.className = 'dropdown-item' + (currentSelected === 'All' ? ' active' : '');
        allItem.style.fontWeight = '700';
        allItem.style.borderBottom = '1px solid var(--border-color)';
        allItem.textContent = ' All Workers';
        allItem.onclick = () => selectSummaryWorker('All');
        dropdown.appendChild(allItem);
    }

    const filtered = allWorkers.filter(w => w.toLowerCase().includes(query));

    if (filtered.length > 0) {
        filtered.forEach(w => {
            const item = document.createElement('div');
            item.className = 'dropdown-item' + (currentSelected === w ? ' active' : '');
            item.textContent = w;
            item.onclick = () => selectSummaryWorker(w);
            dropdown.appendChild(item);
        });
    } else if (dropdown.children.length === 0) {
        const noRes = document.createElement('div');
        noRes.className = 'dropdown-item no-results';
        noRes.textContent = 'No matching workers';
        dropdown.appendChild(noRes);
    }
}

function selectSummaryWorker(workerName) {
    const input = document.getElementById('summaryWorkerSearch');
    const select = document.getElementById('summaryName');
    const clearBtn = document.getElementById('summaryWorkerClear');

    if (select) {
        if (workerName !== 'All') {
            let opt = Array.from(select.options).find(o => o.value === workerName);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = workerName;
                opt.textContent = workerName;
                select.appendChild(opt);
            }
        }
        select.value = workerName;
    }

    if (input) {
        input.value = workerName === 'All' ? '' : workerName;
        input.placeholder = workerName === 'All' ? 'Search or select worker...' : workerName;
    }

    if (clearBtn) {
        clearBtn.style.display = workerName !== 'All' ? 'block' : 'none';
    }

    const dropdown = document.getElementById('summaryWorkerDropdown');
    if (dropdown) dropdown.classList.remove('show');

    if (typeof renderStep4Table === 'function') {
        renderStep4Table();
    }
}

function clearSummaryWorkerFilter() {
    selectSummaryWorker('All');
    const input = document.getElementById('summaryWorkerSearch');
    if (input) {
        input.value = '';
        input.placeholder = 'Search or select worker...';
        input.focus();
    }
}

function handleSummaryWorkerKeydown(e) {
    const dropdown = document.getElementById('summaryWorkerDropdown');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!dropdown || !dropdown.classList.contains('show')) {
            showSummaryWorkerDropdown();
            return;
        }
        const items = Array.from(dropdown.querySelectorAll('.dropdown-item:not(.no-results)'));
        if (items.length === 0) return;
        e.preventDefault();
        let activeIdx = items.findIndex(el => el.classList.contains('keyboard-focus') || el.classList.contains('active'));
        if (e.key === 'ArrowDown') {
            activeIdx = (activeIdx + 1) % items.length;
        } else {
            activeIdx = (activeIdx - 1 + items.length) % items.length;
        }
        items.forEach((el, i) => {
            if (i === activeIdx) {
                el.classList.add('keyboard-focus');
                el.scrollIntoView({ block: 'nearest' });
            } else {
                el.classList.remove('keyboard-focus');
            }
        });
        return;
    } else if (e.key === 'Enter') {
        e.preventDefault();
        if (dropdown && dropdown.classList.contains('show')) {
            const focused = dropdown.querySelector('.dropdown-item.keyboard-focus');
            if (focused) {
                focused.click();
                return;
            }
        }
        const input = document.getElementById('summaryWorkerSearch');
        const query = (input ? input.value : '').trim().toLowerCase();
        if (!query || query === 'all' || query === 'all workers') {
            selectSummaryWorker('All');
            return;
        }
        const allWorkers = getAllSummaryWorkers();
        const exact = allWorkers.find(w => w.toLowerCase() === query);
        if (exact) {
            selectSummaryWorker(exact);
            return;
        }
        const starts = allWorkers.find(w => w.toLowerCase().startsWith(query));
        if (starts) {
            selectSummaryWorker(starts);
            return;
        }
        const includes = allWorkers.find(w => w.toLowerCase().includes(query));
        if (includes) {
            selectSummaryWorker(includes);
            return;
        }
    } else if (e.key === 'Escape') {
        if (dropdown) dropdown.classList.remove('show');
    }
}

function downloadExcelStep1() {
    if (step1Data.length === 0) return alert('No data to download.');
    const ws = XLSX.utils.json_to_sheet(step1Data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Step1_Combined");
    XLSX.writeFile(wb, "Step1_" + currentUploadedFileName);
}

function downloadExcelStep2() {
    if (step2Data.length === 0) return alert('No data to download.');
    const ws = XLSX.utils.json_to_sheet(step2Data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Step2_Unpivoted");
    XLSX.writeFile(wb, "Step2_" + currentUploadedFileName);
}

function downloadExcelStep3() {
    const exportData = [];
    document.querySelectorAll('#step3Table tbody tr').forEach(tr => {
        if (!tr.cells || tr.cells.length < 4) return;
        const techInput = tr.cells[1].querySelector('input');
        const techName = techInput ? techInput.value : tr.cells[1].textContent.trim();
        const stsSelect = tr.cells[2].querySelector('select');
        const stsMatch = stsSelect ? stsSelect.value : '';
        const tsNumbers = tr.cells[3].textContent.trim();
        if (!techName) return;
        exportData.push({
            'TECH (from File)': techName,
            'STS Match': stsMatch,
            'Time Sheet Number(s)': tsNumbers
        });
    });

    if (exportData.length === 0) return alert('No data to download.');
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Step3_Mapping");
    XLSX.writeFile(wb, "Step3_" + currentUploadedFileName);
}

function calculatePerWorkerStatsFromStep4(rows) {
    const perWorkerStats = {};
    const workerGroups = {};
    (rows || []).forEach(r => {
        if (!r || !r.NAME) return;
        if (!workerGroups[r.NAME]) workerGroups[r.NAME] = [];
        workerGroups[r.NAME].push(r);
    });

    Object.keys(workerGroups).forEach(wName => {
        const wRows = workerGroups[wName];
        let wMatched = 0;
        let wMismatched = 0;
        wRows.forEach(r => {
            const sUpper = String(r.SUMMARY || '').toUpperCase();
            const match1 = sUpper.match(/^(\d+) MATCHED$/);
            const match2 = sUpper.match(/^(\d+) MATCHED, (\d+) MISMATCHED$/);
            const match3 = sUpper.match(/^(\d+) MISMATCHED$/);
            if (sUpper === 'MATCHED') wMatched++;
            else if (match1) wMatched += parseInt(match1[1], 10);
            else if (match2) {
                wMatched += parseInt(match2[1], 10);
                wMismatched += parseInt(match2[2], 10);
            } else if (match3) {
                wMismatched += parseInt(match3[1], 10);
            } else {
                wMismatched++;
            }
        });
        perWorkerStats[wName] = { submitted: wMatched, notSubmitted: wMismatched };
    });
    return perWorkerStats;
}

function saveAccountsCacheSafely(dept, month, year, perWorkerStats, reconRows) {
    const isAllDept = (dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS');
    if (isAllDept && Array.isArray(allDepartments)) {
        allDepartments.forEach(d => {
            if (d !== 'Admin ID' && !d.toLowerCase().includes('accounts')) {
                try {
                    localStorage.removeItem(`accountsRecon_${d}_${month}_${year}`);
                    localStorage.removeItem(`accountsStats_${d}_${month}_${year}`);
                } catch (e) { }
            }
        });
    }

    const statsKey = `accountsStats_${dept}_${month}_${year}`;
    const reconKey = `accountsRecon_${dept}_${month}_${year}`;
    const compactRecon = (reconRows || []).map(r => ({
        NAME: r.NAME || '',
        DATE: r.DATE || '',
        DPRS_TS: r.DPRS_TS || '',
        STS_TS: r.STS_TS || '',
        SUMMARY: r.SUMMARY || ''
    }));

    const tryWrite = (key, valueStr) => {
        try {
            localStorage.setItem(key, valueStr);
            return true;
        } catch (err) {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const k = localStorage.key(i);
                if (k && (k.startsWith('accountsRecon_') || k.startsWith('accountsStats_')) && k !== statsKey && k !== reconKey) {
                    localStorage.removeItem(k);
                }
            }
            try {
                localStorage.setItem(key, valueStr);
                return true;
            } catch (e2) {
                return false;
            }
        }
    };

    tryWrite(statsKey, JSON.stringify(perWorkerStats));
    tryWrite(reconKey, JSON.stringify(compactRecon));
}

function notifyAccountsResult(msg, type = 'success') {
    if (typeof showToast === 'function') {
        showToast(msg, type);
    } else {
        alert(msg);
    }
}

async function showAccountsCommentInPortal() {
    if (!step4Data || step4Data.length === 0) {
        return notifyAccountsResult('Please fetch and compare data or load Step 4 History first.', 'info');
    }
    const dept = document.getElementById('summaryDept').value || 'ALL DEPARTMENT';
    const month = document.getElementById('summaryMonth').value;
    const year = document.getElementById('summaryYear').value;

    if (!dept || !month || !year) {
        return notifyAccountsResult('Please select department, month, and year.', 'error');
    }

    const perWorkerStats = calculatePerWorkerStatsFromStep4(step4Data);
    saveAccountsCacheSafely(dept, month, year, perWorkerStats, step4Data);

    const progressCtrl = startAccountsCommentProgress(dept, step4Data.length, perWorkerStats);
    try {
        const res = await postAccountsJsonWithRetry({
            action: 'saveAccountsStats',
            department: dept,
            monthYear: `${month} ${year}`,
            stats: perWorkerStats,
            reconciliation: step4Data
        });
        progressCtrl.finish(!!(res && res.status === 'success'));
        if (res && res.status === 'success') {
            notifyAccountsResult('Accounts comments fetched & updated!', 'success');
        } else {
            notifyAccountsResult((res && res.message) || 'Failed to update Accounts Comments on Drive.', 'error');
        }
    } catch (e) {
        progressCtrl.finish(false);
        notifyAccountsResult('Updated locally, but server sync failed: ' + (e.message || 'Network error'), 'error');
    }
}

function downloadSummaryExcel() {
    if (step4Data.length === 0) return alert('No data to download.');

    const nameSelect = document.getElementById('summaryName');
    const nameFilter = nameSelect ? nameSelect.value : 'All';
    let dataToExport = step4Data;
    if (nameFilter !== 'All') {
        dataToExport = step4Data.filter(r => r.NAME === nameFilter);
    }

    if (dataToExport.length === 0) return alert('No data to download for selected name.');

    let matchedCount = 0;
    let mismatchedCount = 0;
    dataToExport.forEach(row => {
        const summaryUpper = row.SUMMARY.toUpperCase();

        let match1 = summaryUpper.match(/^(\d+) MATCHED$/);
        let match2 = summaryUpper.match(/^(\d+) MATCHED, (\d+) MISMATCHED$/);
        let match3 = summaryUpper.match(/^(\d+) MISMATCHED$/);

        if (summaryUpper === 'MATCHED') {
            matchedCount++;
        } else if (match1) {
            matchedCount += parseInt(match1[1], 10);
        } else if (match2) {
            matchedCount += parseInt(match2[1], 10);
            mismatchedCount += parseInt(match2[2], 10);
        } else if (match3) {
            mismatchedCount += parseInt(match3[1], 10);
        } else {
            mismatchedCount++;
        }
    });

    const exportArray = dataToExport.map(row => ({
        NAME: row.NAME,
        DATE: row.DATE,
        'DPRS TIME SHEET NUMBER': row.DPRS_TS,
        'STS TIME SHEET NUMBER': row.STS_TS,
        SUMMARY: row.SUMMARY
    }));

    exportArray.push({
        NAME: '',
        DATE: '',
        'DPRS TIME SHEET NUMBER': '',
        'STS TIME SHEET NUMBER': 'TOTAL',
        SUMMARY: `matched\t${matchedCount}` // Using tab or something so user can see it or they can parse it
    });
    exportArray.push({
        NAME: '',
        DATE: '',
        'DPRS TIME SHEET NUMBER': '',
        'STS TIME SHEET NUMBER': '',
        SUMMARY: `mis matched\t${mismatchedCount}`
    });

    const ws = XLSX.utils.json_to_sheet(exportArray);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Summary");

    let fileName = "Accounts_Summary_" + currentUploadedFileName;
    if (nameFilter !== 'All') {
        fileName = "Accounts_Summary_" + nameFilter + "_" + currentUploadedFileName;
    }

    XLSX.writeFile(wb, fileName);
}

async function saveStep3ToDrive() {
    if (!step2Data || step2Data.length === 0) {
        return alert('No data to save in Step 3. Please upload and process Excel files first.');
    }

    const selections = getCurrentStep3Selections();
    const exportMapping = [];
    document.querySelectorAll('#step3Table tbody tr').forEach(tr => {
        if (!tr.cells || tr.cells.length < 4) return;
        const techInput = tr.cells[1].querySelector('input');
        const techName = techInput ? techInput.value.trim() : tr.cells[1].textContent.trim();
        const stsInput = tr.cells[2].querySelector('.step3-search-input');
        const stsSelect = tr.cells[2].querySelector('select');
        const stsMatch = (stsInput ? (stsInput.dataset.workerName || stsInput.value) : (stsSelect ? stsSelect.value : '')).replace(/\s*\(\d+%\s*match\)$/i, '').trim();
        const tsNumbers = tr.cells[3].textContent.trim();
        if (techName) {
            exportMapping.push({
                tech: techName,
                matchedWorker: stsMatch,
                tsNumbers: tsNumbers
            });
        }
    });

    step3Data = exportMapping;

    const dept = (document.getElementById('summaryDept') ? document.getElementById('summaryDept').value : '') || 'ALL DEPARTMENT';
    const month = (document.getElementById('summaryMonth') ? document.getElementById('summaryMonth').value : '') || 'May';
    const year = (document.getElementById('summaryYear') ? document.getElementById('summaryYear').value : '') || new Date().getFullYear();

    showLoading(true, 'Saving Step 3 Tech Mapping to Masterscan / Accounts History...');
    const payload = {
        action: 'saveAccountsStepData',
        step: 3,
        stepName: 'Step 3: Tech Mapping',
        department: dept,
        monthYear: `${month} ${year}`,
        fileName: `Step3_TechMapping_${dept}_${month}-${year}_${new Date().getTime()}`,
        step3Data: exportMapping,
        step2Data: step2Data,
        selections: selections
    };

    try {
        const res = await postAccountsJsonWithRetry(payload);
        showLoading(false);
        if (res && res.status === 'success') {
            notifyAccountsResult(res.message || 'Step 3 Tech Mapping saved to Masterscan / Accounts History!', 'success');
        } else {
            notifyAccountsResult((res && res.message) || 'Failed to save Step 3 to Google Drive.', 'error');
        }
    } catch (e) {
        showLoading(false);
        notifyAccountsResult('Error saving Step 3 to Google Drive: ' + (e.message || 'Network error'), 'error');
    }
}

async function saveToDrive() {
    if (step4Data.length === 0) return alert('No data to save.');

    const dept = document.getElementById('summaryDept').value || 'ALL DEPARTMENT';
    const month = document.getElementById('summaryMonth').value || 'May';
    const year = document.getElementById('summaryYear').value || new Date().getFullYear();

    showLoading(true, 'Saving Step 4 Summary to Masterscan / Accounts History...');
    const payload = {
        action: 'saveAccountsStepData',
        step: 4,
        stepName: 'Step 4: Final Summary',
        department: dept,
        monthYear: `${month} ${year}`,
        fileName: `Step4_Summary_${dept}_${month}-${year}_${new Date().getTime()}`,
        step4Data: step4Data
    };

    try {
        const res = await postAccountsJsonWithRetry(payload);
        showLoading(false);
        if (res && res.status === 'success') {
            notifyAccountsResult(res.message || 'Step 4 Summary saved to Masterscan / Accounts History!', 'success');
        } else {
            notifyAccountsResult((res && res.message) || 'Failed to save Step 4 summary to Google Drive.', 'error');
        }
    } catch (e) {
        showLoading(false);
        notifyAccountsResult('Error saving Step 4 summary to Google Drive: ' + (e.message || 'Network error'), 'error');
    }
}

// --- HISTORY ---
async function loadHistory() {
    const dept = document.getElementById('histDept') ? document.getElementById('histDept').value : '';
    const month = document.getElementById('histMonth') ? document.getElementById('histMonth').value : '';
    const year = document.getElementById('histYear') ? document.getElementById('histYear').value : '';

    if (!dept || !month || !year) return;

    showLoading(true, 'Fetching accounts history from Drive...');
    try {
        const url = `${SCRIPT_URL}?action=getAccountsHistory&department=${encodeURIComponent(dept)}&monthYear=${encodeURIComponent(month + ' ' + year)}`;
        const res = await fetch(url).then(r => r.json());
        showLoading(false);

        const div = document.getElementById('historyResults');
        if (res.status === 'success') {
            if (!res.files || res.files.length === 0) {
                div.innerHTML = '<p style="color: var(--text-secondary); text-align: center; padding: 25px;">No saved history found for selected filters.</p>';
            } else {
                let html = '<div style="display: flex; flex-direction: column; gap: 12px;">';
                res.files.forEach(f => {
                    const isStep3 = f.step === 3;
                    const badgeBg = isStep3 ? '#e0e7ff' : '#dcfce7';
                    const badgeColor = isStep3 ? '#4338ca' : '#15803d';
                    const badgeText = isStep3 ? 'Step 3 (Tech Mapping)' : 'Step 4 (Final Summary)';

                    html += `
                        <div style="padding: 14px 18px; border: 1.5px solid var(--border-color, #e2e8f0); border-radius: 10px; background: #ffffff; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; box-shadow: 0 2px 4px rgba(0,0,0,0.03);">
                            <div style="display: flex; flex-direction: column; gap: 4px;">
                                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                    <span style="background: ${badgeBg}; color: ${badgeColor}; padding: 3px 10px; border-radius: 20px; font-size: 0.76rem; font-weight: 800; text-transform: uppercase;">${badgeText}</span>
                                    <strong style="font-size: 0.92rem; color: #1e293b;">${f.name}</strong>
                                </div>
                                <div style="font-size: 0.8rem; color: #64748b;">
                                    <span>📅 Saved: <strong>${f.date}</strong></span>
                                    <span style="margin: 0 6px;">•</span>
                                    <span>Dept: <strong>${f.department || dept}</strong></span>
                                    <span style="margin: 0 6px;">•</span>
                                    <span>Month/Year: <strong>${f.monthYear || (month + ' ' + year)}</strong></span>
                                </div>
                            </div>
                            <div style="display: flex; gap: 8px; align-items: center;">
                                <button class="btn-submit" style="background: #4361ee; border-color: #4361ee; font-size: 0.82rem; padding: 7px 15px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;" onclick="openHistoryRecord('${f.id}')">
                                    Open & Continue in ${isStep3 ? 'Step 3' : 'Step 4'}
                                </button>
                                <a href="${f.url}" target="_blank" class="btn-back" style="text-decoration: none; font-size: 0.82rem; padding: 7px 12px; display: inline-flex; align-items: center; gap: 4px;">
                                    Drive File
                                </a>
                            </div>
                        </div>
                    `;
                });
                html += '</div>';
                div.innerHTML = html;
            }
        } else {
            div.innerHTML = '<p>Error loading history.</p>';
        }
    } catch (e) {
        showLoading(false);
        alert('Network error loading history.');
    }
}

async function syncPreviousDataFolders() {
    showLoading(true, 'Syncing previous history & comments across Drive folders...');
    try {
        const res = await fetch(`${SCRIPT_URL}?action=syncAccountsData`).then(r => r.json());
        showLoading(false);
        if (res && res.status === 'success') {
            notifyAccountsResult(res.message || 'Previous data synced across Drive folders!', 'success');
            await loadHistory();
        } else {
            notifyAccountsResult((res && res.message) || 'Failed to sync previous Drive folders.', 'error');
        }
    } catch (e) {
        showLoading(false);
        notifyAccountsResult('Error syncing previous data: ' + (e.message || 'Network error'), 'error');
    }
}

function setSelectValueSafe(selectEl, value) {
    if (!selectEl || !value) return;
    const target = String(value).trim();
    const opts = Array.from(selectEl.options || []);
    const match = opts.find(o => o.value === target || o.value.trim().toLowerCase() === target.toLowerCase());
    if (match) {
        selectEl.value = match.value;
    } else {
        const opt = document.createElement('option');
        opt.value = target;
        opt.textContent = target;
        selectEl.appendChild(opt);
        selectEl.value = target;
    }
}

function parseDeptMonthFromHistoryMeta(data, fileName) {
    let department = (data && data.department) ? String(data.department).trim() : '';
    let monthYear = (data && data.monthYear) ? String(data.monthYear).trim() : '';
    if ((!department || !monthYear) && fileName) {
        const match = String(fileName).match(/^Step[34]_(?:TechMapping|Summary)_(.+?)_([A-Za-z]+-\d{4})_/);
        if (match) {
            if (!department) department = match[1].trim();
            if (!monthYear) monthYear = match[2].replace('-', ' ').trim();
        }
    }
    if (!department && document.getElementById('histDept')) {
        department = document.getElementById('histDept').value || 'ALL DEPARTMENT';
    }
    if (!monthYear && document.getElementById('histMonth') && document.getElementById('histYear')) {
        monthYear = `${document.getElementById('histMonth').value} ${document.getElementById('histYear').value}`.trim();
    }
    return { department, monthYear };
}

function syncSummaryWorkerOptionsFromStep4() {
    const nameSelect = document.getElementById('summaryName');
    if (nameSelect && typeof getAllSummaryWorkers === 'function') {
        nameSelect.innerHTML = '<option value="All">All Workers</option>';
        getAllSummaryWorkers().forEach(workerName => {
            const opt = document.createElement('option');
            opt.value = workerName;
            opt.textContent = workerName;
            nameSelect.appendChild(opt);
        });
    }
    if (typeof selectSummaryWorker === 'function') {
        selectSummaryWorker('All');
    }
}

async function openHistoryRecord(fileId) {
    if (!fileId) return;
    showLoading(true, 'Loading saved record from Drive...');
    try {
        const url = `${SCRIPT_URL}?action=getAccountsHistoryDetail&fileId=${encodeURIComponent(fileId)}`;
        const res = await fetch(url).then(r => r.json());
        showLoading(false);

        if (res.status !== 'success' || !res.data) {
            return alert('Could not load history record details.');
        }

        const data = res.data;
        const stepNum = parseInt(data.step, 10) || 3;
        const sDept = document.getElementById('summaryDept');
        if (sDept && sDept.options && sDept.options.length <= 1 && typeof populateDropdowns === 'function') {
            populateDropdowns();
        }
        const { department, monthYear } = parseDeptMonthFromHistoryMeta(data, res.fileName);

        // Switch to Accounts Wizard view
        switchSection('wizardSection');

        if (stepNum === 3) {
            // Restore Step 3 data
            if (data.step2Data && data.step2Data.length > 0) {
                step2Data = data.step2Data;
                renderStep2Table();
            }
            setSelectValueSafe(sDept, department);
            if (monthYear) {
                const parts = monthYear.split(/\s+/);
                setSelectValueSafe(document.getElementById('summaryMonth'), parts[0]);
                setSelectValueSafe(document.getElementById('summaryYear'), parts[1]);
            }

            step3UndoStack = [];
            step3RedoStack = [];
            generateStep3Data(data.selections || {});
            goToStep(3);
            notifyAccountsResult(`Loaded Step 3 Tech Mapping saved on ${data.dateStr || 'history'}! You can edit or proceed to Step 4.`, 'success');
        } else {
            // Restore Step 4 data
            step4Data = sanitizeLoadedStep4Rows(data.step4Data);
            setSelectValueSafe(sDept, department);
            if (monthYear) {
                const parts = monthYear.split(/\s+/);
                setSelectValueSafe(document.getElementById('summaryMonth'), parts[0]);
                setSelectValueSafe(document.getElementById('summaryYear'), parts[1]);
            }

            syncSummaryWorkerOptionsFromStep4();
            renderStep4Table();
            goToStep(4);
            notifyAccountsResult(`Loaded Step 4 Final Summary saved on ${data.dateStr || 'history'}!`, 'success');
        }
    } catch (e) {
        showLoading(false);
        alert('Error loading history record: ' + e.message);
    }
}


// ===== ZOOM AND FULLSCREEN =====
function applyZoom(sourceSlider) {
    let zoomVal = 100;
    if (sourceSlider) {
        zoomVal = parseInt(sourceSlider.value);
    } else {
        const slider = document.querySelector('.zoomSliderInput');
        if (slider) zoomVal = parseInt(slider.value);
    }

    const sliders = document.querySelectorAll('.zoomSliderInput');
    sliders.forEach(s => s.value = zoomVal);

    const texts = document.querySelectorAll('.zoomText');
    texts.forEach(t => t.textContent = zoomVal + '%');

    const tables = document.querySelectorAll('.table-container table');
    tables.forEach(table => {
        table.style.zoom = zoomVal / 100;
    });
}

function zoomIn() {
    const slider = document.querySelector('.zoomSliderInput');
    if (slider && parseInt(slider.value) < 150) {
        let newVal = parseInt(slider.value) + 10;
        const sliders = document.querySelectorAll('.zoomSliderInput');
        sliders.forEach(s => s.value = newVal);
        applyZoom();
    }
}

function zoomOut() {
    const slider = document.querySelector('.zoomSliderInput');
    if (slider && parseInt(slider.value) > 50) {
        let newVal = parseInt(slider.value) - 10;
        const sliders = document.querySelectorAll('.zoomSliderInput');
        sliders.forEach(s => s.value = newVal);
        applyZoom();
    }
}

let isFullscreen = false;
function toggleFullscreen() {
    const container = document.querySelector('.container');
    const icons = document.querySelectorAll('.fullscreenIcon');
    isFullscreen = !isFullscreen;

    if (isFullscreen) {
        container.classList.add('fullscreen-mode');
        icons.forEach(icon => {
            icon.innerHTML = '<polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
        });
    } else {
        container.classList.remove('fullscreen-mode');
        icons.forEach(icon => {
            icon.innerHTML = '<polyline points="4 14 4 20 10 20"></polyline><polyline points="20 10 20 4 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
        });
    }
}

// ===== PREVENT ACCIDENTAL EXIT (LEAVE SITE CONFIRMATION) =====
window.addEventListener('beforeunload', function (e) {
    const timesheetSection = document.getElementById('timesheetSection');
    const homeSection = document.getElementById('homeSection');
    const accountsModeSection = document.getElementById('accountsModeSection');
    const loginSection = document.getElementById('accountsLoginSection') || document.getElementById('loginSection');

    const inTimesheet = timesheetSection && !timesheetSection.classList.contains('hidden') && typeof isLocked !== 'undefined' && !isLocked;
    const inPortal = (homeSection && !homeSection.classList.contains('hidden')) || (accountsModeSection && !accountsModeSection.classList.contains('hidden'));
    const notInLogin = loginSection ? loginSection.classList.contains('hidden') : true;

    if (inTimesheet || (inPortal && notInLogin)) {
        e.preventDefault();
        e.returnValue = '';
    }
});
