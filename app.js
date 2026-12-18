const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyyAfDeE-dM6fRXXH3VkKti6Qux2aO-E4oYroaoyMgNiRNXEuJhg7PcobO7NfGhnohItw/exec';
let currentWorker = '', currentMonth = '', currentYear = '', currentData = [], daysInMonth = 0, entryMode = 'month', isAdmin = false, masterWorkerList = {}, masterAdmins = [], currentDepartment = '', isLocked = false, selectedDayOnly = null, gasApiVersion = 1;

const CACHE_KEY_WORKERS = 'mse_cached_worker_list';
const CACHE_KEY_ADMINS = 'mse_cached_admins';
const DEFAULT_INITIAL_DEPTS = {
    "Department 1": [],
    "Department 2": [],
    "Department 3": [],
    "Department 4": [],
    "Department 5": []
};

function loadCachedWorkerList() {
    try {
        const cachedWorkers = localStorage.getItem(CACHE_KEY_WORKERS);
        const cachedAdmins = localStorage.getItem(CACHE_KEY_ADMINS);
        if (cachedWorkers) {
            const parsed = JSON.parse(cachedWorkers);
            if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
                const cleanMap = {};
                Object.keys(parsed).forEach(k => {
                    if (typeof k === 'string' && k.trim() && !/^\[object\s+[^\]]+\]$/i.test(k.trim()) && !/^(all|all\s*departments?|all\s*department|undefined|null|nan)$/i.test(k.trim())) {
                        cleanMap[k] = parsed[k];
                    }
                });
                if (Object.keys(cleanMap).length > 0) masterWorkerList = cleanMap;
            }
        }
        if (cachedAdmins) {
            const parsedAdmins = JSON.parse(cachedAdmins);
            if (Array.isArray(parsedAdmins) && parsedAdmins.length > 0) {
                masterAdmins = parsedAdmins;
            }
        }
    } catch (e) {
        console.warn('Could not load cached master list', e);
    }

    if (!masterWorkerList || Object.keys(masterWorkerList).length === 0) {
        masterWorkerList = Object.assign({}, DEFAULT_INITIAL_DEPTS);
    }
}

function initApp() {
    loadCachedWorkerList();
    populateDepartmentDropdown();
    if (typeof populateDropdowns === 'function') populateDropdowns();
    setDefaultMonthYear();
    updateClock();
    setInterval(updateClock, 60000);
    refreshWorkerListFromMaster();

    // Set up exit modal handlers
    const btnSave = document.getElementById('btnExitSave');
    if (btnSave) {
        btnSave.onclick = async () => {
            closeModal('exitConfirmModal');
            const saved = await submitTimesheet();
            if (saved) exitTimesheet();
        };
    }
    const btnNoSave = document.getElementById('btnExitNoSave');
    if (btnNoSave) {
        btnNoSave.onclick = () => {
            closeModal('exitConfirmModal');
            exitTimesheet();
        };
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}

function updateClock() { const now = new Date(); const clockEl = document.getElementById('currentDateTime'); if (clockEl) clockEl.textContent = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }

function setDefaultMonthYear() { const now = new Date(); const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']; document.getElementById('monthSelect').value = months[now.getMonth()]; document.getElementById('yearSelect').value = now.getFullYear(); document.getElementById('dateSelect').valueAsDate = now; }

function setEntryMode(mode) {
    entryMode = mode;
    document.getElementById('btnModeDay').classList.toggle('active', mode === 'day');
    document.getElementById('btnModeMonth').classList.toggle('active', mode === 'month');
    document.getElementById('dateGroup').style.display = mode === 'day' ? 'flex' : 'none';
    document.getElementById('monthGroup').style.display = mode === 'month' ? 'flex' : 'none';
    document.getElementById('yearGroup').style.display = mode === 'month' ? 'flex' : 'none';
}

function getDaysInMonth(m, y) { return new Date(y, getMonthIndex(m) + 1, 0).getDate(); }
function getDayName(d) { return ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][d.getDay()]; }
function getMonthIndex(m) { return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m); }
function formatDate(d, m, y) { return `${String(d).padStart(2, '0')}/${String(getMonthIndex(m) + 1).padStart(2, '0')}/${y}`; }

function showLoading(txt, options) {
    const opts = options || {};
    const overlay = document.getElementById('loadingOverlay');
    if (opts.skipAutoProgress) {
        const textEl = document.getElementById('loadingText');
        if (textEl) textEl.textContent = txt || 'Loading...';
        if (overlay) overlay.classList.remove('hidden');
        return;
    }
    if (typeof startTimedLoadingProgress === 'function' && typeof getLoadingOperationMeta === 'function') {
        const meta = getLoadingOperationMeta(txt || 'Loading...');
        if (typeof _activeLoadingState !== 'undefined' && _activeLoadingState && !_activeLoadingState.managed && _activeLoadingState.baseLabel === meta.clean) {
            if (overlay) overlay.classList.remove('hidden');
            return;
        }
        startTimedLoadingProgress(meta.clean, getStoredLoadingEtaMs(meta.opKey, meta.defaultMs), { managed: false });
        return;
    }
    const textEl = document.getElementById('loadingText');
    if (textEl) textEl.textContent = txt || 'Loading...';
    if (overlay) overlay.classList.remove('hidden');
}
function hideLoading() {
    if (typeof stopActiveLoadingTimer === 'function') stopActiveLoadingTimer(true);
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.classList.add('hidden');
    if (typeof resetLoadingProgress === 'function') resetLoadingProgress();
}
let toastTimer = null;
function showToast(msg, type = 'success') { const toast = document.getElementById('toast'), tMsg = document.getElementById('toastMessage'), tIco = document.getElementById('toastIcon'); if (!toast || !tMsg || !tIco) return; tMsg.textContent = msg; toast.className = `toast ${type}`; tIco.textContent = type === 'success' ? '✓' : (type === 'info' ? 'i' : '✗'); if (toastTimer) clearTimeout(toastTimer); setTimeout(() => toast.classList.add('show'), 10); toastTimer = setTimeout(() => toast.classList.remove('show'), 4500); }

function showSection(id) {
    document.getElementById('homeSection').style.display = id === 'home' ? 'block' : 'none';
    document.getElementById('timesheetSection').classList.toggle('hidden', id !== 'timesheet');

    const accSection = document.getElementById('accountsPortalSection');
    if (accSection) {
        accSection.classList.toggle('hidden', id !== 'accounts');
    }
}

let currentAdminUser = null;

async function refreshWorkerListFromMaster(retryCount = 0, force = true) {
    try {
        const cacheBuster = force ? `&nocache=true&refresh=true&_t=${Date.now()}` : `&_t=${Date.now()}`;
        const res = await fetch(`${SCRIPT_URL}?action=getWorkerList${cacheBuster}`, { cache: 'no-store' }).then(r => r.json());
        if (res && res.status === 'success' && res.data && Object.keys(res.data).length > 0) {
            if (res.apiVersion) gasApiVersion = Math.max(gasApiVersion, Number(res.apiVersion) || 1);
            masterWorkerList = res.data;
            masterAdmins = res.admins || [];
            try {
                localStorage.setItem(CACHE_KEY_WORKERS, JSON.stringify(masterWorkerList));
                localStorage.setItem(CACHE_KEY_ADMINS, JSON.stringify(masterAdmins));
            } catch (e) { }
            populateDepartmentDropdown(true);
            if (typeof populateDropdowns === 'function') populateDropdowns();
        } else if (retryCount < 2) {
            setTimeout(() => refreshWorkerListFromMaster(retryCount + 1, force), 2000);
        }
    } catch (e) {
        console.error('Master list fetch failed', e);
        if (retryCount < 2) {
            setTimeout(() => refreshWorkerListFromMaster(retryCount + 1, force), 3000);
        }
    }
}

function populateDepartmentDropdown(preserveWorker = false) {
    const deptSelect = document.getElementById('departmentSelect');
    if (!deptSelect) return;
    const currentVal = deptSelect.value;
    deptSelect.innerHTML = '<option value="">Select Department</option>';

    let availableDepts = Object.keys(masterWorkerList || {}).filter(dept => !dept.toLowerCase().includes('accounts') && !isGenericAllDepartment(dept));

    if (isAdmin && currentAdminUser && currentAdminUser.allowedDepts && !currentAdminUser.allowedDepts.includes('ALL')) {
        availableDepts = availableDepts.filter(dept => currentAdminUser.allowedDepts.includes(dept));
    } else if (isAdmin || (currentAdminUser && currentAdminUser.allowedDepts && currentAdminUser.allowedDepts.includes('ALL'))) {
        const optAll = document.createElement('option');
        optAll.value = 'ALL DEPARTMENT';
        optAll.textContent = 'ALL DEPARTMENT';
        deptSelect.appendChild(optAll);
    }

    availableDepts.forEach(dept => {
        const opt = document.createElement('option');
        opt.value = dept;
        opt.textContent = dept;
        deptSelect.appendChild(opt);
    });

    if (availableDepts.length === 1 && !isAdmin) {
        deptSelect.value = availableDepts[0];
    } else if (currentVal && (availableDepts.includes(currentVal) || currentVal === 'ALL DEPARTMENT')) {
        deptSelect.value = currentVal;
    } else {
        deptSelect.value = '';
    }

    loadWorkerList(preserveWorker);
}

function loadWorkerList(preserveWorker = false) {
    const dept = document.getElementById('departmentSelect').value;
    const input = document.getElementById('workerSelect');
    const dropdown = document.getElementById('customWorkerDropdown');
    const currentWorkerVal = input ? input.value : '';
    const wasOpen = dropdown ? dropdown.classList.contains('show') : false;

    if (!preserveWorker) {
        input.value = '';
        delete input.dataset.dept;
    } else if (currentWorkerVal && dept) {
        const exists = findWorkerDepartment(currentWorkerVal);
        if (!exists && !isAdmin) {
            input.value = '';
            delete input.dataset.dept;
        }
    }

    dropdown.innerHTML = '';
    if (dept) {
        filterCustomWorkerList();
        if (wasOpen) {
            dropdown.classList.add('show');
        }
    } else {
        dropdown.classList.remove('show');
    }
}

function togglePasswordVisibility(id) {
    const el = document.getElementById(id);
    const btn = el.nextElementSibling;
    if (el.type === 'password') {
        el.type = 'text';
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';
    } else {
        el.type = 'password';
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    }
}

function showCustomWorkerList() {
    const dept = document.getElementById('departmentSelect').value;
    if (!dept) {
        showToast('Select Department first', 'info');
        return;
    }
    filterCustomWorkerList();
    document.getElementById('customWorkerDropdown').classList.add('show');
}

function filterCustomWorkerList() {
    const dept = document.getElementById('departmentSelect').value;
    const inputVal = document.getElementById('workerSelect').value.toLowerCase();
    const dropdown = document.getElementById('customWorkerDropdown');
    dropdown.innerHTML = '';

    let workerPool = [];
    if (dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS') {
        allDepartments.forEach(d => {
            if (d !== 'Admin ID' && !d.toLowerCase().includes('accounts')) {
                (masterWorkerList[d] || []).forEach(w => {
                    const wName = typeof w === 'string' ? w : w.name;
                    if (!workerPool.some(item => (typeof item === 'string' ? item : item.name) === wName)) {
                        workerPool.push(typeof w === 'string' ? { name: w, dept: d } : { ...w, dept: d });
                    }
                });
            }
        });
    } else if (dept && masterWorkerList[dept]) {
        workerPool = masterWorkerList[dept].map(w => typeof w === 'string' ? { name: w, dept: dept } : { ...w, dept: dept });
    }

    if (workerPool.length > 0) {
        const filtered = workerPool.filter(worker => {
            const wName = typeof worker === 'string' ? worker : worker.name;
            return wName.toLowerCase().includes(inputVal);
        });

        if (filtered.length > 0) {
            filtered.forEach(worker => {
                const wName = typeof worker === 'string' ? worker : worker.name;
                const wDept = worker.dept || '';
                const div = document.createElement('div');
                div.className = 'dropdown-item';
                if (wDept && (dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS')) {
                    div.innerHTML = `<span style="font-weight: 500;">${wName}</span><span style="font-size: 0.72rem; color: var(--text-muted); margin-left: 8px; background: rgba(0,0,0,0.06); padding: 2px 6px; border-radius: 4px;">${wDept}</span>`;
                } else {
                    div.textContent = wName;
                }
                div.onclick = () => selectWorker(wName, wDept);
                dropdown.appendChild(div);
            });
        } else {
            const div = document.createElement('div');
            div.className = 'dropdown-item no-results';
            div.textContent = 'No matching workers';
            dropdown.appendChild(div);
        }
    }
}

function selectWorker(name, dept) {
    const input = document.getElementById('workerSelect');
    input.value = name;
    if (dept) {
        input.dataset.dept = dept;
    } else {
        delete input.dataset.dept;
    }
    document.getElementById('customWorkerDropdown').classList.remove('show');
}

function isGenericAllDepartment(deptName) {
    if (typeof deptName !== 'string') return true;
    const s = deptName.trim();
    return !s || /^\[object\s+[^\]]+\]$/i.test(s) || /^(undefined|null|nan|all|all\s*departments?|all\s*department|accounts|accounts\s*history|accounts_history|accounts_summaries|admin|admin\s*id|unknown|password|pwd|e-?mail|email\s*id|mail|mail\s*id)$/i.test(s) || /\bmail\s*id\b/i.test(s);
}

function sanitizeDeptString(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    return isGenericAllDepartment(s) ? '' : s;
}

function findWorkerDepartment(workerName) {
    const input = document.getElementById('workerSelect');
    const dsDept = sanitizeDeptString(input && input.dataset ? input.dataset.dept : '');
    if (dsDept && input.value.trim().replace(/\s+/g, ' ').toLowerCase() === (workerName || '').trim().replace(/\s+/g, ' ').toLowerCase()) {
        return dsDept;
    }
    if (!workerName || !masterWorkerList) return null;
    const clean = workerName.trim().replace(/\s+/g, ' ').toLowerCase();
    const cleanCompact = clean.replace(/[^a-z0-9]/g, '');
    const tokenMatches = new Set();
    for (const d of Object.keys(masterWorkerList)) {
        if (d === 'Admin ID' || d.toLowerCase().includes('admin') || d.toLowerCase().includes('accounts') || isGenericAllDepartment(d)) continue;
        const workers = masterWorkerList[d] || [];
        const match = workers.find(w => {
            const wName = (typeof w === 'string' ? w : w.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
            return wName === clean;
        });
        if (match) return d;
        if (cleanCompact) {
            workers.forEach(w => {
                const wName = (typeof w === 'string' ? w : w.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
                if (!wName) return;
                if (wName.replace(/[^a-z0-9]/g, '') === cleanCompact) {
                    tokenMatches.add(d);
                } else if (clean.length >= 3) {
                    const parts = wName.split(/\s+/).filter(Boolean);
                    if (parts.includes(clean) || wName.startsWith(clean + ' ')) {
                        tokenMatches.add(d);
                    }
                }
            });
        }
    }
    if (tokenMatches.size === 1) return Array.from(tokenMatches)[0];
    return null;
}

function getEffectiveSaveDepartment() {
    const cleanCur = sanitizeDeptString(currentDepartment);
    if (cleanCur) {
        currentDepartment = findMasterListDeptKey(cleanCur) || cleanCur;
        return currentDepartment;
    }
    const fromWorker = sanitizeDeptString(findWorkerDepartment(currentWorker));
    if (fromWorker) {
        currentDepartment = findMasterListDeptKey(fromWorker) || fromWorker;
        return currentDepartment;
    }
    const selDept = sanitizeDeptString(document.getElementById('departmentSelect')?.value || '');
    if (selDept) {
        currentDepartment = findMasterListDeptKey(selDept) || selDept;
        return currentDepartment;
    }
    return '';
}

// Close dropdown when clicking outside
document.addEventListener('click', (e) => {
    if (!e.target.closest('.dropdown-wrapper')) {
        const dropdown = document.getElementById('customWorkerDropdown');
        if (dropdown) dropdown.classList.remove('show');
    }
});

function toggleAdminLogin() {
    if (isAdmin) {
        // If already admin, clicking should just logout immediately
        performLogout();
    } else {
        document.getElementById('loginModal').classList.add('show');
    }
}

function performLogout() {
    isAdmin = false;
    currentAdminUser = null;
    document.body.classList.remove('admin-active');

    // Clean up UI instantly
    document.getElementById('btnAdminNav').textContent = 'Supervisor Portal';
    document.getElementById('welcomeGreeting').textContent = 'Welcome back!';
    document.getElementById('workerPasswordGroup').style.display = 'flex';
    document.getElementById('workerPassword').value = '';

    const loginLink = document.querySelector('.admin-login-link');
    if (loginLink) loginLink.textContent = 'Login as Supervisor';

    // Hide admin verification panels
    document.getElementById('btnAdminVerify').style.display = 'none';
    document.getElementById('btnHeaderVerify').style.display = 'none';

    // Close the modal instantly
    closeModal('logoutModal');

    // Exit any active timesheet view
    exitTimesheet();

    // Repopulate all departments for normal worker selection
    populateDepartmentDropdown();

    showToast('Logged out of Supervisor');
}

function closeModal(id) { document.getElementById(id).classList.remove('show'); }

async function handleAdminLogin() {
    const id = document.getElementById('adminId').value.trim();
    const pw = document.getElementById('adminPassword').value;

    if (!id || !pw) {
        showToast('Please enter User ID and Password', 'error');
        return;
    }

    // If masterAdmins is not loaded yet, fetch it on the fly
    if (!masterAdmins || masterAdmins.length === 0) {
        showLoading('Checking Supervisor credentials...');
        try {
            const res = await fetch(`${SCRIPT_URL}?action=getWorkerList&nocache=true&refresh=true&_t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json());
            if (res.status === 'success') {
                masterWorkerList = res.data || {};
                masterAdmins = res.admins || [];
                populateDepartmentDropdown();
            }
        } catch (e) { }
        hideLoading();
    }

    const admin = masterAdmins.find(a => (a.name || a.id || '').trim().toLowerCase() === id.toLowerCase() && String(a.password).trim() === String(pw).trim());
    if (admin) {
        isAdmin = true;
        currentAdminUser = admin;
        document.body.classList.add('admin-active');
        closeModal('loginModal');
        document.getElementById('btnAdminNav').textContent = 'Supervisor Portal Logout';

        let deptInfo = '';
        if (admin.allowedDepts && !admin.allowedDepts.includes('ALL') && admin.allowedDepts.length > 0) {
            deptInfo = ' (' + admin.allowedDepts.join(', ') + ')';
        }
        document.getElementById('welcomeGreeting').textContent = 'Supervisor Portal Active' + deptInfo;
        document.getElementById('workerPasswordGroup').style.display = 'none';
        const loginLink = document.querySelector('.admin-login-link');
        if (loginLink) loginLink.textContent = 'Logout Supervisor';

        populateDepartmentDropdown();
        showToast('Welcome Supervisor!');
    } else {
        showToast('Invalid credentials', 'error');
    }
}

let currentStatusData = [];
let currentStatusDept = '';
let currentStatusMonth = '';
let currentStatusYear = '';

async function showStatusModal() {
    const deptEl = document.getElementById('departmentSelect');
    const monEl = document.getElementById('monthSelect');
    const yrEl = document.getElementById('yearSelect');

    const dept = (deptEl && deptEl.value) ? deptEl.value : 'All';
    const mon = (monEl && monEl.value) ? monEl.value : new Date().toLocaleString('en-US', { month: 'long' });
    const yr = (yrEl && yrEl.value) ? yrEl.value : new Date().getFullYear().toString();

    currentStatusDept = dept;
    currentStatusMonth = mon;
    currentStatusYear = yr;

    showLoading('Fetching status...');
    const isAll = (dept === 'All' || dept === 'ALL DEPARTMENT' || dept === 'ALL' || dept === 'ALL DEPARTMENTS' || dept === 'All Departments');
    const deptTitle = isAll ? 'All Departments' : dept;
    document.getElementById('statusSubtitle').textContent = `${deptTitle} · ${mon} ${yr}`;
    try {
        const res = await fetch(`${SCRIPT_URL}?action=getStatus&department=${encodeURIComponent(dept)}&monthYear=${encodeURIComponent(mon + ' ' + yr)}`).then(r => r.json());
        hideLoading();
        if (res.status === 'success') {
            currentStatusData = res.data || [];

            let pendingCount = 0;
            let submittedCount = 0;
            let verifiedCount = 0;

            currentStatusData.forEach(item => {
                const st = (item.status || '').toLowerCase();
                if (st === 'pending') pendingCount++;
                else if (st === 'submitted') submittedCount++;
                else if (st === 'verified') verifiedCount++;
            });

            const elPending = document.getElementById('statusPendingCount');
            const elSubmitted = document.getElementById('statusSubmittedCount');
            const elVerified = document.getElementById('statusVerifiedCount');
            if (elPending) elPending.textContent = pendingCount;
            if (elSubmitted) elSubmitted.textContent = submittedCount;
            if (elVerified) elVerified.textContent = verifiedCount;

            const showDeptCol = (dept === 'All' || currentStatusData.some(d => d.department && d.department !== dept));

            let html = '<table class="status-table"><thead><tr>';
            if (showDeptCol) html += '<th style="text-align: left; padding: 10px 12px;">Department</th>';
            html += '<th style="text-align: left; padding: 10px 12px;">Worker Name</th><th>Status</th><th>Action</th></tr></thead><tbody>';

            if (currentStatusData.length === 0) {
                html += `<tr><td colspan="${showDeptCol ? 4 : 3}" style="text-align: center; padding: 25px; color: var(--text-secondary);">No worker records found.</td></tr>`;
            } else {
                currentStatusData.forEach(item => {
                    const badgeClass = `badge-${(item.status || 'pending').toLowerCase()}`;
                    const wDept = item.department || dept;
                    let actions = '-';
                    if (isAdmin && (item.status === 'Submitted' || item.status === 'Verified')) {
                        actions = `<div style="display: flex; gap: 5px; justify-content: flex-start;"><button onclick="viewWorkerFromStatus('${item.name}', '${wDept}')" style="background:var(--accent-primary); color:white; border:none; padding:4px 8px; border-radius:4px; font-size:0.8rem; cursor:pointer;">View</button>`;
                        if (item.status === 'Verified') {
                            actions += `<button onclick="handleResubmit('${item.name}', '${wDept}')" style="background:var(--accent-orange); color:white; border:none; padding:4px 8px; border-radius:4px; font-size:0.8rem; cursor:pointer;">Resubmit</button>`;
                        }
                        actions += `</div>`;
                    }
                    html += `<tr>`;
                    if (showDeptCol) {
                        html += `<td style="font-weight: 700; color: #334155; padding: 8px 12px;">${wDept}</td>`;
                    }
                    html += `<td style="padding: 8px 12px; font-weight: 600;">${item.name}</td><td><span class="badge ${badgeClass}">${item.status}</span></td><td>${actions}</td></tr>`;
                });
            }
            html += '</tbody></table>';
            document.getElementById('statusListContent').innerHTML = html;
            document.getElementById('statusModal').classList.add('show');
        }
    } catch (e) { hideLoading(); showToast('Error fetching status', 'error'); }
}

function viewWorkerFromStatus(name, dept) {
    if (dept && document.getElementById('departmentSelect')) {
        const deptSelect = document.getElementById('departmentSelect');
        const hasOption = Array.from(deptSelect.options).some(o => o.value === dept);
        if (hasOption) {
            deptSelect.value = dept;
        }
    }
    const workerInput = document.getElementById('workerSelect');
    workerInput.value = name;
    if (dept && dept !== 'ALL DEPARTMENT' && dept !== 'All') {
        workerInput.dataset.dept = dept;
    }
    closeModal('statusModal');
    loadTimesheet();
}

function downloadStatusExcel() {
    if (!currentStatusData || currentStatusData.length === 0) {
        showToast('No status data to export', 'info');
        return;
    }

    let pendingCount = 0;
    let submittedCount = 0;
    let verifiedCount = 0;

    currentStatusData.forEach(item => {
        const st = (item.status || '').toLowerCase();
        if (st === 'pending') pendingCount++;
        else if (st === 'submitted') submittedCount++;
        else if (st === 'verified') verifiedCount++;
    });

    const isAll = (currentStatusDept === 'All' || currentStatusDept === 'ALL DEPARTMENT' || currentStatusDept === 'ALL' || currentStatusDept === 'ALL DEPARTMENTS' || currentStatusDept === 'All Departments');
    const deptTitle = isAll ? 'All Departments' : currentStatusDept;
    const summaryComment = `pending: ${pendingCount}, submitted: ${submittedCount}, verified: ${verifiedCount}`;

    // Build AoA format
    const aoa = [
        [`Submission Status - ${deptTitle} (${currentStatusMonth} ${currentStatusYear})`],
        [`Summary: ${summaryComment}`],
        [], // Empty row
        ['Department', 'Worker Name', 'Status']
    ];

    currentStatusData.forEach(item => {
        aoa.push([
            item.department || currentStatusDept,
            item.name,
            item.status
        ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Submission Status");
    const fileName = `submission-status-${currentStatusDept.toLowerCase().replace(/\s+/g, '-')}-${currentStatusMonth}-${currentStatusYear}.xlsx`;
    XLSX.writeFile(wb, fileName);
    showToast('Submission Status Excel downloaded successfully!');
}

async function handleResubmit(name, dept) {
    if (!confirm(`Allow ${name} to edit their timesheet again?`)) return;
    showLoading('Unlocking...');
    const deptVal = document.getElementById('departmentSelect').value;
    const targetDept = (dept && dept !== 'ALL DEPARTMENT' && dept !== 'All') ? dept : (findWorkerDepartment(name) || deptVal);
    const mon = document.getElementById('monthSelect').value;
    const yr = document.getElementById('yearSelect').value;
    try {
        const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'resubmitWorker', department: targetDept, monthYear: mon + ' ' + yr, workerName: name }) }).then(r => r.json());
        hideLoading(); showToast(res.message); showStatusModal();
    } catch (e) { hideLoading(); showToast('Error', 'error'); }
}

async function loadTimesheet() {
    const dept = document.getElementById('departmentSelect').value;
    const workerInput = document.getElementById('workerSelect');
    const name = workerInput.value.trim();
    const mon = document.getElementById('monthSelect').value;
    const yr = document.getElementById('yearSelect').value;

    if (!dept || !name) { showToast('Select department and worker', 'error'); return; }

    const isAllDept = isGenericAllDepartment(dept);
    const actualDept = isAllDept ? (findWorkerDepartment(name) || dept) : dept;

    if (!isAdmin) {
        const resolvedDeptKey = findMasterListDeptKey(actualDept) || actualDept;
        const workerList = masterWorkerList[resolvedDeptKey] || [];
        const cleanNameLower = name.trim().replace(/\s+/g, ' ').toLowerCase();
        const workerObj = workerList.find(w => (typeof w === 'string' ? w : w.name || '').trim().replace(/\s+/g, ' ').toLowerCase() === cleanNameLower);
        if (!workerObj) {
            showToast('Invalid worker name', 'error');
            return;
        }
        const expectedPwd = typeof workerObj === 'string' ? '' : (workerObj.password || '');
        const enteredPwd = document.getElementById('workerPassword').value;
        if (expectedPwd && expectedPwd.trim() !== '') {
            if (enteredPwd !== expectedPwd) {
                showToast('Incorrect worker password', 'error');
                return;
            }
        }
    }

    if (entryMode === 'day') {
        const dVal = document.getElementById('dateSelect').value;
        if (!dVal) { showToast('Select date', 'error'); return; }
        const sDate = new Date(dVal);
        currentMonth = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][sDate.getMonth()];
        currentYear = sDate.getFullYear().toString();
        selectedDayOnly = sDate.getDate();
    } else {
        currentMonth = mon; currentYear = yr; selectedDayOnly = null;
    }

    currentDepartment = findMasterListDeptKey(actualDept) || actualDept;
    currentWorker = name;
    daysInMonth = getDaysInMonth(currentMonth, currentYear);

    showLoading('Loading...');
    try {
        const activeCols = getActiveColumns();
        const keys = ['name', 'date', 'day', ...activeCols.map(c => c.id)].join(',');
        const sheetName = `${name}-${currentMonth}-${currentYear}`;
        const url = `${SCRIPT_URL}?action=getData&department=${encodeURIComponent(currentDepartment)}&monthYear=${encodeURIComponent(currentMonth + ' ' + currentYear)}&sheetName=${encodeURIComponent(sheetName)}&keys=${encodeURIComponent(keys)}`;
        const res = await fetch(url).then(r => r.json());

        const resolvedFromServer = sanitizeDeptString(res && res.resolvedDepartment);
        if (resolvedFromServer) {
            currentDepartment = findMasterListDeptKey(resolvedFromServer) || resolvedFromServer;
            if (workerInput) workerInput.dataset.dept = currentDepartment;
        }

        isLocked = res.isLocked || false;
        currentData = res.data || [];
        buildSpreadsheet(currentData);

        const btnSubmit = document.getElementById('btnHeaderSubmit');
        const btnVerify = document.getElementById('btnHeaderVerify');
        if (btnSubmit) btnSubmit.style.display = isLocked ? 'none' : 'block';
        if (btnVerify) btnVerify.style.display = (isAdmin && !isLocked) ? 'flex' : 'none';

        showSection('timesheet');
        const displayDept = sanitizeDeptString(currentDepartment) || sanitizeDeptString(actualDept) || sanitizeDeptString(findWorkerDepartment(name)) || (typeof actualDept === 'string' ? actualDept : '');
        document.getElementById('timesheetTitle').textContent = `${name}'s Timesheet`;
        document.getElementById('timesheetSubtitle').textContent = `${displayDept} · ${currentMonth} ${currentYear} ${isLocked ? '(LOCKED)' : ''}`;
        document.getElementById('verticalTimesheetTitle').textContent = `${name}'s Timesheet`;
        document.getElementById('verticalTimesheetSubtitle').textContent = `${displayDept} · ${currentMonth} ${currentYear} ${isLocked ? '(LOCKED)' : ''}`;
        hideLoading();
    } catch (e) { hideLoading(); showSection('timesheet'); buildSpreadsheet(null); }
}

const DEPARTMENTS_CONFIG = {
    'RADIOGRAPHY': [
        { id: 'nightShiftIn', label: 'IN', topLabel: 'NIGHT SHIFT', type: 'time', width: 'col-time-wide' },
        { id: 'nightShiftOut', label: 'OUT', topLabel: 'NIGHT SHIFT', type: 'time', width: 'col-time-wide' },
        { id: 'lunchIn', label: 'IN', topLabel: 'LUNCH TIME', type: 'time', width: 'col-time-wide' },
        { id: 'lunchOut', label: 'OUT', topLabel: 'LUNCH TIME', type: 'time', width: 'col-time-wide' },
        { id: 'standBy', label: 'STAND BY', topLabel: 'STAND BY', type: 'text', width: 'col-location' },
        { id: 'lunchRtClient', label: 'CLIENT', topLabel: 'LUNCH RT', type: 'text', width: 'col-location' },
        { id: 'lunchRtFilms', label: 'FILMS', topLabel: 'LUNCH RT', type: 'text', width: 'col-location' },
        { id: 'tsNumber', label: 'TIMESHEET NUMBER', topLabel: 'TIMESHEET NUMBER', type: 'text', width: 'col-number-wide' },
        { id: 'loc1Client1', label: 'CLIENT 01', topLabel: 'LOCATION 01', type: 'text', width: 'col-location' },
        { id: 'loc1Films', label: 'FILMS', topLabel: 'LOCATION 01', type: 'text', width: 'col-location' },
        { id: 'loc2Client2', label: 'CLIENT 02', topLabel: 'LOCATION 02', type: 'text', width: 'col-location' },
        { id: 'loc2Films', label: 'FILMS', topLabel: 'LOCATION 02', type: 'text', width: 'col-location' },
        { id: 'loc3Client3', label: 'CLIENT 03', topLabel: 'LOCATION 03', type: 'text', width: 'col-location' },
        { id: 'loc3Films', label: 'FILMS', topLabel: 'LOCATION 03', type: 'text', width: 'col-location' },
        { id: 'expF4x10', label: '4"X10"', topLabel: 'EXPOSED FILMS', type: 'number', width: 'col-number', sum: true },
        { id: 'expF4x15', label: '4"X15"', topLabel: 'EXPOSED FILMS', type: 'number', width: 'col-number', sum: true },
        { id: 'expF17x14', label: '17"X14"', topLabel: 'EXPOSED FILMS', type: 'number', width: 'col-number', sum: true },
        { id: 'expFReshoot', label: 'RESHOOT', topLabel: 'EXPOSED FILMS', type: 'number', width: 'col-number', sum: true },
        { id: 'expFTotal', label: 'TOTAL', topLabel: 'EXPOSED FILMS', type: 'number', width: 'col-number', sum: true },
        { id: 'otLunchRt', label: 'LUNCH RT', topLabel: 'OT DETAILS', type: 'number', width: 'col-number', sum: true },
        { id: 'otSiteToSite', label: 'SITE TO SITE', topLabel: 'OT DETAILS', type: 'number', width: 'col-number', sum: true },
        { id: 'otXrayScar', label: 'X-RAY / SCAR', topLabel: 'OT DETAILS', type: 'number', width: 'col-number', sum: true },
        { id: 'otProfile', label: 'PROFILE (MIN 4FILM)', topLabel: 'OT DETAILS', type: 'number', width: 'col-number-wide', sum: true },
        { id: 'timesheetOt', label: 'Timesheet OT', topLabel: 'OT DETAILS', type: 'number', width: 'col-number', sum: true },
        { id: 'sunday', label: 'SUNDAY', topLabel: 'OT DETAILS', type: 'number', width: 'col-number', sum: true },
        { id: 'totalOt', label: 'TOTAL OT', topLabel: 'OT DETAILS', type: 'number', width: 'col-number', sum: true },
        { id: 'otRtrDrtPautAllow', label: 'RTR/DRT/PAUT ALLOW', topLabel: 'OT DETAILS', type: 'number', width: 'col-number-wide', sum: true },
        { id: 'otRopeAllow', label: 'ROPE ALLOW', topLabel: 'OT DETAILS', type: 'number', width: 'col-number-wide', sum: true },
        { id: 'otWeldtestAllow', label: 'WELDTEST ALLOW', topLabel: 'OT DETAILS', type: 'number', width: 'col-number-wide', sum: true },
        { id: 'busFarw', label: 'BUS FARE', topLabel: 'BUS FARE', type: 'number', width: 'col-number', sum: true }
    ],
    'DEFAULT': [
        { id: 'clientIn', label: 'Client IN', type: 'time', width: 'col-time-wide' },
        { id: 'clientOut', label: 'Client OUT', type: 'time', width: 'col-time-wide' },
        { id: 'tsNumber', label: 'Timesheet Number', type: 'text', width: 'col-number-wide' },
        { id: 'siteLoc1', label: 'Site Location 1', type: 'text', width: 'col-location' },
        { id: 'siteLoc2', label: 'Site Location 2', type: 'text', width: 'col-location' },
        { id: 'otHrs', label: 'OT Hrs', type: 'number', width: 'col-number', step: '0.5', sum: true },
        { id: 'siteAllowanceHrs', label: 'Site Allowance Hrs', type: 'number', width: 'col-number-wide', step: '0.5', sum: true },
        { id: 'travelAllowance', label: 'Travel Allowance', type: 'number', width: 'col-money', step: '0.01', sum: true, prefix: '$' },
        { id: 'otherAllowance', label: 'Other Allowance', type: 'number', width: 'col-money', step: '0.01', sum: true, prefix: '$' },
        { id: 'busAllowance', label: 'Bus Allowance', type: 'number', width: 'col-money', step: '0.01', sum: true, prefix: '$' },
        { id: 'remarks', label: 'Remarks', type: 'text', width: 'col-remarks', countTimesheets: true }
    ]
};

function findMasterListDeptKey(deptName) {
    if (typeof deptName !== 'string' || !deptName.trim() || isGenericAllDepartment(deptName) || !masterWorkerList) return '';
    const cleanName = deptName.trim();
    if (masterWorkerList[cleanName]) return cleanName;
    const target = cleanName.toLowerCase();
    return Object.keys(masterWorkerList).find(k => !isGenericAllDepartment(k) && k.trim().toLowerCase() === target) || '';
}

function findDeptConfig(deptName) {
    if (!deptName) return DEPARTMENTS_CONFIG['DEFAULT'];
    if (DEPARTMENTS_CONFIG[deptName]) return DEPARTMENTS_CONFIG[deptName];
    const target = String(deptName).trim().toLowerCase();
    const key = Object.keys(DEPARTMENTS_CONFIG).find(k => k.trim().toLowerCase() === target);
    return key ? DEPARTMENTS_CONFIG[key] : DEPARTMENTS_CONFIG['DEFAULT'];
}

function getActiveColumns() {
    return findDeptConfig(currentDepartment);
}

function normalizeDateForMatch(dStr) {
    if (!dStr) return '';
    const str = String(dStr).trim();
    const m1 = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m1) {
        let day = parseInt(m1[1], 10);
        let month = parseInt(m1[2], 10);
        let year = parseInt(m1[3], 10);
        if (year < 100) year += 2000;
        if (month > 12 && day <= 12) { const tmp = day; day = month; month = tmp; }
        return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    }
    const m2 = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m2) {
        return `${String(parseInt(m2[3], 10)).padStart(2, '0')}/${String(parseInt(m2[2], 10)).padStart(2, '0')}/${m2[1]}`;
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
        const d = new Date(str);
        if (!isNaN(d.getTime())) {
            const ist = new Date(d.getTime() + 330 * 60 * 1000);
            return `${String(ist.getUTCDate()).padStart(2, '0')}/${String(ist.getUTCMonth() + 1).padStart(2, '0')}/${ist.getUTCFullYear()}`;
        }
    }
    try {
        const d = new Date(str);
        if (!isNaN(d.getTime())) {
            return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
        }
    } catch (e) { }
    return str;
}

function formatTimeValue(val) {
    if (!val) return '';
    val = String(val).trim();
    if (/^1899-12-\d{2}T/i.test(val)) {
        const d = new Date(val);
        if (!isNaN(d.getTime())) {
            const ist = new Date(d.getTime() + 330 * 60 * 1000);
            return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
        }
    }
    const timeMatch = val.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|am|pm)?$/);
    if (timeMatch) {
        let hours = parseInt(timeMatch[1], 10);
        const mins = timeMatch[2];
        const modifier = timeMatch[3];
        if (modifier) {
            const modUpper = modifier.toUpperCase();
            if (modUpper === 'PM' && hours < 12) hours += 12;
            else if (modUpper === 'AM' && hours === 12) hours = 0;
        }
        return `${hours.toString().padStart(2, '0')}:${mins}`;
    }
    return val;
}

function buildSpreadsheet(data) {
    const activeCols = getActiveColumns();
    const tbody = document.getElementById('spreadsheetBody');
    const table = document.getElementById('spreadsheetTable');
    const dayForm = document.getElementById('dayWiseForm');
    const section = document.getElementById('timesheetSection');
    const thead = document.querySelector('.spreadsheet thead');

    EDITABLE_COL_INDICES = Array.from({ length: activeCols.length }, (_, i) => i + 4);

    if (thead) {
        const hasGroups = activeCols.some(c => c.topLabel);

        if (hasGroups) {
            let row1 = `<tr><th class="col-sno" rowspan="2">#</th><th class="col-name" rowspan="2">Full Name</th><th class="col-date" rowspan="2">Date</th><th class="col-day" rowspan="2">Day</th>`;
            let row2 = `<tr>`;

            let groups = [];
            activeCols.forEach(col => {
                let lastGroup = groups[groups.length - 1];
                if (lastGroup && lastGroup.label === col.topLabel) {
                    lastGroup.count++;
                } else {
                    groups.push({ label: col.topLabel, count: 1 });
                }
            });

            groups.forEach(g => {
                if (g.count === 1) {
                    let col = activeCols.find(c => c.topLabel === g.label);
                    row1 += `<th rowspan="2" class="${col.width}">${g.label}</th>`;
                } else {
                    row1 += `<th colspan="${g.count}">${g.label}</th>`;
                }
            });

            activeCols.forEach(col => {
                let g = groups.find(x => x.label === col.topLabel);
                if (g.count > 1) {
                    row2 += `<th class="${col.width}">${col.label}</th>`;
                }
            });

            row1 += `</tr>`;
            row2 += `</tr>`;
            thead.innerHTML = row1 + row2;
        } else {
            let thHtml = `<tr><th class="col-sno">#</th><th class="col-name">Full Name</th><th class="col-date">Date</th><th class="col-day">Day</th>`;
            activeCols.forEach(col => { thHtml += `<th class="${col.width}">${col.label}</th>`; });
            thHtml += `</tr>`;
            thead.innerHTML = thHtml;
        }
    }

    tbody.innerHTML = '';
    dayForm.innerHTML = '';

    if (selectedDayOnly) {
        section.classList.add('vertical-mode');
        table.style.display = 'none';
        dayForm.style.display = 'grid';

        const d = selectedDayOnly;
        const mIdx = getMonthIndex(currentMonth);
        const date = new Date(currentYear, mIdx, d), dName = getDayName(date), dStr = formatDate(d, currentMonth, currentYear);
        const rD = data ? data.find(x => normalizeDateForMatch(x.date) === dStr) : null;

        let dHtml = `
                    <div class="vertical-info-banner">
                        <div class="vertical-info-item"><span>Worker</span><span>${currentWorker}</span></div>
                        <div class="vertical-info-item"><span>Date</span><span>${dStr}</span></div>
                        <div class="vertical-info-item"><span>Day</span><span>${dName}</span></div>
                    </div>`;

        activeCols.forEach(col => {
            let step = col.step ? `step='${col.step}'` : '';
            let val = rD && rD[col.id] !== undefined ? rD[col.id] : '';
            if (col.type === 'time' && val) val = formatTimeValue(val);
            let oninput = col.sum || col.countTimesheets ? `oninput='updateTotals()'` : '';
            let style = col.id === 'remarks' ? 'style="text-align: left; padding-left: 10px;"' : '';
            let gridCol = col.id === 'remarks' ? 'style="grid-column: 1 / -1;"' : '';
            let labelText = col.topLabel && col.topLabel !== col.label ? `${col.topLabel} - ${col.label}` : col.label;
            dHtml += `<div class="vertical-field-card" ${gridCol}><label>${labelText}</label><input type='${col.type}' id='${col.id}_${d}' value='${val}' ${step} ${oninput} ${style} ${isLocked ? 'readonly' : ''}></div>`;
        });

        dHtml += `
                    <div class="vertical-submit-container">
                        <button class="btn-submit" onclick="submitTimesheet()" style="background: #10b981; padding: 12px 30px; font-size: 1rem;">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 8px;">
                                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
                                <polyline points="17 21 17 13 7 13 7 21"></polyline>
                                <polyline points="7 3 7 8 15 8"></polyline>
                            </svg>
                            Submit & Save
                        </button>
                    </div>`;

        dayForm.innerHTML = dHtml;

        setTimeout(() => {
            const firstInput = document.getElementById(`${activeCols[0].id}_${d}`);
            if (firstInput) firstInput.focus();
        }, 100);

    } else {
        section.classList.remove('vertical-mode');
        table.style.display = 'table';
        dayForm.style.display = 'none';

        const mIdx = getMonthIndex(currentMonth);
        for (let d = 1; d <= daysInMonth; d++) {
            const date = new Date(currentYear, mIdx, d), dName = getDayName(date), dStr = formatDate(d, currentMonth, currentYear), isSun = date.getDay() === 0, isSat = date.getDay() === 6;
            const tr = document.createElement('tr');
            if (isSun) tr.classList.add('row-sunday'); else if (isSat) tr.classList.add('row-saturday');
            const rD = data ? data.find(x => normalizeDateForMatch(x.date) === dStr) : null;

            let rowHtml = `<td class="${isLocked ? 'locked' : ''}">${d}</td><td class="${isLocked ? 'locked' : ''}">${currentWorker}</td><td class="${isLocked ? 'locked' : ''}">${dStr}</td><td class='${isSun ? 'sunday' : isSat ? 'saturday' : ''} ${isLocked ? 'locked' : ''}'>${dName}</td>`;

            activeCols.forEach(col => {
                let step = col.step ? `step='${col.step}'` : '';
                let oninput = col.sum || col.countTimesheets ? `oninput='updateTotals()'` : '';
                let val = rD && rD[col.id] !== undefined ? rD[col.id] : '';
                if (col.type === 'time' && val) val = formatTimeValue(val);
                rowHtml += `<td class="${isLocked ? 'locked' : ''}"><input type='${col.type}' id='${col.id}_${d}' value='${val}' ${step} ${oninput} ${isLocked ? 'readonly' : ''}></td>`;
            });

            tr.innerHTML = rowHtml;
            tbody.appendChild(tr);
        }
        buildTotalsRow(); updateTotals();
    }
}

function buildTotalsRow() {
    const activeCols = getActiveColumns();
    let html = `<tr><td colspan='4'>TOTAL</td>`;
    activeCols.forEach(col => {
        if (col.sum) {
            html += `<td id='total_${col.id}'>${col.prefix || ''}0${col.prefix ? '.00' : ''}</td>`;
        } else if (col.countTimesheets) {
            html += `<td id='totalTimesheets' style='font-size:0.7rem;'></td>`;
        } else {
            html += `<td></td>`;
        }
    });
    html += `</tr>`;
    document.getElementById('spreadsheetFoot').innerHTML = html;
}

function updateTotals() {
    const activeCols = getActiveColumns();
    let totals = {};
    activeCols.filter(c => c.sum).forEach(c => totals[c.id] = 0);
    let tsCount = 0;

    for (let d = 1; d <= daysInMonth; d++) {
        const firstColId = activeCols[0].id;
        if (!document.getElementById(`${firstColId}_${d}`)) continue;

        let hasTimesheetEntry = false;

        if (currentDepartment === 'RADIOGRAPHY') {
            const getVal = (id) => {
                const el = document.getElementById(`${id}_${d}`);
                return el && el.value !== '' ? parseFloat(el.value) : 0;
            };
            const hasVal = (id) => {
                const el = document.getElementById(`${id}_${d}`);
                return el && el.value !== '';
            };

            const expF4x10 = getVal('expF4x10');
            const expF4x15 = getVal('expF4x15');
            const expF17x14 = getVal('expF17x14');
            const expFReshoot = getVal('expFReshoot');
            const expFTotalEl = document.getElementById(`expFTotal_${d}`);

            if (expFTotalEl) {
                if (hasVal('expF4x10') || hasVal('expF4x15') || hasVal('expF17x14') || hasVal('expFReshoot')) {
                    expFTotalEl.value = expF4x10 + expF4x15 + expF17x14 + expFReshoot;
                } else {
                    expFTotalEl.value = '';
                }
            }

            const otLunchRt = getVal('otLunchRt');
            const otSiteToSite = getVal('otSiteToSite');
            const otXrayScar = getVal('otXrayScar');
            const otProfile = getVal('otProfile');
            const timesheetOt = getVal('timesheetOt');
            const sunday = getVal('sunday');
            const totalOtEl = document.getElementById(`totalOt_${d}`);

            if (totalOtEl) {
                if (hasVal('otLunchRt') || hasVal('otSiteToSite') || hasVal('otXrayScar') || hasVal('otProfile') || hasVal('timesheetOt') || hasVal('sunday')) {
                    totalOtEl.value = otLunchRt + otSiteToSite + otXrayScar + otProfile + timesheetOt + sunday;
                } else {
                    totalOtEl.value = '';
                }
            }
        }

        activeCols.forEach(col => {
            const el = document.getElementById(`${col.id}_${d}`);
            if (!el) return;

            if (col.sum) {
                totals[col.id] += parseFloat(el.value) || 0;
            }

            if (currentDepartment === 'AB') {
                if (col.id === 'tsNumber' && el.value) {
                    hasTimesheetEntry = true;
                }
            } else {
                if ((col.id === 'clientIn' || col.id === 'clientOut') && el.value) {
                    hasTimesheetEntry = true;
                }
            }
        });

        if (hasTimesheetEntry) tsCount++;
    }

    activeCols.forEach(col => {
        if (col.sum) {
            let val = totals[col.id];
            let text = col.prefix ? col.prefix + val.toFixed(2) : (Number.isInteger(val) ? val.toString() : val.toFixed(1));
            document.getElementById(`total_${col.id}`).textContent = text;
        }
    });

    const countEl = document.getElementById('totalTimesheets');
    if (countEl) {
        countEl.innerHTML = `CLIENT TIMESHEETS:<br>${tsCount}`;
    }
}

function getTableRows() {
    let rows = JSON.parse(JSON.stringify(currentData || []));
    const mIdx = getMonthIndex(currentMonth);
    const activeCols = getActiveColumns();

    if (rows.length === 0) {
        for (let d = 1; d <= daysInMonth; d++) {
            let row = {
                name: currentWorker,
                date: formatDate(d, currentMonth, currentYear),
                day: getDayName(new Date(currentYear, mIdx, d))
            };
            activeCols.forEach(col => {
                row[col.id] = '';
            });
            rows.push(row);
        }
    }
    for (let d = 1; d <= daysInMonth; d++) {
        const firstColId = activeCols[0].id;
        const el = id => document.getElementById(`${id}_${d}`);
        if (el(firstColId)) {
            const dStr = formatDate(d, currentMonth, currentYear);
            let row = rows.find(r => normalizeDateForMatch(r.date) === dStr);
            if (!row) {
                row = { name: currentWorker, date: dStr, day: getDayName(new Date(currentYear, mIdx, d)) };
                rows.push(row);
            }
            activeCols.forEach(col => {
                row[col.id] = el(col.id).value;
            });
        }
    }
    return rows;
}

async function submitTimesheet() {
    let effectiveDept = getEffectiveSaveDepartment();
    if (!effectiveDept && currentWorker && typeof refreshWorkerListFromMaster === 'function') {
        try { await refreshWorkerListFromMaster(2, true); } catch (e) {}
        effectiveDept = getEffectiveSaveDepartment();
    }
    showLoading('Saving...');
    const activeCols = getActiveColumns();
    const headers = ['Full Name', 'Date', 'Day', ...activeCols.map(c => c.topLabel && c.topLabel !== c.label ? `${c.topLabel} ${c.label}` : c.label)];
    const keys = ['name', 'date', 'day', ...activeCols.map(c => c.id)];
    const sums = activeCols.map(c => c.sum ? true : false);

    const payload = {
        action: 'saveData',
        department: effectiveDept,
        monthYear: `${currentMonth} ${currentYear}`,
        sheetName: `${currentWorker}-${currentMonth}-${currentYear}`,
        workerName: currentWorker,
        rows: getTableRows(),
        headers: headers,
        keys: keys,
        sums: sums
    };
    try {
        const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(payload) }).then(r => r.json());
        hideLoading();
        if (res && res.status === 'success') {
            const savedDept = sanitizeDeptString(res.department);
            if (savedDept) {
                currentDepartment = findMasterListDeptKey(savedDept) || savedDept;
                const sub = document.getElementById('timesheetSubtitle');
                const vSub = document.getElementById('verticalTimesheetSubtitle');
                const subText = `${currentDepartment} · ${currentMonth} ${currentYear} ${isLocked ? '(LOCKED)' : ''}`;
                if (sub) sub.textContent = subText;
                if (vSub) vSub.textContent = subText;
            }
            showToast(res.message || 'Saved Successfully!');
            return true;
        }
        showToast((res && res.message) || 'Error saving data', 'error');
        return false;
    } catch (e) {
        hideLoading();
        showToast('Error saving: ' + (e.message || e), 'error');
        return false;
    }
}

async function handleSaveAndExit() {
    const saved = await submitTimesheet();
    if (saved) exitTimesheet();
}

async function handleVerify() {
    const vName = document.getElementById('headerVerifierName').value;
    if (!vName) { showToast('Enter Verifier Name', 'error'); return; }

    showLoading('Saving & Verifying...');

    // 1. Save Data First
    const activeCols = getActiveColumns();
    const headers = ['Full Name', 'Date', 'Day', ...activeCols.map(c => c.topLabel && c.topLabel !== c.label ? `${c.topLabel} ${c.label}` : c.label)];
    const keys = ['name', 'date', 'day', ...activeCols.map(c => c.id)];
    const sums = activeCols.map(c => c.sum ? true : false);

    let effectiveDept = getEffectiveSaveDepartment();
    if (!effectiveDept && currentWorker && typeof refreshWorkerListFromMaster === 'function') {
        try { await refreshWorkerListFromMaster(2, true); } catch (e) {}
        effectiveDept = getEffectiveSaveDepartment();
    }
    const savePayload = { action: 'saveData', department: effectiveDept, monthYear: `${currentMonth} ${currentYear}`, sheetName: `${currentWorker}-${currentMonth}-${currentYear}`, workerName: currentWorker, rows: getTableRows(), headers: headers, keys: keys, sums: sums };
    try {
        const saveRes = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(savePayload) }).then(r => r.json());
        if (saveRes.status !== 'success') {
            hideLoading(); showToast(saveRes.message || 'Error saving before verify', 'error'); return;
        }
        const savedDept = sanitizeDeptString(saveRes.department);
        if (savedDept) {
            currentDepartment = findMasterListDeptKey(savedDept) || savedDept;
        }
    } catch (e) { hideLoading(); showToast('Error saving data', 'error'); return; }

    // 2. Verify Data
    const verifyPayload = { action: 'verifyWorker', department: currentDepartment, monthYear: `${currentMonth} ${currentYear}`, workerName: currentWorker, verifierName: vName, rows: getTableRows(), headers: headers, keys: keys };
    try {
        const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(verifyPayload) }).then(r => r.json());
        hideLoading();
        if (res.status === 'success') {
            showToast('Saved & Verified successfully!');
            loadTimesheet();
        } else {
            showToast(res.message || 'Error verifying', 'error');
        }
    } catch (e) { hideLoading(); showToast('Error verifying data', 'error'); }
}

async function handleForgotPassword(type) {
    let dept, name;
    if (type === 'admin') {
        dept = 'Admin';
        name = document.getElementById('adminId').value.trim();
        if (!name) { showToast('Enter Admin User ID first', 'error'); return; }
    } else {
        dept = document.getElementById('departmentSelect').value;
        name = document.getElementById('workerSelect').value.trim();
        if (!dept || !name) { showToast('Select department and name first', 'error'); return; }
    }

    if (!confirm(`Send current password for ${name} to registered email?`)) return;

    showLoading('Sending email...');
    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({ action: 'forgotPassword', department: dept, workerName: name })
        }).then(r => r.json());
        hideLoading();
        if (res.status === 'success') showToast(res.message);
        else showToast(res.message, 'error');
    } catch (e) { hideLoading(); showToast('Connection error', 'error'); }
}

function openAdminChangePasswordModal() {
    const name = document.getElementById('adminId').value.trim();
    if (!name) { showToast('Enter Admin User ID first', 'error'); return; }

    const admin = masterAdmins.find(a => a.name === name);
    if (!admin) { showToast('Invalid Admin User ID', 'error'); return; }

    window._pendingCp = { dept: 'Admin', name: name, expected: admin.password };

    document.getElementById('cpOldPassword').value = '';
    document.getElementById('cpNewPassword').value = '';
    document.getElementById('cpConfirmPassword').value = '';
    document.getElementById('changePasswordModal').classList.add('show');
}

function openChangePasswordModal() {
    const dept = document.getElementById('departmentSelect').value;
    const name = document.getElementById('workerSelect').value.trim();
    if (!dept || !name) {
        showToast('Select department and worker first', 'error');
        return;
    }

    const workerList = masterWorkerList[dept] || [];
    const workerObj = workerList.find(w => (typeof w === 'string' ? w : w.name) === name);
    if (!workerObj) {
        showToast('Invalid worker name', 'error');
        return;
    }

    window._pendingCp = {
        dept: dept,
        name: name,
        expected: typeof workerObj === 'string' ? '' : (workerObj.password || '')
    };

    document.getElementById('cpOldPassword').value = '';
    document.getElementById('cpNewPassword').value = '';
    document.getElementById('cpConfirmPassword').value = '';
    document.getElementById('changePasswordModal').classList.add('show');
}

async function submitPasswordChange() {
    if (!window._pendingCp) return;
    const { dept, name, expected } = window._pendingCp;

    const oldPwd = document.getElementById('cpOldPassword').value;
    const newPwd = document.getElementById('cpNewPassword').value;
    const confPwd = document.getElementById('cpConfirmPassword').value;

    if (!newPwd || newPwd.trim() === '') {
        showToast('Enter a valid new password', 'error');
        return;
    }
    if (newPwd !== confPwd) {
        showToast('New passwords do not match', 'error');
        return;
    }

    if (expected && expected.trim() !== '') {
        if (oldPwd !== expected) {
            showToast('Incorrect old password', 'error');
            return;
        }
    }

    showLoading('Updating password...');
    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({ action: 'changePassword', department: dept, workerName: name, oldPassword: oldPwd, newPassword: newPwd })
        }).then(r => r.json());

        hideLoading();
        if (res.status === 'success') {
            showToast('Password updated successfully!');
            closeModal('changePasswordModal');
            if (dept !== 'Admin') {
                document.getElementById('workerPassword').value = newPwd;
            } else {
                document.getElementById('adminPassword').value = newPwd;
            }
            refreshWorkerListFromMaster();
        } else {
            showToast(res.message || 'Error updating password', 'error');
        }
    } catch (e) {
        hideLoading();
        showToast('Error connecting to server', 'error');
    }
}

function goBack() {
    if (isLocked) {
        exitTimesheet();
        return;
    }
    document.getElementById('exitConfirmModal').classList.add('show');
}


function exitTimesheet() {
    if (isFullscreen) toggleFullscreen();
    showSection('home');
    document.getElementById('workerPassword').value = '';
}

// ===== ZOOM FUNCTIONALITY =====
function applyZoom() {
    const slider = document.getElementById('zoomSliderInput');
    const zoomVal = parseInt(slider.value);
    document.getElementById('zoomText').textContent = zoomVal + '%';

    const table = document.getElementById('spreadsheetTable');
    if (table) {
        table.style.zoom = zoomVal / 100;
    }

    const dayForm = document.getElementById('dayWiseForm');
    if (dayForm) {
        dayForm.style.zoom = zoomVal / 100;
    }
}

function zoomIn() {
    const slider = document.getElementById('zoomSliderInput');
    if (parseInt(slider.value) < 150) {
        slider.value = parseInt(slider.value) + 10;
        applyZoom();
    }
}

function zoomOut() {
    const slider = document.getElementById('zoomSliderInput');
    if (parseInt(slider.value) > 50) {
        slider.value = parseInt(slider.value) - 10;
        applyZoom();
    }
}

// ===== FULLSCREEN =====
let isFullscreen = false;
function toggleFullscreen() {
    const section = document.getElementById('timesheetSection'), header = document.querySelector('.header'), footer = document.querySelector('.footer'), icon = document.getElementById('fullscreenIcon');
    isFullscreen = !isFullscreen;
    if (isFullscreen) {
        section.classList.add('fullscreen-mode');
        if (header) header.style.display = 'none';
        if (footer) footer.style.display = 'none';
        icon.innerHTML = '<polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
    } else {
        section.classList.remove('fullscreen-mode');
        if (header) header.style.display = '';
        if (footer) footer.style.display = '';
        icon.innerHTML = '<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
    }
}

// ===== KEYBOARD NAVIGATION =====
let EDITABLE_COL_INDICES = [];
document.addEventListener('keydown', function (e) {
    const active = document.activeElement;
    if (!active || !active.closest('.spreadsheet tbody')) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Tab'].indexOf(e.key) === -1) return;

    const td = active.closest('td'), tr = td.parentElement, tbody = tr.parentElement;
    const cellIndex = Array.from(tr.children).indexOf(td), rowIndex = Array.from(tbody.children).indexOf(tr), totalRows = tbody.children.length;
    const currentEditIdx = EDITABLE_COL_INDICES.indexOf(cellIndex);
    let targetRow, targetInput;

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        targetRow = tbody.children[rowIndex + 1];
        if (targetRow) targetInput = targetRow.children[cellIndex]?.querySelector('input, select');
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        targetRow = tbody.children[rowIndex - 1];
        if (targetRow) targetInput = targetRow.children[cellIndex]?.querySelector('input, select');
    } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentEditIdx < EDITABLE_COL_INDICES.length - 1) targetInput = tr.children[EDITABLE_COL_INDICES[currentEditIdx + 1]]?.querySelector('input, select');
    } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentEditIdx > 0) targetInput = tr.children[EDITABLE_COL_INDICES[currentEditIdx - 1]]?.querySelector('input, select');
    } else if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
            targetRow = tbody.children[rowIndex - 1];
            if (targetRow) targetInput = targetRow.children[cellIndex]?.querySelector('input, select');
        } else {
            if (rowIndex < totalRows - 1) targetInput = tbody.children[rowIndex + 1].children[cellIndex]?.querySelector('input, select');
            else if (currentEditIdx < EDITABLE_COL_INDICES.length - 1) targetInput = tbody.children[0].children[EDITABLE_COL_INDICES[currentEditIdx + 1]]?.querySelector('input, select');
        }
    } else if (e.key === 'Tab') {
        if (!e.shiftKey && currentEditIdx === EDITABLE_COL_INDICES.length - 1) {
            e.preventDefault();
            targetRow = tbody.children[rowIndex + 1];
            if (targetRow) targetInput = targetRow.children[EDITABLE_COL_INDICES[0]]?.querySelector('input, select');
        } else if (e.shiftKey && currentEditIdx === 0) {
            e.preventDefault();
            targetRow = tbody.children[rowIndex - 1];
            if (targetRow) targetInput = targetRow.children[EDITABLE_COL_INDICES[EDITABLE_COL_INDICES.length - 1]]?.querySelector('input, select');
        }
    }

    if (targetInput) {
        targetInput.focus();
        targetInput.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    }
});

// Global shortcut for fullscreen
document.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
        const section = document.getElementById('timesheetSection');
        if (section && !section.classList.contains('hidden')) { e.preventDefault(); toggleFullscreen(); }
    }
});

function exportToExcel() {
    const activeCols = getActiveColumns();
    const data = getTableRows();

    let headers = ["Date", "Day"];
    activeCols.forEach(col => {
        let label = col.topLabel && col.topLabel !== col.label ? `${col.topLabel} ${col.label}` : col.label;
        headers.push(label);
    });

    let aoa = [headers];
    data.forEach(row => {
        let rowData = [row.date, row.day];
        activeCols.forEach(col => {
            let val = row[col.id] !== undefined ? row[col.id] : '';
            rowData.push(val);
        });
        aoa.push(rowData);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Timesheet");

    const filename = `${currentWorker}_${currentMonth}_${currentYear}.xlsx`;

    // Download Locally
    XLSX.writeFile(wb, filename);

    // Upload to Google Drive
    showToast('Uploading Excel to Drive...', 'success');
    const base64Data = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });

    fetch(SCRIPT_URL, {
        method: 'POST',
        body: JSON.stringify({
            action: 'uploadExcel',
            filename: filename,
            department: getEffectiveSaveDepartment(),
            workerName: currentWorker,
            month: currentMonth,
            year: currentYear,
            data: base64Data
        })
    }).then(r => r.json()).then(res => {
        if (res.status === 'success') {
            showToast('Excel saved to Drive successfully!', 'success');
        } else {
            showToast(res.message || 'Error saving to Drive', 'error');
        }
    }).catch(e => {
        showToast('Connection error while saving to Drive', 'error');
        console.error(e);
    });
}
window.addEventListener('beforeunload', function (e) {
    const timesheetSection = document.getElementById('timesheetSection');
    if (timesheetSection && !timesheetSection.classList.contains('hidden') && typeof isLocked !== 'undefined' && !isLocked) {
        e.preventDefault();
        e.returnValue = '';
    }
});


// ===== ACCOUNTS PORTAL SCRIPT =====

let masterList = {};
let masterWorkers = [];
let allDepartments = [];
let step1Data = [];
let step2Data = [];
let step3Data = []; // Tech mapping
let step4Data = []; // Final comparison
let currentUploadedFileName = "accounts_summary.xlsx";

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
            showAccountsLoading(false);
        }
    };
}

function showAccountsLoading(show, txt, options) {
    if (!show) {
        hideLoading();
        return;
    }
    showLoading((typeof show === 'string' ? show : txt) || 'Loading data...', options);
}

function switchSection(sectionId) {
    document.querySelectorAll('.accounts-section').forEach(s => s.classList.remove('active'));
    document.getElementById(sectionId).classList.add('active');
}

async function attemptLogin() {
    const id = document.getElementById('loginUserId').value.trim();
    const pwd = document.getElementById('loginPassword').value;

    if (!id || !pwd) return alert('Enter ID and Password');

    showAccountsLoading(true, 'Authenticating Accounts user...');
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
    showAccountsLoading(false);
}

function populateDropdowns() {
    const sourceDepts = (typeof allDepartments !== 'undefined' && Array.isArray(allDepartments) && allDepartments.length > 0)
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
function startNewUpload() { switchSection('wizardSection'); goToStep(1); }
function showHistory() {
    const hDept = document.getElementById('histDept');
    const hYear = document.getElementById('histYear');
    if ((hDept && hDept.options.length <= 1) || (hYear && hYear.options.length === 0)) {
        populateDropdowns();
    }
    switchSection('historySection');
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
function proceedToStep3() { generateStep3Data(); goToStep(3); }
function proceedToStep4() { goToStep(4); }

// --- EXCEL PROCESSING (Step 1) ---
function processExcelUpload() {
    const file = document.getElementById('excelFile').files[0];
    if (!file) return alert('Please select a .xlsx file');
    currentUploadedFileName = file.name;

    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array', cellDates: true, dateNF: 'dd-mmm-yy' });

            const sheetNames = Array.isArray(workbook.SheetNames) ? workbook.SheetNames : [];
            const allSheetRows = sheetNames
                .filter(name => workbook.Sheets && workbook.Sheets[name])
                .map(name => XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: false, defval: '' }));

            combineSheets(...allSheetRows);
        } catch (err) {
            alert('Error processing file: ' + err.message + '\nMake sure the file is a valid Excel file and not protected.');
            console.error(err);
        }
    };
    reader.onerror = function () {
        alert('Failed to read the file.');
    };
    reader.readAsArrayBuffer(file);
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

    const cols = ['D.NO', 'TIME SHEET NUMBER', 'DATE', 'CLIENT NAME', 'QC NAME', 'LOCATION', 'TEST METHOD', 'LEADER', 'TECH #02', 'TECH #03', 'TECH #04'];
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
    const baseCols = ['D.NO', 'TIME SHEET NUMBER', 'DATE', 'CLIENT NAME', 'QC NAME', 'LOCATION', 'TEST METHOD'];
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

    const cols = ['D.NO', 'TIME SHEET NUMBER', 'DATE', 'CLIENT NAME', 'QC NAME', 'LOCATION', 'TEST METHOD', 'TECH', 'TECH TYPE'];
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

// --- STEP 3: MATCHING ---
function calculateMatch(str1, str2) {
    // Very basic distance or token match
    const s1 = str1.toLowerCase().trim();
    const s2 = str2.toLowerCase().trim();
    if (s1 === s2) return 100;

    const tokens1 = s1.split(/\s+/);
    const tokens2 = s2.split(/\s+/);
    let matchCount = 0;
    tokens1.forEach(t => { if (tokens2.includes(t)) matchCount++; });

    return (matchCount / Math.max(tokens1.length, tokens2.length)) * 100;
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
    return !s || s === 'Admin ID' || lower.includes('accounts') || lower.includes('admin') || isGenericAllDepartment(s);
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
                console.warn(`Compare batch slow/failed in app.js (${firstErr.message || firstErr}); splitting into ${subUrls.length} smaller batches...`);
                const combined = [];
                for (const subUrl of subUrls) {
                    const part = await fetchCompareBatchWithRetry(subUrl, errorTracker, maxSplitDepth - 1);
                    combined.push(...part);
                }
                return combined;
            }
        }
        try {
            console.warn(`Retrying compare batch in app.js (${firstErr.message || firstErr})...`);
            return await fetchSingleCompareUrl(url, 180000);
        } catch (retryErr) {
            if (errorTracker) {
                errorTracker.failedCount++;
                errorTracker.lastError = (retryErr && retryErr.message) || String(retryErr);
            }
            console.warn('Compare batch fetch error in app.js:', retryErr);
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
            console.warn(`Retrying Apps Script POST in app.js (${msg})...`);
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

    const knownDepts = (typeof allDepartments !== 'undefined' && Array.isArray(allDepartments) && allDepartments.length > 0)
        ? allDepartments
        : Object.keys((typeof masterList !== 'undefined' && masterList) || masterWorkerList || {});
    const targetDepts = knownDepts.filter(d => !isExcludedCompareDept(d));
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
        return {
            name: mapping[r['TECH']],
            date: r['DATE'],
            tsNumber: r['TIME SHEET NUMBER']
        };
    });

    showAccountsLoading(true, 'Fetching STS sheets for comparison...');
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
        if (errorTracker.failedCount > 0 && typeof showToast === 'function') {
            showToast(`${errorTracker.failedCount} STS batch(es) failed (${errorTracker.lastError || 'timeout'}). Try a specific department or re-deploy Code.gs.`, 'error');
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
        alert('Error fetching backend data for comparison.');
        console.error(e);
    }
    showAccountsLoading(false);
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

    const fragment = document.createDocumentFragment();
    filteredData.forEach(row => {
        const tr = document.createElement('tr');
        const summaryUpper = (row.SUMMARY || '').toUpperCase();
        const isMatched = summaryUpper.includes('MATCHED') && !summaryUpper.includes('MISMATCHED');

        tr.innerHTML = `
            <td>${row.NAME}</td>
            <td>${row.DATE}</td>
            <td>${row.DPRS_TS}</td>
            <td>${row.STS_TS}</td>
            <td><span class="tag ${isMatched ? 'matched' : 'mismatched'}">${row.SUMMARY}</span></td>
        `;
        fragment.appendChild(tr);
    });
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
        const techInput = tr.cells[0].querySelector('input');
        const techName = techInput ? techInput.value : tr.cells[0].textContent;
        const stsSelect = tr.cells[1].querySelector('select');
        const stsMatch = stsSelect ? stsSelect.value : '';
        const tsNumbers = tr.cells[2].textContent;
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
    if (isAllDept && typeof allDepartments !== 'undefined' && Array.isArray(allDepartments)) {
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

async function showAccountsCommentInPortal() {
    if (!step4Data || step4Data.length === 0) {
        showToast('Please fetch and compare data or load Step 4 History first.', 'info');
        return;
    }
    const dept = document.getElementById('summaryDept').value || 'ALL DEPARTMENT';
    const month = document.getElementById('summaryMonth').value;
    const year = document.getElementById('summaryYear').value;

    if (!dept || !month || !year) {
        showToast('Please select department, month, and year.', 'error');
        return;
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
            showToast('Accounts comments fetched & updated!', 'success');
        } else {
            showToast((res && res.message) || 'Failed to update Accounts Comments on Drive.', 'error');
        }
    } catch (e) {
        progressCtrl.finish(false);
        showToast('Updated locally, but server sync failed: ' + (e.message || 'Network error'), 'error');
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

function downloadSummaryExcel() {
    if (step4Data.length === 0) return alert('No data to download.');

    const ws = XLSX.utils.json_to_sheet(step4Data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Summary");

    XLSX.writeFile(wb, "Accounts_Summary_" + currentUploadedFileName);
}

async function saveToDrive() {
    if (step4Data.length === 0) return alert('No data to save.');

    const dept = document.getElementById('summaryDept').value || 'ALL DEPARTMENT';
    const month = document.getElementById('summaryMonth').value || 'May';
    const year = document.getElementById('summaryYear').value || new Date().getFullYear();

    showAccountsLoading(true, 'Saving Step 4 Summary to Masterscan / Accounts History...');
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
        showAccountsLoading(false);
        if (res && res.status === 'success') {
            showToast(res.message || 'Step 4 Summary saved to Masterscan / Accounts History!', 'success');
        } else {
            showToast((res && res.message) || 'Failed to save Step 4 summary to Google Drive.', 'error');
        }
    } catch (e) {
        showAccountsLoading(false);
        showToast('Error saving Step 4 summary to Google Drive: ' + (e.message || 'Network error'), 'error');
    }
}

// --- HISTORY ---
async function loadHistory() {
    const dept = document.getElementById('histDept').value;
    const month = document.getElementById('histMonth').value;
    const year = document.getElementById('histYear').value;

    if (!dept || !month || !year) return alert('Select filters.');

    showAccountsLoading(true, 'Fetching accounts history from Drive...');
    try {
        const url = `${SCRIPT_URL}?action=getAccountsHistory&department=${encodeURIComponent(dept)}&monthYear=${encodeURIComponent(month + ' ' + year)}`;
        const res = await fetch(url);
        const result = await res.json();

        const div = document.getElementById('historyResults');
        if (result.status === 'success') {
            if (result.files.length === 0) {
                div.innerHTML = '<p>No history found.</p>';
            } else {
                div.innerHTML = '<ul>' + result.files.map(f => `<li><a href="${f.url}" target="_blank">${f.name}</a></li>`).join('') + '</ul>';
            }
        } else {
            div.innerHTML = '<p>Error loading history.</p>';
        }
    } catch (e) {
        alert('Network error loading history.');
    }
    showAccountsLoading(false);
}

async function syncPreviousDataFolders() {
    showAccountsLoading(true, 'Syncing previous history & comments across Drive folders...');
    try {
        const res = await fetch(`${SCRIPT_URL}?action=syncAccountsData`).then(r => r.json());
        showAccountsLoading(false);
        if (res && res.status === 'success') {
            showToast(res.message || 'Previous data synced across Drive folders!', 'success');
            await loadHistory();
        } else {
            showToast((res && res.message) || 'Failed to sync previous Drive folders.', 'error');
        }
    } catch (e) {
        showAccountsLoading(false);
        showToast('Error syncing previous data: ' + (e.message || 'Network error'), 'error');
    }
}
