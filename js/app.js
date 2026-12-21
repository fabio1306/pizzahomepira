/* 🍕 Pizza Home - Core SPA Router & Controller (DB-Driven Async Version) */

// Active State
let currentView = 'dashboard';
let calendarDate = new Date();
let activeEditingEmployeeId = null;
let activeEditingEventId = null;
let activeScalingEventId = null;
let tempUnavailableDates = [];
window.currentUser = null;

// Helper to calculate team arrival time (3 hours before event start)
function getArrivalTime(timeStr) {
    if (!timeStr) return '';
    const parts = timeStr.split(':');
    if (parts.length < 2) return '';
    let hours = parseInt(parts[0], 10);
    let minutes = parseInt(parts[1], 10);
    if (isNaN(hours) || isNaN(minutes)) return '';

    // Subtract 3 hours with cross-day boundary support
    hours = (hours - 3 + 24) % 24;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function getBaseArrivalTimeDefault(eventTimeStr) {
    const teamArrival = getArrivalTime(eventTimeStr);
    if (!teamArrival) return '';
    const parts = teamArrival.split(':');
    let hours = parseInt(parts[0], 10);
    let minutes = parseInt(parts[1], 10);
    if (isNaN(hours) || isNaN(minutes)) return '';

    // Subtract 40 minutes
    minutes = minutes - 40;
    if (minutes < 0) {
        hours = (hours - 1 + 24) % 24;
        minutes = minutes + 60;
    }
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

let customConfirmPromiseResolve = null;

window.showCustomAlert = function (title, message, icon = 'alert-triangle') {
    document.getElementById('custom-alert-title').innerHTML = title;
    document.getElementById('custom-alert-message').innerHTML = message;
    const iconEl = document.getElementById('custom-alert-icon');
    if (iconEl) {
        iconEl.setAttribute('data-lucide', icon);
    }
    document.getElementById('modal-custom-alert').classList.add('active');
    lucide.createIcons();
};

window.closeCustomAlert = function () {
    document.getElementById('modal-custom-alert').classList.remove('active');
};

window.showCustomConfirm = function (title, message, icon = 'help-circle') {
    return new Promise((resolve) => {
        document.getElementById('custom-confirm-title').innerHTML = title;
        document.getElementById('custom-confirm-message').innerHTML = message;
        const iconEl = document.getElementById('custom-confirm-icon');
        if (iconEl) {
            iconEl.setAttribute('data-lucide', icon);
        }
        document.getElementById('modal-custom-confirm').classList.add('active');
        lucide.createIcons();
        customConfirmPromiseResolve = resolve;
    });
};

window.closeCustomConfirm = function (result) {
    document.getElementById('modal-custom-confirm').classList.remove('active');
    if (customConfirmPromiseResolve) {
        customConfirmPromiseResolve(result);
        customConfirmPromiseResolve = null;
    }
};

// --- 🔒 GLOBAL ANTI-DOUBLE-CLICK / BUTTON LOCK UTILITY ---
const _activeActionLocks = new Set();

window.withButtonLock = async function (targetOrSelector, asyncFn, loadingText = 'Salvando...', lockKey = null) {
    let btn = null;
    if (typeof targetOrSelector === 'string') {
        btn = document.querySelector(targetOrSelector);
    } else if (targetOrSelector && targetOrSelector instanceof Event) {
        const evt = targetOrSelector;
        if (evt.submitter) {
            btn = evt.submitter;
        } else if (evt.currentTarget && evt.currentTarget.tagName === 'FORM') {
            btn = evt.currentTarget.querySelector('button[type="submit"]');
        } else if (evt.target && evt.target.tagName === 'FORM') {
            btn = evt.target.querySelector('button[type="submit"]');
        } else if (evt.currentTarget && evt.currentTarget.tagName === 'BUTTON') {
            btn = evt.currentTarget;
        } else if (evt.target && evt.target.closest) {
            btn = evt.target.closest('button');
        }
    } else if (targetOrSelector && targetOrSelector.tagName === 'FORM') {
        btn = targetOrSelector.querySelector('button[type="submit"]');
    } else if (targetOrSelector && targetOrSelector.tagName === 'BUTTON') {
        btn = targetOrSelector;
    }

    const effectiveKey = lockKey || (btn ? (btn.id || btn.textContent.trim() || 'btn_lock') : 'global_action_lock');

    if (_activeActionLocks.has(effectiveKey) || (btn && (btn.dataset.locked === 'true' || btn.disabled))) {
        return;
    }

    _activeActionLocks.add(effectiveKey);
    let originalHtml = null;

    if (btn) {
        originalHtml = btn.innerHTML;
        btn.dataset.locked = 'true';
        btn.disabled = true;
        btn.classList.add('btn-is-saving');
        if (loadingText) {
            btn.innerHTML = `<span class="btn-inline-spinner"></span> ${loadingText}`;
        }
    }

    try {
        return await asyncFn();
    } finally {
        setTimeout(() => {
            _activeActionLocks.delete(effectiveKey);
            if (btn) {
                btn.dataset.locked = 'false';
                btn.disabled = false;
                btn.classList.remove('btn-is-saving');
                if (originalHtml !== null) {
                    btn.innerHTML = originalHtml;
                    if (typeof lucide !== 'undefined' && lucide.createIcons) {
                        lucide.createIcons();
                    }
                }
            }
        }, 300);
    }
};

// Initialize when DOM loads
document.addEventListener('DOMContentLoaded', () => {
    // Inject custom animation styles for shake effects and button anti-double-click locks
    const animStyle = document.createElement('style');
    animStyle.textContent = `
        @keyframes shake {
            0%, 100% { transform: translateX(0); }
            20%, 60% { transform: translateX(-8px); }
            40%, 80% { transform: translateX(8px); }
        }
        @keyframes btnSpin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
        }
        .btn-is-saving {
            opacity: 0.75 !important;
            cursor: not-allowed !important;
            pointer-events: none !important;
        }
        .btn-inline-spinner {
            display: inline-block;
            width: 14px;
            height: 14px;
            border: 2px solid rgba(255, 255, 255, 0.3);
            border-top-color: currentColor;
            border-radius: 50%;
            animation: btnSpin 0.7s linear infinite;
            vertical-align: middle;
            margin-right: 4px;
        }
    `;
    document.head.appendChild(animStyle);

    // Setup theme before rendering UI
    initTheme();

    // Setup router navigation
    setupNavigation();

    // Setup general event listeners (modals, clock, forms)
    setupEventListeners();

    // Check security authentication overlay
    checkAuthentication();

    // Start system clock
    startClock();

    // Load company customized branding logo and title
    loadCompanySettings();

    // Core Lucide rendering for initial layout icons
    lucide.createIcons();

    // Initialize Inactivity Timer and System Version Checks
    if (typeof initInactivityTimer === 'function') initInactivityTimer();
    if (typeof initVersionCheck === 'function') initVersionCheck();
});

let captchaAnswer = 0;
window.generateCaptcha = function () {
    // Stubbed out for Google reCAPTCHA v2 integration
};

function checkAuthentication() {
    let userStr = localStorage.getItem('pizza_home_active_user');
    if (!userStr) {
        userStr = sessionStorage.getItem('pizza_home_active_user');
    }

    // --- OVERNIGHT TIMEOUT FIX ---
    if (userStr) {
        const storedActivity = localStorage.getItem('pizza_home_last_activity');
        if (storedActivity) {
            const lastAct = parseInt(storedActivity, 10);
            const now = Date.now();
            const limit = 3 * 3600 * 1000; // 3 hours in milliseconds
            if (now - lastAct >= limit) {
                // Session expired overnight
                localStorage.removeItem('pizza_home_active_user');
                sessionStorage.removeItem('pizza_home_active_user');
                localStorage.setItem('pizza_home_logout_reason', 'inactivity');
                userStr = null; // Force logout flow
            }
        }
    }
    // Sem token de acesso (ex.: login feito antes da atualização de segurança) → precisa logar de novo
    if (userStr && !window.getSystemToken()) {
        window.clearSystemSession();
        userStr = null;
    }
    const overlay = document.getElementById('login-overlay');
    const displayUser = document.getElementById('sidebar-display-username');

    // Check if there is a remembered username to prefill
    const rememberedUsername = localStorage.getItem('pizza_home_remembered_username');
    if (rememberedUsername) {
        const usernameInput = document.getElementById('login-username');
        if (usernameInput && !usernameInput.value) {
            usernameInput.value = rememberedUsername;
        }
        const rememberCheckbox = document.getElementById('login-remember');
        if (rememberCheckbox) {
            rememberCheckbox.checked = true;
        }
    }

    if (userStr) {
        window.currentUser = JSON.parse(userStr);
        if (displayUser) {
            displayUser.textContent = window.currentUser.username;
        }
        document.documentElement.classList.add('logged-in-state');
        if (overlay) overlay.classList.add('hidden');

        // Dynamically enforce permissions!
        applyPermissions();
        if (window.updateSidebarAvatar) window.updateSidebarAvatar();

        // Establish system version baseline if logged in
        if (typeof checkSystemVersion === 'function' && !window.currentSystemVersion) {
            checkSystemVersion();
        }

        if (window.currentUser.mustChangePassword) {
            window.openChangePasswordModal(true);
        } else {
            navigateTo(currentView);

            // Initial notification check
            setTimeout(() => {
                if (window.checkNotifications) window.checkNotifications();
            }, 100);
        }
    } else {
        window.currentUser = null;
        document.documentElement.classList.remove('logged-in-state');
        if (overlay) overlay.classList.remove('hidden');
        window.generateCaptcha();
    }
}

// Global permission checker
window.hasPermission = (perm) => {
    if (!window.currentUser) return false;
    if (window.currentUser.role === 'master' || window.currentUser.permissions === 'all') return true;

    const permsList = (window.currentUser.permissions || '').split(',');
    return permsList.includes(perm);
};

// Enforces interface restrictions dynamically
function applyPermissions() {
    if (!window.currentUser) return;

    // 1. Sidebar tab restrictions
    const navFinancial = document.querySelector('.nav-menu a[data-view="financial"]');
    const navPayments = document.querySelector('.nav-menu a[data-view="payments"]');
    const navRaffle = document.querySelector('.nav-menu a[data-view="raffle"]');
    const navUsers = document.querySelector('.nav-menu a[data-view="users"]');

    if (navFinancial) {
        if (hasPermission('financial:access')) {
            navFinancial.style.display = 'flex';
        } else {
            navFinancial.style.display = 'none';
            if (currentView === 'financial') currentView = 'dashboard';
        }
    }

    if (navPayments) {
        if (hasPermission('payments:access')) {
            navPayments.style.display = 'flex';
        } else {
            navPayments.style.display = 'none';
            if (currentView === 'payments') currentView = 'dashboard';
        }
    }

    if (navRaffle) {
        if (hasPermission('raffle:access')) {
            navRaffle.style.display = 'flex';
        } else {
            navRaffle.style.display = 'none';
            if (currentView === 'raffle') currentView = 'dashboard';
        }
    }

    if (navUsers) {
        if (hasPermission('users:manage')) {
            navUsers.style.display = 'flex';
        } else {
            navUsers.style.display = 'none';
            if (currentView === 'users') currentView = 'dashboard';
        }
    }

    const navAudit = document.getElementById('nav-item-audit');
    if (navAudit) {
        if (hasPermission('audit:access')) {
            navAudit.style.display = 'flex';
        } else {
            navAudit.style.display = 'none';
            if (currentView === 'audit') currentView = 'dashboard';
        }
    }

    const navContracts = document.getElementById('nav-item-contracts');
    if (navContracts) {
        if (hasPermission('contracts:access')) {
            navContracts.style.display = 'flex';
        } else {
            navContracts.style.display = 'none';
            if (currentView === 'contracts') currentView = 'dashboard';
        }
    }

    if (!window.currentUser && currentView === 'tickets') {
        currentView = 'dashboard';
    }



    // 2. Hide or disable write elements dynamically
    const writeSelectors = [
        '.btn-add-event', // Quick Add or Registry buttons
        '.btn-add-staff',
        '#form-add-event button[type="submit"]',
        '#form-add-staff button[type="submit"]',
        '.slot-item button', // scale assignments buttons
        '.slot-action button',
        '#btn-calendar-add-event',
        '.glass-card.yellow-accent', // Maintenance card
        'button[onclick="clearDatabase()"]'
    ];

    setTimeout(() => {
        const canWriteEvents = hasPermission('events:write');
        const canWriteStaff = hasPermission('staff:write');

        document.querySelectorAll('.btn-add-event, #btn-calendar-add-event').forEach(el => {
            el.style.display = canWriteEvents ? 'inline-flex' : 'none';
        });

        document.querySelectorAll('.btn-add-staff').forEach(el => {
            el.style.display = canWriteStaff ? 'inline-flex' : 'none';
        });

        // Expose settings backup card ONLY to exact username 'admin'
        const settingsBackupCard = document.getElementById('settings-backup-card');
        if (settingsBackupCard) {
            settingsBackupCard.style.display = (window.currentUser.username === 'admin') ? 'block' : 'none';
        }

        // Expose maintenance card (Zerar Banco) ONLY to exact username 'admin'
        const maintenanceCard = document.querySelector('.glass-card.yellow-accent');
        if (maintenanceCard) {
            maintenanceCard.style.display = (window.currentUser.username === 'admin') ? 'block' : 'none';
        }

        document.querySelectorAll('button[onclick="clearDatabase()"]').forEach(el => {
            el.style.display = (window.currentUser.username === 'admin') ? 'inline-flex' : 'none';
        });
    }, 100);
}

// --- ☀️ THEME MANAGER (LIGHT/DARK MODE) ---
function initTheme() {
    const savedTheme = localStorage.getItem('pizza_home_theme') || 'dark';
    const body = document.body;
    const btn = document.getElementById('theme-toggle-btn');

    if (savedTheme === 'light') {
        body.classList.add('light-theme');
        if (btn) btn.innerHTML = '<i data-lucide="moon"></i>';
    } else {
        body.classList.remove('light-theme');
        if (btn) btn.innerHTML = '<i data-lucide="sun"></i>';
    }
}

window.toggleTheme = () => {
    const body = document.body;
    const btn = document.getElementById('theme-toggle-btn');

    if (body.classList.contains('light-theme')) {
        body.classList.remove('light-theme');
        localStorage.setItem('pizza_home_theme', 'dark');
        if (btn) btn.innerHTML = '<i data-lucide="sun"></i>';
        showToast('Tema Escuro ativado! 🌙', 'info');
    } else {
        body.classList.add('light-theme');
        localStorage.setItem('pizza_home_theme', 'light');
        if (btn) btn.innerHTML = '<i data-lucide="moon"></i>';
        showToast('Tema Claro ativado! ☀️', 'info');
    }
    lucide.createIcons();
};

// --- 🕒 CLOCK & TIME FUNCTIONS ---
function startClock() {
    const clockElement = document.getElementById('header-clock-time');
    const update = () => {
        const now = new Date();
        const timeStr = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const dateStr = now.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
        if (clockElement) {
            clockElement.innerHTML = `<i data-lucide="clock"></i> ${dateStr} - ${timeStr}`;
            lucide.createIcons();
        }
    };
    update();
    setInterval(update, 1000);
}

// --- 🧭 NAVIGATION ROUTER ---
function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const view = item.getAttribute('data-view');
            navigateTo(view);
        });
    });

    // Logo click goes to Dashboard
    const logo = document.querySelector('.logo-container');
    if (logo) {
        logo.addEventListener('click', () => navigateTo('dashboard'));
    }

    // Sidebar Active Styles helper
    window.setActiveNavItem = (view) => {
        navItems.forEach(item => {
            if (item.getAttribute('data-view') === view) {
                item.classList.add('active');
            } else {
                item.classList.remove('active');
            }
        });
    };
}

async function navigateTo(view, searchOnLoad = '') {
    // Auto-close mobile sidebar if open
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar && sidebar.classList.contains('mobile-open')) {
        sidebar.classList.remove('mobile-open');
    }
    if (overlay && overlay.classList.contains('active')) {
        overlay.classList.remove('active');
    }
    document.body.style.overflow = ''; // Restore page scrolling when sidebar closes

    // Permission Router check
    if (view === 'financial' && !hasPermission('financial:access')) {
        view = 'dashboard';
    }
    if (view === 'payments' && !hasPermission('payments:access')) {
        view = 'dashboard';
    }
    if (view === 'raffle' && !hasPermission('raffle:access')) {
        view = 'dashboard';
    }
    if (view === 'users' && !hasPermission('users:manage')) {
        view = 'dashboard';
    }
    if (view === 'audit' && !hasPermission('audit:access')) {
        view = 'dashboard';
    }
    if (view === 'contracts' && !hasPermission('contracts:access')) {
        view = 'dashboard';
    }
    if (view === 'tickets' && !window.currentUser) {
        view = 'dashboard';
    }



    currentView = view;
    window.setActiveNavItem(view);

    // Hide all sections
    const sections = document.querySelectorAll('.view-section');
    sections.forEach(sec => sec.classList.remove('active'));

    // Show active section
    const targetSection = document.getElementById(`view-${view}`);
    if (targetSection) {
        targetSection.classList.add('active');
    }

    // Dynamic element button states and visibility restrictions
    applyPermissions();

    // Update Header Breadcrumbs
    const headerSubtitle = document.getElementById('header-subtitle');
    const headerTitle = document.getElementById('header-title');
    const quickAddBtn = document.getElementById('header-quick-add');

    if (headerSubtitle && headerTitle) {
        headerSubtitle.textContent = 'PIZZA HOME EVENTOS';

        switch (view) {
            case 'dashboard':
                headerTitle.textContent = 'Painel Geral';
                quickAddBtn.style.display = 'flex';
                quickAddBtn.innerHTML = `<i data-lucide="plus-circle"></i> <span>Novo Evento</span>`;
                quickAddBtn.onclick = () => openEventModal();
                await renderDashboard();
                break;
            case 'calendar':
                headerTitle.textContent = 'Calendário de Escalas';
                quickAddBtn.style.display = 'flex';
                quickAddBtn.innerHTML = `<i data-lucide="plus-circle"></i> <span>Novo Evento</span>`;
                quickAddBtn.onclick = () => openEventModal();
                await renderCalendar();
                break;
            case 'events':
                headerTitle.textContent = 'Gerenciamento de Eventos';
                quickAddBtn.style.display = 'flex';
                quickAddBtn.innerHTML = `<i data-lucide="plus-circle"></i> <span>Cadastrar Evento</span>`;
                quickAddBtn.onclick = () => openEventModal();
                await renderEventsList();
                break;
            case 'staff':
                headerTitle.textContent = 'Equipe de Colaboradores';
                quickAddBtn.style.display = 'flex';
                quickAddBtn.innerHTML = `<i data-lucide="user-plus"></i> <span>Novo Colaborador</span>`;
                quickAddBtn.onclick = () => openStaffModal();
                await renderStaffList();
                break;
            case 'scheduler':
                headerTitle.textContent = 'Escala & Distribuição';
                quickAddBtn.style.display = 'none';
                await renderScheduler();
                break;
            case 'financial':
                headerTitle.textContent = 'Acerto Freelancers';
                quickAddBtn.style.display = 'none';
                await renderFinancials();
                break;
            case 'payments':
                headerTitle.textContent = 'Recebimentos Clientes';
                quickAddBtn.style.display = 'none';
                await renderPayments();
                break;
            case 'raffle':
                headerTitle.textContent = 'Sorteio de Eventos';
                quickAddBtn.style.display = 'none';
                await renderRaffle();
                break;
            case 'settings':
                headerTitle.textContent = 'Configurações do Sistema';
                quickAddBtn.style.display = 'none';
                await renderSettings();
                break;
            case 'contracts':
                headerTitle.textContent = 'Assinaturas & Contratos';
                quickAddBtn.style.display = 'none';
                window.contractsCurrentPage = 1;
                window.contractsSearchQuery = (searchOnLoad || '').toLowerCase();
                const searchInput = document.getElementById('contracts-search-input');
                if (searchInput) searchInput.value = searchOnLoad || '';
                const stageFilter = document.getElementById('contracts-status-filter');
                if (stageFilter) stageFilter.value = 'all';
                await renderContracts();
                break;
            case 'users':
                headerTitle.textContent = 'Controle de Acessos & Usuários';
                quickAddBtn.style.display = 'none';
                await renderUsersList();
                break;
            case 'audit':
                headerTitle.textContent = 'Auditoria do Sistema';
                quickAddBtn.style.display = 'none';
                await renderAuditLog();
                break;
            case 'tickets':
                headerTitle.textContent = 'Chamados de Suporte';
                quickAddBtn.style.display = 'none';
                await renderTicketsList();
                break;
        }

    }

    // Refresh Icons
    setTimeout(() => {
        lucide.createIcons();
    }, 50);
}

// --- 💡 TOAST SYSTEM ---
function showToast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let icon = 'check-circle';
    if (type === 'info') icon = 'info';
    if (type === 'danger') icon = 'alert-triangle';

    toast.innerHTML = `
        <span class="toast-icon"><i data-lucide="${icon}"></i></span>
        <span class="toast-message">${message}</span>
    `;

    container.appendChild(toast);
    lucide.createIcons();

    // Trigger animation
    setTimeout(() => toast.classList.add('show'), 50);

    // Auto Remove
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 400);
    }, 3500);
}

// --- 📝 EVENT LISTENERS & MODALS ---
function setupEventListeners() {
    // Modal Overlay Close clicks (preventing drag-off accidental closes)
    const overlays = document.querySelectorAll('.modal-overlay');
    overlays.forEach(overlay => {
        let isMouseDownOnOverlay = false;
        overlay.addEventListener('mousedown', (e) => {
            isMouseDownOnOverlay = (e.target === overlay);
        });
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay && isMouseDownOnOverlay) {
                closeAllModals();
            }
        });
    });

    const closes = document.querySelectorAll('.modal-close, .btn-close-modal');
    closes.forEach(c => {
        c.addEventListener('click', () => closeAllModals());
    });

    // Form Submissions
    const staffForm = document.getElementById('form-add-staff');
    if (staffForm) {
        staffForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await window.withButtonLock(e, () => saveStaffForm(), 'Salvando...', 'save_staff_form');
        });
    }

    const staffActiveCheckbox = document.getElementById('staff-active');
    if (staffActiveCheckbox) {
        staffActiveCheckbox.addEventListener('change', (e) => {
            const label = document.getElementById('staff-active-label');
            if (label) label.textContent = e.target.checked ? 'Ativo' : 'Desativado';
        });
    }

    const eventForm = document.getElementById('form-add-event');
    if (eventForm) {
        eventForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await window.withButtonLock(e, () => saveEventForm(), 'Salvando...', 'save_event_form');
        });
    }

    // Backup triggers
    const btnExport = document.getElementById('btn-export-backup');
    if (btnExport) {
        btnExport.addEventListener('click', async () => {
            const data = await StorageManager.exportDataAsJSON();
            const blob = new Blob([data], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `pizza_home_db_backup_${new Date().toISOString().split('T')[0]}.json`;
            a.click();
            showToast('Backup do Banco exportado com sucesso!', 'success');
        });
    }

    const fileImportInput = document.getElementById('file-import-backup');
    if (fileImportInput) {
        fileImportInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async (event) => {
                const res = await StorageManager.importDataFromJSON(event.target.result);
                if (res.success) {
                    showToast('Backup MySQL restaurado e sincronizado!', 'success');
                    await navigateTo(currentView); // Refresh current view
                } else {
                    showToast(res.message, 'danger');
                }
            };
            reader.readAsText(file);
        });
    }

    // Dynamic Financial date selector trigger
    const financialDateSelect = document.getElementById('financial-date-select');
    if (financialDateSelect) {
        financialDateSelect.addEventListener('change', async () => {
            await renderFinancials();
        });
    }

    const paymentsDateSelect = document.getElementById('payments-date-select');
    if (paymentsDateSelect) {
        paymentsDateSelect.addEventListener('change', async () => {
            await renderPayments();
        });
    }

    // Auto-calculate total guests from adults and children inputs
    const adultsInput = document.getElementById('evt-contract-adults');
    const childrenInput = document.getElementById('evt-contract-children');
    const guestsInput = document.getElementById('evt-guests');

    function calculateTotalGuests() {
        const adults = parseInt(adultsInput.value, 10) || 0;
        const children = parseInt(childrenInput.value, 10) || 0;
        guestsInput.value = adults + children;
        suggestOvensAndCheckCapacity();
    }

    if (adultsInput && childrenInput && guestsInput) {
        adultsInput.addEventListener('input', calculateTotalGuests);
        childrenInput.addEventListener('input', calculateTotalGuests);
    }

    const dateInput = document.getElementById('evt-date');
    const ovensInput = document.getElementById('evt-ovens');
    if (dateInput) {
        dateInput.addEventListener('change', triggerOvenCapacityCheck);
    }
    if (ovensInput) {
        ovensInput.addEventListener('input', triggerOvenCapacityCheck);
    }
}

function closeAllModals() {
    const overlays = document.querySelectorAll('.modal-overlay');
    overlays.forEach(o => {
        if (window.isPasswordChangeForced && o.id === 'modal-change-password') {
            return;
        }
        if (o.id === 'modal-system-update' || o.id === 'modal-inactivity-warning' || o.id === 'modal-permissions-update') {
            return;
        }
        o.classList.remove('active');
    });
    if (customConfirmPromiseResolve) {
        customConfirmPromiseResolve(false);
        customConfirmPromiseResolve = null;
    }
    if (window.isPasswordChangeForced) {
        return;
    }
    activeEditingEmployeeId = null;
    activeEditingEventId = null;
    window.activeChatTicketId = null;
    if (window.chatIntervalId) {
        clearInterval(window.chatIntervalId);
        window.chatIntervalId = null;
    }
}

// Open Employee Registry Modal
async function openStaffModal(empId = null) {
    if (!hasPermission('staff:write')) {
        showToast('Você não tem permissão para cadastrar ou editar a equipe!', 'danger');
        return;
    }
    const modal = document.getElementById('modal-staff');
    const title = document.getElementById('modal-staff-title');
    const form = document.getElementById('form-add-staff');

    form.reset();
    activeEditingEmployeeId = empId;
    tempUnavailableDates = [];

    // Clean all checkboxes
    document.querySelectorAll('input[name="staff-roles"]').forEach(cb => cb.checked = false);

    if (empId) {
        title.textContent = 'Editar Cadastro de Colaborador';
        const emps = await StorageManager.getEmployees();
        const emp = emps.find(e => e.id === empId);
        if (emp) {
            document.getElementById('staff-name').value = emp.name;

            // Set role checkboxes, supporting older 'both' option gracefully
            if (emp.role) {
                const rolesList = emp.role === 'both' ? ['forneiro', 'garcom'] : emp.role.split(',');
                rolesList.forEach(r => {
                    const cb = document.querySelector(`input[name="staff-roles"][value="${r}"]`);
                    if (cb) cb.checked = true;
                });
            }

            document.getElementById('staff-contract').value = emp.contract;
            document.getElementById('staff-rate').value = emp.rate;
            document.getElementById('staff-pix-type').value = emp.pixType;
            document.getElementById('staff-pix-key').value = emp.pixKey;
            const staffPhoneInput = document.getElementById('staff-phone');
            staffPhoneInput.value = emp.phone || '';
            window.maskPhone(staffPhoneInput);
            document.getElementById('staff-cpf').value = emp.cpf || '';
            const isActive = !(emp.active === 0 || emp.active === false || emp.active === '0');
            document.getElementById('staff-active').checked = isActive;
            const activeLabel = document.getElementById('staff-active-label');
            if (activeLabel) activeLabel.textContent = isActive ? 'Ativo' : 'Desativado';

            // Show reset password option
            document.getElementById('staff-reset-password-container').style.display = 'block';

            tempUnavailableDates = [...(emp.unavailableDates || [])];
        }
    } else {
        title.textContent = 'Cadastrar Novo Colaborador';
        document.getElementById('staff-cpf').value = '';
        document.getElementById('staff-active').checked = true;
        const activeLabel = document.getElementById('staff-active-label');
        if (activeLabel) activeLabel.textContent = 'Ativo';

        // Hide reset password option
        document.getElementById('staff-reset-password-container').style.display = 'none';
    }

    renderTempUnavailableDates();

    modal.classList.add('active');
    lucide.createIcons();
}

function renderTempUnavailableDates() {
    const listContainer = document.getElementById('staff-unavail-list');
    if (!listContainer) return;
    listContainer.innerHTML = '';
    if (tempUnavailableDates.length === 0) {
        listContainer.innerHTML = '<span style="font-size: 11px; color: var(--text-muted); font-style: italic;">Nenhum dia de indisponibilidade adicionado.</span>';
        return;
    }

    // Sort dates chronological
    tempUnavailableDates.sort();

    tempUnavailableDates.forEach(dateStr => {
        if (!dateStr || typeof dateStr.split !== 'function') {
            console.warn('Data de indisponibilidade inválida ignorada:', dateStr);
            return;
        }
        const parts = dateStr.split('-');
        const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;

        const badge = document.createElement('div');
        badge.style.cssText = 'background: rgba(239, 68, 68, 0.12); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.25); display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 4px; font-size: 11.5px; margin-bottom: 2px;';
        badge.innerHTML = `
            <span>${formattedDate}</span>
            <button type="button" onclick="removeUnavailDateFromList('${dateStr}')" style="background: none; border: none; cursor: pointer; color: #f87171; padding: 0; display: flex; align-items: center;">
                <i data-lucide="x" style="width: 12px; height: 12px;"></i>
            </button>
        `;
        listContainer.appendChild(badge);
    });
    lucide.createIcons();
}

window.addUnavailDateToList = () => {
    const input = document.getElementById('staff-unavail-date');
    const dateStr = input.value;
    if (!dateStr) {
        showToast('Selecione uma data válida!', 'warning');
        return;
    }
    if (tempUnavailableDates.includes(dateStr)) {
        showToast('Esta data já foi adicionada!', 'warning');
        return;
    }
    tempUnavailableDates.push(dateStr);
    input.value = '';
    renderTempUnavailableDates();
};

window.removeUnavailDateFromList = (dateStr) => {
    tempUnavailableDates = tempUnavailableDates.filter(d => d !== dateStr);
    renderTempUnavailableDates();
};

window.toggleStaffStar = async (empId) => {
    try {
        const emps = await StorageManager.getEmployees();
        const emp = emps.find(e => e.id === empId);
        if (emp) {
            emp.starred = !emp.starred;
            await StorageManager.updateEmployee(emp.id, emp);
            await renderStaffList();
            showToast(emp.starred ? `${emp.name} favoritado!` : `${emp.name} desfavoritado.`, 'success');
        }
    } catch (e) {
        console.error('Erro ao favoritar colaborador:', e);
        showToast('Erro ao favoritar colaborador.', 'danger');
    }
};

async function saveStaffForm() {
    const checkedBoxes = document.querySelectorAll('input[name="staff-roles"]:checked');
    const selectedRoles = Array.from(checkedBoxes).map(cb => cb.value);

    if (selectedRoles.length === 0) {
        showToast('Selecione pelo menos uma função operacional!', 'danger');
        return;
    }

    let isStarred = false;
    if (activeEditingEmployeeId) {
        const emps = await StorageManager.getEmployees();
        const emp = emps.find(e => e.id === activeEditingEmployeeId);
        if (emp) {
            isStarred = !!emp.starred;
        }
    }

    const name = document.getElementById('staff-name').value.trim();
    const role = selectedRoles.join(',');
    const contract = document.getElementById('staff-contract').value;
    const rate = document.getElementById('staff-rate').value;
    const pixType = document.getElementById('staff-pix-type').value;
    const pixKey = document.getElementById('staff-pix-key').value.trim();
    const phone = document.getElementById('staff-phone').value.trim();
    const cpf = document.getElementById('staff-cpf').value.trim();
    const active = document.getElementById('staff-active').checked ? 1 : 0;

    if (!name || !pixKey || !cpf) {
        showToast('Por favor, preencha os campos obrigatórios (*)', 'danger');
        return;
    }

    const cleanCpf = cpf.replace(/\D/g, '');
    if (cleanCpf.length !== 11) {
        showToast('O CPF do colaborador deve conter exatamente 11 dígitos!', 'danger');
        return;
    }

    const data = {
        name,
        role,
        contract,
        rate,
        pixType,
        pixKey,
        phone,
        cpf,
        active: parseInt(active) || 1,
        starred: isStarred,
        unavailableDates: tempUnavailableDates
    };

    if (activeEditingEmployeeId) {
        await StorageManager.updateEmployee(activeEditingEmployeeId, data);
        showToast('Cadastro atualizado com sucesso!', 'success');
    } else {
        await StorageManager.addEmployee(data);
        showToast('Novo colaborador cadastrado!', 'success');
    }

    closeAllModals();
    await navigateTo('staff');
}

// CPF input masking
window.maskCPF = function (input) {
    let value = input.value.replace(/\D/g, '');
    if (value.length > 11) value = value.slice(0, 11);
    value = value.replace(/(\d{3})(\d)/, '$1.$2')
        .replace(/(\d{3})(\d)/, '$1.$2')
        .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
    input.value = value;
};

// Phone input masking helper (Brazilian format)
window.maskPhone = function (input) {
    let value = input.value.replace(/\D/g, '');
    if (value.length > 11) value = value.slice(0, 11);

    if (value.length === 0) {
        input.value = '';
        return;
    }

    if (value.length <= 2) {
        input.value = `(${value}`;
    } else if (value.length <= 6) {
        input.value = `(${value.slice(0, 2)}) ${value.slice(2)}`;
    } else if (value.length <= 10) {
        input.value = `(${value.slice(0, 2)}) ${value.slice(2, 6)}-${value.slice(6)}`;
    } else {
        input.value = `(${value.slice(0, 2)}) ${value.slice(2, 7)}-${value.slice(7)}`;
    }
};

// Reset employee password triggers
window.triggerResetStaffPassword = function () {
    if (!activeEditingEmployeeId) return;

    const modal = document.getElementById('modal-confirm-reset-staff-password');
    const confirmBtn = document.getElementById('btn-confirm-reset-staff-password-action');

    if (modal && confirmBtn) {
        confirmBtn.onclick = async () => {
            modal.classList.remove('active');

            try {
                const res = await fetch(`/api/employees/${activeEditingEmployeeId}/reset-password`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' }
                });
                const data = await res.json();
                if (res.ok && data.success) {
                    showToast('Senha de acesso resetada com sucesso!', 'success');
                } else {
                    showToast('Erro ao resetar senha: ' + (data.error || 'Erro desconhecido'), 'danger');
                }
            } catch (e) {
                console.error(e);
                showToast('Erro de comunicação com o servidor.', 'danger');
            }
        };

        modal.classList.add('active');
        lucide.createIcons();
    }
};

// Parse location helper to support structured address fields in event editing
function parseLocation(locationStr) {
    const result = {
        cep: '',
        street: locationStr || '',
        number: '',
        neighborhood: '',
        city: 'Piracicaba',
        state: 'SP'
    };

    if (!locationStr) return result;

    try {
        const parts = locationStr.split(' - ');
        if (parts.length >= 2) {
            // First part: Street, Number
            const firstPart = parts[0];
            const commaIndex = firstPart.lastIndexOf(',');
            if (commaIndex !== -1) {
                result.street = firstPart.substring(0, commaIndex).trim();
                result.number = firstPart.substring(commaIndex + 1).trim();
            } else {
                result.street = firstPart.trim();
            }

            // Second part: Neighborhood
            result.neighborhood = parts[1].trim();

            // Third part: City/State
            if (parts[2]) {
                const cityState = parts[2].trim();
                const slashIndex = cityState.indexOf('/');
                if (slashIndex !== -1) {
                    result.city = cityState.substring(0, slashIndex).trim();
                    result.state = cityState.substring(slashIndex + 1).trim();
                } else {
                    result.city = cityState;
                }
            }

            // Fourth part: CEP
            if (parts[3]) {
                const cepPart = parts[3].trim();
                if (cepPart.startsWith('CEP:')) {
                    result.cep = cepPart.replace('CEP:', '').trim();
                }
            }
        } else {
            // Fallback for simple comma-separated addresses (e.g. "Recanto das Águas, São Pedro")
            const lowerLoc = locationStr.toLowerCase();
            const regionalCities = ['são pedro', 'piracicaba', 'limeira', 'capivari', 'tietê', 'rio das pedras', 'saltinho', 'santa bárbara', 'santa barbara', 'americana', 'charqueada', 'iracemápolis', 'iracemapolis'];

            for (const city of regionalCities) {
                if (lowerLoc.includes(city)) {
                    if (city === 'são pedro') result.city = 'São Pedro';
                    else if (city === 'santa bárbara' || city === 'santa barbara') result.city = "Santa Bárbara d'Oeste";
                    else if (city === 'rio das pedras') result.city = 'Rio das Pedras';
                    else result.city = city.charAt(0).toUpperCase() + city.slice(1);

                    const commaIndex = locationStr.indexOf(',');
                    if (commaIndex !== -1) {
                        result.street = locationStr.substring(0, commaIndex).trim();
                        result.neighborhood = locationStr.substring(commaIndex + 1).replace(new RegExp(city, 'gi'), '').replace(/,/g, '').trim();
                    }
                    break;
                }
            }
        }
    } catch (e) {
        console.error("Error parsing address:", e);
    }

    return result;
}

// Global CEP Lookup function using ViaCEP API
window.lookupCEP = async (cepValue) => {
    const cleanCEP = cepValue.replace(/\D/g, '');
    if (cleanCEP.length === 8) {
        const formattedCEP = cleanCEP.substring(0, 5) + '-' + cleanCEP.substring(5);
        document.getElementById('evt-cep').value = formattedCEP;

        try {
            const response = await fetch(`https://viacep.com.br/ws/${cleanCEP}/json/`);
            const data = await response.json();
            if (data && !data.erro) {
                document.getElementById('evt-street').value = data.logradouro || '';
                document.getElementById('evt-neighborhood').value = data.bairro || '';
                document.getElementById('evt-city').value = data.localidade || 'Piracicaba';
                document.getElementById('evt-state').value = data.uf || 'SP';

                // Focus on the number field automatically for high usability
                document.getElementById('evt-number').focus();
                showToast('Endereço auto-preenchido pelo CEP!', 'success');
            } else {
                showToast('CEP não encontrado ou inválido.', 'danger');
            }
        } catch (e) {
            console.error("CEP Lookup Error:", e);
            showToast('Erro ao consultar o CEP. Verifique sua conexão.', 'danger');
        }
    }
};

async function triggerOvenCapacityCheck() {
    const dateInput = document.getElementById('evt-date');
    const ovensInput = document.getElementById('evt-ovens');
    const warningDiv = document.getElementById('evt-ovens-warning');

    if (!dateInput || !ovensInput || !warningDiv) return;

    const selectedDate = dateInput.value;
    const currentOvens = parseInt(ovensInput.value, 10) || 1;

    if (!selectedDate) {
        warningDiv.style.display = 'none';
        return;
    }

    try {
        const evts = await StorageManager.getEvents();

        // Sum ovens of non-canceled events on the same day, excluding activeEditingEventId
        let occupiedOvens = 0;
        evts.forEach(evt => {
            if (evt.date === selectedDate && evt.status !== 'canceled' && evt.id !== activeEditingEventId) {
                occupiedOvens += parseInt(evt.ovens) || 1;
            }
        });

        const limit = window.companyConfigs.limit_ovens_per_day || 20;
        const totalAfterAdding = occupiedOvens + currentOvens;

        warningDiv.style.display = 'flex';

        if (totalAfterAdding > limit) {
            warningDiv.style.background = 'rgba(239, 68, 68, 0.15)';
            warningDiv.style.color = '#ef4444';
            warningDiv.style.border = '1px solid rgba(239, 68, 68, 0.3)';
            warningDiv.innerHTML = `<i data-lucide="alert-octagon" style="width:16px; height:16px;"></i> <span>🚨 Alerta: Limite de fornos excedido! Ocupação projetada: ${totalAfterAdding}/${limit} fornos (Outros eventos ocupam ${occupiedOvens}).</span>`;
        } else if (totalAfterAdding >= limit * 0.75) {
            warningDiv.style.background = 'rgba(245, 158, 11, 0.15)';
            warningDiv.style.color = '#f59e0b';
            warningDiv.style.border = '1px solid rgba(245, 158, 11, 0.3)';
            warningDiv.innerHTML = `<i data-lucide="alert-triangle" style="width:16px; height:16px;"></i> <span>⚠️ Atenção: Limite próximo! Ocupação projetada: ${totalAfterAdding}/${limit} fornos (Outros eventos ocupam ${occupiedOvens}).</span>`;
        } else {
            warningDiv.style.background = 'rgba(34, 197, 94, 0.15)';
            warningDiv.style.color = '#22c55e';
            warningDiv.style.border = '1px solid rgba(34, 197, 94, 0.3)';
            warningDiv.innerHTML = `<i data-lucide="check-circle" style="width:16px; height:16px;"></i> <span>✅ Disponibilidade garantida. Ocupação projetada: ${totalAfterAdding}/${limit} fornos.</span>`;
        }
        lucide.createIcons();
    } catch (e) {
        console.error("Erro ao verificar capacidade de fornos:", e);
    }
}

function suggestOvensAndCheckCapacity() {
    const guestsInput = document.getElementById('evt-guests');
    const ovensInput = document.getElementById('evt-ovens');
    if (guestsInput && ovensInput) {
        const guests = parseInt(guestsInput.value, 10) || 0;
        // Auto suggest 1 oven per 45 guests, minimum 1
        const suggested = Math.max(1, Math.ceil(guests / 45));
        ovensInput.value = suggested;
    }
    triggerOvenCapacityCheck();
}

window.triggerOvenCapacityCheck = triggerOvenCapacityCheck;
window.suggestOvensAndCheckCapacity = suggestOvensAndCheckCapacity;

// Open Event Modal
async function openEventModal(evtId = null, defaultDateStr = null) {
    if (!hasPermission('events:write')) {
        showToast('Você não tem permissão para cadastrar ou editar eventos!', 'danger');
        return;
    }
    const modal = document.getElementById('modal-event');
    const title = document.getElementById('modal-event-title');
    const form = document.getElementById('form-add-event');

    form.reset();
    activeEditingEventId = evtId;

    if (defaultDateStr) {
        document.getElementById('evt-date').value = defaultDateStr;
    } else {
        document.getElementById('evt-date').value = new Date().toISOString().split('T')[0];
    }

    // Set default city and state values for standard Piracicaba context
    document.getElementById('evt-city').value = 'Piracicaba';
    document.getElementById('evt-state').value = 'SP';
    document.getElementById('evt-paid-amount').value = 0;

    if (evtId) {
        title.textContent = 'Editar Detalhes do Evento';
        const evts = await StorageManager.getEvents();
        const evt = evts.find(e => e.id === evtId);
        if (evt) {
            document.getElementById('evt-client').value = evt.clientName;
            const clientPhoneInput = document.getElementById('evt-client-phone');
            clientPhoneInput.value = evt.clientPhone || '';
            window.maskPhone(clientPhoneInput);
            document.getElementById('evt-date').value = evt.date;
            document.getElementById('evt-time').value = evt.time;
            document.getElementById('evt-duration').value = evt.duration || 3;
            document.getElementById('evt-extra-hours').value = evt.extraHours || 0;
            document.getElementById('evt-guests').value = evt.guests;
            document.getElementById('evt-package').value = evt.package;

            // Populate courtesy & discount
            const courtesyVal = evt.courtesy === 1;
            document.getElementById('evt-courtesy').checked = courtesyVal;
            document.getElementById('evt-discount').value = evt.discount || 0;

            // Populate freight fields
            const hasFreightVal = evt.hasFreight === 1;
            document.getElementById('evt-has-freight').checked = hasFreightVal;
            document.getElementById('evt-freight-value').value = evt.freightValue || 0;
            const freightWrapper = document.getElementById('evt-freight-wrapper');
            if (freightWrapper) {
                freightWrapper.style.display = hasFreightVal ? 'block' : 'none';
            }

            // Set courtesy badge text and color
            const badge = document.getElementById('evt-courtesy-badge');
            if (badge) {
                if (courtesyVal) {
                    badge.textContent = 'SIM';
                    badge.style.background = 'rgba(34, 197, 94, 0.15)';
                    badge.style.color = '#22c55e';
                    badge.style.borderColor = 'rgba(34, 197, 94, 0.3)';
                } else {
                    badge.textContent = 'NÃO';
                    badge.style.background = 'rgba(239, 68, 68, 0.15)';
                    badge.style.color = '#ef4444';
                    badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
                }
            }

            document.getElementById('evt-price').value = evt.price;
            document.getElementById('evt-paid-amount').value = evt.paidAmount || 0;
            document.getElementById('evt-type').value = evt.eventType || '';

            // Check if paid amount matches auto calculation of 20%
            const calculatedSinal = (parseFloat(evt.price) - parseFloat(evt.discount || 0)) * 0.20;
            const isAuto = courtesyVal ? false : (Math.abs(parseFloat(evt.paidAmount || 0) - calculatedSinal) < 0.01);

            document.getElementById('evt-paid-amount-lock').checked = isAuto;
            document.getElementById('evt-paid-amount').disabled = isAuto;

            if (courtesyVal) {
                document.getElementById('evt-price').disabled = true;
                document.getElementById('evt-discount').disabled = true;
                document.getElementById('evt-paid-amount').disabled = true;
                document.getElementById('evt-paid-amount-lock').disabled = true;
            } else {
                document.getElementById('evt-price').disabled = false;
                document.getElementById('evt-discount').disabled = false;
                document.getElementById('evt-paid-amount-lock').disabled = false;
            }

            // Prefill contract fields
            document.getElementById('evt-contract-adults').value = evt.contractAdults || evt.guests || 0;
            document.getElementById('evt-contract-children').value = evt.contractChildren || 0;
            document.getElementById('evt-contract-payment-method').value = evt.contractPaymentMethod || 'Pix';

            // Distribute location parts using parser
            const parsedLoc = parseLocation(evt.location);
            document.getElementById('evt-cep').value = parsedLoc.cep;
            document.getElementById('evt-street').value = parsedLoc.street;
            document.getElementById('evt-number').value = parsedLoc.number;
            document.getElementById('evt-neighborhood').value = parsedLoc.neighborhood;
            document.getElementById('evt-city').value = parsedLoc.city || 'Piracicaba';
            document.getElementById('evt-state').value = parsedLoc.state || 'SP';

            // Handle CEP toggle check
            if (parsedLoc.cep) {
                document.getElementById('evt-cep-toggle').checked = true;
                document.getElementById('evt-cep').disabled = false;
            } else {
                document.getElementById('evt-cep-toggle').checked = false;
                document.getElementById('evt-cep').disabled = true;
            }

            document.getElementById('evt-status').value = evt.status;
            document.getElementById('evt-ovens').value = evt.ovens || 1;
            document.getElementById('evt-electric-oven').checked = evt.electricOven === 1;
            document.getElementById('evt-notes').value = evt.notes;
        }
    } else {
        title.textContent = 'Cadastrar Novo Evento';
        document.getElementById('evt-status').value = 'pending';
        document.getElementById('evt-type').value = '';
        document.getElementById('evt-duration').value = 3;
        document.getElementById('evt-ovens').value = 1;
        document.getElementById('evt-electric-oven').checked = false;

        // Defaults for contract
        document.getElementById('evt-cep-toggle').checked = true;
        document.getElementById('evt-cep').disabled = false;
        document.getElementById('evt-contract-adults').value = 0;
        document.getElementById('evt-contract-children').value = 0;
        document.getElementById('evt-contract-payment-method').value = 'Pix';

        // Defaults for courtesy, discount & lock
        document.getElementById('evt-price').value = '';
        document.getElementById('evt-price').disabled = false;
        document.getElementById('evt-discount').value = 0;
        document.getElementById('evt-discount').disabled = false;
        document.getElementById('evt-courtesy').checked = false;
        document.getElementById('evt-courtesy').disabled = false;
        document.getElementById('evt-paid-amount-lock').checked = true;
        document.getElementById('evt-paid-amount-lock').disabled = false;
        document.getElementById('evt-paid-amount').value = 0;
        document.getElementById('evt-paid-amount').disabled = true;

        // Defaults for freight
        document.getElementById('evt-has-freight').checked = false;
        document.getElementById('evt-has-freight').disabled = false;
        document.getElementById('evt-freight-value').value = 0;
        document.getElementById('evt-freight-value').disabled = false;
        const freightWrapper = document.getElementById('evt-freight-wrapper');
        if (freightWrapper) freightWrapper.style.display = 'none';

        const badge = document.getElementById('evt-courtesy-badge');
        if (badge) {
            badge.textContent = 'NÃO';
            badge.style.background = 'rgba(239, 68, 68, 0.15)';
            badge.style.color = '#ef4444';
            badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
        }
    }

    await triggerOvenCapacityCheck();
    modal.classList.add('active');
    lucide.createIcons();
}

async function saveEventForm() {
    const street = document.getElementById('evt-street').value.trim();
    const number = document.getElementById('evt-number').value.trim();
    const neighborhood = document.getElementById('evt-neighborhood').value.trim();
    const city = document.getElementById('evt-city').value.trim();
    const state = document.getElementById('evt-state').value.trim();

    // Check CEP toggle
    const cepActive = document.getElementById('evt-cep-toggle').checked;
    const cep = cepActive ? document.getElementById('evt-cep').value.trim() : '';

    // Concatenate standard format: Street, Number - Neighborhood - City/State - CEP: XXXXX-XXX
    let fullLocation = `${street}, ${number} - ${neighborhood} - ${city}/${state}`;
    if (cep) {
        fullLocation += ` - CEP: ${cep}`;
    }

    const data = {
        clientName: document.getElementById('evt-client').value.trim(),
        clientPhone: document.getElementById('evt-client-phone').value.trim(),
        date: document.getElementById('evt-date').value,
        time: document.getElementById('evt-time').value,
        duration: document.getElementById('evt-duration').value || 3,
        extraHours: document.getElementById('evt-extra-hours').value,
        guests: document.getElementById('evt-guests').value,
        package: document.getElementById('evt-package').value.trim(),
        price: document.getElementById('evt-price').value,
        paidAmount: document.getElementById('evt-paid-amount').value || 0,
        location: fullLocation.trim(),
        status: document.getElementById('evt-status').value,
        notes: document.getElementById('evt-notes').value.trim(),
        eventType: document.getElementById('evt-type').value,
        ovens: parseInt(document.getElementById('evt-ovens').value, 10) || 1,
        electricOven: document.getElementById('evt-electric-oven').checked ? 1 : 0,

        // Contract fields
        contractAdults: document.getElementById('evt-contract-adults').value || 0,
        contractChildren: document.getElementById('evt-contract-children').value || 0,
        contractPaymentMethod: document.getElementById('evt-contract-payment-method').value || 'Pix',
        contractDuration: document.getElementById('evt-duration').value || 3,

        // Courtesy & Discount
        courtesy: document.getElementById('evt-courtesy').checked ? 1 : 0,
        discount: document.getElementById('evt-discount').value || 0,

        // Freight
        hasFreight: document.getElementById('evt-has-freight').checked ? 1 : 0,
        freightValue: document.getElementById('evt-freight-value').value || 0
    };

    if (!data.courtesy && (!data.clientName || !data.date || !data.time || !data.price || !street || !number || !neighborhood || !city || !state)) {
        showToast('Por favor, preencha os campos obrigatórios (*)', 'danger');
        return;
    }

    let savedEvt = null;
    if (activeEditingEventId) {
        // Fetch event first to preserve contract sign state
        const evts = await StorageManager.getEvents();
        const oldEvt = evts.find(e => e.id === activeEditingEventId);
        if (oldEvt) {
            data.contractSigned = (oldEvt.contractSigned === 1 || oldEvt.contractSigned === true || oldEvt.contractSigned === 'true') ? 1 : 0;
        }
        await StorageManager.updateEvent(activeEditingEventId, data);
        showToast('Evento atualizado no banco de dados!', 'success');
        closeAllModals();
        await navigateTo(currentView);
    } else {
        data.createdBy = (window.currentUser && window.currentUser.username) ? window.currentUser.username : 'sistema';
        savedEvt = await StorageManager.addEvent(data);
        showToast('Novo evento agendado no banco!', 'success');
        closeAllModals();
        await navigateTo(currentView);

        // After success, ask to generate contract link using custom modal popup
        if (savedEvt && savedEvt.id) {
            setTimeout(() => {
                const confirmModal = document.getElementById('modal-generate-contract-confirm');
                if (confirmModal) {
                    confirmModal.classList.add('active');

                    document.getElementById('btn-confirm-contract-yes').onclick = () => {
                        confirmModal.classList.remove('active');
                        openContractSharingModal(savedEvt);
                    };

                    document.getElementById('btn-confirm-contract-no').onclick = () => {
                        confirmModal.classList.remove('active');
                    };
                }
            }, 300);
        }
    }
}

// Copy PIX Helper with beautiful micro animation
window.copyPixKey = (keyText, buttonElement) => {
    window.copyTextToClipboard(keyText).then(() => {
        showToast('Chave PIX copiada com sucesso!', 'success');

        // Micro animation on copy element if exists (modifying only the copy icon button inside)
        if (buttonElement) {
            const btn = buttonElement.querySelector('.pix-btn') || buttonElement;
            const originalHTML = btn.innerHTML;
            btn.innerHTML = `<i data-lucide="check" style="color: var(--primary-green-glow)"></i>`;
            lucide.createIcons();

            setTimeout(() => {
                btn.innerHTML = originalHTML;
                lucide.createIcons();
            }, 1500);
        }
    }).catch(err => {
        showToast('Erro ao copiar chave: ' + err, 'danger');
    });
};

// Copy Agenda Magic Link Helper
window.copyAgendaLink = (token, btnElement) => {
    if (!token || token === 'null' || token === 'undefined') {
        showToast('Link de agenda indisponível para este colaborador!', 'warning');
        return;
    }
    const url = window.location.origin + '/colaborador?token=' + token;
    window.copyTextToClipboard(url).then(() => {
        showToast('Link da agenda copiado com sucesso!', 'success');

        if (btnElement) {
            const originalHTML = btnElement.innerHTML;
            btnElement.innerHTML = `<i data-lucide="check" style="width:12px; height:12px; color: var(--primary-green-glow)"></i> Copiado!`;
            lucide.createIcons();

            setTimeout(() => {
                btnElement.innerHTML = originalHTML;
                lucide.createIcons();
            }, 2000);
        }
    }).catch(err => {
        showToast('Erro ao copiar link: ' + err, 'danger');
    });
};

// Copy General Access Link Helper
window.copyGeneralAccessLink = (btnElement) => {
    let origin = window.location.origin;
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
        origin = 'http://181.215.254.233:3009';
    }
    const url = origin + '/colaborador';
    window.copyTextToClipboard(url).then(() => {
        showToast('Link de acesso geral copiado!', 'success');
        if (btnElement) {
            const originalHTML = btnElement.innerHTML;
            btnElement.innerHTML = `<i data-lucide="check" style="color: var(--primary-green-glow)"></i> Copiado!`;
            lucide.createIcons();

            setTimeout(() => {
                btnElement.innerHTML = originalHTML;
                lucide.createIcons();
            }, 2000);
        }
    }).catch(err => {
        showToast('Erro ao copiar link: ' + err, 'danger');
    });
};

// --- 🟢 RENDER 1: DASHBOARD ---
async function renderDashboard() {
    const metrics = await StorageManager.getDashboardMetrics();

    // Update metric numbers
    document.getElementById('metric-rev-month').textContent = `R$ ${parseFloat(metrics.thisMonthRevenue).toLocaleString('pt-BR')}`;
    document.getElementById('metric-cost-month').textContent = `R$ ${parseFloat(metrics.thisMonthCosts).toLocaleString('pt-BR')}`;

    // Profit margin calc
    const margin = metrics.thisMonthRevenue > 0
        ? Math.round(((metrics.thisMonthRevenue - metrics.thisMonthCosts) / metrics.thisMonthRevenue) * 100)
        : 0;

    const profitEl = document.getElementById('metric-profit-month');
    profitEl.textContent = `${margin}%`;
    const profitChangeEl = document.getElementById('metric-profit-change');
    if (profitChangeEl) {
        profitChangeEl.innerHTML = `<i data-lucide="percent"></i> margem líq.`;
    }

    document.querySelectorAll('#metric-events-count').forEach(el => el.textContent = metrics.thisMonthEvents);
    document.querySelectorAll('#metric-staff-count').forEach(el => el.textContent = metrics.totalStaffCount);
    document.querySelectorAll('#metric-pending-scales').forEach(el => el.textContent = metrics.pendingScalesCount);

    // Pending Scales Warning alert box
    const warningContainer = document.getElementById('dashboard-scales-warning');
    if (metrics.pendingScalesCount > 0) {
        warningContainer.style.display = 'flex';
        warningContainer.innerHTML = `
            <div class="stat-icon-box red"><i data-lucide="alert-triangle"></i></div>
            <div style="flex-grow: 1;">
                <h4 style="font-size: 14px; font-weight: 700; color: var(--text-pure);">Escalas Pendentes Detectadas!</h4>
                <p style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">Existem ${metrics.pendingScalesCount} eventos que precisam de colaboradores escalados.</p>
            </div>
            <button class="btn btn-primary btn-sm" onclick="navigateTo('events')">Ver Eventos</button>
        `;
    } else {
        warningContainer.style.display = 'none';
    }

    // Render Urgent / Next Upcoming Event Card
    const events = await StorageManager.getEvents();
    const activeUpcoming = events
        .filter(e => e.status !== 'canceled' && e.status !== 'completed' && new Date(e.date + 'T00:00:00') >= new Date(new Date().toDateString()))
        .sort((a, b) => new Date(a.date + 'T00:00:00') - new Date(b.date + 'T00:00:00'));

    const nextEventBox = document.getElementById('dashboard-next-event');
    if (activeUpcoming.length > 0) {
        const next = activeUpcoming[0];
        const dateObj = new Date(next.date + 'T00:00:00');
        const formattedDate = dateObj.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });

        const scales = await StorageManager.getEventScale(next.id);

        // Estimate staff needed
        const reqForneiros = Math.max(1, Math.ceil(next.guests / 45));
        const reqGarcons = Math.max(1, Math.ceil(next.guests / 50));
        const currentScaled = scales.length;
        const totalNeeded = reqForneiros + reqGarcons;

        let scalePct = Math.round((currentScaled / totalNeeded) * 100);
        if (scalePct > 100) scalePct = 100;

        let scaleColorClass = 'badge-pending';
        let scaleLabelText = 'Pendente';
        if (scalePct >= 100) {
            scaleColorClass = 'badge-scaled';
            scaleLabelText = 'Completa!';
        } else if (scalePct > 0) {
            scaleColorClass = 'badge-pending';
            scaleLabelText = `${scalePct}% Escalonado`;
        }

        nextEventBox.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                <div>
                    <span class="badge badge-freelancer" style="margin-bottom:8px;">Próximo Evento</span>
                    <h3 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:var(--text-pure);">${next.clientName}</h3>
                </div>
                <span class="badge ${next.status === 'pending' ? 'badge-pending' : 'badge-scaled'}">${next.status === 'pending' ? 'Aguardando Escala' : 'Escalado'}</span>
            </div>
            
            <div style="margin-top:16px; display:flex; flex-direction:column; gap:10px;">
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="calendar" style="width:16px; color:var(--secondary-yellow)"></i> ${formattedDate} - às ${next.time}
                </div>
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="clock" style="width:16px; color:var(--primary-green-glow)"></i> Chegada da Equipe: <strong style="color:var(--primary-green-glow);">${getArrivalTime(next.time)}</strong> <span style="font-size:11px; color:var(--text-muted);">(3h antes do início)</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="users" style="width:16px; color:var(--primary-green-glow)"></i> ${next.guests} Convidados (Necessita ~${totalNeeded} Staff)
                </div>
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="map-pin" style="width:16px; color:var(--accent-red-glow)"></i> ${next.location}
                </div>
            </div>

            <div style="margin-top:20px; border-top: 1px solid var(--border-glass); padding-top:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; margin-bottom:8px;">
                    <span style="color:var(--text-muted);">Status da Escala</span>
                    <span class="badge ${scaleColorClass}">${scaleLabelText}</span>
                </div>
                <div style="height:6px; background:var(--bg-obsidian); border-radius:3px; overflow:hidden;">
                    <div style="width:${scalePct}%; height:100%; background:linear-gradient(to right, var(--secondary-yellow), var(--primary-green-glow)); border-radius:3px;"></div>
                </div>
            </div>

            <div style="margin-top: 20px; display:flex; gap:10px;">
                <button class="btn btn-primary btn-sm" style="flex-grow:1;" onclick="openScaleForEvent('${next.id}')">Gerenciar Escala</button>
                <a class="btn btn-secondary btn-sm" href="https://maps.google.com/?q=${encodeURIComponent(next.location)}" target="_blank" style="padding: 6px 10px;"><i data-lucide="map"></i> Ver Rota</a>
            </div>
        `;
    } else {
        nextEventBox.innerHTML = `
            <div style="text-align:center; padding: 40px 20px;">
                <i data-lucide="smile" style="width:48px; height:48px; color:var(--text-muted); margin-bottom:12px;"></i>
                <h4 style="color:var(--text-pure);">Nenhum evento futuro ativo</h4>
                <p style="font-size:12px; color:var(--text-secondary); margin-top:4px;">Tudo calmo por aqui. Cadastre um novo evento para iniciar!</p>
            </div>
        `;
    }

    // Render Recent Events List Table on Dashboard
    const dashboardEventsTable = document.getElementById('dashboard-events-list');
    dashboardEventsTable.innerHTML = '';

    // Show top 4 most recent events
    const sortedAll = events.sort((a, b) => new Date(b.date + 'T00:00:00') - new Date(a.date + 'T00:00:00')).slice(0, 4);

    if (sortedAll.length === 0) {
        dashboardEventsTable.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted);">Nenhum evento registrado no banco.</td></tr>`;
    } else {
        sortedAll.forEach(evt => {
            const dateObj = new Date(evt.date + 'T00:00:00');
            const dateStr = dateObj.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });

            let statusBadge = '';
            if (evt.status === 'pending') statusBadge = '<span class="badge badge-pending">Pendente</span>';
            else if (evt.status === 'scaled') statusBadge = '<span class="badge badge-scaled">Escalado</span>';
            else if (evt.status === 'completed') statusBadge = '<span class="badge badge-completed">Concluído</span>';
            else statusBadge = '<span class="badge badge-canceled">Cancelado</span>';

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td data-label="Cliente / Evento"><strong style="color:var(--text-pure);">${evt.clientName}</strong></td>
                <td data-label="Data"><i data-lucide="calendar" style="width:14px; vertical-align:middle; margin-right:4px;"></i> ${dateStr}</td>
                <td data-label="Valor Cobrado">R$ ${parseFloat(evt.price).toLocaleString('pt-BR')}</td>
                <td data-label="Status Escala">${statusBadge}</td>
            `;
            dashboardEventsTable.appendChild(tr);
        });
    }

    lucide.createIcons();

    if (window.DashboardCharts) {
        window.DashboardCharts.renderCharts();
    }
}

// --- 📅 RENDER 2: CALENDAR ---
async function renderCalendar() {
    const container = document.getElementById('calendar-widget-container');
    container.innerHTML = '';

    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();

    // Months translation array
    const monthNames = [
        'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];

    // Create header with Controls
    const calHeader = document.createElement('div');
    calHeader.className = 'calendar-header';
    calHeader.innerHTML = `
        <button class="calendar-nav-btn" id="cal-prev"><i data-lucide="chevron-left"></i></button>
        <h3 class="calendar-month-title">${monthNames[month]} de ${year}</h3>
        <button class="calendar-nav-btn" id="cal-next"><i data-lucide="chevron-right"></i></button>
    `;
    container.appendChild(calHeader);

    // Grid Container
    const calGrid = document.createElement('div');
    calGrid.className = 'calendar-grid';

    // Add Weekday labels
    const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    weekdays.forEach(wd => {
        const div = document.createElement('div');
        div.className = 'calendar-weekday';
        div.textContent = wd;
        calGrid.appendChild(div);
    });

    // Calendar logic
    const firstDayIndex = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const prevMonthTotalDays = new Date(year, month, 0).getDate();

    // 1. Inactive days from previous month
    for (let i = firstDayIndex - 1; i >= 0; i--) {
        const dayDiv = document.createElement('div');
        dayDiv.className = 'calendar-day inactive';
        dayDiv.innerHTML = `<span class="calendar-day-number">${prevMonthTotalDays - i}</span>`;
        calGrid.appendChild(dayDiv);
    }

    // Get events for matching
    const events = await StorageManager.getEvents();
    const todayStr = new Date().toISOString().split('T')[0];

    // 2. Active days of current month
    for (let day = 1; day <= totalDays; day++) {
        const dayDiv = document.createElement('div');
        dayDiv.className = 'calendar-day';

        // yyyy-mm-dd formatting
        const formattedMonth = (month + 1).toString().padStart(2, '0');
        const formattedDay = day.toString().padStart(2, '0');
        const cellDateStr = `${year}-${formattedMonth}-${formattedDay}`;

        if (cellDateStr === todayStr) {
            dayDiv.classList.add('today');
        }

        // Gather events on this day
        // Event appears in calendar as long as it is not canceled
        const dayEvents = events.filter(e =>
            e.date === cellDateStr &&
            e.status !== 'canceled'
        );

        let snippetsHTML = '';
        dayEvents.forEach(evt => {
            const isUnsigned = (evt.contractSigned !== 1);
            let statusClass = evt.status === 'pending' ? 'pending' : '';
            if (isUnsigned) {
                statusClass += ' unsigned';
            }
            const warningPrefix = isUnsigned ? '⚠️ ' : '';
            snippetsHTML += `<div class="calendar-day-event-snippet ${statusClass}">${warningPrefix}${evt.clientName}</div>`;
        });

        let dayOvens = 0;
        dayEvents.forEach(evt => {
            dayOvens += parseInt(evt.ovens) || 1;
        });

        let ovensLabel = '';
        if (dayOvens > 0) {
            const limit = window.companyConfigs.limit_ovens_per_day || 20;
            let badgeColor = 'rgba(34, 197, 94, 0.15)';
            let textColor = '#22c55e';
            let borderStyle = '1px solid rgba(34, 197, 94, 0.3)';
            if (dayOvens > limit) {
                badgeColor = 'rgba(239, 68, 68, 0.15)';
                textColor = '#ef4444';
                borderStyle = '1px solid rgba(239, 68, 68, 0.3)';
            } else if (dayOvens >= limit * 0.75) {
                badgeColor = 'rgba(245, 158, 11, 0.15)';
                textColor = '#f59e0b';
                borderStyle = '1px solid rgba(245, 158, 11, 0.3)';
            }
            ovensLabel = `<span class="calendar-day-ovens-badge" style="background:${badgeColor}; color:${textColor}; border:${borderStyle};">🔥 ${dayOvens}<span class="ovens-limit">/${limit}</span></span>`;
        }

        dayDiv.innerHTML = `
            <div class="calendar-day-header">
                <span class="calendar-day-number">${day}</span>
                ${dayEvents.length > 0 ? `
                <div class="calendar-day-dots">
                    ${dayEvents.slice(0, 4).map(e => `<span class="calendar-dot ${e.status}"></span>`).join('')}
                    ${dayEvents.length > 4 ? `<span class="calendar-dots-more">+</span>` : ''}
                </div>
                ` : ''}
            </div>
            <div class="calendar-day-body">
                ${ovensLabel}
            </div>
            <div class="calendar-day-footer">
                ${snippetsHTML}
            </div>
        `;

        // Click on day opens beautiful calendar day preview list modal
        dayDiv.addEventListener('click', () => {
            openCalendarDayPreview(cellDateStr, dayEvents);
        });

        calGrid.appendChild(dayDiv);
    }

    // 3. Inactive days from next month to pad grid to perfect multiple of 7
    const currentGridCells = firstDayIndex + totalDays;
    const paddingNeeded = 42 - currentGridCells; // Standard 6-week layout
    for (let day = 1; day <= paddingNeeded; day++) {
        const dayDiv = document.createElement('div');
        dayDiv.className = 'calendar-day inactive';
        dayDiv.innerHTML = `<span class="calendar-day-number">${day}</span>`;
        calGrid.appendChild(dayDiv);
    }

    container.appendChild(calGrid);

    // Calendar Navigation Click Bindings
    document.getElementById('cal-prev').addEventListener('click', () => {
        calendarDate.setMonth(calendarDate.getMonth() - 1);
        renderCalendar();
    });

    document.getElementById('cal-next').addEventListener('click', () => {
        calendarDate.setMonth(calendarDate.getMonth() + 1);
        renderCalendar();
    });

    lucide.createIcons();
}

// Open Day Preview Modal for Saturdays or highly booked days
window.openCalendarDayPreview = (dateStr, dayEvents) => {
    const modal = document.getElementById('modal-calendar-preview');
    const title = document.getElementById('calendar-preview-title');
    const listContainer = document.getElementById('calendar-preview-events-list');
    const btnAdd = document.getElementById('btn-calendar-add-event');
    const btnMap = document.getElementById('btn-calendar-map');

    // Format header title
    const dateObj = new Date(dateStr + 'T00:00:00');
    const dateFormatted = dateObj.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    title.textContent = `Eventos em ${dateFormatted}`;

    // Map add event button to this specific day
    btnAdd.onclick = () => {
        closeAllModals();
        openEventModal(null, dateStr);
    };

    listContainer.innerHTML = '';

    if (dayEvents.length === 0) {
        if (btnMap) btnMap.style.display = 'none';
        const btnLogisticsHide = document.getElementById('btn-calendar-logistics');
        if (btnLogisticsHide) btnLogisticsHide.style.display = 'none';
        listContainer.innerHTML = `
            <div style="text-align:center; padding: 30px 10px; color:var(--text-secondary);">
                <i data-lucide="calendar" style="width:36px; height:36px; color:var(--text-muted); margin-bottom:8px;"></i>
                <p style="font-size:13px;">Nenhum evento agendado para este dia.</p>
            </div>
        `;
    } else {
        if (btnMap) {
            btnMap.style.display = 'inline-flex';
            btnMap.onclick = () => {
                closeAllModals();
                openCalendarMap(dateStr, dayEvents);
            };
        }

        const btnLogistics = document.getElementById('btn-calendar-logistics');
        if (btnLogistics) {
            btnLogistics.style.display = 'inline-flex';
            btnLogistics.onclick = () => {
                closeAllModals();
                openLogisticsModal(dateStr, dayEvents);
            };
        }

        // Sort events chronologically by start time
        const sortedEvents = dayEvents.sort((a, b) => a.time.localeCompare(b.time));

        sortedEvents.forEach(evt => {
            let statusBadge = '';
            if (evt.status === 'pending') statusBadge = '<span class="badge badge-pending">Pendente</span>';
            else if (evt.status === 'scaled') statusBadge = '<span class="badge badge-scaled">Escalado</span>';
            else if (evt.status === 'completed') statusBadge = '<span class="badge badge-completed">Concluído</span>';
            else statusBadge = '<span class="badge badge-canceled">Cancelado</span>';

            const card = document.createElement('div');
            card.style = `
                background: rgba(0, 0, 0, 0.2);
                border: 1px solid var(--border-glass);
                border-radius: var(--border-radius-md);
                padding: 14px 18px;
                display: flex;
                flex-direction: column;
                gap: 12px;
            `;

            let contractBadge = '';
            if (evt.contractSigned !== 1) {
                contractBadge = '<span class="badge" style="background:var(--accent-red-glow); color:#fff; font-size:10px; margin-left:6px; font-weight:700; display:inline-flex; align-items:center; gap:2px;"><i data-lucide="alert-triangle" style="width:10px; height:10px; vertical-align:middle;"></i> Sem Contrato Assinado</span>';
            }

            card.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                    <div>
                        <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
                            <strong style="font-size:14px; color:var(--text-pure);">${evt.clientName}</strong>
                            ${contractBadge}
                        </div>
                        <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">
                            Horário: ${evt.time} (Equipe: <strong>${getArrivalTime(evt.time)}</strong>) | ${evt.guests} Convidados | ${evt.package}
                        </div>
                    </div>
                    ${statusBadge}
                </div>
                <div style="font-size:12px; color:var(--text-secondary); display:flex; align-items:center; gap:4px;">
                    <i data-lucide="map-pin" style="width:14px; color:var(--accent-red-glow);"></i> ${evt.location}
                </div>
                <div style="display:flex; gap:8px; border-top:1px solid rgba(255,255,255,0.05); padding-top:10px; margin-top:4px;">
                    <button class="btn btn-primary btn-sm" style="flex-grow:1; font-size:12px; height: 32px;" onclick="closeAllModals(); openScaleForEvent('${evt.id}');">
                        <i data-lucide="user-check" style="width:14px;"></i> Gerenciar Escala
                    </button>
                    ${hasPermission('events:write') ? `
                    <button class="btn btn-secondary btn-sm" style="font-size:12px; padding: 0 10px; height: 32px;" onclick="closeAllModals(); openEventModal('${evt.id}');">
                        <i data-lucide="edit-2" style="width:14px;"></i>
                    </button>
                    ` : ''}
                    ${hasPermission('events:delete') ? `
                    <button class="btn btn-danger btn-sm" style="font-size:12px; padding: 0 10px; height: 32px;" onclick="deleteEventConfirm('${evt.id}');">
                        <i data-lucide="trash-2" style="width:14px;"></i>
                    </button>
                    ` : ''}
                </div>
            `;
            listContainer.appendChild(card);
        });
    }

    modal.classList.add('active');
    lucide.createIcons();
};

// --- 🗺️ CALENDAR EVENTS INTERACTIVE MAP ---
async function openCalendarMap(dateStr, dayEvents) {
    const modal = document.getElementById('modal-calendar-map');
    const title = document.getElementById('calendar-map-title');

    // Format header title
    const dateObj = new Date(dateStr + 'T00:00:00');
    const dateFormatted = dateObj.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    title.textContent = `Mapa de Eventos - ${dateFormatted}`;

    modal.classList.add('active');
    lucide.createIcons();

    // Initialize or reset Leaflet Map
    if (window.leafletMap) {
        window.leafletMap.remove();
    }

    // Piracicaba coordinates
    const defaultCenter = [-22.7253, -47.6492];

    // Create Leaflet map instance
    window.leafletMap = L.map('events-leaflet-map', {
        zoomControl: true,
        scrollWheelZoom: true
    }).setView(defaultCenter, 13);

    // Load Dark Matter Map Tiles for beautiful premium dark UI aesthetics
    addDarkBaseTiles(window.leafletMap);

    const markers = [];

    // Function to calculate stable offsets based on address string to avoid same-location overlap and provide reliable offline/fallback locations
    const getFallbackCoords = async (address, index, city, state) => {
        let center = defaultCenter;
        if (city && city !== 'Piracicaba') {
            try {
                const response = await fetch(`/api/geocode?q=${encodeURIComponent(city + ', ' + (state || 'SP') + ', Brasil')}`);
                if (response.ok) {
                    const data = await response.json();
                    if (data && data.lat && data.lon) {
                        center = [data.lat, data.lon];
                    }
                } else {
                    const fallbackRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city + ', ' + (state || 'SP') + ', Brasil')}`);
                    const fallbackData = await fallbackRes.json();
                    if (fallbackData && fallbackData.length > 0) {
                        center = [parseFloat(fallbackData[0].lat), parseFloat(fallbackData[0].lon)];
                    }
                }
            } catch (err) {
                console.warn("Fallback city geocoding error:", city, err);
            }
        }

        let hash = 0;
        const str = address || `event_${index}`;
        for (let i = 0; i < str.length; i++) {
            hash = str.charCodeAt(i) + ((hash << 5) - hash);
        }
        const latOffset = ((Math.abs(hash) % 100) / 1000) - 0.05;
        const lngOffset = (((Math.abs(hash) >> 4) % 100) / 1000) - 0.05;
        return [
            center[0] + latOffset * 0.4,
            center[1] + lngOffset * 0.4
        ];
    };

    // Geocode address using high-precision hybrid backend (ArcGIS + Nominatim)
    const geocodeAddress = async (address, index) => {
        const res = await geocodeForLogistics(address, index);
        return Array.isArray(res) ? res : [res.lat, res.lon];
    };

    // Map markers rendering loop
    for (let i = 0; i < dayEvents.length; i++) {
        const evt = dayEvents[i];
        const coords = await geocodeAddress(evt.location, i);

        // Premium customized glowing pins using L.divIcon
        const pinColor = evt.status === 'pending' ? 'var(--secondary-yellow)' :
            evt.status === 'scaled' ? 'var(--primary-green-glow)' :
                evt.status === 'completed' ? 'var(--text-muted)' : 'var(--accent-red-glow)';

        const pinGlow = evt.status === 'pending' ? 'var(--glow-yellow)' :
            evt.status === 'scaled' ? 'var(--glow-green)' :
                evt.status === 'completed' ? 'none' : 'var(--glow-red)';

        const markerHtml = `
            <div class="custom-map-pin" style="
                background-color: ${pinColor};
                box-shadow: ${pinGlow}, 0 0 10px rgba(0, 0, 0, 0.6);
                width: 15px;
                height: 15px;
                border-radius: 50%;
                border: 2px solid #ffffff;
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
            ">
                <div style="
                    position: absolute;
                    bottom: -7px;
                    left: 3.5px;
                    width: 0;
                    height: 0;
                    border-left: 4px solid transparent;
                    border-right: 4px solid transparent;
                    border-top: 7px solid #ffffff;
                "></div>
                <div style="
                    position: absolute;
                    bottom: -5px;
                    left: 4.5px;
                    width: 0;
                    height: 0;
                    border-left: 3px solid transparent;
                    border-right: 3px solid transparent;
                    border-top: 5px solid ${pinColor};
                "></div>
            </div>
        `;

        const customIcon = L.divIcon({
            html: markerHtml,
            className: 'custom-pin-container',
            iconSize: [15, 22],
            iconAnchor: [7.5, 22]
        });

        // Status display text
        let statusText = '';
        let badgeColor = '';
        if (evt.status === 'pending') { statusText = 'Pendente'; badgeColor = 'var(--secondary-yellow)'; }
        else if (evt.status === 'scaled') { statusText = 'Escalado'; badgeColor = 'var(--primary-green-glow)'; }
        else if (evt.status === 'completed') { statusText = 'Concluído'; badgeColor = 'var(--text-secondary)'; }
        else { statusText = 'Cancelado'; badgeColor = 'var(--accent-red-glow)'; }

        // Popup layout content matching premium glass aesthetics
        const popupContent = `
            <div style="font-family: var(--font-body); min-width: 220px; display: flex; flex-direction: column; gap: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <strong style="font-size: 14px; color: var(--text-pure); font-family: var(--font-heading);">${evt.clientName}</strong>
                    <span style="font-size: 10px; font-weight: 700; color: ${badgeColor}; text-transform: uppercase; background: rgba(255,255,255,0.05); padding: 2px 6px; border-radius: 4px;">${statusText}</span>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary); display: flex; flex-direction: column; gap: 4px;">
                    <div>🕒 <b>Horário:</b> ${evt.time} (${evt.duration}h)</div>
                    <div>👥 <b>Convidados:</b> ${evt.guests} pessoas</div>
                    <div>📦 <b>Pacote:</b> ${evt.package}</div>
                    <div style="margin-top: 4px; display: flex; align-items: flex-start; gap: 4px; color: var(--text-muted);">
                        <span>📍</span> <span style="font-size: 11px; line-height: 1.3;">${evt.location}</span>
                    </div>
                </div>
                <div style="border-top: 1px solid var(--border-glass); padding-top: 8px; margin-top: 4px; display: flex; gap: 8px;">
                    <a href="https://maps.google.com/?q=${encodeURIComponent(evt.location)}" target="_blank" class="btn btn-primary btn-sm" style="flex-grow: 1; padding: 4px 8px; height: auto; text-decoration: none; font-size: 11px; color: #fff;">
                        🚙 Como Chegar
                    </a>
                </div>
            </div>
        `;

        const marker = L.marker(coords, { icon: customIcon }).addTo(window.leafletMap).bindPopup(popupContent);
        markers.push(marker);
    }

    // Fit map bounds automatically if there are multiple markers to show all of them beautifully
    if (markers.length > 0) {
        const group = new L.featureGroup(markers);
        window.leafletMap.fitBounds(group.getBounds().pad(0.3));
    }

    // CRITICAL: Call Leaflet invalidateSize after modal animation finishes to resolve display bugs
    setTimeout(() => {
        if (window.leafletMap) {
            window.leafletMap.invalidateSize();
        }
    }, 350);
}

// Bind to window to allow global callbacks or console debugging
window.openCalendarMap = openCalendarMap;

// ============================================================
// 🚛 LOGISTICS & ROUTE PLANNING SYSTEM
// ============================================================

const LOGISTICS_BASE_COORDS = [-22.675919, -47.693485]; // Rua Manoel Ferreira Grosso 376, Vila Sônia (Exact Number 376)

// State for the logistics modal
window._logisticsState = {
    dateStr: null,
    dayEvents: [],
    vehicles: [],
    drivers: [],
    assignments: {}, // { vehicleId: { driverId, trips: [{ eventIds: [], label }] } }
    customCoords: {}, // { eventId: [lat, lon] } manually adjusted pins
    logisticsMap: null,
    routeLayers: [],
    markersByEventId: {}
};

// Open the Logistics & Route Planning modal
async function openLogisticsModal(dateStr, dayEvents) {
    window._logisticsState.dateStr = dateStr;
    window._logisticsState.dayEvents = dayEvents;
    window._logisticsState.assignments = {};
    window._logisticsState.customCoords = {};
    window._logisticsState.currentTab = 'unassigned';
    window._logisticsState.searchQuery = '';
    window._logisticsState.markersByEventId = {};

    const modal = document.getElementById('modal-logistics');
    const title = document.getElementById('calendar-logistics-title');

    const dateObj = new Date(dateStr + 'T00:00:00');
    const dateFormatted = dateObj.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    title.textContent = `Logística & Roteirização — ${dateFormatted}`;

    modal.classList.add('active');

    // Remove legacy v1 localStorage cache keys
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith('geocode_cache_') && !key.startsWith('geocode_cache_v2_')) {
            localStorage.removeItem(key);
        }
    }

    // Reset search input and tab visual active state
    const searchInput = document.getElementById('logistics-search-input');
    if (searchInput) searchInput.value = '';

    switchLogisticsTabVisuals('unassigned');
    lucide.createIcons();

    // Load vehicles from configs
    let vehicles = [];
    try {
        const res = await fetch('/api/settings');
        if (res.ok) {
            const data = await res.json();
            if (data.company_vehicles) {
                vehicles = JSON.parse(data.company_vehicles);
            }
        }
    } catch (e) { console.error('Erro ao carregar veículos:', e); }

    // Load drivers and all employees + scales for cargo & team manifest
    let drivers = [];
    let allEmployees = [];
    let allScales = {};
    try {
        const [empRes, scalesData] = await Promise.all([
            fetch('/api/employees'),
            StorageManager.getScales().catch(() => ({}))
        ]);
        if (empRes.ok) {
            allEmployees = await empRes.json();
            drivers = allEmployees.filter(e => e.active && (e.role || '').includes('motorista'));
        }
        allScales = scalesData || {};
    } catch (e) { console.error('Erro ao carregar motoristas/escalas:', e); }

    window._logisticsState.vehicles = vehicles;
    window._logisticsState.drivers = drivers;
    window._logisticsState.allEmployees = allEmployees;
    window._logisticsState.allScales = allScales;

    const vehicleFilter = document.getElementById('logistics-map-vehicle-filter');
    if (vehicleFilter) {
        vehicleFilter.innerHTML = '<option value="all">Todos os Veículos</option>';
        vehicles.forEach(v => {
            vehicleFilter.innerHTML += `<option value="${v.id}">${v.name}</option>`;
        });
        vehicleFilter.value = 'all';
        vehicleFilter.style.display = vehicles.length > 0 ? 'inline-block' : 'none';
    }

    const pinStyleSelect = document.getElementById('logistics-map-pin-style');
    if (pinStyleSelect) {
        pinStyleSelect.value = localStorage.getItem('logistics_pin_style') || 'teardrop';
    }

    // Try to load a saved assignment for this date
    try {
        const res = await fetch(`/api/logistics/${dateStr}`);
        if (res.ok) {
            const saved = await res.json();
            if (saved && saved.vehicles) {
                window._logisticsState.assignments = saved.vehicles;
            }
            if (saved && saved.customCoords) {
                window._logisticsState.customCoords = saved.customCoords;
            }
        }
    } catch (e) { /* no saved data */ }

    // Initialize Leaflet map first so markers can be drawn as soon as geocoding finishes
    initLogisticsMap();

    // Pre-geocode all events in a background routine to draw routes immediately on load
    (async () => {
        showLogisticsLoader('Carregando dados de logística...');
        try {
            const base = LOGISTICS_BASE_COORDS;
            const eventsWithCoords = [];
            for (let i = 0; i < dayEvents.length; i++) {
                const evt = dayEvents[i];
                showLogisticsLoader(`Geocodificando endereço ${i + 1} de ${dayEvents.length}: ${evt.clientName || 'Cliente'}...`);
                const geoResult = await geocodeForLogistics(evt.location, i, evt.id);
                const coords = geoResult.coords || geoResult;
                const precision = geoResult.precision || 'approximate';
                const parsed = parseLocation(evt.location);
                const city = (parsed.city || '').toLowerCase().trim();
                const isLocal = !city || city.includes('piracicaba') || city === '';
                const angle = Math.atan2(coords[0] - base[0], coords[1] - base[1]);
                eventsWithCoords.push({
                    ...evt,
                    coords,
                    precision,
                    isLocal,
                    angle,
                    time: evt.time || '00:00'
                });
            }
            window._logisticsState._eventsWithCoords = eventsWithCoords;
            renderLogisticsEventsList();
            showLogisticsLoader('Desenhando rotas e marcadores...');
            await drawLogisticsRoutes(eventsWithCoords);
        } catch (e) {
            console.error("Erro no carregamento inicial da logística:", e);
        } finally {
            hideLogisticsLoader();
        }
    })();

    // Render components
    renderLogisticsVehicleCards();
    renderLogisticsEventsList();
    updateUnassignedCountBadge();
}

// Visual helpers for switching tabs
function switchLogisticsTabVisuals(tab) {
    const tabUnassigned = document.getElementById('tab-logistics-unassigned');
    const tabAll = document.getElementById('tab-logistics-all');
    if (!tabUnassigned || !tabAll) return;

    if (tab === 'unassigned') {
        tabUnassigned.style.background = 'var(--primary-green)';
        tabUnassigned.style.color = 'white';
        tabAll.style.background = 'transparent';
        tabAll.style.color = 'var(--text-secondary)';
    } else {
        tabAll.style.background = 'var(--primary-green)';
        tabAll.style.color = 'white';
        tabUnassigned.style.background = 'transparent';
        tabUnassigned.style.color = 'var(--text-secondary)';
    }
}

// Tab switcher handler
window.switchLogisticsTab = (tab) => {
    window._logisticsState.currentTab = tab;
    switchLogisticsTabVisuals(tab);
    renderLogisticsEventsList();
};

// Search input handler
window.updateLogisticsSearch = () => {
    const input = document.getElementById('logistics-search-input');
    window._logisticsState.searchQuery = input ? input.value : '';
    renderLogisticsEventsList();
};

// Check if an event is assigned to any vehicle
function isEventAssigned(eventId) {
    const { assignments } = window._logisticsState;
    for (const vehicleId in assignments) {
        const assign = assignments[vehicleId];
        if (assign && assign.trips) {
            for (const trip of assign.trips) {
                if ((trip.eventIds || []).includes(eventId)) {
                    return true;
                }
            }
        }
    }
    return false;
}

// Update the badge counting unassigned events
function updateUnassignedCountBadge() {
    const badge = document.getElementById('logistics-unassigned-count');
    if (!badge) return;

    const { dayEvents } = window._logisticsState;
    let count = 0;
    dayEvents.forEach(evt => {
        if (!isEventAssigned(evt.id)) count++;
    });

    badge.textContent = `${count} sem veículo`;
    if (count > 0) {
        badge.style.background = 'rgba(239, 68, 68, 0.15)';
        badge.style.color = '#ef4444';
        badge.style.border = '1px solid rgba(239, 68, 68, 0.3)';
    } else {
        badge.style.background = 'rgba(46, 213, 115, 0.15)';
        badge.style.color = '#2ed573';
        badge.style.border = '1px solid rgba(46, 213, 115, 0.3)';
    }
}

// Render the left-panel event list
function renderLogisticsEventsList() {
    const container = document.getElementById('logistics-unassigned-events-container');
    if (!container) return;
    container.innerHTML = '';

    const { dayEvents, currentTab, searchQuery, vehicles, assignments, _eventsWithCoords } = window._logisticsState;

    let filtered = dayEvents;

    // Filter by tab
    if (currentTab === 'unassigned') {
        filtered = filtered.filter(evt => !isEventAssigned(evt.id));
    }

    // Filter by search query
    if (searchQuery) {
        const query = searchQuery.toLowerCase().trim();
        filtered = filtered.filter(evt =>
            (evt.clientName || '').toLowerCase().includes(query) ||
            (evt.location || '').toLowerCase().includes(query)
        );
    }

    if (filtered.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding: 24px; color:var(--text-muted); font-size:12px;">
                Nenhum evento encontrado.
            </div>
        `;
        return;
    }

    filtered.forEach(evt => {
        const parsedLoc = parseLocation(evt.location);
        const cityNeigh = `${parsedLoc.neighborhood || ''}${parsedLoc.neighborhood && parsedLoc.city ? ', ' : ''}${parsedLoc.city || ''}`;
        const evtCoordObj = (_eventsWithCoords || []).find(ec => ec.id === evt.id);

        const card = document.createElement('div');
        card.className = 'logistics-event-card';
        card.draggable = true;
        card.setAttribute('ondragstart', `onEventDragStart(event, '${evt.id}')`);

        // Build option list for direct assignment select dropdown
        let assignOptions = `<option value="">🚚 Atribuir...</option>`;
        vehicles.forEach(v => {
            const vAssign = assignments[v.id] || { trips: [] };
            (vAssign.trips || []).forEach((t, ti) => {
                assignOptions += `<option value="${v.id}:${ti}">${v.name} - Viagem ${ti + 1}</option>`;
            });
            assignOptions += `<option value="${v.id}:-1">${v.name} - Nova Viagem</option>`;
        });

        // Status indicator if assigned
        let assignedStatusHtml = '';
        if (isEventAssigned(evt.id)) {
            let foundVehicle = null;
            let foundTripIdx = -1;
            for (const v of vehicles) {
                const va = assignments[v.id];
                if (va && va.trips) {
                    const ti = va.trips.findIndex(t => (t.eventIds || []).includes(evt.id));
                    if (ti !== -1) {
                        foundVehicle = v;
                        foundTripIdx = ti;
                        break;
                    }
                }
            }
            if (foundVehicle) {
                assignedStatusHtml = `
                    <div style="font-size:10px; color:#2ed573; margin-top:6px; display:flex; align-items:center; gap:4px; font-weight:600;">
                        <i data-lucide="check" style="width:11px; height:11px;"></i> Escala: ${foundVehicle.name} (V. ${foundTripIdx + 1})
                    </div>
                `;
            }
        }

        // Precision indicator badge
        let precisionBadge = '';
        if (evtCoordObj) {
            if (evtCoordObj.precision === 'custom') {
                precisionBadge = `<span style="font-size:9px; color:#38bdf8; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.3); border-radius:4px; padding:1px 5px;" title="Posição ajustada manualmente no mapa">📌 Ajustado</span>`;
            } else if (evtCoordObj.precision === 'street') {
                precisionBadge = `<span style="font-size:9px; color:#a3e635; background:rgba(163,230,53,0.12); border:1px solid rgba(163,230,53,0.3); border-radius:4px; padding:1px 5px;" title="Rua encontrada, mas sem o número exato — confira o pino no mapa">🛣️ Rua</span>`;
            } else if (evtCoordObj.precision === 'approximate') {
                precisionBadge = `<span style="font-size:9px; color:#f59e0b; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.3); border-radius:4px; padding:1px 5px;" title="Só foi possível localizar o bairro/CEP/cidade — arraste o pino até o local correto">⚠️ Aprox.</span>`;
            } else if (evtCoordObj.precision === 'unknown') {
                precisionBadge = `<span style="font-size:9px; color:#f87171; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.3); border-radius:4px; padding:1px 5px;" title="Endereço não localizado — o pino foi colocado na base. Arraste-o até o local do evento">❌ Não localizado</span>`;
            }
        }

        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:4px;">
                <div>
                    <strong style="font-size:12px; color:var(--text-pure); display:block; line-height:1.2;">${evt.clientName}</strong>
                    <span style="font-size:10px; color:var(--text-muted); display:block; margin-top:2px;">🕒 ${evt.time} · 👥 ${evt.guests || 0} pax</span>
                </div>
                ${precisionBadge}
            </div>
            <div style="font-size:11px; color:var(--text-secondary); margin-top:4px; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; cursor:pointer;" onclick="focusLogisticsMapEvent('${evt.id}')" title="Clique para focar no mapa: ${evt.location}">
                📍 ${cityNeigh || evt.location}
            </div>
            ${assignedStatusHtml}
            <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center; gap:6px;">
                <button type="button" onclick="focusLogisticsMapEvent('${evt.id}')" style="background:rgba(255,255,255,0.05); border:1px solid var(--border-glass); color:var(--text-secondary); font-size:10px; height:24px; padding:2px 8px; border-radius:4px; cursor:pointer; display:inline-flex; align-items:center; gap:3px;" title="Localizar pino no mapa">
                    🎯 Mapa
                </button>
                <select class="form-control" style="font-size:10px; height:24px; padding:2px 6px; width:auto; border-radius:4px;" onchange="if(this.value) { const [vId, tIdx] = this.value.split(':'); assignEventToVehicle('${evt.id}', vId, parseInt(tIdx)); this.value=''; }">
                    ${assignOptions}
                </select>
            </div>
        `;
        container.appendChild(card);
    });

    lucide.createIcons();
}

// Open full multi-stop trip route in Google Maps for the driver
window.openTripInGoogleMaps = (vehicleId, tripIndex) => {
    const { assignments, dayEvents } = window._logisticsState;
    const assign = assignments[vehicleId];
    if (!assign || !assign.trips || !assign.trips[tripIndex]) return;
    const trip = assign.trips[tripIndex];
    const eventIds = trip.eventIds || [];
    if (eventIds.length === 0) {
        showToast('Adicione pelo menos 1 entrega na viagem para abrir no Google Maps.', 'warning');
        return;
    }

    const baseStr = `${LOGISTICS_BASE_COORDS[0]},${LOGISTICS_BASE_COORDS[1]}`;
    const stops = eventIds.map(id => {
        const evtWithCoords = (window._logisticsState._eventsWithCoords || []).find(e => e.id === id);
        if (evtWithCoords && evtWithCoords.precision === 'custom' && evtWithCoords.coords) {
            return `${evtWithCoords.coords[0]},${evtWithCoords.coords[1]}`;
        }
        const ev = dayEvents.find(e => e.id === id);
        return ev ? ev.location : (evtWithCoords && evtWithCoords.coords ? `${evtWithCoords.coords[0]},${evtWithCoords.coords[1]}` : '');
    }).filter(Boolean);

    if (stops.length === 0) return;
    const waypointsParam = stops.map(s => encodeURIComponent(s)).join('|');
    const url = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(baseStr)}&destination=${encodeURIComponent(baseStr)}&waypoints=${waypointsParam}&travelmode=driving`;
    window.open(url, '_blank');
};

// Calculate cargo summary (ovens, gas cylinders, guests, pizzas, staff going in vehicle) for a trip
function getTripCargoSummary(eventIds = []) {
    const { dayEvents = [], allScales = {}, allEmployees = [] } = window._logisticsState || {};
    let totalOvens = 0;
    let totalGuests = 0;
    const cargoStaffNames = [];
    const perStopDetails = [];

    eventIds.forEach((evtId, idx) => {
        const evt = dayEvents.find(e => e.id === evtId);
        if (!evt) return;
        const guests = parseInt(evt.guests) || 0;
        const ovens = parseInt(evt.ovens) || Math.max(1, Math.ceil((guests || 30) / 45));
        totalOvens += ovens;
        totalGuests += guests;

        const evtScale = allScales[evt.id] || [];
        const stopCargoStaff = [];
        evtScale.forEach(s => {
            if (s.goesWithCargo === 1) {
                const emp = allEmployees.find(em => em.id === s.employeeId);
                if (emp && emp.name) {
                    const firstName = emp.name.split(' ').slice(0, 2).join(' ');
                    stopCargoStaff.push(firstName);
                    if (!cargoStaffNames.includes(firstName)) {
                        cargoStaffNames.push(firstName);
                    }
                }
            }
        });

        perStopDetails.push({
            stopNumber: idx + 1,
            evt,
            ovens,
            gas: ovens,
            guests,
            cargoStaff: stopCargoStaff
        });
    });

    return {
        totalOvens,
        totalGas: totalOvens,
        totalGuests,
        estimatedPizzas: Math.ceil(totalGuests * 1.1),
        cargoStaffNames,
        perStopDetails
    };
}

// Toggle loading checklist items per vehicle trip (saved in localStorage)
window.toggleTripChecklistItem = (vehicleId, tripIndex, itemKey) => {
    const { dateStr } = window._logisticsState || {};
    if (!dateStr) return;
    const storageKey = `logistics_chk_${dateStr}_${vehicleId}_${tripIndex}`;
    let state = {};
    try {
        state = JSON.parse(localStorage.getItem(storageKey) || '{}');
    } catch (e) { state = {}; }
    state[itemKey] = !state[itemKey];
    localStorage.setItem(storageKey, JSON.stringify(state));

    renderLogisticsVehicleCards();
    if (window._logisticsState && window._logisticsState._eventsWithCoords) {
        // Restore dynamic departure/conflict badges without re-fetching OSRM
        updateLogisticsTripBadgesFromState();
    }
};

function getTripChecklistState(vehicleId, tripIndex) {
    const { dateStr } = window._logisticsState || {};
    if (!dateStr) return {};
    try {
        return JSON.parse(localStorage.getItem(`logistics_chk_${dateStr}_${vehicleId}_${tripIndex}`) || '{}');
    } catch (e) {
        return {};
    }
}

// Share complete trip itinerary & loading checklist to Driver's WhatsApp
window.shareTripOnWhatsApp = (vehicleId, tripIndex) => {
    const { dateStr, vehicles = [], drivers = [], assignments = {}, dayEvents = [], _eventsWithCoords = [] } = window._logisticsState || {};
    const vehicle = vehicles.find(v => v.id === vehicleId);
    const assign = assignments[vehicleId];
    if (!vehicle || !assign || !assign.trips || !assign.trips[tripIndex]) return;

    const trip = assign.trips[tripIndex];
    const eventIds = trip.eventIds || [];
    if (eventIds.length === 0) {
        showToast('Adicione pelo menos 1 entrega na viagem antes de enviar no WhatsApp.', 'warning');
        return;
    }

    const driver = drivers.find(d => d.id === assign.driverId);
    const driverName = driver ? driver.name : 'Motorista';
    const dateParts = (dateStr || '').split('-');
    const formattedDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : dateStr;

    const cargo = getTripCargoSummary(eventIds);
    const baseStr = `${LOGISTICS_BASE_COORDS[0]},${LOGISTICS_BASE_COORDS[1]}`;
    const stopsForMaps = [];

    let stopsText = '';
    cargo.perStopDetails.forEach(detail => {
        const { stopNumber, evt, ovens, guests, cargoStaff } = detail;
        const evtCoordObj = _eventsWithCoords.find(ec => ec.id === evt.id);
        const mapTarget = (evtCoordObj && evtCoordObj.precision === 'custom' && evtCoordObj.coords)
            ? `${evtCoordObj.coords[0]},${evtCoordObj.coords[1]}`
            : (evt.location || '');
        if (mapTarget) stopsForMaps.push(mapTarget);

        const singleMapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapTarget)}`;
        const arrivalEta = trip.stopArrivals && trip.stopArrivals[stopNumber - 1] ? ` (Chegada est.: ~${trip.stopArrivals[stopNumber - 1]})` : '';

        stopsText += `\n📍 *${stopNumber}ª PARADA — ${evt.clientName}*\n`;
        stopsText += `🕒 Evento às *${evt.time}*${arrivalEta}\n`;
        stopsText += `🔥 Carga: ${ovens} Forno(s) + ${ovens} Gás | 👥 ${guests} convidados\n`;
        if (cargoStaff.length > 0) {
            stopsText += `🚐 Equipe no carro: ${cargoStaff.join(', ')}\n`;
        }
        stopsText += `🏠 Endereço: ${evt.location}\n`;
        if (evt.notes) {
            stopsText += `📝 Obs: ${evt.notes}\n`;
        }
        stopsText += `🗺️ Mapa da Parada: ${singleMapUrl}\n`;
    });

    const waypointsParam = stopsForMaps.map(s => encodeURIComponent(s)).join('|');
    const fullRouteUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(baseStr)}&destination=${encodeURIComponent(baseStr)}&waypoints=${waypointsParam}&travelmode=driving`;

    let msg = `🍕 *ROTA DE ENTREGA — PIZZA HOME*\n`;
    msg += `📅 *Data:* ${formattedDate}\n`;
    msg += `🚗 *Veículo:* ${vehicle.name} (${vehicle.plate}) — *Viagem ${tripIndex + 1}*\n`;
    msg += `👤 *Motorista:* ${driverName}\n`;
    if (trip.departureTime && trip.departureTime !== '—') {
        msg += `🕒 *Saída Recomendada da Base:* ${trip.departureTime}`;
        if (trip.totalDistanceKm) msg += ` (🛣️ ~${trip.totalDistanceKm} km total)`;
        msg += `\n`;
    }
    msg += `\n📦 *RESUMO DE CARGA DA VIAGEM:*\n`;
    msg += `• 🔥 *${cargo.totalOvens}* Forno(s) e *${cargo.totalGas}* Botijão(ões) de Gás\n`;
    msg += `• 👥 *${cargo.totalGuests}* Convidados (~${cargo.estimatedPizzas} pizzas est.)\n`;
    msg += `• 🚐 *Equipe que vai no carro:* ${cargo.cargoStaffNames.length > 0 ? cargo.cargoStaffNames.join(', ') : 'Ninguém (equipe vai direto)'}\n`;
    msg += `────────────────────`;
    msg += stopsText;
    msg += `────────────────────\n`;
    msg += `🗺️ *ROTA COMPLETA NO GOOGLE MAPS:*\n${fullRouteUrl}`;

    // Copy to clipboard as backup convenience
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg).catch(() => {});
    }

    let cleanPhone = '';
    if (driver && driver.phone) {
        const digits = String(driver.phone).replace(/\D/g, '');
        if (digits.length >= 10) {
            cleanPhone = digits.startsWith('55') ? digits : `55${digits}`;
        }
    }

    const waUrl = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
        : `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;

    showToast(cleanPhone ? `Abrindo WhatsApp de ${driverName}...` : 'Rota copiada! Selecione o motorista no WhatsApp.', 'success');
    window.open(waUrl, '_blank');
};

// Render the vehicle assignment cards in the middle panel
function renderLogisticsVehicleCards() {
    const container = document.getElementById('logistics-vehicles-container');
    if (!container) return;
    container.innerHTML = '';

    const { vehicles, drivers, dayEvents, assignments } = window._logisticsState;

    if (vehicles.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding: 24px; color:var(--text-secondary); font-size:13px;">
                <i data-lucide="truck" style="width:32px; height:32px; color:var(--text-muted); display:block; margin:0 auto 8px;"></i>
                Nenhum veículo cadastrado. Vá em <strong>Configurações &gt; Frota</strong> para adicionar veículos.
            </div>
        `;
        lucide.createIcons();
        return;
    }

    const vehicleColors = ['#38bdf8', '#2ed573', '#fb923c', '#a78bfa', '#f472b6', '#facc15', '#34d399', '#f87171'];

    vehicles.forEach((vehicle, idx) => {
        const savedAssignment = assignments[vehicle.id] || { driverId: '', trips: [] };
        const color = vehicleColors[idx % vehicleColors.length];

        // Ensure driverId is initialized in assignment state
        if (!assignments[vehicle.id]) {
            assignments[vehicle.id] = { driverId: '', trips: [] };
        }

        // Driver selection HTML
        const driverOptions = `
            <option value="">— Selecionar Motorista —</option>
            ${drivers.map(d => `<option value="${d.id}" ${savedAssignment.driverId === d.id ? 'selected' : ''}>👤 ${d.name}</option>`).join('')}
        `;

        // Render trips HTML
        let tripsHtml = '';
        const tripsList = savedAssignment.trips || [];

        if (tripsList.length === 0) {
            tripsHtml = `
                <div class="trip-dropzone" ondragover="onEventDragOver(event)" ondragleave="onEventDragLeave(event)" ondrop="onEventDrop(event, '${vehicle.id}', -1)" style="text-align:center; border: 1px dashed var(--border-glass); border-radius:6px; padding: 12px; color:var(--text-muted); font-size:11px;">
                    Arrastar eventos aqui ou use "Distribuir Automático"
                </div>
            `;
        } else {
            tripsHtml = tripsList.map((trip, ti) => {
                const currentCount = (trip.eventIds || []).length;
                const capacity = vehicle.capacity || 3;
                const ratio = currentCount / capacity;

                // Color for the capacity indicator
                let ratioColor = '#2ed573';
                if (ratio >= 1) ratioColor = '#ff4757';
                else if (ratio >= 0.7) ratioColor = '#ffa502';

                const eventsHtml = (trip.eventIds || []).map((evtId, eIdx) => {
                    const e = dayEvents.find(ev => ev.id === evtId);
                    if (!e) return '';
                    const isFirst = eIdx === 0;
                    const isLast = eIdx === (trip.eventIds.length - 1);
                    return `
                        <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.06); border:1px solid var(--border-glass); border-radius:4px; padding:4px 8px; font-size:11px; margin-bottom:2px; gap:4px;">
                            <span style="font-size:9px; font-weight:800; color:${color}; background:${color}15; border-radius:3px; padding:1px 4px; display:inline-block; min-width:18px; text-align:center;">
                                ${eIdx + 1}º
                            </span>
                            <span style="font-weight:600; color:var(--text-pure); cursor:pointer; flex:1; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;" onclick="focusLogisticsMapEvent('${e.id}')" title="Clique para ver no mapa (arraste o pino para ajustar)">
                                🕒 ${e.time} — ${e.clientName}
                            </span>
                            <div style="display:flex; align-items:center; gap:2px;">
                                <button type="button" onclick="moveEventInTrip('${vehicle.id}', ${ti}, ${eIdx}, -1)" ${isFirst ? 'disabled style="opacity:0.25; cursor:not-allowed;"' : 'style="cursor:pointer;"'} style="background:none; border:none; color:var(--text-secondary); padding: 1px 3px; display:inline-flex; align-items:center;" title="Mover para cima">
                                    <i data-lucide="chevron-up" style="width:12px; height:12px;"></i>
                                </button>
                                <button type="button" onclick="moveEventInTrip('${vehicle.id}', ${ti}, ${eIdx}, 1)" ${isLast ? 'disabled style="opacity:0.25; cursor:not-allowed;"' : 'style="cursor:pointer;"'} style="background:none; border:none; color:var(--text-secondary); padding: 1px 3px; display:inline-flex; align-items:center;" title="Mover para baixo">
                                    <i data-lucide="chevron-down" style="width:12px; height:12px;"></i>
                                </button>
                            </div>
                            <button type="button" onclick="unassignEvent('${e.id}')" style="background:none; border:none; color:var(--text-muted); cursor:pointer; padding: 2px 4px; display:inline-flex; align-items:center;" title="Remover entrega">
                                <i data-lucide="x" style="width:12px; height:12px;"></i>
                            </button>
                        </div>
                    `;
                }).join('');

                const cargo = getTripCargoSummary(trip.eventIds || []);
                const chk = getTripChecklistState(vehicle.id, ti);
                const checklistItems = [
                    { key: 'ovens', label: `🔥 ${cargo.totalOvens} Forno(s)` },
                    { key: 'gas', label: `🧪 ${cargo.totalGas} Gás` },
                    { key: 'dough', label: `🍕 Massas/Insumos (${cargo.totalGuests} pax)` },
                    { key: 'utensils', label: `🧰 Utensílios/Bancada` }
                ];
                const checklistDoneCount = checklistItems.filter(it => chk[it.key]).length;

                const cargoSummaryHtml = currentCount > 0 ? `
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:6px; padding:6px 8px; margin-top:2px; display:flex; flex-direction:column; gap:5px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:4px;">
                            <span style="font-size:9.5px; font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.3px;">
                                📦 Checklist de Carga (${checklistDoneCount}/${checklistItems.length})
                            </span>
                            <span style="font-size:9.5px; color:${cargo.cargoStaffNames.length > 0 ? '#2ed573' : 'var(--text-muted)'}; font-weight:600;" title="Colaboradores escalados que vão junto no veículo">
                                🚐 ${cargo.cargoStaffNames.length > 0 ? `Vai no carro: ${cargo.cargoStaffNames.join(', ')}` : 'Sem equipe no carro'}
                            </span>
                        </div>
                        <div style="display:flex; flex-wrap:wrap; gap:4px;">
                            ${checklistItems.map(item => {
                                const isChecked = !!chk[item.key];
                                return `
                                    <button type="button" onclick="toggleTripChecklistItem('${vehicle.id}', ${ti}, '${item.key}')" style="background:${isChecked ? 'rgba(46,213,115,0.16)' : 'rgba(0,0,0,0.25)'}; border:1px solid ${isChecked ? 'rgba(46,213,115,0.45)' : 'var(--border-glass)'}; color:${isChecked ? '#2ed573' : 'var(--text-secondary)'}; border-radius:4px; padding:2px 6px; font-size:9.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:3px; transition:all 0.15s;" title="Clique para marcar/desmarcar item carregado no veículo">
                                        <span>${isChecked ? '☑️' : '⬜'}</span> ${item.label}
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                ` : '';

                return `
                    <div style="background:rgba(0,0,0,0.15); border:1px solid var(--border-glass); border-radius:8px; padding:8px 10px; margin-bottom:8px; display:flex; flex-direction:column; gap:6px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:4px;">
                            <span style="font-size:11px; font-weight:700; color:${color}; display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
                                Viagem ${ti + 1}
                                <span id="logistics-trip-departure-${vehicle.id}-${ti}" style="font-size:9px; background:${color}20; color:${color}; border-radius:3px; padding:1px 4px; font-family:monospace; border:1px solid ${color}30; ${trip.departureTime ? '' : 'display:none;'}">🕒 Saída: ${trip.departureTime || ''}</span>
                                <span id="logistics-trip-metrics-${vehicle.id}-${ti}" style="font-size:9px; background:rgba(255,255,255,0.06); color:var(--text-secondary); border-radius:3px; padding:1px 4px; font-family:monospace; ${trip.totalDistanceKm ? '' : 'display:none;'}">${trip.totalDistanceKm ? `🛣️ ${trip.totalDistanceKm} km` : ''}</span>
                            </span>
                            <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
                                ${currentCount > 0 ? `
                                <button type="button" onclick="openTripInGoogleMaps('${vehicle.id}', ${ti})" style="background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.3); color:#38bdf8; border-radius:4px; padding:1px 6px; font-size:9px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:3px;" title="Abrir rota completa com todas as paradas no Google Maps">
                                    🗺️ Rota Maps
                                </button>
                                <button type="button" onclick="shareTripOnWhatsApp('${vehicle.id}', ${ti})" style="background:rgba(37,211,102,0.14); border:1px solid rgba(37,211,102,0.35); color:#25D366; border-radius:4px; padding:1px 6px; font-size:9px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:3px;" title="Enviar rota, paradas e carga no WhatsApp do motorista">
                                    📲 WhatsApp
                                </button>
                                ` : ''}
                                <span style="font-size:10px; font-weight:600; color:${ratioColor};">
                                    ${currentCount}/${capacity}
                                </span>
                                <button type="button" onclick="removeLogisticsTrip('${vehicle.id}', ${ti})" style="background:none; border:none; color:var(--text-muted); cursor:pointer; display:inline-flex; align-items:center; padding:2px;" title="Remover Viagem">
                                    <i data-lucide="trash-2" style="width:12px; height:12px;"></i>
                                </button>
                            </div>
                        </div>
                        
                        <!-- Progress bar -->
                        <div class="capacity-bar-container">
                            <div style="width:${Math.min(ratio * 100, 100)}%; height:100%; background:${ratioColor}; transition: width 0.3s ease;"></div>
                        </div>

                        <!-- Conflict / Schedule Alert Banner -->
                        <div id="logistics-trip-conflict-${vehicle.id}-${ti}" style="display:${trip.conflictAlert ? 'block' : 'none'}; font-size:10px; border-radius:5px; padding:5px 8px; line-height:1.35; ${trip.conflictLevel === 'danger' ? 'background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.35); color:#f87171;' : 'background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.35); color:#fbbf24;'}">
                            ${trip.conflictAlert || ''}
                        </div>
                        
                        <!-- Dropzone for events -->
                        <div class="trip-dropzone" ondragover="onEventDragOver(event)" ondragleave="onEventDragLeave(event)" ondrop="onEventDrop(event, '${vehicle.id}', ${ti})">
                            ${eventsHtml || `<div style="font-size:10px; color:var(--text-muted); text-align:center; padding:6px 0;">Vazia. Solte eventos aqui.</div>`}
                        </div>

                        ${cargoSummaryHtml}
                    </div>
                `;
            }).join('');
        }

        const card = document.createElement('div');
        card.style.cssText = `background: var(--bg-card); border: 1px solid var(--border-glass); border-left: 4px solid ${color}; border-radius: var(--border-radius-md); padding: 12px; display:flex; flex-direction:column; gap:10px;`;
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:6px;">
                    <span style="font-size:14px; font-weight:700; color:var(--text-pure);">🚗 ${vehicle.name}</span>
                    <span style="font-family:monospace; font-size:10px; color:${color}; background:${color}15; border:1px solid ${color}30; border-radius:4px; padding:1px 5px;">${vehicle.plate}</span>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                    <span class="badge" style="background:${vehicle.type === 'city' ? 'rgba(46,213,115,0.12); color:#2ed573; border:1px solid rgba(46,213,115,0.2)' : 'rgba(251,146,60,0.12); color:#fb923c; border:1px solid rgba(251,146,60,0.2)'}; font-size:9px; padding:2px 6px;">
                        ${vehicle.type === 'city' ? '🏙️ Local' : '🛣️ Longa'}
                    </span>
                    <span style="font-size:10px; color:var(--text-muted);">Cap: ${vehicle.capacity}</span>
                </div>
            </div>
            
            <div style="display:flex; flex-direction:column; gap:4px;">
                <label style="font-size:10px; font-weight:600; color:var(--text-secondary);">Motorista</label>
                <select id="logistics-driver-${vehicle.id}" class="form-control" style="height:32px; font-size:12px; padding:4px 8px; border-radius:6px;" onchange="updateLogisticsDriverAssignment('${vehicle.id}')">
                    ${driverOptions}
                </select>
            </div>
            
            <div style="display:flex; flex-direction:column; gap:4px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                    <span style="font-size:10px; font-weight:700; color:var(--text-secondary); text-transform:uppercase;">Viagens Planejadas</span>
                    <button type="button" onclick="addLogisticsTrip('${vehicle.id}')" style="background:none; border:none; color:${color}; font-size:10px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                        <i data-lucide="plus-circle" style="width:12px; height:12px;"></i> Nova Viagem
                    </button>
                </div>
                <div id="logistics-trips-${vehicle.id}">${tripsHtml}</div>
            </div>
        `;
        container.appendChild(card);
    });

    lucide.createIcons();
}

// Drag & Drop handlers
window.onEventDragStart = (event, eventId) => {
    event.dataTransfer.setData('text/plain', eventId);
    event.dataTransfer.effectAllowed = 'move';
};

window.onEventDragOver = (event) => {
    event.preventDefault();
    event.currentTarget.classList.add('dragover');
};

window.onEventDragLeave = (event) => {
    event.currentTarget.classList.remove('dragover');
};

window.onEventDrop = (event, vehicleId, tripIndex) => {
    event.preventDefault();
    event.currentTarget.classList.remove('dragover');

    const eventId = event.dataTransfer.getData('text/plain');
    if (eventId) {
        assignEventToVehicle(eventId, vehicleId, tripIndex);
    }
};

// Assigns an event to a trip of a vehicle
window.assignEventToVehicle = (eventId, vehicleId, tripIndex) => {
    const { assignments } = window._logisticsState;

    // 1. Remove event from any previous assignment first
    for (const vId in assignments) {
        if (assignments[vId] && assignments[vId].trips) {
            assignments[vId].trips.forEach(trip => {
                trip.eventIds = (trip.eventIds || []).filter(id => id !== eventId);
            });
        }
    }

    // 2. Assign to new vehicle
    if (!assignments[vehicleId]) {
        assignments[vehicleId] = { driverId: '', trips: [] };
    }

    const trips = assignments[vehicleId].trips || [];

    if (tripIndex === -1) {
        trips.push({
            eventIds: [eventId],
            label: `Viagem ${trips.length + 1}`
        });
    } else {
        if (!trips[tripIndex]) {
            trips[tripIndex] = { eventIds: [], label: `Viagem ${tripIndex + 1}` };
        }
        trips[tripIndex].eventIds.push(eventId);
    }

    assignments[vehicleId].trips = trips;

    // 3. Re-render components and update map
    renderLogisticsVehicleCards();
    renderLogisticsEventsList();
    updateUnassignedCountBadge();

    if (window._logisticsState._eventsWithCoords) {
        drawLogisticsRoutes(window._logisticsState._eventsWithCoords);
    }
};

// Unassigns an event from all vehicles/trips
window.unassignEvent = (eventId) => {
    const { assignments } = window._logisticsState;
    for (const vehicleId in assignments) {
        if (assignments[vehicleId] && assignments[vehicleId].trips) {
            assignments[vehicleId].trips.forEach(trip => {
                trip.eventIds = (trip.eventIds || []).filter(id => id !== eventId);
            });
        }
    }
    renderLogisticsVehicleCards();
    renderLogisticsEventsList();
    updateUnassignedCountBadge();

    if (window._logisticsState._eventsWithCoords) {
        drawLogisticsRoutes(window._logisticsState._eventsWithCoords);
    }
};

// Manually adds a trip slot to a vehicle
window.addLogisticsTrip = (vehicleId) => {
    const { assignments } = window._logisticsState;
    if (!assignments[vehicleId]) {
        assignments[vehicleId] = { driverId: '', trips: [] };
    }
    const trips = assignments[vehicleId].trips || [];
    trips.push({
        eventIds: [],
        label: `Viagem ${trips.length + 1}`
    });
    assignments[vehicleId].trips = trips;

    renderLogisticsVehicleCards();
    renderLogisticsEventsList();
};

// Manually removes a trip slot from a vehicle
window.removeLogisticsTrip = (vehicleId, tripIndex) => {
    const { assignments } = window._logisticsState;
    const assign = assignments[vehicleId];
    if (assign && assign.trips && assign.trips[tripIndex]) {
        assign.trips.splice(tripIndex, 1);

        // Re-label remaining trips sequentially
        assign.trips.forEach((t, idx) => {
            t.label = `Viagem ${idx + 1}`;
        });

        renderLogisticsVehicleCards();
        renderLogisticsEventsList();
        updateUnassignedCountBadge();

        if (window._logisticsState._eventsWithCoords) {
            drawLogisticsRoutes(window._logisticsState._eventsWithCoords);
        }
    }
};

// Move event index up or down inside a vehicle's trip array
window.moveEventInTrip = (vehicleId, tripIndex, eventIndex, direction) => {
    const { assignments } = window._logisticsState;
    const assign = assignments[vehicleId];
    if (assign && assign.trips && assign.trips[tripIndex]) {
        const eventIds = assign.trips[tripIndex].eventIds || [];
        const targetIndex = eventIndex + direction;
        if (targetIndex >= 0 && targetIndex < eventIds.length) {
            // Swap event IDs
            const temp = eventIds[eventIndex];
            eventIds[eventIndex] = eventIds[targetIndex];
            eventIds[targetIndex] = temp;

            assign.trips[tripIndex].eventIds = eventIds;

            // Re-render and redraw route immediately
            renderLogisticsVehicleCards();
            renderLogisticsEventsList();

            if (window._logisticsState._eventsWithCoords) {
                drawLogisticsRoutes(window._logisticsState._eventsWithCoords);
            }
        }
    }
};

// Centers map on event coordinates and opens popup
window.focusLogisticsMapEvent = (eventId) => {
    if (!window._logisticsMap || !window._logisticsState._eventsWithCoords) return;
    const evt = window._logisticsState._eventsWithCoords.find(e => e.id === eventId);
    if (evt && evt.coords) {
        window._logisticsMap.setView(evt.coords, 17, { animate: true });
        const marker = window._logisticsState.markersByEventId && window._logisticsState.markersByEventId[eventId];
        if (marker) {
            setTimeout(() => marker.openPopup(), 250);
        }
    }
};

// Reset a manually dragged pin back to automatic geocoding
window.resetLogisticsEventPin = async (eventId) => {
    const state = window._logisticsState;
    if (!state || !state._eventsWithCoords) return;
    const evtObj = state._eventsWithCoords.find(e => e.id === eventId);
    if (!evtObj) return;

    if (state.customCoords) {
        delete state.customCoords[eventId];
    }
    const rawLoc = (evtObj.location || '').trim();
    localStorage.removeItem(`geocode_custom_${rawLoc}`);
    localStorage.removeItem(`geocode_cache_v3_${rawLoc.toLowerCase()}`);
    try {
        await fetch('/api/geocode/override', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: rawLoc, reset: true }) });
    } catch (e) { }

    showLogisticsLoader('Recalculando localização original do endereço...');
    try {
        const geoRes = await geocodeForLogistics(evtObj.location, 0, eventId, true);
        evtObj.coords = geoRes.coords || geoRes;
        evtObj.precision = geoRes.precision || 'approximate';
        renderLogisticsEventsList();
        await drawLogisticsRoutes(state._eventsWithCoords);
        showToast('Pino restaurado para o endereço original!', 'info');
    } finally {
        hideLogisticsLoader();
    }
};

// Update driver assignment in state when user changes the dropdown
window.updateLogisticsDriverAssignment = (vehicleId) => {
    const select = document.getElementById(`logistics-driver-${vehicleId}`);
    if (!select) return;
    if (!window._logisticsState.assignments[vehicleId]) {
        window._logisticsState.assignments[vehicleId] = { driverId: '', trips: [] };
    }
    window._logisticsState.assignments[vehicleId].driverId = select.value;
};

// Initialize the Leaflet map for the logistics modal
// Fundo do mapa: OpenStreetMap (gratuito, sem chave) com filtro escuro para combinar com o tema.
// (A CARTO passou a exigir chave de API e mostrava a marca d'água "API KEY REQUIRED".)
function addDarkBaseTiles(map) {
    if (!document.getElementById('map-dark-tiles-style')) {
        const style = document.createElement('style');
        style.id = 'map-dark-tiles-style';
        style.textContent = '.map-tiles-dark { filter: invert(100%) hue-rotate(180deg) brightness(92%) contrast(88%) saturate(0.6); }';
        document.head.appendChild(style);
    }
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
        maxZoom: 19,
        className: 'map-tiles-dark'
    }).addTo(map);
}

function initLogisticsMap() {
    // Remove old map instance
    if (window._logisticsMap) {
        window._logisticsMap.remove();
        window._logisticsMap = null;
    }

    const mapDiv = document.getElementById('logistics-leaflet-map');
    if (!mapDiv) return;

    const defaultCenter = LOGISTICS_BASE_COORDS;

    window._logisticsMap = L.map('logistics-leaflet-map', {
        zoomControl: true,
        scrollWheelZoom: true
    }).setView(defaultCenter, 12);

    addDarkBaseTiles(window._logisticsMap);

    // Add base marker (company location — Vila Sônia)
    const baseIcon = L.divIcon({
        html: `
            <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;">
                <div style="position: absolute; width: 32px; height: 32px; background: var(--primary-green-glow); border-radius: 50%; opacity: 0.2; animation: pulse 3s infinite ease-in-out;"></div>
                <div style="position: relative; z-index: 2; background: var(--primary-green); width: 24px; height: 24px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); border: 2px solid #fff; box-shadow: 0 4px 8px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center;">
                    <span style="transform: rotate(45deg); font-size: 11px;">🍕</span>
                </div>
            </div>
        `,
        className: 'custom-base-pin',
        iconSize: [32, 32],
        iconAnchor: [16, 30]
    });
    L.marker(defaultCenter, { icon: baseIcon }).addTo(window._logisticsMap)
        .bindPopup('<strong style="color:#2ed573;">📍 Base — Rua Manoel Ferreira Grosso 376, Vila Sônia</strong>');

    setTimeout(() => {
        if (window._logisticsMap) window._logisticsMap.invalidateSize();
    }, 400);
}

// Show/Hide logistics loading spinner with custom progress text
function showLogisticsLoader(text) {
    const overlay = document.getElementById('logistics-loading-overlay');
    const textEl = document.getElementById('logistics-loading-text');
    if (overlay) {
        overlay.style.display = 'flex';
    }
    if (textEl && text) {
        textEl.textContent = text;
    }
}

function hideLogisticsLoader() {
    const overlay = document.getElementById('logistics-loading-overlay');
    if (overlay) {
        overlay.style.display = 'none';
    }
}

// Normalize Brazilian street and house number to prevent false negatives or wrong-street snaps
function normalizeAddressPartsForGeocode(parsed) {
    let rawStreet = (parsed.street || '').trim();
    // Remove parenthetical complements e.g. "(Salão de Festas)"
    rawStreet = rawStreet.replace(/\([^)]*\)/g, ' ').trim();

    // If street contains a venue prefix before a dash/colon and an actual street keyword after it, keep the street part
    const streetKeywordMatch = rawStreet.match(/\b(rua|r\.|avenida|av\.|alameda|al\.|travessa|tv\.|rodovia|rod\.|estrada|estr\.|praça|pç\.)\s+.+$/i);
    if (streetKeywordMatch && rawStreet.indexOf(streetKeywordMatch[0]) > 3) {
        rawStreet = streetKeywordMatch[0].trim();
    } else {
        rawStreet = rawStreet.replace(/^(salão de festas|salão|espaço|chácara|sítio|recanto|condomínio|residencial|edifício|clube|buffet)\s*[-–:]?\s*/gi, '').trim();
    }

    // Expand common Brazilian street abbreviations
    rawStreet = rawStreet
        .replace(/^r\.\s*/i, 'Rua ')
        .replace(/^av\.\s*/i, 'Avenida ')
        .replace(/^al\.\s*/i, 'Alameda ')
        .replace(/^rod\.\s*/i, 'Rodovia ')
        .replace(/^estr\.\s*/i, 'Estrada ')
        .replace(/^tv\.\s*/i, 'Travessa ')
        .replace(/^pç\.\s*/i, 'Praça ')
        .replace(/\bdr\.\s*/gi, 'Doutor ')
        .replace(/\bprof\.\s*/gi, 'Professor ')
        .replace(/\bcel\.\s*/gi, 'Coronel ')
        .replace(/\bgov\.\s*/gi, 'Governador ')
        .replace(/\bpres\.\s*/gi, 'Presidente ')
        .replace(/\beng\.\s*/gi, 'Engenheiro ')
        .replace(/\bmal\.\s*/gi, 'Marechal ')
        .replace(/\bgen\.\s*/gi, 'General ')
        .replace(/\bjd\.\s*/gi, 'Jardim ')
        .replace(/\bvl\.\s*/gi, 'Vila ')
        .replace(/\bpq\.\s*/gi, 'Parque ')
        .replace(/\s+/g, ' ')
        .trim();

    // Extract clean numeric house number (strip complements like "123 - Bloco B" or "S/N")
    let rawNumber = (parsed.number || '').trim();
    const numMatch = rawNumber.match(/\d+/);
    const cleanNumber = numMatch ? numMatch[0] : '';

    // Clean neighborhood
    let cleanNeighborhood = (parsed.neighborhood || '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\bjd\.\s*/gi, 'Jardim ')
        .replace(/\bvl\.\s*/gi, 'Vila ')
        .replace(/\bpq\.\s*/gi, 'Parque ')
        .trim();

    return {
        street: rawStreet,
        number: cleanNumber,
        neighborhood: cleanNeighborhood,
        city: (parsed.city || 'Piracicaba').trim(),
        state: (parsed.state || 'SP').trim(),
        cep: (parsed.cep || '').replace(/[^\d-]/g, '').trim()
    };
}

// High-precision geocoder for logistics & calendar maps (backend ArcGIS + OSM com validação de cidade + pinos ajustados)
// SEMPRE retorna um array [lat, lon] com a propriedade extra .precision:
//   'custom' (pino arrastado) | 'exact' (número da casa) | 'street' (rua) | 'approximate' (CEP/bairro/cidade) | 'unknown' (não localizado)
const GEO_CLIENT_RANK = { custom: 5, exact: 3, street: 2, approximate: 1, unknown: 0 };
const GEO_LOCAL_CACHE_PREFIX = 'geocode_cache_v3_';

function makeGeoResult(coords, precision) {
    const arr = [Number(coords[0]), Number(coords[1])];
    arr.precision = precision || 'approximate';
    arr.coords = arr; // compatibilidade com chamadores que usam res.coords
    return arr;
}

// Distância real em km entre dois pontos [lat, lon]
function haversineKm(a, b) {
    const R = 6371;
    const toRad = (d) => d * Math.PI / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLon = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

async function geocodeForLogistics(address, index, eventId = null, forceRefresh = false) {
    const rawAddr = (address || '').trim();

    // 1. Pino ajustado manualmente (estado salvo da logística do dia ou deste navegador)
    if (!forceRefresh) {
        const custom = eventId && window._logisticsState && window._logisticsState.customCoords && window._logisticsState.customCoords[eventId];
        if (Array.isArray(custom) && custom.length === 2) return makeGeoResult(custom, 'custom');
        try {
            const savedCustom = JSON.parse(localStorage.getItem(`geocode_custom_${rawAddr}`) || 'null');
            if (Array.isArray(savedCustom) && savedCustom.length === 2) return makeGeoResult(savedCustom, 'custom');
        } catch (e) { }
    }

    // 2. Cache local (só guarda resultados no nível de rua ou melhor)
    const cacheKey = `${GEO_LOCAL_CACHE_PREFIX}${rawAddr.toLowerCase()}`;
    if (!forceRefresh) {
        try {
            const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
            if (cached && Array.isArray(cached.coords)) return makeGeoResult(cached.coords, cached.precision);
        } catch (e) { }
    }

    if (!rawAddr) return makeGeoResult(LOGISTICS_BASE_COORDS, 'unknown');

    const parsed = parseLocation(rawAddr);
    const norm = normalizeAddressPartsForGeocode(parsed);

    let overrideChecked = false;
    const queryBackend = async (q) => {
        const params = new URLSearchParams({ q, city: norm.city, state: norm.state, street: norm.street, number: norm.number });
        if (!overrideChecked) { params.set('raw', rawAddr); overrideChecked = true; }
        if (forceRefresh) params.set('refresh', '1');
        try {
            const r = await fetch(`/api/geocode?${params.toString()}`);
            if (!r.ok) return null;
            const data = await r.json();
            const lat = Number(data && data.lat), lon = Number(data && data.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
            return makeGeoResult([lat, lon], data.precision || 'approximate');
        } catch (e) {
            console.warn('Falha ao geocodificar:', q, e);
            return null;
        }
    };

    // Pequeno espaçamento entre requisições para não estourar limites dos serviços gratuitos
    if (index > 0) await new Promise(resolve => setTimeout(resolve, Math.min(index * 80, 400)));

    // Estágios do mais específico ao mais genérico. Para no primeiro resultado que atinja a precisão esperada;
    // caso contrário guarda o melhor encontrado e continua tentando.
    const streetWithNum = norm.number ? `${norm.street}, ${norm.number}` : norm.street;
    const stages = [];
    if (norm.street) {
        const expected = norm.number ? 'exact' : 'street';
        stages.push({ q: [streetWithNum, norm.neighborhood, norm.city, norm.state, 'Brasil'].filter(Boolean).join(', '), expected });
        stages.push({ q: [streetWithNum, norm.city, norm.state, 'Brasil'].filter(Boolean).join(', '), expected });
        if (norm.cep) stages.push({ q: [streetWithNum, norm.cep, norm.city, norm.state].filter(Boolean).join(', '), expected });
        if (norm.number) stages.push({ q: [norm.street, norm.neighborhood, norm.city, norm.state, 'Brasil'].filter(Boolean).join(', '), expected: 'street' });
    }
    if (norm.cep) stages.push({ q: `${norm.cep}, ${norm.city}, ${norm.state}, Brasil`, expected: 'approximate' });
    if (norm.neighborhood) stages.push({ q: `${norm.neighborhood}, ${norm.city}, ${norm.state}, Brasil`, expected: 'approximate' });
    if (!norm.street && !norm.cep && !norm.neighborhood) stages.push({ q: rawAddr, expected: 'approximate' });
    stages.push({ q: `${norm.city}, ${norm.state}, Brasil`, expected: 'approximate' });

    let best = null;
    const tried = new Set();
    for (const stage of stages) {
        const key = stage.q.toLowerCase();
        if (tried.has(key)) continue;
        tried.add(key);
        const res = await queryBackend(stage.q);
        if (!res) continue;
        // Em empate de precisão "aproximada", CEP/bairro é mais confiável que uma rua com nome parecido
        const replaceOnTie = best && best.precision === 'approximate' && best._fromStreetStage && stage.expected === 'approximate';
        if (!best || GEO_CLIENT_RANK[res.precision] > GEO_CLIENT_RANK[best.precision] || (replaceOnTie && res.precision === 'approximate')) {
            best = res;
            best._fromStreetStage = stage.expected !== 'approximate';
        }
        if (res.precision === 'custom' || GEO_CLIENT_RANK[res.precision] >= GEO_CLIENT_RANK[stage.expected]) break;
        // Se já temos ao menos a rua, não vale descer para CEP/bairro/cidade
        if (best && GEO_CLIENT_RANK[best.precision] >= GEO_CLIENT_RANK.street && stage.expected === 'approximate') break;
    }

    if (!best) {
        // Não localizado: posiciona na base e sinaliza para o usuário ajustar o pino manualmente
        return makeGeoResult(LOGISTICS_BASE_COORDS, 'unknown');
    }

    if (best.precision !== 'custom' && GEO_CLIENT_RANK[best.precision] >= GEO_CLIENT_RANK.street) {
        try { localStorage.setItem(cacheKey, JSON.stringify({ coords: [best[0], best[1]], precision: best.precision })); } catch (e) { }
    }
    return best;
}

// Auto-distribute logistics using Geographic Sector Clustering + Nearest-Neighbor / Time Window ordering
window.autoDistributeLogistics = async (btnOrEvent = null) => {
    const btn = btnOrEvent || document.querySelector('#modal-logistics button[onclick*="autoDistributeLogistics"]');
    await window.withButtonLock(btn, async () => {
        const { vehicles, dayEvents } = window._logisticsState;

        if (vehicles.length === 0) {
            showToast('Cadastre veículos em Configurações antes de otimizar!', 'danger');
            return;
        }
        if (dayEvents.length === 0) {
            showToast('Não há eventos neste dia para roteirizar.', 'danger');
            return;
        }

        showLogisticsLoader('Iniciando distribuição geográfica inteligente...');

        try {
            const base = LOGISTICS_BASE_COORDS;

            // Geocode all events
            const eventsWithCoords = [];
            for (let i = 0; i < dayEvents.length; i++) {
                const evt = dayEvents[i];
                showLogisticsLoader(`Geocodificando evento ${i + 1} de ${dayEvents.length}: ${evt.clientName || 'Cliente'}...`);
                const coords = await geocodeForLogistics(evt.location, i, evt.id);
                const parsed = parseLocation(evt.location);

                const city = (parsed.city || '').toLowerCase().trim();
                const isLocal = !city || city.includes('piracicaba') || city === '';

                // Polar angle relative to base for geographic sector clustering
                const angle = Math.atan2(coords[0] - base[0], coords[1] - base[1]);

                // Shift: Almoço (before 16:00) vs Jantar (16:00 onwards)
                const timeStr = evt.time || '00:00';
                const [shH, shM] = timeStr.split(':').map(Number);
                const shift = ((shH || 0) * 60 + (shM || 0)) < 16 * 60 ? 'lunch' : 'dinner';

                eventsWithCoords.push({
                    ...evt,
                    coords: [coords[0], coords[1]],
                    precision: coords.precision || 'approximate',
                    isLocal,
                    angle,
                    shift,
                    time: timeStr
                });
            }

            showLogisticsLoader('Agrupando entregas por proximidade geográfica e horário...');

            const timeToMinutes = (t) => {
                const [h, m] = (t || '00:00').split(':').map(Number);
                return (h || 0) * 60 + (m || 0);
            };


            // Sort by polar angle first so nearby neighborhoods stay together in the same vehicle trip
            const localLunch = eventsWithCoords.filter(e => e.isLocal && e.shift === 'lunch').sort((a, b) => a.angle - b.angle);
            const localDinner = eventsWithCoords.filter(e => e.isLocal && e.shift === 'dinner').sort((a, b) => a.angle - b.angle);

            const intercityLunch = eventsWithCoords.filter(e => !e.isLocal && e.shift === 'lunch').sort((a, b) => a.angle - b.angle);
            const intercityDinner = eventsWithCoords.filter(e => !e.isLocal && e.shift === 'dinner').sort((a, b) => a.angle - b.angle);

            const cityVehicles = vehicles.filter(v => v.type === 'city');
            const outraVehicles = vehicles.filter(v => v.type === 'outras');

            const newAssignments = {};
            vehicles.forEach(vehicle => {
                newAssignments[vehicle.id] = { driverId: (window._logisticsState.assignments[vehicle.id] || {}).driverId || '', trips: [] };
            });

            // Distribute geographically clustered events and order stops inside each trip
            const distributeEventsList = (events, vehicleList) => {
                if (vehicleList.length === 0) return;
                if (events.length === 0) return;

                let evtIdx = 0;
                let vIdx = 0;

                while (evtIdx < events.length) {
                    const vehicle = vehicleList[vIdx % vehicleList.length];
                    const capacity = vehicle.capacity || 3;
                    const chunk = [];

                    for (let c = 0; c < capacity && evtIdx < events.length; c++, evtIdx++) {
                        chunk.push(events[evtIdx]);
                    }

                    // Ordena as paradas: primeiro por janela de horário (eventos com até 45 min de diferença
                    // formam a mesma janela); dentro de cada janela usa vizinho mais próximo em km reais.
                    const orderedIds = [];
                    const byTime = [...chunk].sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
                    const windows = [];
                    byTime.forEach(evt => {
                        const last = windows[windows.length - 1];
                        if (last && timeToMinutes(evt.time) - timeToMinutes(last[0].time) <= 45) last.push(evt);
                        else windows.push([evt]);
                    });
                    let currentPos = base;
                    windows.forEach(win => {
                        const remaining = [...win];
                        while (remaining.length > 0) {
                            let bestIdx = 0;
                            for (let r = 1; r < remaining.length; r++) {
                                if (haversineKm(currentPos, remaining[r].coords) < haversineKm(currentPos, remaining[bestIdx].coords)) bestIdx = r;
                            }
                            const nextEvt = remaining.splice(bestIdx, 1)[0];
                            orderedIds.push(nextEvt.id);
                            currentPos = nextEvt.coords;
                        }
                    });

                    newAssignments[vehicle.id].trips.push({
                        eventIds: orderedIds,
                        label: `Viagem ${(newAssignments[vehicle.id].trips.length + 1)}`
                    });
                    vIdx++;
                }
            };

            distributeEventsList(localLunch, cityVehicles.length > 0 ? cityVehicles : vehicles);
            distributeEventsList(localDinner, cityVehicles.length > 0 ? cityVehicles : vehicles);

            distributeEventsList(intercityLunch, outraVehicles.length > 0 ? outraVehicles : vehicles);
            distributeEventsList(intercityDinner, outraVehicles.length > 0 ? outraVehicles : vehicles);

            window._logisticsState.assignments = newAssignments;
            window._logisticsState._eventsWithCoords = eventsWithCoords;

            renderLogisticsVehicleCards();
            renderLogisticsEventsList();
            updateUnassignedCountBadge();

            showLogisticsLoader('Calculando rotas OSRM e tempos de viagem...');
            await drawLogisticsRoutes(eventsWithCoords);

            showToast('Rotas otimizadas por região geográfica e janela de horário!', 'success');
        } catch (err) {
            console.error("Erro na otimização:", err);
            showToast('Erro na otimização: ' + err.message, 'danger');
        } finally {
            hideLogisticsLoader();
        }
    }, 'Otimizando...', 'auto_distribute_logistics');
};

// Helper to attach draggable behavior and popup to an event marker on the logistics map
function createInteractiveLogisticsMarker(evtWithCoords, icon, popupHtml) {
    const marker = L.marker(evtWithCoords.coords, {
        icon,
        draggable: true,
        autoPan: true
    })
        .addTo(window._logisticsMap)
        .bindPopup(popupHtml);

    marker.on('dragend', async (e) => {
        const newLatLng = e.target.getLatLng();
        const newCoords = [parseFloat(newLatLng.lat.toFixed(6)), parseFloat(newLatLng.lng.toFixed(6))];

        evtWithCoords.coords = newCoords;
        evtWithCoords.precision = 'custom';

        if (!window._logisticsState.customCoords) {
            window._logisticsState.customCoords = {};
        }
        window._logisticsState.customCoords[evtWithCoords.id] = newCoords;

        // Persist custom override locally and in backend geocode cache for this address
        const rawAddr = (evtWithCoords.location || '').trim();
        try {
            localStorage.setItem(`geocode_custom_${rawAddr}`, JSON.stringify(newCoords));
            fetch('/api/geocode/override', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ raw: rawAddr, lat: newCoords[0], lon: newCoords[1] })
            }).catch(() => { });
        } catch (err) { }

        renderLogisticsEventsList();
        await drawLogisticsRoutes(window._logisticsState._eventsWithCoords);
        showToast(`📍 Pino de "${evtWithCoords.clientName}" ajustado! Clique em Salvar Logística para gravar.`, 'info');
    });

    window._logisticsState.routeLayers.push(marker);
    if (!window._logisticsState.markersByEventId) {
        window._logisticsState.markersByEventId = {};
    }
    window._logisticsState.markersByEventId[evtWithCoords.id] = marker;
    return marker;
}

// Sync departure time, distance, and conflict alert badges on trip cards from state
function updateLogisticsTripBadgesFromState() {
    const { vehicles = [], assignments = {} } = window._logisticsState || {};
    vehicles.forEach(vehicle => {
        const assignment = assignments[vehicle.id];
        if (!assignment || !assignment.trips) return;
        assignment.trips.forEach((trip, ti) => {
            const depEl = document.getElementById(`logistics-trip-departure-${vehicle.id}-${ti}`);
            if (depEl) {
                if (trip.departureTime && trip.departureTime !== '—') {
                    depEl.textContent = `🕒 Saída: ${trip.departureTime}`;
                    depEl.style.display = 'inline-block';
                } else {
                    depEl.style.display = 'none';
                }
            }
            const metricsEl = document.getElementById(`logistics-trip-metrics-${vehicle.id}-${ti}`);
            if (metricsEl) {
                if (trip.totalDistanceKm) {
                    metricsEl.textContent = `🛣️ ${trip.totalDistanceKm} km`;
                    metricsEl.style.display = 'inline-block';
                } else {
                    metricsEl.style.display = 'none';
                }
            }
            const conflictEl = document.getElementById(`logistics-trip-conflict-${vehicle.id}-${ti}`);
            if (conflictEl) {
                if (trip.conflictAlert) {
                    conflictEl.innerHTML = trip.conflictAlert;
                    conflictEl.style.display = 'block';
                    if (trip.conflictLevel === 'danger') {
                        conflictEl.style.background = 'rgba(239,68,68,0.15)';
                        conflictEl.style.border = '1px solid rgba(239,68,68,0.35)';
                        conflictEl.style.color = '#f87171';
                    } else {
                        conflictEl.style.background = 'rgba(245,158,11,0.14)';
                        conflictEl.style.border = '1px solid rgba(245,158,11,0.35)';
                        conflictEl.style.color = '#fbbf24';
                    }
                } else {
                    conflictEl.style.display = 'none';
                    conflictEl.innerHTML = '';
                }
            }
        });
    });
}

// Draw polyline routes on the logistics map per vehicle + unassigned markers
async function drawLogisticsRoutes(eventsWithCoords) {
    if (!window._logisticsMap) return;

    const filterSelect = document.getElementById('logistics-map-vehicle-filter');
    const filterVal = filterSelect ? filterSelect.value : 'all';

    showLogisticsLoader('Calculando trajetos reais e horários...');
    try {
        // Clear old route layers
        (window._logisticsState.routeLayers || []).forEach(l => window._logisticsMap.removeLayer(l));
        window._logisticsState.routeLayers = [];
        window._logisticsState.markersByEventId = {};

        const base = LOGISTICS_BASE_COORDS;
        const { vehicles, assignments } = window._logisticsState;
        const vehicleColors = ['#38bdf8', '#2ed573', '#fb923c', '#a78bfa', '#f472b6', '#facc15', '#34d399', '#f87171'];

        const allMarkerCoords = [base];
        const allEventsList = eventsWithCoords || window._logisticsState._eventsWithCoords || [];
        const renderedEventIds = new Set();

        for (let idx = 0; idx < vehicles.length; idx++) {
            const vehicle = vehicles[idx];
            const assignment = assignments[vehicle.id];

            if (filterVal !== 'all' && vehicle.id !== filterVal) {
                if (assignment && assignment.trips) {
                    for (let ti = 0; ti < assignment.trips.length; ti++) {
                        const depEl = document.getElementById(`logistics-trip-departure-${vehicle.id}-${ti}`);
                        if (depEl) depEl.style.display = 'none';
                    }
                }
                continue;
            }

            if (!assignment || !assignment.trips || assignment.trips.length === 0) continue;

            const color = vehicleColors[idx % vehicleColors.length];

            for (let ti = 0; ti < assignment.trips.length; ti++) {
                const trip = assignment.trips[ti];
                if (!trip.eventIds || trip.eventIds.length === 0) {
                    const depEl = document.getElementById(`logistics-trip-departure-${vehicle.id}-${ti}`);
                    if (depEl) depEl.style.display = 'none';
                    continue;
                }

                // Build route: base → each event → base
                const eventCoords = [];
                for (const evtId of trip.eventIds) {
                    const evtWithCoords = allEventsList.find(e => e.id === evtId);
                    if (evtWithCoords) {
                        renderedEventIds.add(evtId);
                        eventCoords.push(evtWithCoords.coords);
                        allMarkerCoords.push(evtWithCoords.coords);

                        const stopIndex = trip.eventIds.indexOf(evtId) + 1;

                        const pinStyleSelect = document.getElementById('logistics-map-pin-style');
                        const pinStyle = pinStyleSelect ? pinStyleSelect.value : (localStorage.getItem('logistics_pin_style') || 'teardrop');
                        if (pinStyleSelect && pinStyleSelect.value !== pinStyle) {
                            pinStyleSelect.value = pinStyle;
                        }
                        localStorage.setItem('logistics_pin_style', pinStyle);

                        let pinHtml = '';
                        if (pinStyle === 'circle') {
                            pinHtml = `
                                <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px;">
                                    <div style="position: absolute; width: 24px; height: 24px; background: ${color}; border-radius: 50%; opacity: 0.3; animation: pulse 2s infinite ease-in-out;"></div>
                                    <div style="position: relative; z-index: 2; background: ${color}; width: 18px; height: 18px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 2px 4px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center;">
                                        <span style="color: #fff; font-family: var(--font-heading); font-size: 9px; font-weight: 800; line-height: 1;">${stopIndex}</span>
                                    </div>
                                </div>
                            `;
                        } else if (pinStyle === 'emoji') {
                            pinHtml = `
                                <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px;">
                                    <div style="position: absolute; width: 28px; height: 28px; background: ${color}; border-radius: 50%; opacity: 0.25; animation: pulse 2s infinite ease-in-out;"></div>
                                    <div style="position: relative; z-index: 2; font-size: 18px; display: flex; align-items: center; justify-content: center;">
                                        📦<span style="position: absolute; color: #fff; font-family: var(--font-heading); font-size: 8px; font-weight: 900; background: ${color}; border-radius: 50%; width: 13px; height: 13px; display: flex; align-items: center; justify-content: center; border: 1px solid #fff; top: -3px; right: -3px; line-height: 1;">${stopIndex}</span>
                                    </div>
                                </div>
                            `;
                        } else if (pinStyle === 'pizza') {
                            pinHtml = `
                                <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px;">
                                    <div style="position: absolute; width: 28px; height: 28px; background: ${color}; border-radius: 50%; opacity: 0.25; animation: pulse 2s infinite ease-in-out;"></div>
                                    <div style="position: relative; z-index: 2; font-size: 18px; display: flex; align-items: center; justify-content: center;">
                                        🍕<span style="position: absolute; color: #fff; font-family: var(--font-heading); font-size: 8px; font-weight: 900; background: ${color}; border-radius: 50%; width: 13px; height: 13px; display: flex; align-items: center; justify-content: center; border: 1px solid #fff; top: -3px; right: -3px; line-height: 1;">${stopIndex}</span>
                                    </div>
                                </div>
                            `;
                        } else if (pinStyle === 'glow') {
                            pinHtml = `
                                <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px;">
                                    <div style="position: absolute; width: 26px; height: 26px; background: ${color}; border-radius: 50%; filter: blur(4px); opacity: 0.6; animation: pulse 1.5s infinite alternate ease-in-out;"></div>
                                    <div style="position: relative; z-index: 2; background: #111; width: 16px; height: 16px; border-radius: 50%; border: 2px solid ${color}; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 8px ${color};">
                                        <span style="color: ${color}; font-family: var(--font-heading); font-size: 9px; font-weight: 900; line-height: 1;">${stopIndex}</span>
                                    </div>
                                </div>
                            `;
                        } else {
                            pinHtml = `
                                <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px;">
                                    <div style="position: absolute; width: 28px; height: 28px; background: ${color}; border-radius: 50%; opacity: 0.25; animation: pulse 2s infinite ease-in-out;"></div>
                                    <div style="position: relative; z-index: 2; background: ${color}; width: 20px; height: 20px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); border: 2px solid #fff; box-shadow: 0 3px 6px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center;">
                                        <span style="transform: rotate(45deg); color: #fff; font-family: var(--font-heading); font-size: 10px; font-weight: 800; line-height: 1; margin-top: -2px; margin-left: -2px;">${stopIndex}</span>
                                    </div>
                                </div>
                            `;
                        }

                        const evtIcon = L.divIcon({
                            html: pinHtml,
                            className: 'custom-trip-pin',
                            iconSize: [28, 28],
                            iconAnchor: [14, 26]
                        });

                        const resetBtnHtml = evtWithCoords.precision === 'custom'
                            ? `<button type="button" onclick="resetLogisticsEventPin('${evtWithCoords.id}')" style="margin-top:6px; width:100%; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#f87171; border-radius:4px; padding:3px 6px; font-size:10px; cursor:pointer;">↩️ Restaurar Posição Original</button>`
                            : '';

                        const popupHtml = `
                            <div style="font-family:var(--font-body); min-width:200px;">
                                <strong style="color:${color};">${vehicle.name} — ${stopIndex}ª Parada (V. ${ti + 1})</strong><br>
                                <span style="font-size:12px; font-weight:600;">🕒 ${evtWithCoords.time} — ${evtWithCoords.clientName}</span><br>
                                <span style="font-size:11px; color:var(--text-muted); display:block; margin-top:2px;">📍 ${evtWithCoords.location}</span>
                                <span style="font-size:10px; color:#38bdf8; display:block; margin-top:4px;">💡 Dica: Arraste este pino no mapa para ajustar a portaria/rua exata.</span>
                                ${resetBtnHtml}
                            </div>
                        `;
                        createInteractiveLogisticsMarker(evtWithCoords, evtIcon, popupHtml);
                    }
                }

                const rawPoints = [base, ...eventCoords, base];
                let drawPoints = rawPoints;
                let legDurationsSeconds = [];
                let totalDistanceMeters = 0;

                // Rota real pelas ruas (proxy OSRM com cache no servidor). As durações do OSRM não consideram
                // trânsito nem veículo carregado, então aplicamos um fator de correção.
                const ROUTE_TRAFFIC_FACTOR = 1.25;
                try {
                    const pointsParam = rawPoints.map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
                    const routeRes = await fetch(`/api/route?points=${encodeURIComponent(pointsParam)}`);
                    if (routeRes.ok) {
                        const routeObj = await routeRes.json();
                        if (routeObj.geometry && Array.isArray(routeObj.geometry.coordinates)) {
                            drawPoints = routeObj.geometry.coordinates.map(c => [c[1], c[0]]);
                        }
                        if (Array.isArray(routeObj.legs)) {
                            legDurationsSeconds = routeObj.legs.map(l => (l.duration || 0) * ROUTE_TRAFFIC_FACTOR);
                        }
                        totalDistanceMeters = routeObj.distance || 0;
                    }
                } catch (err) {
                    console.warn("Não foi possível calcular a rota pelas ruas, usando estimativa em linha reta:", err);
                }

                // Fallback leg estimation if OSRM was unreachable
                if (legDurationsSeconds.length === 0 && rawPoints.length >= 2) {
                    totalDistanceMeters = 0;
                    for (let pIdx = 0; pIdx < rawPoints.length - 1; pIdx++) {
                        const pA = rawPoints[pIdx];
                        const pB = rawPoints[pIdx + 1];
                        const dLat = pB[0] - pA[0];
                        const dLon = pB[1] - pA[1];
                        const distKm = haversineKm(pA, pB) * 1.3; // fator de sinuosidade das ruas
                        totalDistanceMeters += distKm * 1000;
                        legDurationsSeconds.push((distKm / 38) * 3600);
                    }
                }

                const firstLegDurationSeconds = legDurationsSeconds[0] || 0;

                // Calcular horario recomendado de saida e verificar conflitos entre paradas
                const firstEventId = trip.eventIds[0];
                const firstEvent = window._logisticsState.dayEvents.find(e => e.id === firstEventId);
                let departureTimeStr = '—';
                let departureMinutes = 0;
                let travelTimeMinutes = Math.ceil(firstLegDurationSeconds / 60);
                const fmtMins = (mins) => {
                    const normalized = ((Math.round(mins) % 1440) + 1440) % 1440;
                    return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
                };

                if (firstEvent && firstEvent.time) {
                    const [h, m] = firstEvent.time.split(':').map(Number);
                    const firstEventMinutes = h * 60 + m;
                    const bufferMinutes = 15;
                    const totalMinutesNeeded = travelTimeMinutes + bufferMinutes;

                    departureMinutes = (firstEventMinutes - 180) - totalMinutesNeeded;
                    if (departureMinutes < 0) departureMinutes = 0;
                    departureTimeStr = fmtMins(departureMinutes);
                }

                // Simulate multi-stop arrival timeline to detect schedule conflicts
                const UNLOAD_MINUTES = 15;
                let simClock = departureMinutes;
                const stopArrivals = [];
                const conflictMessages = [];
                let conflictLevel = 'warning';

                for (let sIdx = 0; sIdx < trip.eventIds.length; sIdx++) {
                    const stopEvt = window._logisticsState.dayEvents.find(e => e.id === trip.eventIds[sIdx]);
                    const legMins = Math.ceil((legDurationsSeconds[sIdx] || 600) / 60);
                    simClock += legMins;
                    const arrStr = fmtMins(simClock);
                    stopArrivals.push(arrStr);

                    if (stopEvt && stopEvt.time) {
                        const [eh, em] = stopEvt.time.split(':').map(Number);
                        const evtStartMins = (eh || 0) * 60 + (em || 0);
                        const marginBeforeEvent = evtStartMins - simClock;

                        if (sIdx > 0) {
                            const prevEvt = window._logisticsState.dayEvents.find(e => e.id === trip.eventIds[sIdx - 1]);
                            if (prevEvt && prevEvt.time) {
                                const [ph, pm] = prevEvt.time.split(':').map(Number);
                                const prevStartMins = (ph || 0) * 60 + (pm || 0);
                                if (evtStartMins < prevStartMins - 15) {
                                    conflictMessages.push(`🔄 <strong>Ordem invertida:</strong> ${stopEvt.clientName} (${stopEvt.time}) começa antes da parada anterior (${prevEvt.clientName} às ${prevEvt.time}).`);
                                }
                            }
                        }

                        if (marginBeforeEvent < 60) {
                            conflictLevel = 'danger';
                            conflictMessages.push(`🚨 <strong>Conflito Crítico (${sIdx + 1}ª Parada):</strong> Chegada prevista em <strong>${stopEvt.clientName}</strong> às <strong>${arrStr}</strong> para evento às <strong>${stopEvt.time}</strong> (menos de 1h antes do início!).`);
                        } else if (marginBeforeEvent < 120) {
                            conflictMessages.push(`⚡ <strong>Janela Curta (${sIdx + 1}ª Parada):</strong> Chegada prevista em <strong>${stopEvt.clientName}</strong> às <strong>${arrStr}</strong> para evento às <strong>${stopEvt.time}</strong> (ideal: 3h antes).`);
                        }
                    }

                    simClock += UNLOAD_MINUTES; // Unloading time at stop
                }

                trip.departureTime = departureTimeStr;
                trip.travelTimeMinutes = travelTimeMinutes;
                trip.totalDistanceKm = totalDistanceMeters > 0 ? (totalDistanceMeters / 1000).toFixed(1) : null;
                trip.stopArrivals = stopArrivals;
                trip.conflictAlert = conflictMessages.join('<br>');
                trip.conflictLevel = conflictLevel;

                updateLogisticsTripBadgesFromState();

                const polyline = L.polyline(drawPoints, {
                    color,
                    weight: 4,
                    opacity: 0.85,
                    lineJoin: 'round'
                }).addTo(window._logisticsMap);
                window._logisticsState.routeLayers.push(polyline);
            }
        }

        // Also render markers for UNASSIGNED events when filterVal === 'all' so the user can see and drag them too
        if (filterVal === 'all') {
            for (const evtWithCoords of allEventsList) {
                if (renderedEventIds.has(evtWithCoords.id) || !evtWithCoords.coords) continue;
                allMarkerCoords.push(evtWithCoords.coords);

                const unassignedIcon = L.divIcon({
                    html: `
                        <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 26px; height: 26px;">
                            <div style="position: relative; z-index: 2; background: #475569; width: 18px; height: 18px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); border: 2px dashed #e2e8f0; box-shadow: 0 3px 6px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center;">
                                <span style="transform: rotate(45deg); color: #fff; font-family: var(--font-heading); font-size: 9px; font-weight: 800; line-height: 1;">?</span>
                            </div>
                        </div>
                    `,
                    className: 'custom-unassigned-pin',
                    iconSize: [26, 26],
                    iconAnchor: [13, 24]
                });

                const resetBtnHtml = evtWithCoords.precision === 'custom'
                    ? `<button type="button" onclick="resetLogisticsEventPin('${evtWithCoords.id}')" style="margin-top:6px; width:100%; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#f87171; border-radius:4px; padding:3px 6px; font-size:10px; cursor:pointer;">↩️ Restaurar Posição Original</button>`
                    : '';

                const popupHtml = `
                    <div style="font-family:var(--font-body); min-width:200px;">
                        <strong style="color:#94a3b8;">⏳ Sem Veículo Atribuído</strong><br>
                        <span style="font-size:12px; font-weight:600;">🕒 ${evtWithCoords.time} — ${evtWithCoords.clientName}</span><br>
                        <span style="font-size:11px; color:var(--text-muted); display:block; margin-top:2px;">📍 ${evtWithCoords.location}</span>
                        <span style="font-size:10px; color:#38bdf8; display:block; margin-top:4px;">💡 Arraste este pino se precisar ajustar a localização exata.</span>
                        ${resetBtnHtml}
                    </div>
                `;
                createInteractiveLogisticsMarker(evtWithCoords, unassignedIcon, popupHtml);
            }
        }

        // Fit map to all route points
        if (allMarkerCoords.length > 1 && window._logisticsState.routeLayers.length > 0) {
            const group = new L.featureGroup([...window._logisticsState.routeLayers]);
            try {
                window._logisticsMap.fitBounds(group.getBounds().pad(0.25));
            } catch (e) { }
        }

        setTimeout(() => { if (window._logisticsMap) window._logisticsMap.invalidateSize(); }, 350);
    } catch (err) {
        console.error("Erro ao desenhar rotas:", err);
    } finally {
        hideLogisticsLoader();
    }
}

// Save logistics assignment to backend (with anti-double-click button lock)
window.saveLogistics = async (btnOrEvent = null) => {
    const btn = btnOrEvent || document.querySelector('#modal-logistics button[onclick*="saveLogistics"]');
    await window.withButtonLock(btn, async () => {
        const { dateStr, customCoords } = window._logisticsState;
        if (!dateStr) { showToast('Erro: data não definida.', 'danger'); return; }

        // Sync driver selections from DOM before saving
        window._logisticsState.vehicles.forEach(vehicle => {
            const select = document.getElementById(`logistics-driver-${vehicle.id}`);
            if (select) {
                if (!window._logisticsState.assignments[vehicle.id]) {
                    window._logisticsState.assignments[vehicle.id] = { driverId: '', trips: [] };
                }
                window._logisticsState.assignments[vehicle.id].driverId = select.value;
            }
        });

        try {
            const res = await fetch(`/api/logistics/${dateStr}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    data: {
                        vehicles: window._logisticsState.assignments,
                        customCoords: customCoords || {}
                    },
                    requesterUsername: window.currentUser ? window.currentUser.username : 'admin'
                })
            });
            if (res.ok) {
                showToast('Logística salva e escalas de motoristas atualizadas!', 'success');
            } else {
                const err = await res.json();
                showToast('Erro ao salvar logística: ' + err.error, 'danger');
            }
        } catch (e) {
            showToast('Erro de conexão ao salvar logística.', 'danger');
        }
    }, 'Salvando...', 'save_logistics_btn');
};

// Print Romaneio (route manifest) for all vehicles
window.printLogistics = () => {
    const { dateStr, vehicles, assignments, dayEvents, drivers } = window._logisticsState;
    if (!dateStr) { showToast('Erro: data não definida.', 'danger'); return; }

    const dateObj = new Date(dateStr + 'T00:00:00');
    const dateFormatted = dateObj.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

    const companyName = (window.companyConfigs && window.companyConfigs.company_name) || 'Pizza Home';
    const companyAddress = (window.companyConfigs && window.companyConfigs.company_address) || 'Piracicaba/SP';

    let bodyHtml = '';

    vehicles.forEach((vehicle, idx) => {
        const assignment = assignments[vehicle.id];
        if (!assignment || assignment.trips.length === 0) return;

        const driver = drivers.find(d => d.id === assignment.driverId);
        const driverName = driver ? driver.name : '— Motorista não selecionado —';

        const vehicleColors = ['#38bdf8', '#2ed573', '#fb923c', '#a78bfa', '#f472b6', '#facc15'];
        const color = vehicleColors[idx % vehicleColors.length];

        const tripsHtml = assignment.trips.map((trip, ti) => {
            const eventsInTrip = (trip.eventIds || []).map(evtId => {
                const e = dayEvents.find(ev => ev.id === evtId);
                if (!e) return '';
                return `
                    <tr>
                        <td style="padding:6px 8px; border-bottom:1px solid #e5e7eb; font-size:13px;">${e.time}</td>
                        <td style="padding:6px 8px; border-bottom:1px solid #e5e7eb; font-size:13px; font-weight:600;">${e.clientName}</td>
                        <td style="padding:6px 8px; border-bottom:1px solid #e5e7eb; font-size:13px;">${e.guests} pax</td>
                        <td style="padding:6px 8px; border-bottom:1px solid #e5e7eb; font-size:12px; color:#6b7280;">${e.location}</td>
                    </tr>
                `;
            }).join('');
            const cargo = getTripCargoSummary(trip.eventIds || []);
            const depTimeHtml = trip.departureTime ? ` · <span style="background:#f3f4f6; color:#111; padding:2px 6px; border-radius:4px; font-family:monospace; text-transform:none; font-weight:600; border:1px solid #d1d5db;">🕒 Saída Recomendada da Base: ${trip.departureTime}${trip.totalDistanceKm ? ` (${trip.totalDistanceKm} km)` : ''}</span>` : '';
            const cargoManifestHtml = `
                <div style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:4px; padding:6px 10px; margin-bottom:6px; font-size:11px; color:#374151; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">
                    <span><strong>📦 Carga da Viagem:</strong> 🔥 ${cargo.totalOvens} Forno(s) · 🧪 ${cargo.totalGas} Botijão(ões) · 👥 ${cargo.totalGuests} pax</span>
                    <span><strong>🚐 Equipe no Carro:</strong> ${cargo.cargoStaffNames.length > 0 ? cargo.cargoStaffNames.join(', ') : 'Ninguém'}</span>
                </div>
            `;
            return `
                <div style="margin-top:12px;">
                    <div style="font-size:12px; font-weight:700; color:${color}; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">
                        🚗 Viagem ${ti + 1} (${(trip.eventIds || []).length} entrega(s)) ${depTimeHtml}
                    </div>
                    ${cargoManifestHtml}
                    <table style="width:100%; border-collapse:collapse; font-family:Arial,sans-serif;">
                        <thead>
                            <tr style="background:#f3f4f6;">
                                <th style="padding:5px 8px; text-align:left; font-size:11px; color:#6b7280;">HORÁRIO</th>
                                <th style="padding:5px 8px; text-align:left; font-size:11px; color:#6b7280;">CLIENTE</th>
                                <th style="padding:5px 8px; text-align:left; font-size:11px; color:#6b7280;">PAX</th>
                                <th style="padding:5px 8px; text-align:left; font-size:11px; color:#6b7280;">ENDEREÇO</th>
                            </tr>
                        </thead>
                        <tbody>${eventsInTrip}</tbody>
                    </table>
                </div>
            `;
        }).join('');

        bodyHtml += `
            <div style="margin-bottom:28px; padding:16px; border:2px solid ${color}; border-radius:8px; page-break-inside:avoid;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid #e5e7eb;">
                    <div>
                        <div style="font-size:16px; font-weight:700; color:#111;">${vehicle.name} <span style="font-family:monospace; font-size:13px; background:#f3f4f6; padding:2px 8px; border-radius:4px;">${vehicle.plate}</span></div>
                        <div style="font-size:12px; color:#6b7280; margin-top:2px;">${vehicle.type === 'city' ? '🏙️ Atuação: Piracicaba (Local)' : '🛣️ Atuação: Outras Cidades'} · Cap. ${vehicle.capacity} evento(s)/viagem</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:13px; font-weight:700; color:#111;">Motorista:</div>
                        <div style="font-size:14px; color:${color}; font-weight:700;">${driverName}</div>
                    </div>
                </div>
                <div style="font-size:12px; color:#374151; margin-bottom:8px;"><strong>Total de viagens:</strong> ${assignment.trips.length} | <strong>Total de entregas:</strong> ${assignment.trips.reduce((s, t) => s + (t.eventIds || []).length, 0)}</div>
                ${tripsHtml}
            </div>
        `;
    });

    if (!bodyHtml) {
        showToast('Nenhuma rota atribuída para imprimir. Use "Otimizar Rotas" primeiro.', 'danger');
        return;
    }

    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Romaneio de Logística — ${dateFormatted}</title>
            <style>
                * { margin: 0; padding: 0; box-sizing: border-box; }
                body { font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #111; padding: 24px; }
                @media print { body { padding: 12px; } }
            </style>
        </head>
        <body>
            <div style="text-align:center; margin-bottom:20px; padding-bottom:16px; border-bottom:2px solid #000;">
                <h1 style="font-size:20px; font-weight:700;">${companyName}</h1>
                <div style="font-size:12px; color:#6b7280;">${companyAddress}</div>
                <h2 style="font-size:16px; font-weight:700; margin-top:10px; text-transform:uppercase; letter-spacing:0.5px;">📋 Romaneio de Logística & Entregas</h2>
                <div style="font-size:14px; font-weight:600; color:#374151; margin-top:4px;">${dateFormatted}</div>
            </div>
            ${bodyHtml}
            <div style="margin-top:32px; padding-top:12px; border-top:1px solid #e5e7eb; font-size:11px; color:#9ca3af; text-align:center;">
                Documento gerado automaticamente pelo sistema ${companyName} · ${new Date().toLocaleString('pt-BR')}
            </div>
            <script>window.onload = () => { window.print(); }<\/script>
        </body>
        </html>
    `);
    printWindow.document.close();
};

window.openLogisticsModal = openLogisticsModal;
window.autoDistributeLogistics = window.autoDistributeLogistics;
window.saveLogistics = window.saveLogistics;
window.printLogistics = window.printLogistics;


window.eventsCurrentPage = 1;
window.eventsQuickFilter = 'all';

window.setEventsQuickFilter = (qf) => {
    window.eventsQuickFilter = qf || 'all';
    window.eventsCurrentPage = 1;
    document.querySelectorAll('.events-qf-pill').forEach(btn => {
        const isActive = btn.getAttribute('data-qf') === window.eventsQuickFilter;
        btn.classList.toggle('active', isActive);
        if (isActive) {
            btn.style.background = 'var(--primary-green)';
            btn.style.color = '#fff';
            btn.style.borderColor = 'var(--primary-green-glow)';
        } else {
            btn.style.background = '';
            btn.style.color = '';
            btn.style.borderColor = '';
        }
    });
    renderEventsList();
};

async function renderEventsList() {
    const listContainer = document.getElementById('events-cards-grid');
    const paginationContainer = document.getElementById('events-pagination');
    if (!listContainer) return;
    listContainer.innerHTML = '';
    if (paginationContainer) paginationContainer.innerHTML = '';

    const [events, allScales] = await Promise.all([
        StorageManager.getEvents(),
        StorageManager.getScales().catch(() => ({}))
    ]);
    
    // Filters
    const timeFilter = document.getElementById('events-filter-time') ? document.getElementById('events-filter-time').value : 'this_month';
    const showCompleted = document.getElementById('events-filter-completed') ? document.getElementById('events-filter-completed').checked : false;
    const searchQuery = (document.getElementById('events-search-input')?.value || '').toLowerCase().trim();

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay()); // Sunday
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6); // Saturday

    // First filter by period + search + completed toggle
    const periodEvents = events.filter(evt => {
        if (!showCompleted && (evt.status === 'completed' || evt.status === 'canceled')) return false;

        if (searchQuery) {
            const matchName = (evt.clientName || '').toLowerCase().includes(searchQuery);
            const matchLoc = (evt.location || '').toLowerCase().includes(searchQuery);
            const matchPkg = (evt.package || '').toLowerCase().includes(searchQuery);
            if (!matchName && !matchLoc && !matchPkg) return false;
        }

        const evtDate = new Date(evt.date + 'T12:00:00');
        if (timeFilter === 'this_month') {
            return evtDate.getMonth() === currentMonth && evtDate.getFullYear() === currentYear;
        } else if (timeFilter === 'this_week') {
            return evtDate >= startOfWeek && evtDate <= endOfWeek;
        }
        return true; // 'all'
    });

    // Calculate counts for quick filter pills
    const isPendingPayment = (e) => e.courtesy !== 1 && (parseFloat(e.price || 0) - parseFloat(e.paidAmount || 0)) > 0.01;
    const isPendingContract = (e) => e.courtesy !== 1 && (!e.contractSigned || e.pixStatus === 'pending');

    const countAll = periodEvents.length;
    const countPendingScale = periodEvents.filter(e => e.status === 'pending').length;
    const countScaled = periodEvents.filter(e => e.status === 'scaled').length;
    const countPendingPay = periodEvents.filter(isPendingPayment).length;
    const countPendingContract = periodEvents.filter(isPendingContract).length;

    const setElText = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setElText('qf-count-all', `(${countAll})`);
    setElText('qf-count-pending-scale', `(${countPendingScale})`);
    setElText('qf-count-scaled', `(${countScaled})`);
    setElText('qf-count-pending-payment', `(${countPendingPay})`);
    setElText('qf-count-pending-contract', `(${countPendingContract})`);

    // Apply Quick Filter
    const qf = window.eventsQuickFilter || 'all';
    let filteredEvents = periodEvents.filter(evt => {
        if (qf === 'pending_scale') return evt.status === 'pending';
        if (qf === 'scaled') return evt.status === 'scaled';
        if (qf === 'pending_payment') return isPendingPayment(evt);
        if (qf === 'pending_contract') return isPendingContract(evt);
        return true;
    });

    // Sort events: upcoming first
    filteredEvents.sort((a, b) => new Date(b.date + 'T00:00:00') - new Date(a.date + 'T00:00:00'));

    const ITEMS_PER_PAGE = 10;
    const totalPages = Math.ceil(filteredEvents.length / ITEMS_PER_PAGE);
    
    if (window.eventsCurrentPage > totalPages && totalPages > 0) window.eventsCurrentPage = totalPages;
    if (window.eventsCurrentPage < 1) window.eventsCurrentPage = 1;

    const startIndex = (window.eventsCurrentPage - 1) * ITEMS_PER_PAGE;
    const paginatedEvents = filteredEvents.slice(startIndex, startIndex + ITEMS_PER_PAGE);

    if (paginatedEvents.length === 0) {
        listContainer.innerHTML = `
            <div style="grid-column: span 3; text-align:center; padding: 40px; background:var(--bg-panel); border-radius:var(--border-radius-lg); border:1px solid var(--border-glass);">
                <i data-lucide="clipboard-list" style="width:52px; height:52px; color:var(--text-muted); margin-bottom:12px;"></i>
                <h3 style="color:var(--text-pure)">Nenhum evento encontrado</h3>
                <p style="color:var(--text-secondary); font-size:13px; margin-top:4px;">Nenhum evento correspondente aos filtros atuais.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    for (const evt of paginatedEvents) {
        const dateObj = new Date(evt.date + 'T00:00:00');
        const formattedDate = dateObj.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

        let statusBadge = '';
        let cardBorderClass = '';
        if (evt.status === 'pending') {
            statusBadge = '<span class="badge badge-pending">Pendente de Escala</span>';
            cardBorderClass = 'yellow-accent';
        } else if (evt.status === 'scaled') {
            statusBadge = '<span class="badge badge-scaled">Escalado & Confirmado</span>';
            cardBorderClass = 'green-accent';
        } else if (evt.status === 'completed') {
            statusBadge = '<span class="badge badge-completed">Evento Concluído</span>';
        } else {
            statusBadge = '<span class="badge badge-canceled">Cancelado</span>';
            cardBorderClass = 'red-accent';
        }

        let pixStatusHtml = '';
        if (evt.pixStatus === 'pending' && evt.courtesy !== 1) {
            if (evt.pixReceiptPath) {
                pixStatusHtml = `
                <div style="margin-top:6px; margin-bottom: 4px; background: rgba(234, 179, 8, 0.1); border: 1px solid rgba(234, 179, 8, 0.3); padding: 10px; border-radius: var(--border-radius-sm); display: flex; flex-direction: column; gap: 8px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; color:#eab308; font-weight:600;">
                        <span style="display:flex; align-items:center; gap:4px;"><i data-lucide="file-text" style="width:14px; color:#eab308;"></i> Comprovante PIX Enviado</span>
                        <a href="#" onclick="openProtectedFile('${evt.pixReceiptPath}'); return false;" class="btn btn-secondary btn-sm" style="height:24px; padding:0 8px; font-size:11px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; display:inline-flex; align-items:center; gap:4px;"><i data-lucide="eye" style="width:12px;"></i> Ver</a>
                    </div>
                    <button class="btn btn-primary btn-sm" style="background:#eab308; color:#000; border:none; font-weight:600; font-size:12px; height:28px; width:100%; display:inline-flex; align-items:center; justify-content:center; gap:4px; cursor:pointer;" onclick="confirmPixManual('${evt.id}')">
                        <i data-lucide="check" style="width:14px;"></i> Confirmar e Liberar Contrato
                    </button>
                </div>
                `;
            } else {
                pixStatusHtml = `
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="qr-code" style="width:16px; color:#38bdf8;"></i> Sinal por PIX: <span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); font-size:11px;">AGUARDANDO PAGAMENTO</span>
                </div>
                `;
            }
        } else if (evt.pixStatus === 'approved' && evt.courtesy !== 1) {
            let viewReceiptHtml = '';
            if (evt.pixReceiptPath) {
                viewReceiptHtml = `
                    <a href="#" onclick="openProtectedFile('${evt.pixReceiptPath}'); return false;" class="btn btn-secondary btn-sm" style="height:20px; padding:0 6px; font-size:10px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; display:inline-flex; align-items:center; gap:4px; margin-left:8px;" title="Ver Comprovante Anexado">
                        <i data-lucide="eye" style="width:10px; height:10px;"></i> Ver
                    </a>
                `;
            }
            pixStatusHtml = `
            <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                <i data-lucide="check-circle" style="width:16px; color:var(--primary-green-glow);"></i> Sinal por PIX: <span class="badge" style="background: rgba(34, 197, 94, 0.15); color: #22c55e; border: 1px solid rgba(34, 197, 94, 0.3); font-size:11px;">SINAL CONFIRMADO</span>${viewReceiptHtml}
            </div>
            `;
        }

        const scales = allScales[evt.id] || await StorageManager.getEventScale(evt.id);
        const recForneiros = Math.max(1, Math.ceil((parseInt(evt.guests) || 30) / 45));
        const recGarcons = Math.max(1, Math.ceil((parseInt(evt.guests) || 30) / 50));
        const totalRecSlots = recForneiros + recGarcons;
        const scaledForneiros = scales.filter(s => s.role === 'forneiro').length;
        const scaledGarcons = scales.filter(s => s.role === 'garcom').length;
        const scaledSupport = scales.filter(s => s.role !== 'forneiro' && s.role !== 'garcom').length;
        const scalePct = Math.min(100, Math.round((scales.length / Math.max(1, totalRecSlots)) * 100));
        const scaleBarColor = scalePct >= 100 ? 'var(--primary-green-glow)' : (scalePct > 0 ? 'var(--secondary-yellow)' : 'var(--accent-red-glow)');

        const scaleProgressHtml = `
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-glass); border-radius: 8px; padding: 8px 10px; margin-top: 2px;">
                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; margin-bottom: 5px;">
                    <span style="color: var(--text-pure); font-weight: 600; display: flex; align-items: center; gap: 6px;">
                        👥 Equipe Escalada: <strong>${scales.length}/${totalRecSlots}</strong>
                    </span>
                    <span style="font-size: 10.5px; color: var(--text-secondary);">
                        🔥 ${scaledForneiros}/${recForneiros} Forn. · 🍽️ ${scaledGarcons}/${recGarcons} Garç.${scaledSupport > 0 ? ` · +${scaledSupport} Apoio` : ''}
                    </span>
                </div>
                <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.08); border-radius: 999px; overflow: hidden;">
                    <div style="width: ${scalePct}%; height: 100%; background: ${scaleBarColor}; border-radius: 999px; transition: width 0.3s ease;"></div>
                </div>
            </div>
        `;

        const card = document.createElement('div');
        card.className = `glass-card ${cardBorderClass}`;

        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                <div>
                    <h3 style="font-family:var(--font-heading); font-size:16px; font-weight:700; color:var(--text-pure); margin-bottom:4px;">${evt.clientName}</h3>
                    <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px;">Pacote: ${evt.package} ${evt.eventType ? `• Tipo: ${evt.eventType}` : ''} ${evt.createdBy ? `• Criado por: ${evt.createdBy}` : ''}</span>
                </div>
                ${statusBadge}
            </div>

            <div style="margin-top:16px; display:flex; flex-direction:column; gap:10px;">
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="calendar" style="width:16px; color:var(--secondary-yellow);"></i> ${formattedDate} - às ${evt.time} (${evt.duration}h${evt.extraHours > 0 ? ` + ${evt.extraHours}h extra` : ''} de evento)
                </div>
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="clock" style="width:16px; color:var(--primary-green-glow);"></i> Chegada da Equipe: <strong style="color:var(--primary-green-glow);">${getArrivalTime(evt.time)}</strong> <span style="font-size:11px; color:var(--text-muted);">(3h antes do início)</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="users" style="width:16px; color:var(--primary-green-glow);"></i> ${evt.guests} Convidados · 🔥 ${evt.ovens || recForneiros} Forno(s)
                </div>
                ${scaleProgressHtml}
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="dollar-sign" style="width:16px; color:var(--primary-green-glow);"></i> Valor Total Cobrado: <strong>R$ ${parseFloat(evt.price).toLocaleString('pt-BR')}</strong>
                </div>
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="wallet" style="width:16px; color:var(--secondary-yellow);"></i> Status de Pagamento: 
                    <span style="font-size:12px;">
                        Pago: <strong style="color: var(--primary-green-glow);">R$ ${parseFloat(evt.paidAmount || 0).toLocaleString('pt-BR')}</strong> | 
                        Falta: <strong style="color: ${(evt.price - (evt.paidAmount || 0)) <= 0 ? 'var(--primary-green-glow)' : 'var(--accent-red-glow)'};">
                            R$ ${parseFloat(evt.price - (evt.paidAmount || 0)).toLocaleString('pt-BR')}
                        </strong>
                    </span>
                </div>
                ${pixStatusHtml}
                <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text-secondary);">
                    <i data-lucide="map-pin" style="width:16px; color:var(--accent-red-glow);"></i> ${evt.location}
                </div>
            </div>

            ${evt.notes ? `
            <div style="margin-top:14px; background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--border-radius-sm); font-size:12px; color:var(--text-secondary); border-left: 2px solid var(--border-glass-hover);">
                <strong>Observações:</strong> ${evt.notes}
            </div>` : ''}

            <div style="margin-top:20px; border-top:1px solid var(--border-glass); padding-top:16px; display:flex; gap:10px;">
                ${evt.status !== 'completed' && evt.status !== 'canceled' ? `
                    <button class="btn btn-primary btn-sm" style="flex-grow:1;" onclick="openScaleForEvent('${evt.id}')">
                        <i data-lucide="user-check"></i> Escala
                    </button>
                ` : ''}
                
                ${hasPermission('events:write') ? `
                <button class="btn btn-secondary btn-sm" onclick="openEventModal('${evt.id}')">
                    <i data-lucide="edit-3"></i> Editar
                </button>
                ` : ''}
                
                ${hasPermission('events:delete') ? `
                <button class="btn btn-danger btn-sm" style="padding: 6px 10px;" onclick="deleteEventConfirm('${evt.id}')">
                    <i data-lucide="trash-2"></i>
                </button>
                ` : ''}
            </div>
        `;
        listContainer.appendChild(card);
    }

    if (paginationContainer && totalPages > 1) {
        let paginationHtml = '';
        
        // Previous Button
        paginationHtml += `<button class="btn btn-secondary btn-sm" ${window.eventsCurrentPage === 1 ? 'disabled' : ''} onclick="window.eventsCurrentPage--; renderEventsList()"><i data-lucide="chevron-left"></i></button>`;
        
        // Page numbers
        for (let i = 1; i <= totalPages; i++) {
            if (i === window.eventsCurrentPage) {
                paginationHtml += `<button class="btn btn-primary btn-sm">${i}</button>`;
            } else {
                paginationHtml += `<button class="btn btn-secondary btn-sm" onclick="window.eventsCurrentPage = ${i}; renderEventsList()">${i}</button>`;
            }
        }
        
        // Next Button
        paginationHtml += `<button class="btn btn-secondary btn-sm" ${window.eventsCurrentPage === totalPages ? 'disabled' : ''} onclick="window.eventsCurrentPage++; renderEventsList()"><i data-lucide="chevron-right"></i></button>`;
        
        paginationContainer.innerHTML = paginationHtml;
    }

    lucide.createIcons();
}

window.confirmPixManual = async (id) => {
    return window.withButtonLock(null, async () => {
        try {
            const username = (window.currentUser && window.currentUser.username) ? window.currentUser.username : 'admin';
            const res = await fetch(`/api/events/${id}/confirm-payment-manual`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ requesterUsername: username })
            });
            const data = await res.json();
            if (res.ok) {
                showToast('Pagamento do sinal confirmado e contrato liberado para assinatura!', 'success');
                await navigateTo(currentView);
            } else {
                showToast('Erro ao confirmar pagamento: ' + (data.error || 'Erro desconhecido'), 'danger');
            }
        } catch (e) {
            console.error("Erro na confirmação manual do PIX:", e);
            showToast('Erro de conexão ao confirmar pagamento.', 'danger');
        }
    }, 'Confirmando...', `confirmPix_${id}`);
};

window.deleteEventConfirm = async (id) => {
    if (!hasPermission('events:delete')) {
        showToast('Você não tem permissão para excluir eventos!', 'danger');
        return;
    }
    const confirmed = await showCustomConfirm(
        'Excluir Evento',
        'Tem certeza de que deseja excluir este evento? Esta ação excluirá permanentemente o cadastro e sua escala.',
        'trash-2'
    );
    if (!confirmed) return;

    try {
        await StorageManager.deleteEvent(id);
        showToast('Evento removido com sucesso.', 'info');
        await renderEventsList();
        if (currentView === 'calendar') {
            await renderCalendar();
        }
    } catch (e) {
        console.error("Erro ao excluir evento:", e);
        showToast('Erro ao excluir evento.', 'danger');
    }
};

window.openScaleForEvent = (id) => {
    activeScalingEventId = id;
    navigateTo('scheduler');
};

// --- 👥 RENDER 4: STAFF / EQUIPE ---
window.allEmployeesList = [];

async function renderStaffList() {
    const searchInput = document.getElementById('staff-search-input');
    if (searchInput) searchInput.value = '';

    const employees = await StorageManager.getEmployees();
    window.allEmployeesList = employees;

    renderFilteredStaffList(employees);
}

window.filterStaffList = () => {
    const searchInput = document.getElementById('staff-search-input');
    if (!searchInput) return;
    const term = searchInput.value.toLowerCase().trim();

    if (!term) {
        renderFilteredStaffList(window.allEmployeesList);
        return;
    }

    const filtered = window.allEmployeesList.filter(emp => {
        const nameMatch = (emp.name || '').toLowerCase().includes(term);
        const phoneMatch = (emp.phone || '').includes(term);
        return nameMatch || phoneMatch;
    });

    renderFilteredStaffList(filtered);
};

window.staffCurrentPage = 1;

function renderFilteredStaffList(employeesList) {
    const grid = document.getElementById('staff-cards-grid');
    const paginationContainer = document.getElementById('staff-pagination');
    if (!grid) return;
    grid.innerHTML = '';
    if (paginationContainer) paginationContainer.innerHTML = '';

    if (employeesList.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: span 3; text-align:center; padding: 40px; background:var(--bg-panel); border-radius:var(--border-radius-lg); border:1px solid var(--border-glass);">
                <i data-lucide="users" style="width:52px; height:52px; color:var(--text-muted); margin-bottom:12px;"></i>
                <h3 style="color:var(--text-pure)">Nenhum colaborador localizado</h3>
                <p style="color:var(--text-secondary); font-size:13px; margin-top:4px;">Ajuste sua busca ou adicione um novo cadastro.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    // Sort: active (1) first, inactive (0) last. If same active status, sort by starred desc, then by name asc.
    const sortedList = [...employeesList].sort((a, b) => {
        const aActive = (a.active === 0 || a.active === false || a.active === '0') ? 0 : 1;
        const bActive = (b.active === 0 || b.active === false || b.active === '0') ? 0 : 1;
        if (aActive !== bActive) {
            return bActive - aActive; // 1 (active) before 0 (inactive)
        }
        const aStarred = a.starred ? 1 : 0;
        const bStarred = b.starred ? 1 : 0;
        if (aStarred !== bStarred) {
            return bStarred - aStarred;
        }
        return (a.name || '').localeCompare(b.name || '');
    });

    const ITEMS_PER_PAGE = 12;
    const totalPages = Math.ceil(sortedList.length / ITEMS_PER_PAGE);
    
    if (window.staffCurrentPage > totalPages && totalPages > 0) window.staffCurrentPage = totalPages;
    if (window.staffCurrentPage < 1) window.staffCurrentPage = 1;

    const startIndex = (window.staffCurrentPage - 1) * ITEMS_PER_PAGE;
    const paginatedStaff = sortedList.slice(startIndex, startIndex + ITEMS_PER_PAGE);

    paginatedStaff.forEach(emp => {
        let roleBadge = '';
        const rolesList = emp.role === 'both' ? ['forneiro', 'garcom'] : (emp.role || '').split(',');
        rolesList.forEach(r => {
            if (r === 'forneiro') roleBadge += '<span class="badge badge-forneiro" style="margin-right:4px; margin-bottom:4px;">Forneiro</span>';
            else if (r === 'garcom') roleBadge += '<span class="badge badge-garcom" style="margin-right:4px; margin-bottom:4px;">Garçom</span>';
            else if (r === 'garcom_bebida') roleBadge += '<span class="badge badge-scaled" style="background:rgba(59,130,246,0.15); color:#60a5fa; border:1px solid rgba(59,130,246,0.3); margin-right:4px; margin-bottom:4px;">Garçom Bebida</span>';
            else if (r === 'copeira') roleBadge += '<span class="badge badge-scaled" style="background:rgba(236,72,153,0.15); color:#f472b6; border:1px solid rgba(236,72,153,0.3); margin-right:4px; margin-bottom:4px;">Copeira</span>';
            else if (r === 'motorista') roleBadge += '<span class="badge" style="background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); margin-right:4px; margin-bottom:4px;">🚗 Motorista</span>';
        });
        if (!roleBadge) {
            roleBadge = '<span class="badge badge-both" style="margin-bottom:4px;">Sem Função</span>';
        }

        let contractBadge = emp.contract === 'freelancer'
            ? '<span class="badge badge-freelancer">Freelancer</span>'
            : '<span class="badge badge-clt">Registrado CLT</span>';

        const isActive = emp.active !== 0 && emp.active !== false && emp.active !== '0';
        let statusBadge = isActive
            ? '<span class="badge" style="background:rgba(34,197,94,0.15); color:#22c55e; border:1px solid rgba(34,197,94,0.3); margin-bottom:4px;">Ativo</span>'
            : '<span class="badge" style="background:rgba(239,68,68,0.15); color:#ef4444; border:1px solid rgba(239,68,68,0.3); margin-bottom:4px;">Inativo</span>';

        const card = document.createElement('div');
        card.className = 'glass-card';
        if (!isActive) {
            card.style.opacity = '0.55';
            card.style.filter = 'grayscale(30%)';
        }

        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; width: 100%;">
                <div style="display:flex; align-items:center; gap:12px; flex-grow: 1;">
                    <div class="avatar-wrapper" style="width:36px; height:36px; font-size:14px;">
                        ${emp.name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase()}
                    </div>
                    <div>
                        <h4 style="font-family:var(--font-heading); font-size:14px; font-weight:700; color:var(--text-pure);">${emp.name}</h4>
                        <span style="font-size:11px; color:var(--text-muted);">Diária Base: R$ ${parseFloat(emp.rate).toLocaleString('pt-BR')}</span>
                    </div>
                </div>
                <button class="star-btn" onclick="toggleStaffStar('${emp.id}')" style="background:none; border:none; cursor:pointer; padding:6px; margin:-6px -6px 0 0; display:flex; align-items:center; justify-content:center; border-radius:50%; transition:all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.05)'" onmouseout="this.style.background='none'">
                    <i data-lucide="star" style="width:18px; height:18px; fill:${emp.starred ? '#fbbf24' : 'none'}; color:${emp.starred ? '#fbbf24' : 'var(--text-muted)'};"></i>
                </button>
            </div>

            <div style="display:flex; gap:8px; margin-bottom:14px; flex-wrap:wrap;">
                ${roleBadge}
                ${contractBadge}
                ${statusBadge}
            </div>

            <div style="border-top: 1px solid var(--border-glass); padding-top:12px; margin-bottom:16px; display:flex; flex-direction:column; gap:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:12px; color:var(--text-muted);">WhatsApp:</span>
                    <a href="https://wa.me/55${emp.phone}" target="_blank" style="font-size:12px; color:var(--primary-green-glow); text-decoration:none; font-weight:600; display:flex; align-items:center; gap:4px;">
                        <i data-lucide="message-square" style="width:14px;"></i> Iniciar Conversa
                    </a>
                </div>
                
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:12px; color:var(--text-muted); margin-top:2px;">PIX (${emp.pixType}):</span>
                    
                    <div class="pix-container" onclick="copyPixKey('${emp.pixKey}', this)">
                        <span class="pix-key-text">${emp.pixKey}</span>
                        <button class="pix-btn"><i data-lucide="copy" style="width:14px;"></i></button>
                    </div>
                </div>
            </div>

            <div style="display:flex; gap:10px; border-top:1px solid var(--border-glass); padding-top:12px;">
                ${hasPermission('staff:write') ? `
                <button class="btn btn-secondary btn-sm" style="flex-grow:1;" onclick="openStaffModal('${emp.id}')">
                    <i data-lucide="edit-2"></i> Editar
                </button>
                ` : ''}
                ${hasPermission('staff:delete') ? `
                <button class="btn btn-danger btn-sm" style="padding: 6px 10px;" onclick="deleteStaffConfirm('${emp.id}')">
                    <i data-lucide="trash-2"></i>
                </button>
                ` : ''}
            </div>
        `;
        grid.appendChild(card);
    });

    if (paginationContainer && totalPages > 1) {
        let paginationHtml = '';
        
        // Previous Button
        paginationHtml += `<button class="btn btn-secondary btn-sm" ${window.staffCurrentPage === 1 ? 'disabled' : ''} onclick="window.staffCurrentPage--; filterStaffList()"><i data-lucide="chevron-left"></i></button>`;
        
        // Page numbers
        for (let i = 1; i <= totalPages; i++) {
            if (i === window.staffCurrentPage) {
                paginationHtml += `<button class="btn btn-primary btn-sm">${i}</button>`;
            } else {
                paginationHtml += `<button class="btn btn-secondary btn-sm" onclick="window.staffCurrentPage = ${i}; filterStaffList()">${i}</button>`;
            }
        }
        
        // Next Button
        paginationHtml += `<button class="btn btn-secondary btn-sm" ${window.staffCurrentPage === totalPages ? 'disabled' : ''} onclick="window.staffCurrentPage++; filterStaffList()"><i data-lucide="chevron-right"></i></button>`;
        
        paginationContainer.innerHTML = paginationHtml;
    }

    lucide.createIcons();
}

window.deleteStaffConfirm = async (id) => {
    if (!hasPermission('staff:delete')) {
        showToast('Você não tem permissão para excluir colaboradores!', 'danger');
        return;
    }
    const confirmed = await showCustomConfirm('Excluir Colaborador', 'Deseja mesmo excluir permanentemente o cadastro do colaborador no banco?', 'trash-2');
    if (confirmed) {
        const res = await StorageManager.deleteEmployee(id);
        if (res && res.error) {
            showToast(res.error, 'danger');
        } else if (res && res.success) {
            showToast('Colaborador excluído com sucesso.', 'info');
            await renderStaffList();
        } else {
            showToast('Erro ao excluir colaborador.', 'danger');
        }
    }
};

// --- ⚖️ RENDER 5: SCHEDULER (ESCALE ENGINE) ---
async function renderScheduler() {
    const rawEvents = await StorageManager.getEvents();
    const events = rawEvents.filter(e => e.status !== 'canceled');

    // Sort events by date ascending
    const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));

    const select = document.getElementById('scheduler-event-select');

    // Function to get weekday name in Portuguese
    const getWeekdayName = (dateStr) => {
        const date = new Date(dateStr + 'T00:00:00');
        const weekdays = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
        return weekdays[date.getDay()];
    };

    const getShortWeekdayName = (dateStr) => {
        const date = new Date(dateStr + 'T00:00:00');
        const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
        return weekdays[date.getDay()];
    };

    // Populate select dropdown
    select.innerHTML = '<option value="">-- Escolha da lista geral --</option>';
    sortedEvents.forEach(evt => {
        const opt = document.createElement('option');
        opt.value = evt.id;

        // Format date to DD/MM/YYYY
        const dateParts = evt.date.split('-');
        const dateFormatted = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : evt.date;
        const weekday = getWeekdayName(evt.date);

        opt.textContent = `${dateFormatted} (${weekday}) - ${evt.clientName}`;
        if (evt.id === activeScalingEventId) {
            opt.selected = true;
        }
        select.appendChild(opt);
    });

    // Populate weekly horizontal card selector
    const weeklyCardsContainer = document.getElementById('scheduler-weekly-cards-container');
    if (weeklyCardsContainer) {
        weeklyCardsContainer.innerHTML = '';

        // Filter events from 2 days ago onwards to plan scales
        const twoDaysAgo = new Date();
        twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
        const twoDaysAgoStr = twoDaysAgo.toLocaleDateString('en-CA');

        const upcomingEvents = sortedEvents.filter(e => e.date >= twoDaysAgoStr && e.status !== 'completed');

        if (upcomingEvents.length === 0) {
            weeklyCardsContainer.innerHTML = `
                <div style="font-size: 12px; color: var(--text-muted); font-style: italic; padding: 12px 0;">
                    Nenhum evento agendado para esta semana.
                </div>
            `;
        } else {
            // Get scales data to know completed status
            const allScales = await StorageManager.getScales();

            upcomingEvents.forEach(evt => {
                const card = document.createElement('div');
                card.className = `scheduler-weekly-card ${evt.id === activeScalingEventId ? 'active' : ''}`;
                card.setAttribute('data-event-id', evt.id);

                const weekday = getWeekdayName(evt.date);
                const shortWeekday = getShortWeekdayName(evt.date);

                // Color code the day badge
                let weekdayClass = 'weekday-other';
                if (weekday.toLowerCase().startsWith('sexta')) weekdayClass = 'weekday-sexta';
                else if (weekday.toLowerCase().startsWith('sáb')) weekdayClass = 'weekday-sabado';
                else if (weekday.toLowerCase().startsWith('dom')) weekdayClass = 'weekday-domingo';

                // Date formatting
                const dateParts = evt.date.split('-');
                const dateFormatted = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : evt.date;

                // Scale status + mini progress bar
                const evtScales = allScales[evt.id] || [];
                const staffCount = evtScales.length;
                const recF = Math.max(1, Math.ceil((parseInt(evt.guests) || 30) / 45));
                const recG = Math.max(1, Math.ceil((parseInt(evt.guests) || 30) / 50));
                const totalRecommended = recF + recG;
                const pct = Math.min(100, Math.round((staffCount / Math.max(1, totalRecommended)) * 100));
                const barColor = pct >= 100 ? 'var(--primary-green-glow)' : (staffCount > 0 ? 'var(--secondary-yellow)' : 'var(--accent-red-glow)');

                let statusHtml = '';
                if (evt.status === 'completed') {
                    statusHtml = `<span style="color: var(--primary-green-glow);"><i data-lucide="check-circle" style="width:11px; height:11px; vertical-align:middle;"></i> Concluído (${staffCount}/${totalRecommended})</span>`;
                } else if (staffCount >= totalRecommended) {
                    statusHtml = `<span style="color: var(--primary-green-glow);"><i data-lucide="check-circle" style="width:11px; height:11px; vertical-align:middle;"></i> Completo (${staffCount}/${totalRecommended})</span>`;
                } else if (staffCount > 0) {
                    statusHtml = `<span style="color: var(--secondary-yellow);"><i data-lucide="users" style="width:11px; height:11px; vertical-align:middle;"></i> Parcial (${staffCount}/${totalRecommended})</span>`;
                } else {
                    statusHtml = `<span style="color: var(--accent-red-glow);"><i data-lucide="alert-triangle" style="width:11px; height:11px; vertical-align:middle;"></i> Pendente (0/${totalRecommended})</span>`;
                }

                card.innerHTML = `
                    <span class="weekly-card-weekday ${weekdayClass}">${weekday}</span>
                    <span class="weekly-card-date">${dateFormatted} • ${shortWeekday} • ${evt.time}</span>
                    <span class="weekly-card-client" title="${evt.clientName}">${evt.clientName}</span>
                    <div class="weekly-card-status">${statusHtml}</div>
                    <div style="width:100%; height:4px; background:rgba(255,255,255,0.08); border-radius:999px; overflow:hidden; margin-top:6px;">
                        <div style="width:${pct}%; height:100%; background:${barColor}; border-radius:999px; transition:width 0.3s ease;"></div>
                    </div>
                `;

                // Handle card click
                card.addEventListener('click', async () => {
                    activeScalingEventId = evt.id;
                    select.value = evt.id; // Sync general select

                    // Toggle active classes on cards
                    document.querySelectorAll('.scheduler-weekly-card').forEach(c => c.classList.remove('active'));
                    card.classList.add('active');

                    await updateSchedulerBody();
                });

                weeklyCardsContainer.appendChild(card);
            });
        }
    }

    // Handle dropdown change selection
    select.onchange = async (e) => {
        activeScalingEventId = e.target.value;

        // Sync card active states
        document.querySelectorAll('.scheduler-weekly-card').forEach(c => {
            if (c.getAttribute('data-event-id') === activeScalingEventId) {
                c.classList.add('active');
            } else {
                c.classList.remove('active');
            }
        });

        await updateSchedulerBody();
    };

    await updateSchedulerBody();
}

async function updateSchedulerBody() {
    const body = document.getElementById('scheduler-active-body');
    const detailBox = document.getElementById('scheduler-event-details');

    if (!activeScalingEventId) {
        body.style.display = 'none';
        detailBox.innerHTML = `
            <div style="text-align:center; padding: 40px; color:var(--text-muted);">
                <i data-lucide="calendar-check" style="width:48px; height:48px; margin-bottom:12px;"></i>
                <p>Selecione um evento no topo para iniciar a escalação dos freelancers no HeidiSQL.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    body.style.display = 'grid';

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === activeScalingEventId);
    if (!evt) return;

    const scales = await StorageManager.getEventScale(evt.id);
    const employees = await StorageManager.getEmployees();

    // 1. Calculate suggested numbers & fulfillment progress
    const recForneiros = Math.max(1, Math.ceil(evt.guests / 45));
    const recGarcons = Math.max(1, Math.ceil(evt.guests / 50));
    const totalRec = recForneiros + recGarcons;
    const filledForneirosCount = scales.filter(s => s.role === 'forneiro').length;
    const filledGarconsCount = scales.filter(s => s.role === 'garcom').length;
    const fulfillmentPct = Math.min(100, Math.round((scales.length / Math.max(1, totalRec)) * 100));
    const fulfillmentColor = fulfillmentPct >= 100 ? 'var(--primary-green-glow)' : (scales.length > 0 ? 'var(--secondary-yellow)' : 'var(--accent-red-glow)');

    // Render details box in style
    detailBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
            <div>
                <h3 style="font-family:var(--font-heading); font-size:20px; font-weight:700; color:var(--text-pure);">${evt.clientName}</h3>
                <span style="font-size:12px; color:var(--text-muted); display:flex; align-items:center; gap:6px; margin-top:4px;">
                    <i data-lucide="map-pin" style="width:14px; color:var(--accent-red-glow);"></i> ${evt.location}
                </span>
            </div>
            <span class="badge ${evt.status === 'completed' ? 'badge-completed' : 'badge-scaled'}">
                ${evt.status === 'pending' ? 'Escala Pendente' : (evt.status === 'completed' ? 'Concluído' : 'Escalado')}
            </span>
        </div>

        <div style="margin-top:16px; display:grid; grid-template-columns: repeat(4, 1fr); gap:16px; border-top:1px solid var(--border-glass); padding-top:16px;">
            <div>
                <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase;">Data e Horário</span>
                <p style="font-size:13px; font-weight:600; color:var(--text-pure); margin-top:4px;">${new Date(evt.date + 'T00:00:00').toLocaleDateString('pt-BR')} às ${evt.time}</p>
            </div>
            <div>
                <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase;">Chegada da Equipe</span>
                <p style="font-size:13px; font-weight:600; color:var(--primary-green-glow); margin-top:4px;">${getArrivalTime(evt.time)}</p>
            </div>
            <div>
                <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase;">Convidados</span>
                <p style="font-size:13px; font-weight:600; color:var(--text-pure); margin-top:4px;">${evt.guests} pessoas</p>
            </div>
            <div>
                <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase;">Recomendação Mínima</span>
                <p style="font-size:13px; font-weight:600; color:var(--secondary-yellow); margin-top:4px;">
                    ${recForneiros} Forneiro(s) & ${recGarcons} Garçom(ns)
                </p>
            </div>
        </div>

        <div style="margin-top: 16px; padding: 10px 12px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-glass); border-radius: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; margin-bottom: 6px;">
                <span style="color: var(--text-pure); font-weight: 700;">Progresso da Escala (${scales.length}/${totalRec})</span>
                <span style="font-size: 11px; color: var(--text-secondary);">🔥 ${filledForneirosCount}/${recForneiros} · 🍽️ ${filledGarconsCount}/${recGarcons}</span>
            </div>
            <div style="width: 100%; height: 7px; background: rgba(255,255,255,0.08); border-radius: 999px; overflow: hidden;">
                <div style="width: ${fulfillmentPct}%; height: 100%; background: ${fulfillmentColor}; border-radius: 999px; transition: width 0.3s ease;"></div>
            </div>
        </div>

        <div style="margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border-glass); display: flex; flex-direction: column; gap: 10px;">
            <button class="btn btn-primary" onclick="openWhatsAppShareModal('${evt.id}')" style="background: linear-gradient(135deg, #25D366 0%, #128C7E 100%); border: none; width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px 16px; font-size: 13px;">
                <i data-lucide="message-square"></i> Enviar p/ WhatsApp
            </button>
        </div>
    `;

    // 2. Render Slots Roster grid (Forneiros, Garçons & Custom slots)
    const forneirosSlotsGrid = document.getElementById('scheduler-slots-forneiros');
    const garconsSlotsGrid = document.getElementById('scheduler-slots-garcons');
    const othersSlotsGrid = document.getElementById('scheduler-slots-others');

    forneirosSlotsGrid.innerHTML = '';
    garconsSlotsGrid.innerHTML = '';
    othersSlotsGrid.innerHTML = '';

    const currentForneiros = [];
    const currentGarcons = [];
    const currentOthers = [];

    // Categorize scaled staff
    scales.forEach(scaleObj => {
        const emp = employees.find(e => e.id === scaleObj.employeeId);
        if (emp) {
            // Apply scale overrides
            const customEmp = {
                ...emp,
                role: scaleObj.role || emp.role,
                rate: scaleObj.rate !== undefined ? parseFloat(scaleObj.rate) : parseFloat(emp.rate),
                goesWithCargo: scaleObj.goesWithCargo || 0,
                baseArrivalTime: scaleObj.baseArrivalTime || ''
            };
            if (customEmp.role === 'forneiro') currentForneiros.push(customEmp);
            else if (customEmp.role === 'garcom') currentGarcons.push(customEmp);
            else currentOthers.push(customEmp);
        }
    });

    // Tally costs
    let totalScaleCost = 0;
    scales.forEach(scaleObj => {
        totalScaleCost += parseFloat(scaleObj.rate) || 0;
    });
    if (evt.hasFreight === 1 && parseFloat(evt.freightValue || 0) > 0) {
        totalScaleCost += parseFloat(evt.freightValue);
    }

    const profitMargin = evt.price > 0 ? Math.round(((evt.price - totalScaleCost) / evt.price) * 100) : 0;

    // Update scheduler financial indicator
    document.getElementById('scheduler-cost-tally').innerHTML = `
        <div style="font-size:13px; color:var(--text-secondary);">Custo Operacional de Staff: <strong>R$ ${totalScaleCost.toLocaleString('pt-BR')}</strong></div>
        <div style="font-size:13px; color:var(--text-secondary);">Margem Estimada de Lucro: <strong style="color:var(--primary-green-glow);">${profitMargin}%</strong> (Receita: R$ ${parseFloat(evt.price).toLocaleString('pt-BR')})</div>
    `;

    // Render Forneiros Slots
    // By default, render all scaled Forneiros. If 0 are scaled, render exactly 1 vago slot.
    forneirosSlotsGrid.innerHTML = '';
    if (currentForneiros.length === 0) {
        const slot = document.createElement('div');
        slot.className = 'slot-item';
        slot.innerHTML = `
            <div class="slot-info">
                <span class="slot-role" style="color:var(--text-muted);"><i data-lucide="flame" style="width:14px; vertical-align:middle; color:var(--text-muted);"></i> Forneiro #1 (Vago)</span>
                <span class="slot-employee-name">Aguardando escalação...</span>
                ${evt.hasFreight === 1 && parseFloat(evt.freightValue || 0) > 0 ? `<span style="font-size:11px; color:var(--secondary-yellow); display:block; margin-top:2px;"><i data-lucide="truck" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Frete Cobrado: R$ ${parseFloat(evt.freightValue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>` : ''}
            </div>
            <button class="btn btn-primary btn-sm" onclick="openStaffPicker('forneiro')"><i data-lucide="user-plus" style="width: 14px;"></i> Escalar</button>
        `;
        forneirosSlotsGrid.appendChild(slot);
    } else {
        currentForneiros.forEach((emp, i) => {
            const slot = document.createElement('div');
            slot.className = 'slot-item filled';

            let cargoText = '';
            if (emp.goesWithCargo === 1) {
                cargoText = `<span style="font-size:11px; color:var(--primary-green-glow); display:block; margin-top:2px;"><i data-lucide="truck" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Vai c/ carga - Chegada na base: <strong>${emp.baseArrivalTime}</strong></span>`;
            } else {
                cargoText = `<span style="font-size:11px; color:var(--text-muted); display:block; margin-top:2px;"><i data-lucide="map-pin" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Chegada no local: <strong>${getArrivalTime(evt.time)}</strong></span>`;
            }

            slot.innerHTML = `
                <div class="slot-info">
                    <span class="slot-role"><i data-lucide="flame" style="width:14px; vertical-align:middle; color:var(--accent-red-glow);"></i> Forneiro #${i + 1}</span>
                    <span class="slot-employee-name">${emp.name} (R$ ${parseFloat(emp.rate).toLocaleString('pt-BR')})</span>
                    ${cargoText}
                    ${evt.hasFreight === 1 && parseFloat(evt.freightValue || 0) > 0 ? `<span style="font-size:11px; color:var(--secondary-yellow); display:block; margin-top:2px;"><i data-lucide="truck" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Frete Cobrado: R$ ${parseFloat(evt.freightValue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>` : ''}
                </div>
                <div class="slot-action" style="display:flex; gap:6px;">
                    <button class="btn btn-secondary btn-sm" style="padding: 4px 8px;" onclick="editScaleAssignmentModal('${evt.id}', '${emp.id}', '${emp.role}', ${emp.rate})" title="Editar Escala"><i data-lucide="edit-2" style="width:12px; height:12px;"></i></button>
                    <button class="btn btn-danger btn-sm" style="padding: 4px 8px;" onclick="removeEmployeeFromScale('${evt.id}', '${emp.id}')">Remover</button>
                </div>
            `;
            forneirosSlotsGrid.appendChild(slot);
        });
    }

    // Render Garçons Slots
    // By default, render all scaled Garçons. If 0 are scaled, render exactly 1 vago slot.
    garconsSlotsGrid.innerHTML = '';
    if (currentGarcons.length === 0) {
        const slot = document.createElement('div');
        slot.className = 'slot-item';
        slot.innerHTML = `
            <div class="slot-info">
                <span class="slot-role" style="color:var(--text-muted);"><i data-lucide="award" style="width:14px; vertical-align:middle; color:var(--text-muted);"></i> Garçom #1 (Vago)</span>
                <span class="slot-employee-name">Aguardando escalação...</span>
            </div>
            <button class="btn btn-primary btn-sm" onclick="openStaffPicker('garcom')"><i data-lucide="user-plus" style="width: 14px;"></i> Escalar</button>
        `;
        garconsSlotsGrid.appendChild(slot);
    } else {
        currentGarcons.forEach((emp, i) => {
            const slot = document.createElement('div');
            slot.className = 'slot-item filled';

            let cargoText = '';
            if (emp.goesWithCargo === 1) {
                cargoText = `<span style="font-size:11px; color:var(--primary-green-glow); display:block; margin-top:2px;"><i data-lucide="truck" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Vai c/ carga - Chegada na base: <strong>${emp.baseArrivalTime}</strong></span>`;
            } else {
                cargoText = `<span style="font-size:11px; color:var(--text-muted); display:block; margin-top:2px;"><i data-lucide="map-pin" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Chegada no local: <strong>${getArrivalTime(evt.time)}</strong></span>`;
            }

            slot.innerHTML = `
                <div class="slot-info">
                    <span class="slot-role"><i data-lucide="award" style="width:14px; vertical-align:middle; color:var(--primary-green-glow);"></i> Garçom #${i + 1}</span>
                    <span class="slot-employee-name">${emp.name} (R$ ${parseFloat(emp.rate).toLocaleString('pt-BR')})</span>
                    ${cargoText}
                </div>
                <div class="slot-action" style="display:flex; gap:6px;">
                    <button class="btn btn-secondary btn-sm" style="padding: 4px 8px;" onclick="editScaleAssignmentModal('${evt.id}', '${emp.id}', '${emp.role}', ${emp.rate})" title="Editar Escala"><i data-lucide="edit-2" style="width:12px; height:12px;"></i></button>
                    <button class="btn btn-danger btn-sm" style="padding: 4px 8px;" onclick="removeEmployeeFromScale('${evt.id}', '${emp.id}')">Remover</button>
                </div>
            `;
            garconsSlotsGrid.appendChild(slot);
        });
    }

    // Render Others Slots (Copa & Bebidas)
    othersSlotsGrid.innerHTML = '';
    if (currentOthers.length === 0) {
        othersSlotsGrid.innerHTML = `
            <div style="font-size:12px; color:var(--text-muted); font-style:italic; padding: 10px 0;">
                Nenhum cargo de apoio (Garçom de Bebida, Copeira) escalado neste evento.
            </div>
        `;
    } else {
        currentOthers.forEach((emp, i) => {
            const slot = document.createElement('div');
            slot.className = 'slot-item filled';

            let cargoText = '';
            if (emp.goesWithCargo === 1) {
                cargoText = `<span style="font-size:11px; color:var(--primary-green-glow); display:block; margin-top:2px;"><i data-lucide="truck" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Vai c/ carga - Chegada na base: <strong>${emp.baseArrivalTime}</strong></span>`;
            } else {
                cargoText = `<span style="font-size:11px; color:var(--text-muted); display:block; margin-top:2px;"><i data-lucide="map-pin" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Chegada no local: <strong>${getArrivalTime(evt.time)}</strong></span>`;
            }

            let roleLabel = emp.role === 'garcom_bebida' ? 'Garçom de Bebida' : (emp.role === 'copeira' ? 'Copeira' : emp.role);
            let roleIcon = emp.role === 'garcom_bebida' ? 'glass-water' : 'chef-hat';

            slot.innerHTML = `
                <div class="slot-info">
                    <span class="slot-role"><i data-lucide="${roleIcon}" style="width:14px; vertical-align:middle; color:var(--secondary-yellow);"></i> ${roleLabel}</span>
                    <span class="slot-employee-name">${emp.name} (R$ ${parseFloat(emp.rate).toLocaleString('pt-BR')})</span>
                    ${cargoText}
                </div>
                <div class="slot-action" style="display:flex; gap:6px;">
                    <button class="btn btn-secondary btn-sm" style="padding: 4px 8px;" onclick="editScaleAssignmentModal('${evt.id}', '${emp.id}', '${emp.role}', ${emp.rate})" title="Editar Escala"><i data-lucide="edit-2" style="width:12px; height:12px;"></i></button>
                    <button class="btn btn-danger btn-sm" style="padding: 4px 8px;" onclick="removeEmployeeFromScale('${evt.id}', '${emp.id}')">Remover</button>
                </div>
            `;
            othersSlotsGrid.appendChild(slot);
        });
    }

    lucide.createIcons();
}

// --- 👥 SLOT PICKER & DYNAMIC SCALE LOGIC ---
window.openStaffPicker = async (role) => {
    const modal = document.getElementById('modal-staff-picker');
    document.getElementById('picker-event-id').value = activeScalingEventId;

    const roleContainer = document.getElementById('picker-role-container');
    const roleSelect = document.getElementById('picker-role-assigned');
    const title = document.getElementById('staff-picker-title');

    if (role === 'dynamic_support') {
        title.textContent = 'Adicionar Função de Apoio Extra';
        roleContainer.style.display = 'block';
        roleSelect.value = 'garcom_bebida';
    } else {
        title.textContent = role === 'forneiro' ? 'Escalar Forneiro' : 'Escalar Garçom';
        roleContainer.style.display = 'none';
        roleSelect.value = role;
    }

    const goesWithCargoCheckbox = document.getElementById('picker-goes-with-cargo');
    const baseArrivalTimeInput = document.getElementById('picker-base-arrival-time');
    const baseArrivalWrapper = document.getElementById('picker-base-arrival-wrapper');

    goesWithCargoCheckbox.checked = false;
    baseArrivalTimeInput.value = '';
    baseArrivalWrapper.style.display = 'none';

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === activeScalingEventId);
    const eventTime = evt ? evt.time : '12:00';

    goesWithCargoCheckbox.onchange = () => {
        if (goesWithCargoCheckbox.checked) {
            baseArrivalWrapper.style.display = 'block';
            if (!baseArrivalTimeInput.value) {
                baseArrivalTimeInput.value = getBaseArrivalTimeDefault(eventTime);
            }
        } else {
            baseArrivalWrapper.style.display = 'none';
        }
    };

    await filterPickerEmployees();

    modal.classList.add('active');
    lucide.createIcons();
};

window.pickerCandidates = [];

window.filterPickerEmployees = async () => {
    const eventId = document.getElementById('picker-event-id').value;
    const role = document.getElementById('picker-role-assigned').value;

    // Clear search filter input
    const searchInput = document.getElementById('picker-search-input');
    if (searchInput) searchInput.value = '';

    // Reset selected value
    document.getElementById('picker-employee-select').value = '';
    document.getElementById('picker-custom-rate').value = '';

    const employees = await StorageManager.getEmployees();
    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    if (!evt) return;

    const scales = await StorageManager.getEventScale(eventId);
    const allScales = await StorageManager.getScales();

    const qualified = employees.filter(emp => {
        if (emp.active === 0) return false;

        // Match capabilities comma list
        const rolesList = emp.role === 'both' ? ['forneiro', 'garcom'] : (emp.role || '').split(',');
        if (!rolesList.includes(role)) return false;

        // Skip already scaled
        if (scales.some(s => s.employeeId === emp.id)) return false;

        return true;
    });

    const evtDateStr = evt.date ? evt.date.substring(0, 10) : '';
    const evtIsLunch = evt.time < '16:00';

    window.pickerCandidates = qualified.map(emp => {
        // DB Conflict checking
        let conflict = null;
        for (const otherEvt of events) {
            if (otherEvt.id === eventId) continue;
            if (otherEvt.date === evt.date && (otherEvt.status === 'scaled' || otherEvt.status === 'completed')) {
                const oScale = allScales[otherEvt.id] || [];
                if (oScale.some(s => s.employeeId === emp.id)) {
                    conflict = otherEvt;
                    break;
                }
            }
        }

        let isUnavailable = false;
        let unavailabilityReason = '';
        let partialBadge = '';

        if (Array.isArray(emp.unavailableDates)) {
            const item = emp.unavailableDates.find(u => {
                const d = typeof u === 'string' ? u : u.date;
                return d === evtDateStr;
            });

            if (item) {
                if (typeof item === 'string') {
                    isUnavailable = true;
                    unavailabilityReason = '⛔ Indisponível nesta data (Dia Todo)';
                } else {
                    const period = item.period || 'full_day';

                    if (period === 'full_day') {
                        isUnavailable = true;
                        unavailabilityReason = '⛔ Indisponível nesta data (Dia Todo)';
                    } else if (period === 'lunch') {
                        if (evtIsLunch) {
                            isUnavailable = true;
                            unavailabilityReason = '⛔ Indisponível no período do Almoço';
                        } else {
                            partialBadge = '☀️ Indisponível no Almoço (Liberado no Jantar)';
                        }
                    } else if (period === 'dinner') {
                        if (!evtIsLunch) {
                            isUnavailable = true;
                            unavailabilityReason = '⛔ Indisponível no período da Noite';
                        } else {
                            partialBadge = '🌙 Indisponível à Noite (Liberado no Almoço)';
                        }
                    } else if (period === 'available_until') {
                        const limitTime = item.startTime || '17:00';
                        const teamArrival = getArrivalTime(evt.time) || evt.time;
                        if (teamArrival > limitTime || evt.time > limitTime) {
                            isUnavailable = true;
                            unavailabilityReason = `⛔ Disponível apenas até às ${limitTime}`;
                        } else {
                            partialBadge = `⏰ Disponível até às ${limitTime}`;
                        }
                    }
                    if (item.notes) {
                        if (unavailabilityReason) unavailabilityReason += ` (${item.notes})`;
                        else if (partialBadge) partialBadge += ` (${item.notes})`;
                    }
                }
            }
        }

        return {
            ...emp,
            conflict,
            isUnavailable,
            unavailabilityReason,
            partialBadge
        };
    });

    // Priority sorting: Available -> Conflict -> Unavailable
    window.pickerCandidates.sort((a, b) => {
        if (a.isUnavailable && !b.isUnavailable) return 1;
        if (!a.isUnavailable && b.isUnavailable) return -1;
        if (a.isUnavailable && b.isUnavailable) return a.name.localeCompare(b.name);

        const aConflict = !!a.conflict;
        const bConflict = !!b.conflict;
        if (aConflict && !bConflict) return 1;
        if (!aConflict && bConflict) return -1;

        if (a.starred && !b.starred) return -1;
        if (!a.starred && b.starred) return 1;

        return a.name.localeCompare(b.name);
    });

    renderPickerCandidates();
};

window.renderPickerCandidates = (searchTerm = '') => {
    const container = document.getElementById('picker-candidates-container');
    container.innerHTML = '';

    const term = searchTerm.toLowerCase().trim();
    const filtered = window.pickerCandidates.filter(c => c.name.toLowerCase().includes(term));

    if (filtered.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding: 25px; color:var(--text-muted); font-size:13px;">
                <i data-lucide="info" style="width:20px; height:20px; margin-bottom:6px; display:inline-block;"></i>
                <p>Nenhum colaborador livre localizado para a busca.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    const selectedId = document.getElementById('picker-employee-select').value;

    filtered.forEach(emp => {
        const div = document.createElement('div');
        div.className = `picker-candidate-card`;

        // Premium styles
        div.style.display = 'flex';
        div.style.justify = 'space-between';
        div.style.alignItems = 'center';
        div.style.padding = '10px 14px';
        div.style.margin = '4px 0';
        div.style.borderRadius = '8px';
        div.style.transition = 'all 0.15s ease';

        if (emp.isUnavailable) {
            // Block styling
            div.style.cursor = 'not-allowed';
            div.style.opacity = '0.45';
            div.style.border = '1px dashed rgba(239, 68, 68, 0.3)';
            div.style.background = 'rgba(239, 68, 68, 0.03)';
            div.style.boxShadow = 'none';
        } else {
            div.style.cursor = 'pointer';
            div.style.border = selectedId === emp.id
                ? '1.5px solid var(--primary-green-glow)'
                : '1px solid var(--border-glass)';
            div.style.background = selectedId === emp.id
                ? 'rgba(39, 174, 96, 0.12)'
                : 'rgba(255, 255, 255, 0.03)';
            div.style.boxShadow = selectedId === emp.id ? 'var(--glow-green)' : 'none';

            // Hover dynamics
            div.onmouseover = () => {
                if (selectedId !== emp.id) {
                    div.style.background = 'rgba(255, 255, 255, 0.08)';
                    div.style.borderColor = 'var(--border-glass-hover)';
                }
            };
            div.onmouseout = () => {
                if (selectedId !== emp.id) {
                    div.style.background = 'rgba(255, 255, 255, 0.03)';
                    div.style.borderColor = 'var(--border-glass)';
                }
            };

            div.onclick = () => {
                selectPickerCandidate(emp.id, emp.rate);
            };
        }

        let statusHtml = '';
        if (emp.isUnavailable) {
            statusHtml = `
                <div style="font-size:11px; color:#e74c3c; font-weight:700; margin-top:2px; display:flex; align-items:center; gap:4px;">
                    ${emp.unavailabilityReason || '⛔ Indisponível nesta data'}
                </div>
            `;
        } else if (emp.conflict) {
            statusHtml = `
                <div style="font-size:11px; color:#e74c3c; font-weight:700; margin-top:2px; display:flex; align-items:center; gap:4px;">
                    ⚠️ Conflito em "${emp.conflict.clientName}"
                </div>
            `;
        } else if (emp.partialBadge) {
            statusHtml = `
                <div style="font-size:11px; color:#fbbf24; font-weight:600; margin-top:2px; display:flex; align-items:center; gap:4px;">
                    ${emp.partialBadge}
                </div>
            `;
        }

        let selectLabel = '';
        if (emp.isUnavailable) {
            selectLabel = '<span class="badge" style="font-size:10px; background:rgba(239,68,68,0.1); color:#f87171; border:1px solid rgba(239,68,68,0.25); padding: 4px 8px;">Bloqueado</span>';
        } else {
            selectLabel = selectedId === emp.id
                ? '<span class="badge badge-scaled" style="font-size:10px; padding: 4px 8px;">Selecionado ✓</span>'
                : '<span class="badge badge-pending" style="font-size:10px; background:rgba(255,255,255,0.05); color:var(--text-secondary); padding: 4px 8px;">Selecionar</span>';
        }

        const starHtml = emp.starred
            ? `<i data-lucide="star" style="width:13.5px; height:13.5px; fill:#fbbf24; color:#fbbf24; display:inline-block; vertical-align:middle; margin-left:5px;"></i>`
            : '';

        div.innerHTML = `
            <div>
                <strong style="color: var(--text-pure); font-size: 13.5px; display: inline-flex; align-items: center; gap: 2px;">
                    ${emp.name} ${starHtml}
                </strong>
                <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-top: 2px;">
                    ${emp.contract === 'freelancer' ? 'Freelancer' : 'CLT'} • Diária Base: R$ ${parseFloat(emp.rate).toLocaleString('pt-BR')}
                </div>
                ${statusHtml}
            </div>
            <div>
                ${selectLabel}
            </div>
        `;

        container.appendChild(div);
    });

    lucide.createIcons();
};

window.selectPickerCandidate = (empId, rate) => {
    const hiddenInput = document.getElementById('picker-employee-select');
    hiddenInput.value = empId;

    // Auto populate rate input
    const rateInput = document.getElementById('picker-custom-rate');
    rateInput.value = rate;

    // Re-render candidates list to highlight select states!
    const searchVal = document.getElementById('picker-search-input').value;
    renderPickerCandidates(searchVal);
};

window.submitStaffPicker = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
        const eventId = document.getElementById('picker-event-id').value;
        const employeeId = document.getElementById('picker-employee-select').value;
        const role = document.getElementById('picker-role-assigned').value;
        const rate = document.getElementById('picker-custom-rate').value;
        const goesWithCargo = document.getElementById('picker-goes-with-cargo').checked ? 1 : 0;
        const baseArrivalTime = goesWithCargo ? document.getElementById('picker-base-arrival-time').value : '';

        if (!employeeId) {
            showToast('Por favor, selecione um profissional do banco.', 'danger');
            return;
        }

        const res = await StorageManager.assignStaffToEvent(eventId, employeeId, role, rate, goesWithCargo, baseArrivalTime);
        if (res.success) {
            showToast('Profissional escalado na vaga com sucesso!', 'success');
            closeAllModals();
            await updateSchedulerBody();
        } else {
            showToast(res.message, 'danger');
        }
    }, 'Escalando...', 'submitStaffPicker');
};

window.openAssignModal = async (eventId, employeeId, defaultRole, defaultRate) => {
    const modal = document.getElementById('modal-scale-assign');

    document.getElementById('assign-event-id').value = eventId;
    document.getElementById('assign-employee-id').value = employeeId;

    // Set default role selector value. If role is 'both', map it to 'garcom' as default event role
    const roleSelect = document.getElementById('assign-role');
    roleSelect.value = (defaultRole === 'both' ? 'garcom' : defaultRole);

    document.getElementById('assign-rate').value = defaultRate;

    // Fetch existing scales to see if the user is already scaled and pre-fill cargo details
    const scales = await StorageManager.getEventScale(eventId);
    const existingScale = scales.find(s => s.employeeId === employeeId);

    const goesWithCargoCheckbox = document.getElementById('assign-goes-with-cargo');
    const baseArrivalTimeInput = document.getElementById('assign-base-arrival-time');
    const baseArrivalWrapper = document.getElementById('assign-base-arrival-wrapper');

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    const eventTime = evt ? evt.time : '12:00';

    if (existingScale) {
        goesWithCargoCheckbox.checked = existingScale.goesWithCargo === 1;
        baseArrivalTimeInput.value = existingScale.baseArrivalTime || '';
        baseArrivalWrapper.style.display = existingScale.goesWithCargo === 1 ? 'block' : 'none';
    } else {
        goesWithCargoCheckbox.checked = false;
        baseArrivalTimeInput.value = '';
        baseArrivalWrapper.style.display = 'none';
    }

    // Assign change handler to automatically suggest time
    goesWithCargoCheckbox.onchange = () => {
        if (goesWithCargoCheckbox.checked) {
            baseArrivalWrapper.style.display = 'block';
            if (!baseArrivalTimeInput.value) {
                baseArrivalTimeInput.value = getBaseArrivalTimeDefault(eventTime);
            }
        } else {
            baseArrivalWrapper.style.display = 'none';
        }
    };

    modal.classList.add('active');
    lucide.createIcons();
};

window.editScaleAssignmentModal = (eventId, employeeId, currentRole, currentRate) => {
    window.openAssignModal(eventId, employeeId, currentRole, currentRate);
};

window.submitScaleAssignment = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
        const eventId = document.getElementById('assign-event-id').value;
        const employeeId = document.getElementById('assign-employee-id').value;
        const role = document.getElementById('assign-role').value;
        const rate = document.getElementById('assign-rate').value;
        const goesWithCargo = document.getElementById('assign-goes-with-cargo').checked ? 1 : 0;
        const baseArrivalTime = goesWithCargo ? document.getElementById('assign-base-arrival-time').value : '';

        const res = await StorageManager.assignStaffToEvent(eventId, employeeId, role, rate, goesWithCargo, baseArrivalTime);

        if (res.success) {
            showToast('Escala de colaborador salva com sucesso!', 'success');
            closeAllModals();
            await updateSchedulerBody();
        } else {
            showToast(res.message, 'danger');
        }
    }, 'Salvando...', 'submitScaleAssignment');
};

window.removeEmployeeFromScale = async (eventId, employeeId) => {
    if (!hasPermission('scales:delete') && !hasPermission('scales:write')) {
        showToast('Você não tem permissão para remover colaboradores da escala!', 'danger');
        return;
    }
    const confirmed = await showCustomConfirm(
        'Remover da Escala',
        'Tem certeza de que deseja remover este colaborador da escala do evento?',
        'trash-2'
    );
    if (!confirmed) return;

    const res = await StorageManager.removeStaffFromEvent(eventId, employeeId);
    if (res.success) {
        showToast('Colaborador removido da escala.', 'info');
        await updateSchedulerBody();
    }
};

// --- 💰 RENDER 6: FINANCIALS (ACERTO FREELANCERS) ---
async function renderFinancials() {
    const events = await StorageManager.getEvents();
    const employees = await StorageManager.getEmployees();
    const scales = await StorageManager.getScales();
    const payments = await StorageManager.getPayments();

    const dateInput = document.getElementById('financial-date-select');
    let targetDateStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD

    if (dateInput) {
        if (!dateInput.value) {
            dateInput.value = targetDateStr;
        } else {
            targetDateStr = dateInput.value;
        }
    }

    const dateParts = targetDateStr.split('-');
    const formattedDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : targetDateStr;

    // Filter events: only active/completed events of the target day
    const completedEvents = events.filter(e => e.date === targetDateStr && e.status !== 'canceled');

    // Populate Freelancer diárias list
    const tableBody = document.getElementById('financials-payment-list');
    if (tableBody) {
        tableBody.innerHTML = '';

        if (completedEvents.length === 0) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align:center; padding: 40px; color:var(--text-muted);">
                        <i data-lucide="dollar-sign" style="width:36px; height:36px; margin-bottom:8px;"></i>
                        <p>Nenhum evento programado ou concluído para o dia ${formattedDate}.</p>
                    </td>
                </tr>
            `;
            lucide.createIcons();
            return;
        }

        completedEvents.forEach(evt => {
            const staffAssignments = scales[evt.id] || [];
            if (staffAssignments.length === 0) {
                const tr = document.createElement('tr');
                tr.className = 'no-staff-row';
                tr.innerHTML = `
                    <td class="desktop-event-cell" style="vertical-align: top; border-right: 1px solid var(--border-glass);"><strong style="color:var(--text-pure);">${evt.clientName}</strong><br><span style="font-size:11px; color:var(--text-muted);">${evt.date}</span></td>
                    <td class="mobile-event-cell" style="display: none;">
                        <span class="mobile-label">Evento</span>
                        <div>
                            <strong style="color:var(--text-pure);">${evt.clientName}</strong><br>
                            <span style="font-size:11px; color:var(--text-muted);">${evt.date}</span>
                        </div>
                    </td>
                    <td class="no-staff-date-cell">${evt.date}</td>
                    <td colspan="3" class="no-staff-message-cell" style="color:var(--text-muted); font-size:12px; font-style:italic;">
                        <span class="mobile-label">Equipe</span>
                        <span>Nenhum funcionário foi escalado neste evento concluído.</span>
                    </td>
                `;
                tableBody.appendChild(tr);
                return;
            }

            staffAssignments.forEach((assignment, index) => {
                const empId = assignment.employeeId;
                const emp = employees.find(e => e.id === empId);
                if (!emp) return;

                const customRole = assignment.role || emp.role;
                const customRate = assignment.rate !== undefined ? parseFloat(assignment.rate) : parseFloat(emp.rate);
                const isPaid = !!payments[`${evt.id}_${empId}`];
                const statusCheckboxId = `chk_pay_${evt.id}_${empId}`;

                const tr = document.createElement('tr');

                // Render client column only on the first row of this event to merge visually
                const clientColumn = index === 0
                    ? `<td rowspan="${staffAssignments.length}" class="desktop-event-cell" style="vertical-align: top; border-right: 1px solid var(--border-glass);"><strong style="color:var(--text-pure);">${evt.clientName}</strong><br><span style="font-size:11px; color:var(--text-muted);">${evt.date}</span></td>`
                    : '';

                let roleLabel = customRole === 'forneiro' ? 'Forneiro'
                    : (customRole === 'garcom' ? 'Garçom'
                        : (customRole === 'garcom_bebida' ? 'Garçom de Bebida'
                            : (customRole === 'copeira' ? 'Copeira' : 'Ambas Funções')));

                let freightInfo = '';
                if (customRole === 'forneiro' && evt.hasFreight === 1 && parseFloat(evt.freightValue || 0) > 0) {
                    freightInfo = `<div style="font-size:11px; color:var(--secondary-yellow); margin-top:2px;"><i data-lucide="truck" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Frete: R$ ${parseFloat(evt.freightValue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>`;
                }

                tr.innerHTML = `
                    ${clientColumn}
                    <td class="mobile-event-cell" style="display: none;">
                        <span class="mobile-label">Evento</span>
                        <div>
                            <strong style="color:var(--text-pure);">${evt.clientName}</strong><br>
                            <span style="font-size:11px; color:var(--text-muted);">${evt.date}</span>
                        </div>
                    </td>
                    <td>
                        <span class="mobile-label">Colaborador</span>
                        <div class="financial-val-wrapper">
                            <strong>${emp.name}</strong><br>
                            <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase;">${roleLabel} • ${emp.contract === 'freelancer' ? 'Free' : 'CLT'}</span>
                            ${freightInfo}
                        </div>
                    </td>
                    <td>
                        <span class="mobile-label">Diária Base</span>
                        <strong class="financial-val-wrapper">R$ ${parseFloat(customRate).toLocaleString('pt-BR')}</strong>
                        ${customRole === 'forneiro' && evt.hasFreight === 1 && parseFloat(evt.freightValue || 0) > 0 ? `
                        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">+ R$ ${parseFloat(evt.freightValue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (Frete)</div>
                        <div style="font-size:12px; color:var(--primary-green-glow); font-weight:700; margin-top:4px;">Total: R$ ${(parseFloat(customRate) + parseFloat(evt.freightValue)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
                        ` : ''}
                    </td>
                    <td>
                        <span class="mobile-label">Chave PIX</span>
                        <div class="pix-container" onclick="copyPixKey('${emp.pixKey}', this)">
                            <span class="pix-key-text">${emp.pixKey}</span>
                            <button class="pix-btn"><i data-lucide="copy" style="width:12px;"></i></button>
                        </div>
                    </td>
                    <td>
                        <span class="mobile-label">Status</span>
                        <label class="btn btn-sm ${isPaid ? 'btn-primary' : 'btn-secondary'}" style="cursor:pointer; display:inline-flex; align-items:center; gap:6px; margin: 0;">
                            <input type="checkbox" id="${statusCheckboxId}" ${isPaid ? 'checked' : ''} style="cursor:pointer;" onchange="togglePaymentStatus('${evt.id}', '${emp.id}', this)">
                            <span>${isPaid ? 'Pago ✅' : 'Pendente ❌'}</span>
                        </label>
                    </td>
                `;

                tableBody.appendChild(tr);
            });
        });
    }

    lucide.createIcons();
}

// --- 💰 RENDER 10: PAYMENTS (RECEBIMENTOS DE CLIENTES) ---
function parsePaymentHistory(evt) {
    if (!evt) return [];
    let history = [];
    if (evt.paymentHistory) {
        if (typeof evt.paymentHistory === 'string') {
            try {
                history = JSON.parse(evt.paymentHistory);
            } catch (e) {
                history = [];
            }
        } else if (Array.isArray(evt.paymentHistory)) {
            history = evt.paymentHistory;
        }
    }

    // Fallback: if no history exists yet but paidAmount > 0, generate initial entry
    if (history.length === 0 && parseFloat(evt.paidAmount || 0) > 0) {
        history = [{
            id: 'pay_init_' + (evt.id || Date.now()),
            date: evt.date || new Date().toLocaleDateString('en-CA'),
            amount: parseFloat(evt.paidAmount),
            method: evt.contractPaymentMethod || 'Pix',
            notes: 'Sinal / Entrada Inicial'
        }];
    }
    return history;
}

async function renderPayments() {
    const events = await StorageManager.getEvents();

    const dateInput = document.getElementById('payments-date-select');
    let targetDateStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD

    if (dateInput) {
        if (!dateInput.value) {
            dateInput.value = targetDateStr;
        } else {
            targetDateStr = dateInput.value;
        }
    }

    const dateParts = targetDateStr.split('-');
    const formattedDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : targetDateStr;

    // Filter events: only active/completed events of the target day
    const completedEvents = events.filter(e => e.date === targetDateStr && e.status !== 'canceled');

    // 1. Calculate KPI summary metrics for selected date
    let totalContracted = 0;
    let totalPaid = 0;

    completedEvents.forEach(evt => {
        const history = parsePaymentHistory(evt);
        const evtPaidSum = history.length > 0
            ? history.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0)
            : parseFloat(evt.paidAmount || 0);

        totalContracted += parseFloat(evt.price || 0);
        totalPaid += evtPaidSum;
    });

    const totalPending = Math.max(0, totalContracted - totalPaid);

    // 2. Populate `#financial-date-kpi` summary container
    const kpiContainer = document.getElementById('financial-date-kpi');
    if (kpiContainer) {
        kpiContainer.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 2px;">
                <span style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 600;">Total Contratado</span>
                <span style="font-size: 15px; font-weight: 800; color: var(--text-pure);">R$ ${totalContracted.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            <div class="kpi-separator" style="width: 1px; background: var(--border-glass); align-self: stretch;"></div>
            <div style="display: flex; flex-direction: column; gap: 2px;">
                <span style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 600;">Total Recebido</span>
                <span style="font-size: 15px; font-weight: 800; color: var(--primary-green-glow);">R$ ${totalPaid.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            <div class="kpi-separator" style="width: 1px; background: var(--border-glass); align-self: stretch;"></div>
            <div style="display: flex; flex-direction: column; gap: 2px;">
                <span style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 600;">Saldo Pendente</span>
                <span style="font-size: 15px; font-weight: 800; color: ${totalPending > 0 ? 'var(--accent-red-glow)' : 'var(--primary-green-glow)'};">R$ ${totalPending.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
        `;
    }

    // 3. Populate Customer received balances list
    const clientsTableBody = document.getElementById('financials-clients-list');
    if (clientsTableBody) {
        clientsTableBody.innerHTML = '';
        if (completedEvents.length === 0) {
            clientsTableBody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align:center; padding: 40px; color:var(--text-muted);">
                        <i data-lucide="banknote" style="width:36px; height:36px; margin-bottom:8px; display:inline-block;"></i>
                        <p>Nenhum recebimento registrado para o dia ${formattedDate}.</p>
                    </td>
                </tr>
            `;
        } else {
            completedEvents.forEach(evt => {
                const history = parsePaymentHistory(evt);
                const currentPaid = history.length > 0
                    ? history.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0)
                    : parseFloat(evt.paidAmount || 0);

                const totalPendingVal = Math.max(0, parseFloat(evt.price) - currentPaid);

                // Status Badge logic
                let statusBadge = '';
                if (totalPendingVal <= 0) {
                    statusBadge = `<span class="badge" style="background: rgba(74, 222, 128, 0.15); color: #4ade80; border: 1px solid rgba(74, 222, 128, 0.3); font-size: 10px; padding: 2px 6px;">🟢 Quitado</span>`;
                } else if (currentPaid > 0) {
                    statusBadge = `<span class="badge" style="background: rgba(250, 204, 21, 0.15); color: #facc15; border: 1px solid rgba(250, 204, 21, 0.3); font-size: 10px; padding: 2px 6px;">🟡 Parcial</span>`;
                } else {
                    statusBadge = `<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3); font-size: 10px; padding: 2px 6px;">🔴 Sem Entrada</span>`;
                }

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="desktop-event-cell">
                        <strong style="color:var(--text-pure);">${evt.clientName}</strong><br>
                        <span style="font-size:11px; color:var(--text-muted);"><i data-lucide="clock" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Chegada: ${getArrivalTime(evt.time)} / Início: ${evt.time} hrs</span>
                    </td>
                    <td class="mobile-event-cell" style="display: none;">
                        <span class="mobile-label">Cliente / Evento</span>
                        <div>
                            <strong style="color:var(--text-pure);">${evt.clientName}</strong><br>
                            <span style="font-size:11px; color:var(--text-muted);"><i data-lucide="clock" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Chegada: ${getArrivalTime(evt.time)} / Início: ${evt.time} hrs</span>
                        </div>
                    </td>
                    <td>
                        <span class="mobile-label">Pacote / Serviço</span>
                        <div class="financial-val-wrapper">
                            <strong>${evt.package}</strong><br>
                            <span style="font-size:11px; color:var(--text-muted);"><i data-lucide="users" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> ${evt.guests} Convidados</span>
                        </div>
                    </td>
                    <td>
                        <span class="mobile-label">Valor Total</span>
                        <strong class="financial-val-wrapper" style="color: var(--text-pure);">R$ ${parseFloat(evt.price).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                    </td>
                    <td>
                        <span class="mobile-label">Valor Recebido (Sinal)</span>
                        <div class="financial-val-wrapper">
                            <strong style="color: var(--primary-green-glow);">R$ ${currentPaid.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong><br>
                            <span style="font-size: 10.5px; color: var(--text-muted);">${history.length} entrada(s)</span>
                        </div>
                    </td>
                    <td>
                        <span class="mobile-label">Saldo Pendente (Falta)</span>
                        <div class="financial-val-wrapper" style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
                            <strong style="color: ${totalPendingVal > 0 ? 'var(--accent-red-glow)' : 'var(--primary-green-glow)'}; font-weight: 700; text-shadow: ${totalPendingVal > 0 ? '0 0 10px rgba(255, 71, 87, 0.15)' : '0 0 10px rgba(46, 213, 115, 0.15)'};">
                                R$ ${totalPendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </strong>
                            ${statusBadge}
                        </div>
                    </td>
                    <td style="text-align: right;">
                        <span class="mobile-label">Ações</span>
                        <button class="btn btn-secondary btn-sm" onclick="openPaymentHistoryModal('${evt.id}')" style="padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px; font-weight: 600;">
                            <i data-lucide="receipt" style="width: 14px; height: 14px;"></i>
                            <span>Entradas (${history.length})</span>
                        </button>
                    </td>
                `;
                clientsTableBody.appendChild(tr);
            });
        }
    }
    lucide.createIcons();
}

window.openPaymentHistoryModal = async (eventId) => {
    const modal = document.getElementById('modal-payment-history');
    if (!modal) return;

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    if (!evt) {
        showToast('Evento não localizado!', 'danger');
        return;
    }

    const history = parsePaymentHistory(evt);
    const totalContracted = parseFloat(evt.price || 0);
    const totalPaid = history.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
    const totalPending = Math.max(0, totalContracted - totalPaid);

    // Populate modal fields
    document.getElementById('pay-history-event-id').value = eventId;
    document.getElementById('pay-history-client').textContent = evt.clientName;
    document.getElementById('pay-history-total').textContent = `R$ ${totalContracted.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    document.getElementById('pay-history-paid').textContent = `R$ ${totalPaid.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    document.getElementById('pay-history-pending').textContent = `R$ ${totalPending.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    // Reset entry form defaults
    document.getElementById('pay-entry-date').value = new Date().toLocaleDateString('en-CA');
    document.getElementById('pay-entry-amount').value = totalPending > 0 ? totalPending : '';
    document.getElementById('pay-entry-notes').value = history.length === 0 ? 'Sinal 20%' : '';
    document.getElementById('pay-entry-method').value = evt.contractPaymentMethod || 'Pix';

    // Render entries list
    renderPaymentHistoryTable(evt, history);

    modal.classList.add('active');
    lucide.createIcons();
};

function renderPaymentHistoryTable(evt, history) {
    const tableBody = document.getElementById('pay-history-list');
    if (!tableBody) return;

    tableBody.innerHTML = '';
    if (history.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">
                    Nenhuma entrada registrada para este evento.
                </td>
            </tr>
        `;
        return;
    }

    const canDeletePayment = hasPermission('payments:delete');

    history.forEach((entry, idx) => {
        const dateParts = (entry.date || '').split('-');
        const formattedDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : (entry.date || '--');
        const amountVal = parseFloat(entry.amount || 0);

        const deleteBtn = canDeletePayment ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="deletePaymentEntry('${evt.id}', '${entry.id || idx}')" style="padding: 4px 8px; color: var(--accent-red-glow);" title="Excluir Entrada">
                <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
            </button>
        ` : '';

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${formattedDate}</strong></td>
            <td><strong style="color: var(--primary-green-glow);">R$ ${amountVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
            <td><span class="badge" style="background: rgba(255,255,255,0.05); font-size: 11px;">${entry.method || 'Pix'}</span></td>
            <td><span style="color: var(--text-secondary); font-style: italic;">${entry.notes || '-'}</span></td>
            <td style="text-align: right;">
                ${deleteBtn}
            </td>
        `;
        tableBody.appendChild(tr);
    });
    lucide.createIcons();
}

window.quickFillRemainingAmount = async () => {
    const eventId = document.getElementById('pay-history-event-id').value;
    if (!eventId) return;

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    if (!evt) return;

    const history = parsePaymentHistory(evt);
    const totalContracted = parseFloat(evt.price || 0);
    const totalPaid = history.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
    const remaining = Math.max(0, totalContracted - totalPaid);

    const amountInput = document.getElementById('pay-entry-amount');
    if (amountInput) {
        amountInput.value = remaining;
    }
};

window.submitNewPaymentEntry = async (e) => {
    e.preventDefault();
    return window.withButtonLock(e, async () => {
    const eventId = document.getElementById('pay-history-event-id').value;
    const date = document.getElementById('pay-entry-date').value;
    const amount = parseFloat(document.getElementById('pay-entry-amount').value) || 0;
    const method = document.getElementById('pay-entry-method').value;
    const notes = document.getElementById('pay-entry-notes').value.trim();

    if (!eventId || amount <= 0 || !date) {
        showToast('Preencha a data e um valor válido.', 'danger');
        return;
    }

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    if (!evt) {
        showToast('Evento não localizado!', 'danger');
        return;
    }

    const history = parsePaymentHistory(evt);
    const newEntry = {
        id: 'pay_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        date: date,
        amount: amount,
        method: method,
        notes: notes,
        createdAt: new Date().toISOString()
    };

    history.push(newEntry);

    const newTotalPaid = history.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

    const updatedData = {
        ...evt,
        paidAmount: newTotalPaid,
        paymentHistory: history
    };

    const res = await StorageManager.updateEvent(eventId, updatedData);
    if (res) {
        showToast(`Entrada de R$ ${amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} adicionada com sucesso! 💰`, 'success');
        await openPaymentHistoryModal(eventId);
        await renderPayments();
    } else {
        showToast('Erro ao registrar entrada.', 'danger');
    }
    }, 'Registrando...', 'submitNewPaymentEntry');
};

window.deletePaymentEntry = async (eventId, entryId) => {
    if (!hasPermission('payments:delete')) {
        showToast('Você não tem permissão para excluir recebimentos de clientes!', 'danger');
        return;
    }

    const confirmed = await showCustomConfirm(
        'Excluir Entrada',
        'Tem certeza de que deseja excluir este lançamento de pagamento?',
        'trash-2'
    );
    if (!confirmed) return;

    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    if (!evt) return;

    let history = parsePaymentHistory(evt);
    history = history.filter((item, idx) => item.id ? item.id !== entryId : idx !== parseInt(entryId, 10));

    const newTotalPaid = history.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

    const updatedData = {
        ...evt,
        paidAmount: newTotalPaid,
        paymentHistory: history
    };

    const res = await StorageManager.updateEvent(eventId, updatedData);
    if (res) {
        showToast('Entrada removida com sucesso.', 'info');
        await openPaymentHistoryModal(eventId);
        await renderPayments();
    } else {
        showToast('Erro ao remover entrada.', 'danger');
    }
};


window.togglePaymentStatus = async (eventId, employeeId, checkboxElement) => {
    const isPaid = checkboxElement.checked;
    await StorageManager.markPaymentStatus(eventId, employeeId, isPaid);

    // Visual update of button style
    const label = checkboxElement.parentElement;
    if (isPaid) {
        label.className = 'btn btn-sm btn-primary';
        label.querySelector('span').textContent = 'Pago ✅';
        showToast('Acerto de pagamento registrado!', 'success');
    } else {
        label.className = 'btn btn-sm btn-secondary';
        label.querySelector('span').textContent = 'Pendente ❌';
        showToast('Pagamento marcado como pendente.', 'info');
    }
};

window.clearDatabase = async () => {
    const confirmed = await showCustomConfirm('ATENÇÃO: Ação Irreversível!', 'Você tem certeza de que deseja apagar permanentemente todos os colaboradores, eventos, escalas e pagamentos do seu banco de dados HeidiSQL?', 'alert-triangle');
    if (confirmed) {
        try {
            const res = await fetch('/api/backup/clear', { method: 'POST' });
            const data = await res.json();
            if (data.success) {
                showToast('Banco de dados completamente zerado e pronto para testes! 🧼', 'info');
                await navigateTo(currentView);
            } else {
                showToast('Erro ao limpar banco de dados: ' + data.error, 'danger');
            }
        } catch (err) {
            showToast('Erro de conexão ao tentar limpar o banco.', 'danger');
        }
    }
};

// --- ⚙️ RENDER 7: SETTINGS (MASTER ADMIN ONLY VIEW) ---
async function renderSettings() {
    const user = window.currentUser ? window.currentUser.username : 'admin';
    document.getElementById('settings-username').value = user;
    document.getElementById('settings-password').value = '';

    // Hide or show company card based on permissions
    const companyCard = document.getElementById('settings-company-card');
    if (companyCard) {
        if (window.currentUser && window.currentUser.username === 'admin') {
            companyCard.style.display = 'block';
            document.getElementById('company-name-input').value = window.companyConfigs.company_name;
            document.getElementById('company-cnpj-input').value = window.companyConfigs.company_cnpj;
            document.getElementById('company-address-input').value = window.companyConfigs.company_address;
            document.getElementById('company-logo-preview').src = window.companyConfigs.company_logo || 'img/logo.png';
            window.logoBase64String = null;
        } else {
            companyCard.style.display = 'none';
        }
    }

    // Hide or show pix card based on permissions
    const pixCard = document.getElementById('settings-pix-card');
    if (pixCard) {
        if (window.currentUser && window.currentUser.username === 'admin') {
            pixCard.style.display = 'block';
        } else {
            pixCard.style.display = 'none';
        }
    }

    // Show vehicles card for admin
    const vehiclesCard = document.getElementById('settings-vehicles-card');
    if (vehiclesCard) {
        if (window.currentUser && window.currentUser.username === 'admin') {
            vehiclesCard.style.display = 'block';
            await renderSettingsVehicles();
        } else {
            vehiclesCard.style.display = 'none';
        }
    }

    // Toggle Import Excel Card
    const importCard = document.getElementById('settings-import-card');
    if (importCard) {
        if (window.currentUser && window.currentUser.username === 'admin') {
            importCard.style.display = 'block';
        } else {
            importCard.style.display = 'none';
        }
    }

    // Toggle Capacity Card
    const capacityCard = document.getElementById('settings-capacity-card');
    if (capacityCard) {
        if (window.currentUser && window.currentUser.username === 'admin') {
            capacityCard.style.display = 'block';
            document.getElementById('settings-ovens-limit').value = window.companyConfigs.limit_ovens_per_day || 20;
        } else {
            capacityCard.style.display = 'none';
        }
    }

    // Toggle Lock Card
    const lockCard = document.getElementById('settings-lock-card');
    if (lockCard) {
        if (window.currentUser && window.currentUser.username === 'admin') {
            lockCard.style.display = 'block';
            document.getElementById('settings-lock-enabled').value = window.companyConfigs.unavailability_lock_enabled || 'false';
            document.getElementById('settings-lock-days').value = window.companyConfigs.unavailability_lock_days || 3;
        } else {
            lockCard.style.display = 'none';
        }
    }

    // Toggle and Populate Telegram, Discord and Backup Time Cards
    const telegramCard = document.getElementById('settings-telegram-card');
    const discordCard = document.getElementById('settings-discord-card');

    if (window.currentUser && window.currentUser.username === 'admin') {
        if (telegramCard) telegramCard.style.display = 'block';
        if (discordCard) discordCard.style.display = 'block';
        try {
            const res = await fetch('/api/settings');
            if (res.ok) {
                const data = await res.json();

                // Telegram
                if (telegramCard) {
                    const enabledTel = data.telegram_backup_enabled === '1';
                    document.getElementById('settings-telegram-enabled').checked = enabledTel;
                    document.getElementById('settings-telegram-token').value = data.telegram_bot_token || '';
                    document.getElementById('settings-telegram-chatid').value = data.telegram_chat_id || '';

                    const lastRunTel = data.telegram_backup_last_run;
                    if (lastRunTel) {
                        let formattedDate = lastRunTel;
                        try {
                            const dateObj = new Date(lastRunTel);
                            formattedDate = dateObj.toLocaleString('pt-BR');
                        } catch (e) { }
                        document.getElementById('settings-telegram-lastrun').value = formattedDate;
                    } else {
                        document.getElementById('settings-telegram-lastrun').value = 'Nunca executado';
                    }
                    window.toggleTelegramSettingsFields(enabledTel);
                }

                // Discord
                if (discordCard) {
                    const enabledDisc = data.discord_backup_enabled === '1';
                    document.getElementById('settings-discord-enabled').checked = enabledDisc;
                    document.getElementById('settings-discord-webhook').value = data.discord_webhook_url || '';

                    const lastRunDisc = data.discord_backup_last_run;
                    if (lastRunDisc) {
                        let formattedDate = lastRunDisc;
                        try {
                            const dateObj = new Date(lastRunDisc);
                            formattedDate = dateObj.toLocaleString('pt-BR');
                        } catch (e) { }
                        document.getElementById('settings-discord-lastrun').value = formattedDate;
                    } else {
                        document.getElementById('settings-discord-lastrun').value = 'Nunca executado';
                    }
                    window.toggleDiscordSettingsFields(enabledDisc);
                }

                // Backup Time
                const backupTimeInput = document.getElementById('settings-backup-time');
                if (backupTimeInput) {
                    backupTimeInput.value = data.backup_time || '03:00';
                }
            }
        } catch (e) {
            console.error('Erro ao carregar configurações de backup:', e);
        }
    } else {
        if (telegramCard) telegramCard.style.display = 'none';
        if (discordCard) discordCard.style.display = 'none';
    }

    lucide.createIcons();
}

// Render the vehicle list table in Settings
async function renderSettingsVehicles() {
    const tbody = document.getElementById('settings-vehicles-list-body');
    if (!tbody) return;

    let vehicles = [];
    try {
        const res = await fetch('/api/settings');
        if (res.ok) {
            const data = await res.json();
            if (data.company_vehicles) {
                vehicles = JSON.parse(data.company_vehicles);
            }
        }
    } catch (e) {
        console.error('Erro ao carregar veículos:', e);
    }

    window._settingsVehicles = vehicles;

    if (vehicles.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding: 20px;">Nenhum veículo cadastrado.</td></tr>';
        return;
    }

    tbody.innerHTML = vehicles.map(v => `
        <tr>
            <td><strong style="color:var(--text-pure);">${v.name}</strong></td>
            <td style="font-family: monospace; color: #38bdf8;">${v.plate}</td>
            <td>
                <span class="badge" style="background:${v.type === 'city' ? 'rgba(46,213,115,0.15); color:#2ed573; border:1px solid rgba(46,213,115,0.3)' : 'rgba(251,146,60,0.15); color:#fb923c; border:1px solid rgba(251,146,60,0.3)'}">
                    ${v.type === 'city' ? '🏙️ Piracicaba' : '🛣️ Outras Cidades'}
                </span>
            </td>
            <td style="text-align:center;">${v.capacity} evento(s)</td>
            <td style="text-align:right;">
                <button class="btn btn-secondary btn-sm" onclick="deleteCompanyVehicle('${v.id}')" style="padding:4px 10px; font-size:12px; color: var(--accent-red-glow); border-color: rgba(239,68,68,0.3);">
                    <i data-lucide="trash-2" style="width:14px;"></i>
                </button>
            </td>
        </tr>
    `).join('');
    lucide.createIcons();
}

// Add a new company vehicle from Settings form
window.addCompanyVehicle = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    const name = document.getElementById('vehicle-name-input').value.trim();
    const plate = document.getElementById('vehicle-plate-input').value.trim().toUpperCase();
    const type = document.getElementById('vehicle-type-input').value;
    const capacity = parseInt(document.getElementById('vehicle-capacity-input').value) || 3;

    if (!name || !plate) {
        showToast('Preencha o nome e a placa do veículo!', 'danger');
        return;
    }

    const vehicles = window._settingsVehicles || [];
    const newVehicle = {
        id: 'v_' + Date.now(),
        name,
        plate,
        type,
        capacity
    };
    vehicles.push(newVehicle);

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                company_vehicles: JSON.stringify(vehicles),
                requesterUsername: window.currentUser.username
            })
        });
        if (res.ok) {
            showToast(`Veículo "${name}" cadastrado!`, 'success');
            document.getElementById('form-settings-vehicle').reset();
            document.getElementById('vehicle-capacity-input').value = '3';
            await renderSettingsVehicles();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar veículo: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de conexão ao salvar veículo.', 'danger');
    }
    }, 'Adicionando...', 'addCompanyVehicle');
};

// Delete a vehicle from Settings
window.deleteCompanyVehicle = async (vehicleId) => {
    const confirmed = await showCustomConfirm('Excluir Veículo', 'Tem certeza que deseja excluir este veículo?', 'trash-2');
    if (!confirmed) return;
    const vehicles = (window._settingsVehicles || []).filter(v => v.id !== vehicleId);
    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                company_vehicles: JSON.stringify(vehicles),
                requesterUsername: window.currentUser.username
            })
        });
        if (res.ok) {
            showToast('Veículo removido!', 'info');
            await renderSettingsVehicles();
        } else {
            showToast('Erro ao remover veículo.', 'danger');
        }
    } catch (e) {
        showToast('Erro de conexão ao remover veículo.', 'danger');
    }
};


// Global CEP toggle handler
window.toggleCEPField = (isChecked) => {
    const cepInput = document.getElementById('evt-cep');
    if (cepInput) {
        cepInput.disabled = !isChecked;
        if (!isChecked) {
            cepInput.value = '';
        }
    }
};

window.handleFreightToggle = (isChecked) => {
    const wrapper = document.getElementById('evt-freight-wrapper');
    const freightValueInput = document.getElementById('evt-freight-value');
    if (wrapper) {
        wrapper.style.display = isChecked ? 'block' : 'none';
    }
    if (!isChecked && freightValueInput) {
        freightValueInput.value = 0;
    }
    window.calculateEventAmounts();
};

window.calculateEventAmounts = () => {
    const priceInput = document.getElementById('evt-price');
    const discountInput = document.getElementById('evt-discount');
    const courtesyInput = document.getElementById('evt-courtesy');
    const lockInput = document.getElementById('evt-paid-amount-lock');
    const paidInput = document.getElementById('evt-paid-amount');
    const freightCheckbox = document.getElementById('evt-has-freight');
    const freightInput = document.getElementById('evt-freight-value');

    if (!priceInput || !discountInput || !courtesyInput || !lockInput || !paidInput) return;

    // If courtesy is checked, everything is zero and disabled
    if (courtesyInput.checked) {
        priceInput.value = 0;
        priceInput.disabled = true;
        discountInput.value = 0;
        discountInput.disabled = true;
        paidInput.value = 0;
        paidInput.disabled = true;
        lockInput.checked = false;
        lockInput.disabled = true;
        if (freightCheckbox) {
            freightCheckbox.checked = false;
            freightCheckbox.disabled = true;
        }
        if (freightInput) {
            freightInput.value = 0;
            freightInput.disabled = true;
        }
        const wrapper = document.getElementById('evt-freight-wrapper');
        if (wrapper) wrapper.style.display = 'none';
        return;
    }

    priceInput.disabled = false;
    discountInput.disabled = false;
    lockInput.disabled = false;
    if (freightCheckbox) freightCheckbox.disabled = false;
    if (freightInput) freightInput.disabled = false;

    const price = parseFloat(priceInput.value) || 0;
    const discount = parseFloat(discountInput.value) || 0;
    const hasFreight = freightCheckbox ? freightCheckbox.checked : false;
    const freightValue = hasFreight ? (parseFloat(freightInput.value) || 0) : 0;

    if (lockInput.checked) {
        // Calculate 20% of (price + freightValue - discount)
        const total = price + freightValue - discount;
        const deposit = total > 0 ? (total * 0.20) : 0;
        paidInput.value = deposit.toFixed(2);
        paidInput.disabled = true;
    } else {
        paidInput.disabled = false;
    }
};

window.handleCourtesyChange = (isChecked) => {
    const badge = document.getElementById('evt-courtesy-badge');
    if (badge) {
        if (isChecked) {
            badge.textContent = 'SIM';
            badge.style.background = 'rgba(34, 197, 94, 0.15)';
            badge.style.color = '#22c55e';
            badge.style.borderColor = 'rgba(34, 197, 94, 0.3)';
        } else {
            badge.textContent = 'NÃO';
            badge.style.background = 'rgba(239, 68, 68, 0.15)';
            badge.style.color = '#ef4444';
            badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
        }
    }
    window.calculateEventAmounts();
};

window.togglePaidAmountLock = (isChecked) => {
    const paidInput = document.getElementById('evt-paid-amount');
    if (paidInput) {
        paidInput.disabled = isChecked;
    }
    window.calculateEventAmounts();
};

// Global company settings
window.companyConfigs = {
    company_name: 'DOM PIZZA',
    company_cnpj: '12.345.678/0001-90',
    company_address: 'Rua das Pizzas, 100 - Centro, Piracicaba/SP',
    company_logo: 'img/logo.png',
    limit_ovens_per_day: 20
};

async function loadCompanySettings() {
    try {
        const res = await fetch('/api/settings');
        if (res.ok) {
            const data = await res.json();
            if (data.company_name) window.companyConfigs.company_name = data.company_name;
            if (data.company_cnpj) window.companyConfigs.company_cnpj = data.company_cnpj;
            if (data.company_address) window.companyConfigs.company_address = data.company_address;
            if (data.company_logo) window.companyConfigs.company_logo = data.company_logo;

            // Populate PIX inputs if they exist
            const pixEnabledInput = document.getElementById('settings-pix-enabled');
            if (pixEnabledInput) {
                const isEnabled = data.pix_automation_enabled === 'true';
                pixEnabledInput.checked = isEnabled;
                window.togglePixSettingsFields(isEnabled);
            }
            const pixProviderInput = document.getElementById('settings-pix-provider');
            if (pixProviderInput && data.pix_gateway_provider !== undefined) {
                pixProviderInput.value = data.pix_gateway_provider;
            }
            const pixKeyInput = document.getElementById('settings-pix-key');
            if (pixKeyInput && data.pix_standard_key !== undefined) {
                pixKeyInput.value = data.pix_standard_key;
            }
            const pixPercentInput = document.getElementById('settings-pix-percent');
            if (pixPercentInput && data.pix_deposit_percentage !== undefined) {
                pixPercentInput.value = data.pix_deposit_percentage;
            }
            const pixTokenInput = document.getElementById('settings-pix-token');
            if (pixTokenInput && data.pix_gateway_token !== undefined) {
                pixTokenInput.value = data.pix_gateway_token;
            }
            if (data.limit_ovens_per_day !== undefined) {
                window.companyConfigs.limit_ovens_per_day = parseInt(data.limit_ovens_per_day) || 20;
            } else {
                window.companyConfigs.limit_ovens_per_day = 20;
            }
            const ovensLimitInput = document.getElementById('settings-ovens-limit');
            if (ovensLimitInput) {
                ovensLimitInput.value = window.companyConfigs.limit_ovens_per_day;
            }

            if (data.unavailability_lock_enabled !== undefined) {
                window.companyConfigs.unavailability_lock_enabled = data.unavailability_lock_enabled;
            } else {
                window.companyConfigs.unavailability_lock_enabled = 'false';
            }
            if (data.unavailability_lock_days !== undefined) {
                window.companyConfigs.unavailability_lock_days = parseInt(data.unavailability_lock_days) || 3;
            } else {
                window.companyConfigs.unavailability_lock_days = 3;
            }
            const lockEnabledInput = document.getElementById('settings-lock-enabled');
            if (lockEnabledInput) {
                lockEnabledInput.value = window.companyConfigs.unavailability_lock_enabled;
            }
            const lockDaysInput = document.getElementById('settings-lock-days');
            if (lockDaysInput) {
                lockDaysInput.value = window.companyConfigs.unavailability_lock_days;
            }
        }
    } catch (e) {
        console.error("Erro ao carregar configurações da empresa:", e);
    }

    // Update visual elements
    const sidebarLogoText = document.querySelector('.logo-text');
    if (sidebarLogoText) {
        const name = window.companyConfigs.company_name || 'Pizza Home';
        const parts = name.trim().split(' ');
        if (parts.length > 1) {
            sidebarLogoText.innerHTML = `${parts[0]}<span>${parts.slice(1).join(' ')}</span>`;
        } else {
            sidebarLogoText.innerHTML = `${name}<span></span>`;
        }
    }

    const logoImg = document.querySelector('.logo-icon-wrapper img');
    if (logoImg) {
        logoImg.src = window.companyConfigs.company_logo || 'img/logo.png';
        logoImg.style.display = 'inline-block';
    }
}

// Upload dynamic logo (converts to base64)
window.logoBase64String = null;
window.handleLogoUpload = (fileInput) => {
    const file = fileInput.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        window.logoBase64String = e.target.result;
        document.getElementById('company-logo-preview').src = e.target.result;
        showToast('Logotipo carregado na visualização!', 'info');
    };
    reader.readAsDataURL(file);
};

window.togglePixSettingsFields = (isChecked) => {
    const badge = document.getElementById('settings-pix-status-badge');
    if (badge) {
        if (isChecked) {
            badge.textContent = 'ATIVADO';
            badge.style.background = 'rgba(34, 197, 94, 0.15)';
            badge.style.color = '#22c55e';
            badge.style.borderColor = 'rgba(34, 197, 94, 0.3)';
        } else {
            badge.textContent = 'DESATIVADO';
            badge.style.background = 'rgba(239, 68, 68, 0.15)';
            badge.style.color = '#ef4444';
            badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
        }
    }
};

window.updatePixSettings = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    const enabled = document.getElementById('settings-pix-enabled').checked;
    const provider = document.getElementById('settings-pix-provider').value;
    const key = document.getElementById('settings-pix-key').value.trim();
    const percent = document.getElementById('settings-pix-percent').value;
    const token = document.getElementById('settings-pix-token').value;

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pix_automation_enabled: enabled ? 'true' : 'false',
                pix_gateway_provider: provider,
                pix_standard_key: key,
                pix_deposit_percentage: percent || '20',
                pix_gateway_token: token,
                requesterUsername: window.currentUser.username
            })
        });

        if (res.ok) {
            showToast('Configurações PIX atualizadas com sucesso!', 'success');
            await loadCompanySettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar configurações PIX: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar configurações PIX.', 'danger');
    }
    }, 'Salvando...', 'updatePixSettings');
};

// Update company settings from Settings view
window.updateCompanySettings = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    const name = document.getElementById('company-name-input').value.trim();
    const cnpj = document.getElementById('company-cnpj-input').value.trim();
    const address = document.getElementById('company-address-input').value.trim();
    const logo = window.logoBase64String || window.companyConfigs.company_logo;

    if (!name) {
        showToast('O nome da empresa é obrigatório!', 'danger');
        return;
    }

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                company_name: name,
                company_cnpj: cnpj,
                company_address: address,
                company_logo: logo,
                requesterUsername: window.currentUser.username
            })
        });

        if (res.ok) {
            showToast('Dados da empresa atualizados com sucesso!', 'success');
            await loadCompanySettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar dados da empresa: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar configurações.', 'danger');
    }
    }, 'Salvando...', 'updateCompanySettings');
};

window.updateCapacitySettings = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    const limit = document.getElementById('settings-ovens-limit').value;
    if (!limit) {
        showToast('O limite de fornos é obrigatório!', 'danger');
        return;
    }
    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                limit_ovens_per_day: parseInt(limit) || 20,
                requesterUsername: window.currentUser.username
            })
        });
        if (res.ok) {
            showToast('Limite de fornos atualizado com sucesso!', 'success');
            await loadCompanySettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar limite: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar configurações.', 'danger');
    }
    }, 'Salvando...', 'updateCapacitySettings');
};

window.updateLockSettings = async (event) => {
    event.preventDefault();
    const enabled = document.getElementById('settings-lock-enabled').value;
    const days = document.getElementById('settings-lock-days').value;

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                unavailability_lock_enabled: enabled,
                unavailability_lock_days: parseInt(days) || 3,
                requesterUsername: window.currentUser.username
            })
        });
        if (res.ok) {
            showToast('Configurações de prazo limite atualizadas!', 'success');
            await loadCompanySettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar prazo limite: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar configurações.', 'danger');
    }
};

// Render Contracts List View
async function renderContracts() {
    const tbody = document.getElementById('contracts-list-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    let events = await StorageManager.getEvents();

    // Filter events by date if 'only future events' filter is active
    const futureFilter = document.getElementById('contracts-future-filter');
    if (futureFilter && futureFilter.checked) {
        const today = new Date();
        const yyyy = today.getFullYear();
        const mm = String(today.getMonth() + 1).padStart(2, '0');
        const dd = String(today.getDate()).padStart(2, '0');
        const todayStr = `${yyyy}-${mm}-${dd}`;
        events = events.filter(evt => evt.date >= todayStr);
    }

    // 1. Filter events by search query if applicable
    if (window.contractsSearchQuery) {
        events = events.filter(evt => {
            const name = (evt.clientName || '').toLowerCase();
            const dateStr = (evt.date || '').toLowerCase();
            const location = (evt.location || '').toLowerCase();
            const phone = (evt.clientPhone || '').toLowerCase();
            const notes = (evt.notes || '').toLowerCase();
            return name.includes(window.contractsSearchQuery) ||
                dateStr.includes(window.contractsSearchQuery) ||
                location.includes(window.contractsSearchQuery) ||
                phone.includes(window.contractsSearchQuery) ||
                notes.includes(window.contractsSearchQuery);
        });
    }

    // 2. Filter events by flow stage if applicable
    const stageFilter = document.getElementById('contracts-status-filter');
    const selectedStage = stageFilter ? stageFilter.value : 'all';
    if (selectedStage !== 'all') {
        events = events.filter(evt => {
            const totalVal = parseFloat(evt.price) || 0;
            const paidVal = parseFloat(evt.paidAmount) || 0;
            const discountVal = parseFloat(evt.discount || 0);
            const courtesyVal = parseInt(evt.courtesy || 0);

            let requiredDeposit = 0;
            if (courtesyVal !== 1) {
                requiredDeposit = (totalVal - discountVal) * 0.20;
                if (requiredDeposit < 0) requiredDeposit = 0;
            }

            // Determine stage
            let stage = '';
            if (!evt.contractSigned) {
                if (evt.pixStatus === 'pending' && courtesyVal !== 1) {
                    stage = 'waiting_pix';
                } else {
                    stage = 'waiting_signature';
                }
            } else if (paidVal < requiredDeposit) {
                stage = 'waiting_deposit';
            } else {
                stage = 'confirmed';
            }

            return stage === selectedStage;
        });
    }

    if (events.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">Nenhum contrato localizado.</td></tr>';
        const paginationContainer = document.getElementById('contracts-pagination-container');
        if (paginationContainer) paginationContainer.style.display = 'none';
        return;
    }

    // Set page size configuration based on user preference or default to 12
    const contractsPerPage = (window.currentUser && window.currentUser.contracts_per_page) ? parseInt(window.currentUser.contracts_per_page) : 12;
    window.contractsCurrentPage = window.contractsCurrentPage || 1;

    const totalEvents = events.length;
    const totalPages = Math.ceil(totalEvents / contractsPerPage);

    // Clamp current page
    if (window.contractsCurrentPage < 1) window.contractsCurrentPage = 1;
    if (window.contractsCurrentPage > totalPages) window.contractsCurrentPage = totalPages;

    const startIndex = (window.contractsCurrentPage - 1) * contractsPerPage;
    const endIndex = Math.min(startIndex + contractsPerPage, totalEvents);
    const paginatedEvents = events.slice(startIndex, endIndex);

    // Update pagination controls UI
    const paginationContainer = document.getElementById('contracts-pagination-container');
    const paginationInfo = document.getElementById('contracts-pagination-info');

    if (paginationContainer) {
        if (totalEvents > contractsPerPage) {
            paginationContainer.style.display = 'flex';
            if (paginationInfo) {
                paginationInfo.textContent = `Exibindo ${startIndex + 1}-${endIndex} de ${totalEvents} contratos (Pág. ${window.contractsCurrentPage}/${totalPages})`;
            }
            if (window.renderContractsPagination) {
                window.renderContractsPagination(totalPages);
            }
        } else {
            paginationContainer.style.display = 'none';
        }
    }

    paginatedEvents.forEach(evt => {
        const totalVal = parseFloat(evt.price) || 0;
        const paidVal = parseFloat(evt.paidAmount) || 0;
        const discountVal = parseFloat(evt.discount || 0);
        const courtesyVal = parseInt(evt.courtesy || 0);

        let requiredDeposit = 0;
        if (courtesyVal !== 1) {
            requiredDeposit = (totalVal - discountVal) * 0.20;
            if (requiredDeposit < 0) requiredDeposit = 0;
        }

        let statusBadge = '';
        let stepText = '';

        if (!evt.contractSigned) {
            if (evt.pixStatus === 'pending' && courtesyVal !== 1) {
                if (evt.pixReceiptPath) {
                    statusBadge = '<span class="badge-stage waiting-signature" style="background: rgba(234, 179, 8, 0.15); color: #eab308; border: 1px solid rgba(234, 179, 8, 0.3);"><i data-lucide="file-text"></i> Comprovante Anexado</span>';
                    stepText = '<span style="color:var(--text-secondary)">1. Cadastrado</span> → <strong style="color:#eab308">Aprovação PIX Pendente</strong>';
                } else {
                    statusBadge = '<span class="badge-stage waiting-signature" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3);"><i data-lucide="qr-code"></i> Sinal PIX Pendente</span>';
                    stepText = '<span style="color:var(--text-secondary)">1. Cadastrado</span> → <strong style="color:#38bdf8">Aguardando PIX do Cliente</strong>';
                }
            } else {
                statusBadge = '<span class="badge-stage waiting-signature"><i data-lucide="clock"></i> Aguardando Assinatura</span>';
                stepText = '<span style="color:var(--text-secondary)">1. Cadastrado</span> → <strong style="color:var(--secondary-yellow)">2. Assinatura Pendente</strong>';
            }
        } else if (paidVal < requiredDeposit) {
            statusBadge = '<span class="badge-stage waiting-deposit"><i data-lucide="banknote"></i> Aguardando Sinal (20%)</span>';
            const diff = requiredDeposit - paidVal;
            stepText = '<span style="color:var(--text-secondary)">1. Cadastrado</span> → <span style="color:var(--text-secondary)">2. Assinado</span> → <strong style="color:#00b0ff">3. Sinal Pendente (Falta R$ ' + diff.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) + ')</strong>';
        } else {
            statusBadge = '<span class="badge-stage confirmed"><i data-lucide="check-circle-2"></i> Confirmado (No Calendário)</span>';
            stepText = '<span style="color:var(--text-secondary)">1. Cadastrado</span> → <span style="color:var(--text-secondary)">2. Assinado</span> → <span style="color:var(--text-secondary)">3. Sinal Pago</span> → <strong style="color:var(--primary-green-glow)">4. Confirmado</strong>';
        }

        const dateObj = new Date(evt.date + 'T00:00:00');
        const dateStr = dateObj.toLocaleDateString('pt-BR');

        let actionsHtml = '';
        if (evt.contractSigned) {
            let receiptBtn = '';
            if (evt.pixReceiptPath) {
                receiptBtn = `
                    <a class="btn btn-secondary btn-sm" href="#" onclick="openProtectedFile('${evt.pixReceiptPath}'); return false;" title="Visualizar Comprovante" style="padding: 6px 10px; font-size:12px; height:32px; display:inline-flex; align-items:center; gap:4px; border-color: rgba(234, 179, 8, 0.3); color: #eab308; background: rgba(234, 179, 8, 0.05);">
                        <i data-lucide="eye" style="width:14px; height:14px;"></i> Comprovante
                    </a>
                `;
            }
            actionsHtml = `
                ${receiptBtn}
                <button class="btn btn-secondary btn-sm" onclick="openSignatureModal('${evt.id}')" title="Visualizar Contrato Assinado" style="padding: 6px 10px; font-size:12px; height:32px;">
                    <i data-lucide="eye" style="width:14px; height:14px;"></i> Ver
                </button>
                <button class="btn btn-primary btn-sm" onclick="printContractDirectly('${evt.id}')" title="Imprimir / Salvar PDF" style="padding: 6px 10px; font-size:12px; height:32px; background:var(--primary-green); border:none; color:#fff; display:inline-flex; align-items:center; gap:4px;">
                    <i data-lucide="file-text" style="width:14px; height:14px;"></i> PDF
                </button>
            `;
        } else {
            let pixActionHtml = '';

            // Always show receipt link if it was uploaded
            if (evt.pixReceiptPath) {
                pixActionHtml += `
                    <a class="btn btn-secondary btn-sm" href="#" onclick="openProtectedFile('${evt.pixReceiptPath}'); return false;" title="Visualizar Comprovante" style="padding: 6px 10px; font-size:12px; height:32px; display:inline-flex; align-items:center; gap:4px; border-color: rgba(234, 179, 8, 0.3); color: #eab308; background: rgba(234, 179, 8, 0.05);">
                        <i data-lucide="eye" style="width:14px; height:14px;"></i> Comprovante
                    </a>
                `;
            }

            // Show approval buttons if PIX is still pending
            if (evt.pixStatus === 'pending' && courtesyVal !== 1) {
                if (evt.pixReceiptPath) {
                    pixActionHtml += `
                        <button class="btn btn-primary btn-sm" onclick="confirmPixManual('${evt.id}')" title="Confirmar pagamento e liberar contrato para assinatura" style="padding: 6px 10px; font-size:12px; height:32px; background:#eab308; border:none; color:#000; display:inline-flex; align-items:center; gap:4px;">
                            <i data-lucide="check" style="width:14px; height:14px;"></i> Liberar PIX
                        </button>
                    `;
                } else {
                    pixActionHtml += `
                        <button class="btn btn-secondary btn-sm" onclick="confirmPixManual('${evt.id}')" title="Liberar Assinatura Manualmente (Bypassar PIX)" style="padding: 6px 10px; font-size:12px; height:32px; display:inline-flex; align-items:center; gap:4px;">
                            <i data-lucide="check-circle" style="width:14px; height:14px;"></i> Liberar Manual
                        </button>
                    `;
                }
            }

            let origin = window.location.origin;
            if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
                origin = 'http://181.215.254.233:3009';
            }
            const signLink = `${origin}/contrato?id=${evt.id}`;

            actionsHtml = `
                ${pixActionHtml}
                <button class="btn btn-secondary btn-sm" onclick="openSignatureModal('${evt.id}')" title="Ver e Assinar Contrato" style="padding: 6px 10px; font-size:12px; height:32px;">
                    <i data-lucide="file-signature" style="width:14px; height:14px;"></i> Assinar
                </button>
                <button class="btn btn-secondary btn-sm" onclick="copySignLink('${evt.id}')" title="Copiar Link de Assinatura" style="padding: 6px 10px; font-size:12px; height:32px;">
                    <i data-lucide="link" style="width:14px; height:14px;"></i> Link
                </button>
                <a class="btn btn-primary btn-sm" href="https://api.whatsapp.com/send?phone=${evt.clientPhone.replace(/\D/g, '')}&text=${encodeURIComponent("Olá! Segue o link para assinatura digital do contrato do rodízio de pizza do seu evento: " + signLink)}" target="_blank" title="Compartilhar no WhatsApp" style="padding: 6px 10px; font-size:12px; height:32px; background:#25d366; border:none; color:#fff; display:inline-flex; align-items:center;">
                    <i data-lucide="message-square" style="width:14px; height:14px;"></i>
                </a>
            `;
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="Cliente / Evento">
                <strong style="color:var(--text-pure);">${evt.clientName}</strong>
                <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">WhatsApp: ${evt.clientPhone || 'Não informado'}</div>
            </td>
            <td data-label="Data do Evento">${dateStr}</td>
            <td data-label="Valor / Sinal">
                Total: R$ ${totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Sinal (20%): R$ ${requiredDeposit.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} | Pago: R$ ${paidVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
            </td>
            <td data-label="Etapa do Fluxo">
                <div style="margin-bottom: 6px;">${statusBadge}</div>
                <div style="font-size:11px;">${stepText}</div>
            </td>
            <td style="text-align: right;">
                <div style="display:flex; gap:6px; justify-content:flex-end;">
                    ${actionsHtml}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });

    lucide.createIcons();
}

// Robust Clipboard Copy Helper with non-localhost/non-SSL http fallback
window.copyTextToClipboard = (text) => {
    return new Promise((resolve, reject) => {
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(resolve).catch(err => {
                if (fallbackCopyText(text)) {
                    resolve();
                } else {
                    reject(err || new Error('Fallback copy failed'));
                }
            });
        } else {
            if (fallbackCopyText(text)) {
                resolve();
            } else {
                reject(new Error('Fallback copy failed'));
            }
        }
    });
};

function fallbackCopyText(text) {
    const textArea = document.createElement('textarea');
    textArea.value = text;

    // Style to make it invisible but present in the DOM
    textArea.style.position = 'fixed';
    textArea.style.top = '-9999px';
    textArea.style.left = '-9999px';
    textArea.style.width = '2em';
    textArea.style.height = '2em';
    textArea.style.padding = '0';
    textArea.style.border = 'none';
    textArea.style.outline = 'none';
    textArea.style.boxShadow = 'none';
    textArea.style.background = 'transparent';

    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    textArea.setSelectionRange(0, 99999);

    let successful = false;
    try {
        successful = document.execCommand('copy');
    } catch (err) {
        console.error('Fallback copy failed:', err);
    }

    document.body.removeChild(textArea);
    return successful;
}

window.copySignLink = (evtId) => {
    let origin = window.location.origin;
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
        origin = 'http://181.215.254.233:3009';
    }
    const link = `${origin}/contrato?id=${evtId}`;
    window.copyTextToClipboard(link).then(() => {
        showToast('Link de assinatura copiado!', 'success');
    }).catch(err => {
        showToast('Erro ao copiar link: ' + err, 'danger');
    });
};

window.openContractSharingModal = (evt) => {
    const modal = document.getElementById('modal-contract-link');
    if (!modal) return;

    const input = document.getElementById('generated-contract-link-input');
    let origin = window.location.origin;
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
        origin = 'http://181.215.254.233:3009';
    }
    const link = `${origin}/contrato?id=${evt.id}`;
    if (input) input.value = link;

    const waBtn = document.getElementById('btn-whatsapp-share');
    if (waBtn) {
        const cleanPhone = (evt.clientPhone || '').replace(/\D/g, '');
        const text = encodeURIComponent(`Olá! Segue o link para assinatura digital do contrato do seu evento de rodízio de pizza: ${link}`);
        waBtn.href = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${text}`;
    }

    modal.classList.add('active');
    lucide.createIcons();
};

window.copyGeneratedContractLink = (btn) => {
    const input = document.getElementById('generated-contract-link-input');
    if (!input) return;
    window.copyTextToClipboard(input.value).then(() => {
        showToast('Link copiado com sucesso!', 'success');

        const originalHTML = btn.innerHTML;
        btn.innerHTML = `<i data-lucide="check" style="width: 14px; height: 14px; color: var(--primary-green-glow)"></i> Copiado`;
        lucide.createIcons();
        setTimeout(() => {
            btn.innerHTML = originalHTML;
            lucide.createIcons();
        }, 1500);
    }).catch(err => {
        showToast('Erro ao copiar link: ' + err, 'danger');
    });
};

// Signature Pad Canvas for Admin Panel Modal
let adminSigCanvas = null;
let adminSigCtx = null;
let adminSigDrawing = false;
let activeSignEventId = null;

window.openSignatureModal = async (evtId) => {
    activeSignEventId = evtId;
    const modal = document.getElementById('modal-contract-sign');
    if (!modal) return;

    const evts = await StorageManager.getEvents();
    const evt = evts.find(e => e.id === evtId);
    if (!evt) {
        showToast('Evento não localizado.', 'danger');
        return;
    }

    await loadCompanySettings();

    const docTextContainer = document.getElementById('contract-document-text');

    const dateObj = new Date(evt.date + 'T00:00:00');
    const formattedDate = dateObj.toLocaleDateString('pt-BR');
    const weekdayStr = dateObj.toLocaleDateString('pt-BR', { weekday: 'long' });

    let endTimeStr = '';
    try {
        const parts = evt.time.split(':');
        let hours = parseInt(parts[0]);
        let minutes = parseInt(parts[1]);
        let duration = parseInt(evt.contractDuration) || parseInt(evt.duration) || 4;
        hours = (hours + duration) % 24;
        endTimeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    } catch (err) {
        endTimeStr = '___:___';
    }

    const totalVal = parseFloat(evt.price) || 0;
    const signVal = totalVal * 0.20;
    const adults = evt.contractAdults || evt.guests || 0;
    const children = evt.contractChildren || 0;
    const payMethod = evt.contractPaymentMethod || 'Pix';
    const duration = evt.contractDuration || evt.duration || 4;
    const eventCity = evt.location.split(' - ')[2]?.split('/')[0] || 'Piracicaba';
    const contractDateStr = evt.contractSignatureDate
        ? new Date(evt.contractSignatureDate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
        : new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

    const signatureClientHtml = evt.contractSigned
        ? `<img src="${evt.contractSignature}" style="max-height: 50px; max-width: 100%;">`
        : '___________________________';

    docTextContainer.innerHTML = `
        <h2>CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE RODÍZIO DE PIZZA EM DOMICÍLIO</h2>
        
        <p><strong>CONTRATADA:</strong> ${window.companyConfigs.company_name}, inscrita no CNPJ nº ${window.companyConfigs.company_cnpj}, com sede à ${window.companyConfigs.company_address}.</p>
        <p><strong>CONTRATANTE:</strong> ${evt.clientName}</p>
        <p><strong>CPF:</strong> ${evt.contractSignatureCPF || '_________________________________________________'}</p>
        <p><strong>Telefone:</strong> ${evt.clientPhone || '_____________________________________'}</p>
        <p><strong>Endereço do Evento:</strong> ${evt.location}</p>
        
        <hr>
        
        <p><strong>Data do Evento:</strong> ${formattedDate} (${weekdayStr})</p>
        <p><strong>Horário de Início:</strong> ${evt.time}h</p>
        <p><strong>Horário de Término:</strong> ${endTimeStr}h</p>
        
        <h3>CLÁUSULA 1 – DO OBJETO</h3>
        <p>O presente contrato tem como objeto a prestação de serviço de rodízio de pizzas em domicílio pela <strong>CONTRATADA</strong>, conforme condições estabelecidas neste documento.</p>
        
        <h3>CLÁUSULA 2 – DOS SERVIÇOS INCLUSOS</h3>
        <p>A <strong>CONTRATADA</strong> fornecerá:</p>
        <ul>
            <li>Equipe para preparo e serviço das pizzas;</li>
            <li>Pizzas salgadas e doces servidas durante o período contratado;</li>
            <li>Equipamentos necessários para preparo e forneamento das pizzas;</li>
            <li>Guardanapos de papel para os convidados.</li>
        </ul>
        <p>Não estão inclusos pratos, talheres, copos, mesas, cadeiras ou qualquer outro item não descrito neste contrato.</p>
        
        <h3>CLÁUSULA 3 – DA QUANTIDADE DE CONVIDADOS</h3>
        <p>Quantidade de adultos: <strong>${adults}</strong></p>
        <p>Quantidade de crianças de 7 a 10 anos: <strong>${children}</strong></p>
        <p>Crianças de até 6 anos não pagam.</p>
        <p>Crianças de 7 a 10 anos pagam 50% do valor vigente por adulto.</p>
        <p>Caso compareçam convidados além da quantidade contratada, será cobrado o valor correspondente por pessoa adicional.</p>
        
        <h3>CLÁUSULA 4 – DOS VALORES</h3>
        <p>O valor total do evento será de <strong>R$ ${totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>.</p>
        <p>Forma de pagamento pactuada: <strong>${payMethod}</strong></p>
        <p>Para reserva da data, o <strong>CONTRATANTE</strong> deverá efetuar um sinal de <strong>R$ ${signVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> (correspondente a 20% do valor total).</p>
        <p>O saldo restante deverá ser quitado até o início do evento.</p>
        
        <h3>CLÁUSULA 5 – DA DURAÇÃO DO EVENTO</h3>
        <p>O serviço será realizado pelo período de: <strong>${duration} horas</strong>.</p>
        <p>O horário contratado será rigorosamente respeitado.</p>
        
        <h3>CLÁUSULA 6 – DAS OBRIGAÇÕES DO CONTRATANTE</h3>
        <p>O <strong>CONTRATANTE</strong> deverá disponibilizar:</p>
        <ul>
            <li>Espaço adequado para instalação dos equipamentos;</li>
            <li>Ponto de energia elétrica, quando necessário;</li>
            <li>Local seguro e coberto para realização do serviço;</li>
            <li>Acesso ao imóvel na data e horário agendados.</li>
        </ul>
        
        <h3>CLÁUSULA 7 – DO CANCELAMENTO</h3>
        <p>Em caso de cancelamento pelo <strong>CONTRATANTE</strong>:</p>
        <ul>
            <li>Até 15 dias antes do evento: devolução de 100% do sinal.</li>
            <li>Entre 7 e 14 dias antes: devolução de 50% do sinal.</li>
            <li>Menos de 7 dias antes: não haverá devolução do sinal.</li>
        </ul>
        <p>Em caso de impossibilidade de realização do evento por motivos de força maior, as partes poderão reagendar a data mediante disponibilidade.</p>
        
        <h3>CLÁUSULA 8 – DAS SOBRAS</h3>
        <p>Todas as pizzas que permanecerem ao final do evento serão entregues ao <strong>CONTRATANTE</strong> sem custo adicional.</p>
        
        <h3>CLÁUSULA 9 – DISPOSIÇÕES GERAIS</h3>
        <p>A <strong>CONTRATADA</strong> compromete-se a prestar o serviço com qualidade, higiene e pontualidade.</p>
        <p>Qualquer alteração de data, horário, endereço ou quantidade de convidados deverá ser comunicada com antecedência mínima de 7 dias.</p>
        <p>E por estarem de acordo, as partes assinam o presente contrato.</p>
        
        <p style="margin-top: 40px;">Cidade do Evento: <strong>${eventCity}</strong>, em ${contractDateStr}</p>
        
        <hr>
        
        <div style="display: flex; justify-content: space-between; margin-top: 30px; flex-wrap: wrap; gap: 20px;">
            <div style="width: 280px; text-align: center;">
                <div id="admin-printed-signature-container" style="height: 60px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 5px;">
                    ${signatureClientHtml}
                </div>
                <strong>CONTRATANTE</strong><br>
                Nome: ${evt.contractSignatureName || evt.clientName}<br>
                CPF: ${evt.contractSignatureCPF || '_______________________'}
            </div>
            
            <div style="width: 280px; text-align: center;">
                <div style="height: 60px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 5px; font-family:'Outfit'; font-weight:800; font-size:16px;">
                    ${window.companyConfigs.company_name}
                </div>
                <strong>CONTRATADA</strong><br>
                DOM PIZZA / Pizza Home
            </div>
        </div>
    `;

    const sigSection = document.getElementById('contract-signature-section');
    if (evt.contractSigned) {
        sigSection.style.display = 'none';
    } else {
        sigSection.style.display = 'block';
        document.getElementById('sign-client-name').value = evt.clientName;
        document.getElementById('sign-client-cpf').value = '';
        setTimeout(() => {
            initAdminSignatureCanvas();
        }, 300);
    }

    modal.classList.add('active');
    lucide.createIcons();
};

function initAdminSignatureCanvas() {
    adminSigCanvas = document.getElementById('signature-canvas');
    if (!adminSigCanvas) return;

    adminSigCtx = adminSigCanvas.getContext('2d');

    const rect = adminSigCanvas.parentNode.getBoundingClientRect();
    adminSigCanvas.width = rect.width;
    adminSigCanvas.height = 160;

    adminSigCtx.strokeStyle = '#000000';
    adminSigCtx.lineWidth = 3;
    adminSigCtx.lineCap = 'round';
    adminSigCtx.lineJoin = 'round';

    const getAdminPos = (e) => {
        const rect = adminSigCanvas.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
    };

    const getAdminTouchPos = (e) => {
        const rect = adminSigCanvas.getBoundingClientRect();
        return {
            x: e.touches[0].clientX - rect.left,
            y: e.touches[0].clientY - rect.top
        };
    };

    adminSigCanvas.replaceWith(adminSigCanvas.cloneNode(true));
    adminSigCanvas = document.getElementById('signature-canvas');
    adminSigCtx = adminSigCanvas.getContext('2d');
    adminSigCtx.strokeStyle = '#000000';
    adminSigCtx.lineWidth = 3;
    adminSigCtx.lineCap = 'round';

    adminSigCanvas.addEventListener('mousedown', (e) => {
        adminSigDrawing = true;
        const pos = getAdminPos(e);
        adminSigCtx.beginPath();
        adminSigCtx.moveTo(pos.x, pos.y);
    });
    adminSigCanvas.addEventListener('mousemove', (e) => {
        if (!adminSigDrawing) return;
        const pos = getAdminPos(e);
        adminSigCtx.lineTo(pos.x, pos.y);
        adminSigCtx.stroke();
    });
    adminSigCanvas.addEventListener('mouseup', () => adminSigDrawing = false);
    adminSigCanvas.addEventListener('mouseleave', () => adminSigDrawing = false);

    adminSigCanvas.addEventListener('touchstart', (e) => {
        adminSigDrawing = true;
        const pos = getAdminTouchPos(e);
        adminSigCtx.beginPath();
        adminSigCtx.moveTo(pos.x, pos.y);
        e.preventDefault();
    });
    adminSigCanvas.addEventListener('touchmove', (e) => {
        if (!adminSigDrawing) return;
        const pos = getAdminTouchPos(e);
        adminSigCtx.lineTo(pos.x, pos.y);
        adminSigCtx.stroke();
        e.preventDefault();
    });
    adminSigCanvas.addEventListener('touchend', (e) => {
        adminSigDrawing = false;
        e.preventDefault();
    });
}

window.clearSignatureCanvas = () => {
    if (adminSigCanvas && adminSigCtx) {
        adminSigCtx.clearRect(0, 0, adminSigCanvas.width, adminSigCanvas.height);
    }
};

window.printContractDocument = () => {
    const printWindow = window.open('', '_blank');
    const contractHtml = document.getElementById('contract-document-text').innerHTML;
    printWindow.document.write(`
        <html>
        <head>
            <title>Imprimir Contrato - Pizza Home</title>
            <style>
                body { padding: 40px; font-family: 'Times New Roman', serif; line-height: 1.6; color: #000; background: #fff; }
                h2, h3 { text-align: center; text-transform: uppercase; font-size: 17px; }
                hr { border: 0; border-top: 1px solid #000; margin: 20px 0; }
                ul { padding-left: 20px; }
                li { margin: 6px 0; }
                p { text-align: justify; }
                img { max-height: 50px; }
                @media print {
                    body { padding: 0; }
                }
            </style>
        </head>
        <body onload="window.print(); window.close();">
            ${contractHtml}
        </body>
        </html>
    `);
    printWindow.document.close();
};

window.printContractDirectly = async (evtId) => {
    const evts = await StorageManager.getEvents();
    const evt = evts.find(e => e.id === evtId);
    if (!evt) {
        showToast('Evento não localizado.', 'danger');
        return;
    }

    await loadCompanySettings();

    const dateObj = new Date(evt.date + 'T00:00:00');
    const formattedDate = dateObj.toLocaleDateString('pt-BR');
    const weekdayStr = dateObj.toLocaleDateString('pt-BR', { weekday: 'long' });

    let endTimeStr = '';
    try {
        const parts = evt.time.split(':');
        let hours = parseInt(parts[0]);
        let minutes = parseInt(parts[1]);
        let duration = parseInt(evt.contractDuration) || parseInt(evt.duration) || 4;
        hours = (hours + duration) % 24;
        endTimeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    } catch (err) {
        endTimeStr = '___:___';
    }

    const totalVal = parseFloat(evt.price) || 0;
    const signVal = totalVal * 0.20;
    const adults = evt.contractAdults || evt.guests || 0;
    const children = evt.contractChildren || 0;
    const payMethod = evt.contractPaymentMethod || 'Pix';
    const duration = evt.contractDuration || evt.duration || 4;

    const signatureImg = evt.contractSigned ? `<img src="${evt.contractSignature}" style="max-height: 50px; max-width: 100%;">` : '___________________________';
    const city = evt.location.split(' - ')[2]?.split('/')[0] || 'Piracicaba';
    const signatureDate = evt.contractSignatureDate ? new Date(evt.contractSignatureDate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

    const contractHtml = `
        <h2>CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE RODÍZIO DE PIZZA EM DOMICÍLIO</h2>
        
        <p><strong>CONTRATADA:</strong> ${window.companyConfigs.company_name}, inscrita no CNPJ nº ${window.companyConfigs.company_cnpj}, com sede à ${window.companyConfigs.company_address}.</p>
        <p><strong>CONTRATANTE:</strong> ${evt.clientName}</p>
        <p><strong>CPF:</strong> ${evt.contractSignatureCPF || '_________________________________________________'}</p>
        <p><strong>Telefone:</strong> ${evt.clientPhone || '_____________________________________'}</p>
        <p><strong>Endereço do Evento:</strong> ${evt.location}</p>
        
        <hr>
        
        <p><strong>Data do Evento:</strong> ${formattedDate} (${weekdayStr})</p>
        <p><strong>Horário de Início:</strong> ${evt.time}h</p>
        <p><strong>Horário de Término:</strong> ${endTimeStr}h</p>
        
        <h3>CLÁUSULA 1 – DO OBJETO</h3>
        <p>O presente contrato tem como objeto a prestação de serviço de rodízio de pizzas em domicílio pela <strong>CONTRATADA</strong>, conforme condições estabelecidas neste documento.</p>
        
        <h3>CLÁUSULA 2 – DOS SERVIÇOS INCLUSOS</h3>
        <p>A <strong>CONTRATADA</strong> fornecerá:</p>
        <ul>
            <li>Equipe para preparo e serviço das pizzas;</li>
            <li>Pizzas salgadas e doces servidas durante o período contratado;</li>
            <li>Equipamentos necessários para preparo e forneamento das pizzas;</li>
            <li>Guardanapos de papel para os convidados.</li>
        </ul>
        <p>Não estão inclusos pratos, talheres, copos, mesas, cadeiras ou qualquer outro item não descrito neste contrato.</p>
        
        <h3>CLÁUSULA 3 – DA QUANTIDADE DE CONVIDADOS</h3>
        <p>Quantidade de adultos: <strong>${adults}</strong></p>
        <p>Quantidade de crianças de 7 a 10 anos: <strong>${children}</strong></p>
        <p>Crianças de até 6 anos não pagam.</p>
        <p>Crianças de 7 a 10 anos pagam 50% do valor vigente por adulto.</p>
        <p>Caso compareçam convidados além da quantidade contratada, será cobrado o valor correspondente por pessoa adicional.</p>
        
        <h3>CLÁUSULA 4 – DOS VALORES</h3>
        <p>O valor total do evento será de <strong>R$ ${totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>.</p>
        <p>Forma de pagamento pactuada: <strong>${payMethod}</strong></p>
        <p>Para reserva da data, o <strong>CONTRATANTE</strong> deverá efetuar um sinal de <strong>R$ ${signVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong> (correspondente a 20% do valor total).</p>
        <p>O saldo restante deverá ser quitado até o início do evento.</p>
        
        <h3>CLÁUSULA 5 – DA DURAÇÃO DO EVENTO</h3>
        <p>O serviço será realizado pelo período de: <strong>${duration} horas</strong>.</p>
        <p>O horário contratado será rigorosamente respeitado.</p>
        
        <h3>CLÁUSULA 6 – DAS OBRIGAÇÕES DO CONTRATANTE</h3>
        <p>O <strong>CONTRATANTE</strong> deverá disponibilizar:</p>
        <ul>
            <li>Espaço adequado para instalação dos equipamentos;</li>
            <li>Ponto de energia elétrica, quando necessário;</li>
            <li>Local seguro e coberto para realização do serviço;</li>
            <li>Acesso ao imóvel na data e horário agendados.</li>
        </ul>
        
        <h3>CLÁUSULA 7 – DO CANCELAMENTO</h3>
        <p>Em caso de cancelamento pelo <strong>CONTRATANTE</strong>:</p>
        <ul>
            <li>Até 15 dias antes do evento: devolução de 100% do sinal.</li>
            <li>Entre 7 e 14 dias antes: devolução de 50% do sinal.</li>
            <li>Menos de 7 dias antes: não haverá devolução do sinal.</li>
        </ul>
        <p>Em caso de impossibilidade de realização do evento por motivos de força maior, as partes poderão reagendar a data mediante disponibilidade.</p>
        
        <h3>CLÁUSULA 8 – DAS SOBRAS</h3>
        <p>Todas as pizzas que permanecerem ao final do evento serão entregues ao <strong>CONTRATANTE</strong> sem custo adicional.</p>
        
        <h3>CLÁUSULA 9 – DISPOSIÇÕES GERAIS</h3>
        <p>A <strong>CONTRATADA</strong> compromete-se a prestar o serviço com qualidade, higiene e pontualidade.</p>
        <p>Qualquer alteração de data, horário, endereço ou quantidade de convidados deverá ser comunicada com antecedência mínima de 7 dias.</p>
        <p>E por estarem de acordo, as partes assinam o presente contrato.</p>
        
        <p style="margin-top: 40px;">Cidade do Evento: <strong>${city}</strong>, em ${signatureDate}</p>
        
        <hr>
        
        <div style="display: flex; justify-content: space-between; margin-top: 30px; flex-wrap: wrap; gap: 20px;">
            <div style="width: 280px; text-align: center;">
                <div style="height: 60px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 5px;">
                    ${signatureImg}
                </div>
                <strong>CONTRATANTE</strong><br>
                Nome: ${evt.contractSignatureName || evt.clientName}<br>
                CPF: ${evt.contractSignatureCPF || '_______________________'}
            </div>
            
            <div style="width: 280px; text-align: center;">
                <div style="height: 60px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 5px; font-family:'Outfit'; font-weight:800; font-size:16px;">
                    ${window.companyConfigs.company_name}
                </div>
                <strong>CONTRATADA</strong><br>
                DOM PIZZA / Pizza Home
            </div>
        </div>
    `;

    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
        <head>
            <title>Imprimir Contrato - Pizza Home</title>
            <style>
                body { padding: 40px; font-family: 'Times New Roman', serif; line-height: 1.6; color: #000; background: #fff; }
                h2, h3 { text-align: center; text-transform: uppercase; font-size: 17px; }
                hr { border: 0; border-top: 1px solid #000; margin: 20px 0; }
                ul { padding-left: 20px; }
                li { margin: 6px 0; }
                p { text-align: justify; }
                img { max-height: 50px; }
                @media print {
                    body { padding: 0; }
                }
            </style>
        </head>
        <body onload="window.print(); window.close();">
            ${contractHtml}
        </body>
        </html>
    `);
    printWindow.document.close();
};

window.submitContractSignature = async () => {
    return window.withButtonLock('#modal-contract-sign .btn-primary', async () => {
    const signName = document.getElementById('sign-client-name').value.trim();
    const signCPF = document.getElementById('sign-client-cpf').value.trim();

    if (!signName || !signCPF) {
        showToast('Preencha o Nome e o CPF do signatário.', 'danger');
        return;
    }

    if (!adminSigCanvas) return;
    const blank = document.createElement('canvas');
    blank.width = adminSigCanvas.width;
    blank.height = adminSigCanvas.height;
    if (adminSigCanvas.toDataURL() === blank.toDataURL()) {
        showToast('Desenhe a assinatura no quadro.', 'danger');
        return;
    }

    const signData = adminSigCanvas.toDataURL('image/png');

    try {
        const response = await fetch(`/api/events/${activeSignEventId}/sign`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                signatureName: signName,
                signatureCPF: signCPF,
                signatureData: signData
            })
        });

        if (response.ok) {
            showToast('Contrato assinado com sucesso!', 'success');
            closeAllModals();
            await navigateTo('contracts');
        } else {
            const data = await response.json();
            showToast('Erro ao assinar: ' + data.error, 'danger');
        }
    } catch (err) {
        showToast('Erro ao conectar ao servidor.', 'danger');
    }
    }, 'Assinando...', 'submitContractSignature');
};

window.updateCredentials = async (event) => {
    event.preventDefault();
    if (!window.currentUser) return;

    const user = document.getElementById('settings-username').value.trim();
    const pass = document.getElementById('settings-password').value;

    if (!user) {
        showToast('O usuário não pode estar em branco!', 'danger');
        return;
    }

    const res = await StorageManager.updateUser(window.currentUser.id, {
        username: user,
        password: pass || undefined,
        role: window.currentUser.role,
        permissions: window.currentUser.permissions
    });

    if (res.success) {
        window.currentUser.username = user;
        localStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));

        const displayUser = document.getElementById('sidebar-display-username');
        if (displayUser) displayUser.textContent = user;

        showToast('Credenciais de acesso atualizadas no banco de dados! 🛡️', 'success');
        document.getElementById('settings-password').value = '';
    } else {
        showToast('Erro ao atualizar credenciais no banco.', 'danger');
    }
};

// Abre arquivos protegidos por login (ex.: comprovantes) em nova aba, enviando o token de acesso
window.openProtectedFile = async (url) => {
    const win = window.open('', '_blank'); // abre já no clique para não ser bloqueado como pop-up
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blobUrl = URL.createObjectURL(await res.blob());
        if (win) win.location.href = blobUrl; else window.location.href = blobUrl;
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (e) {
        if (win) win.close();
        showToast('Não foi possível abrir o arquivo.', 'danger');
    }
};

// Database-Driven Login and Logout
window.handleLogin = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    // Captcha Validation Check (Google reCAPTCHA v2)
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const recaptchaToken = typeof grecaptcha !== 'undefined' ? grecaptcha.getResponse() : '';
    if (!isLocalhost && !recaptchaToken) {
        showToast('Por favor, marque a caixa "Não sou um robô"!', 'danger');

        // Add dynamic shake effect on captcha fail
        const card = document.querySelector('.login-card');
        if (card) {
            card.style.animation = 'none';
            setTimeout(() => {
                card.style.animation = 'shake 0.4s ease';
            }, 10);
        }
        return;
    }

    const uInput = document.getElementById('login-username').value.trim();
    const pInput = document.getElementById('login-password').value;
    const rememberMe = document.getElementById('login-remember') ? document.getElementById('login-remember').checked : false;

    const res = await StorageManager.loginUser(uInput, pInput, recaptchaToken);

    if (res.success) {
        if (res.token) window.setSystemToken(res.token, rememberMe);
        if (rememberMe) {
            localStorage.setItem('pizza_home_active_user', JSON.stringify(res.user));
            localStorage.setItem('pizza_home_remembered_username', uInput);
        } else {
            sessionStorage.setItem('pizza_home_active_user', JSON.stringify(res.user));
            localStorage.removeItem('pizza_home_active_user');
            localStorage.removeItem('pizza_home_remembered_username');
        }
        showToast(`Acesso autorizado! Bem-vindo de volta, ${res.user.username}! 🍕`, 'success');

        document.getElementById('login-username').value = '';
        document.getElementById('login-password').value = '';

        checkAuthentication();
    } else {
        showToast(res.message || 'Erro ao realizar login.', 'danger');
        // Reset reCAPTCHA on password fail
        if (typeof grecaptcha !== 'undefined') {
            grecaptcha.reset();
        }
        // Add dynamic shake effect
        const card = document.querySelector('.login-card');
        if (card) {
            card.style.animation = 'none';
            setTimeout(() => {
                card.style.animation = 'shake 0.4s ease';
            }, 10);
        }
    }
    }, 'Entrando...', 'handleLogin');
};

window.handleLogout = () => {
    // Fechar a sidebar no mobile se estiver aberta para não bloquear o modal
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar && sidebar.classList.contains('mobile-open')) {
        sidebar.classList.remove('mobile-open');
        if (overlay) {
            overlay.classList.remove('active');
        }
        document.body.style.overflow = '';
    }

    const modal = document.getElementById('modal-confirm-logout');
    if (modal) {
        modal.classList.add('active');
        lucide.createIcons();
    }
};

window.executeLogoutAction = () => {
    window.clearSystemSession();
    location.reload();
};

// --- ⏰ INACTIVITY TIMEOUT & 🚀 SYSTEM UPDATE CHECKS ---
let lastActivityTime = Date.now();
window.currentSystemVersion = null;

async function checkSystemVersion() {
    try {
        const res = await fetch('/api/version');
        if (!res.ok) return;
        const data = await res.json();
        const serverVer = data.version;

        if (!window.currentSystemVersion) {
            window.currentSystemVersion = serverVer;
        } else if (window.currentSystemVersion !== serverVer) {
            // New version detected! Show forced update modal if user is logged in
            if (window.currentUser) {
                const modal = document.getElementById('modal-system-update');
                if (modal) {
                    modal.classList.add('active');
                    lucide.createIcons();
                }
            }
        }

        // Check if user role/permissions have updated in DB
        if (window.currentUser && window.currentUser.id) {
            const userRes = await fetch(`/api/users/check-status/${window.currentUser.id}`);
            if (userRes.status === 404) {
                try {
                    const data = await userRes.json();
                    if (data && data.error) {
                        // User deleted/deactivated from DB! Force modal
                        const modal = document.getElementById('modal-permissions-update');
                        if (modal && !modal.classList.contains('active')) {
                            modal.classList.add('active');
                            lucide.createIcons();
                        }
                    }
                } catch (e) {
                    console.warn('Status check returned 404 but not valid JSON. Server might need a restart.', e);
                }
            } else if (userRes.ok) {
                try {
                    const userData = await userRes.json();
                    if (userData && userData.success) {
                        const localRole = window.currentUser.role || '';
                        const localPerms = window.currentUser.permissions || '';
                        const serverRole = userData.role || '';
                        const serverPerms = userData.permissions || '';

                        if (localRole !== serverRole || localPerms !== serverPerms) {
                            const modal = document.getElementById('modal-permissions-update');
                            if (modal && !modal.classList.contains('active')) {
                                modal.classList.add('active');
                                lucide.createIcons();
                            }
                        }
                    }
                } catch (e) {
                    console.error('Error parsing user status JSON:', e);
                }
            }
        }
    } catch (err) {
        console.error('Erro ao verificar versão/status do usuário:', err);
    }
}

window.keepSessionAlive = () => {
    lastActivityTime = Date.now();
    localStorage.setItem('pizza_home_last_activity', lastActivityTime);
    const modal = document.getElementById('modal-inactivity-warning');
    if (modal) {
        modal.classList.remove('active');
    }
    showToast('Sessão renovada com sucesso! 🛡️', 'success');
};

function initInactivityTimer() {
    // Check if we already have a saved last activity timestamp
    const storedActivity = localStorage.getItem('pizza_home_last_activity');
    if (storedActivity) {
        lastActivityTime = parseInt(storedActivity, 10);
    } else {
        lastActivityTime = Date.now();
        localStorage.setItem('pizza_home_last_activity', lastActivityTime);
    }

    // Check if the logout reason is inactivity, show toast
    const logoutReason = localStorage.getItem('pizza_home_logout_reason');
    if (logoutReason === 'inactivity') {
        localStorage.removeItem('pizza_home_logout_reason');
        setTimeout(() => {
            showToast('Sessão expirada por inatividade. Faça login novamente! 🔒', 'danger');
        }, 800);
    } else if (logoutReason === 'expired') {
        localStorage.removeItem('pizza_home_logout_reason');
        setTimeout(() => {
            showToast('Sua sessão expirou. Faça login novamente! 🔒', 'danger');
        }, 800);
    }

    // List of events to listen to
    const activityEvents = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];

    // Throttled function to update last activity
    const updateActivity = () => {
        const now = Date.now();
        if (now - lastActivityTime > 10000) { // Throttle: update at most every 10 seconds
            lastActivityTime = now;
            localStorage.setItem('pizza_home_last_activity', now);

            // Auto-close warning modal if they interact
            const modal = document.getElementById('modal-inactivity-warning');
            if (modal && modal.classList.contains('active')) {
                modal.classList.remove('active');
                showToast('Sessão renovada automaticamente! 🛡️', 'success');
            }
        }
    };

    activityEvents.forEach(evt => {
        document.addEventListener(evt, updateActivity, { passive: true });
    });

    // Check inactivity every 30 seconds
    setInterval(() => {
        if (window.currentUser) {
            const now = Date.now();
            const storedActivity = localStorage.getItem('pizza_home_last_activity');
            const lastAct = storedActivity ? parseInt(storedActivity, 10) : lastActivityTime;

            const elapsed = now - lastAct;
            const limit = 3 * 3600 * 1000; // 3 hours = 10,800,000 ms
            const warningLimit = limit - 5 * 60 * 1000; // 2h 55m = 10,500,000 ms

            if (elapsed >= limit) {
                // Expired! Log out
                localStorage.setItem('pizza_home_logout_reason', 'inactivity');
                const modal = document.getElementById('modal-inactivity-warning');
                if (modal) modal.classList.remove('active');
                window.executeLogoutAction();
            } else if (elapsed >= warningLimit) {
                // Show 5-minute warning modal
                const modal = document.getElementById('modal-inactivity-warning');
                if (modal && !modal.classList.contains('active')) {
                    modal.classList.add('active');
                    lucide.createIcons();
                }
            }
        }
    }, 30000);
}

// --- 🏆 CONFETTI ENGINE FOR RAFFLE ---
window.triggerConfetti = () => {
    const canvas = document.getElementById('raffle-confetti-canvas');
    if (!canvas) return;

    canvas.style.display = 'block';
    const ctx = canvas.getContext('2d');

    // Resize canvas to full screen
    const resizeCanvas = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const colors = ['#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#ec4899', '#8b5cf6'];
    const particles = [];
    const particleCount = 150;

    class Particle {
        constructor(fromLeft) {
            this.x = fromLeft ? 0 : canvas.width;
            this.y = canvas.height;
            this.size = Math.random() * 8 + 6;
            this.color = colors[Math.floor(Math.random() * colors.length)];
            this.speedX = fromLeft ? (Math.random() * 8 + 4) : -(Math.random() * 8 + 4);
            this.speedY = -(Math.random() * 10 + 10); // shoot upwards
            this.rotation = Math.random() * 360;
            this.rotationSpeed = Math.random() * 6 - 3;
            this.gravity = 0.35;
        }

        update() {
            this.speedY += this.gravity;
            this.y += this.speedY;
            this.x += this.speedX;
            this.rotation += this.rotationSpeed;
        }

        draw() {
            ctx.save();
            ctx.translate(this.x, this.y);
            ctx.rotate((this.rotation * Math.PI) / 180);
            ctx.fillStyle = this.color;
            ctx.fillRect(-this.size / 2, -this.size / 2, this.size, this.size);
            ctx.restore();
        }
    }

    // Create bursts from both corners
    for (let i = 0; i < particleCount; i++) {
        particles.push(new Particle(i % 2 === 0));
    }

    let animationFrameId;
    const animate = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        let stillActive = false;
        particles.forEach(p => {
            p.update();
            p.draw();
            // Active if still on screen
            if (p.y < canvas.height + 20 && p.x > -20 && p.x < canvas.width + 20) {
                stillActive = true;
            }
        });

        if (stillActive) {
            animationFrameId = requestAnimationFrame(animate);
        } else {
            canvas.style.display = 'none';
            window.removeEventListener('resize', resizeCanvas);
            cancelAnimationFrame(animationFrameId);
        }
    };

    animate();
};

function initVersionCheck() {
    // Initial fetch to establish baseline if logged in
    if (window.currentUser) {
        checkSystemVersion();
    }

    // Check version every 15 seconds (highly optimized, fast check)
    setInterval(() => {
        if (window.currentUser) {
            checkSystemVersion();
        }
    }, 15000);
}

// --- 👥 RENDER 8: USER MANAGEMENT SYSTEM ---
async function renderUsersList() {
    const tableBody = document.getElementById('users-list-tbody');
    tableBody.innerHTML = '';

    const users = await StorageManager.getUsers();

    if (users.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="4" style="text-align:center; padding: 40px; color:var(--text-muted);">
                    <i data-lucide="shield-alert" style="width:36px; height:36px; margin-bottom:8px;"></i>
                    <p>Nenhum usuário localizado no banco de dados.</p>
                </td>
            </tr>
        `;
        lucide.createIcons();
        return;
    }

    users.forEach(usr => {
        const tr = document.createElement('tr');

        let roleBadgeClass = 'badge-canceled'; // visualizer
        let roleLabel = 'Visualizador';
        if (usr.role === 'master') {
            roleBadgeClass = 'badge-scaled';
            roleLabel = 'Master (Acesso Total)';
        } else if (usr.role === 'editor') {
            roleBadgeClass = 'badge-pending';
            roleLabel = 'Editor (Operador)';
        }

        // Split permissions
        let permsBadgesHtml = '';
        if (usr.role === 'master' || usr.permissions === 'all') {
            permsBadgesHtml = '<span class="badge badge-scaled" style="margin-right:4px; font-size:10px;">Acesso Total</span>';
        } else if (!usr.permissions) {
            permsBadgesHtml = '<span class="badge badge-canceled" style="margin-right:4px; font-size:10px;">Nenhuma</span>';
        } else {
            usr.permissions.split(',').forEach(p => {
                let badgeLabel = p;
                if (p === 'events:read') badgeLabel = 'Agenda 👁️';
                if (p === 'events:write') badgeLabel = 'Agenda ✏️';
                if (p === 'events:delete') badgeLabel = 'Agenda ❌';
                if (p === 'staff:read') badgeLabel = 'Equipe 👁️';
                if (p === 'staff:write') badgeLabel = 'Equipe ✏️';
                if (p === 'staff:delete') badgeLabel = 'Equipe ❌';
                if (p === 'scales:write') badgeLabel = 'Escalas ✏️';
                if (p === 'scales:delete') badgeLabel = 'Escalas ❌';
                if (p === 'financial:access') badgeLabel = 'Acertos 💰';
                if (p === 'payments:access') badgeLabel = 'Recebimentos 💸';
                if (p === 'payments:delete') badgeLabel = 'Recebimentos ❌';
                if (p === 'users:manage') badgeLabel = 'Usuários 🛡️';
                if (p === 'users:delete') badgeLabel = 'Usuários ❌';
                if (p === 'audit:access') badgeLabel = 'Auditoria 📊';
                if (p === 'contracts:access') badgeLabel = 'Contratos 📄';
                permsBadgesHtml += `<span class="badge badge-pending" style="margin-right:4px; margin-bottom:4px; font-size:10px; display:inline-block;">${badgeLabel}</span>`;
            });
        }

        // Master admins or users with users:delete permission can delete users (except self)
        const isSelf = window.currentUser && window.currentUser.id === usr.id;
        const canDeleteUser = hasPermission('users:delete') || (window.currentUser && window.currentUser.role === 'master');
        const deleteButton = isSelf
            ? `<span style="font-size:11px; color:var(--text-muted); font-style:italic;">(Você mesmo)</span>`
            : (canDeleteUser ? `<button class="btn btn-danger btn-sm" onclick="deleteUserConfirm('${usr.id}', '${usr.username}')" style="padding: 4px 8px;">Excluir</button>` : '');

        tr.innerHTML = `
            <td data-label="Nome de Usuário"><strong style="color:var(--text-pure);">${usr.username}</strong></td>
            <td data-label="Nível de Função"><span class="badge ${roleBadgeClass}">${roleLabel}</span></td>
            <td data-label="Permissões Ativas" style="max-width: 400px; flex-wrap: wrap;">${permsBadgesHtml}</td>
            <td style="text-align: right;">
                <div style="display:flex; justify-content:flex-end; gap:6px; align-items:center;">
                    <button class="btn btn-secondary btn-sm" onclick="openUserModal('${usr.id}')" style="padding: 4px 8px;"><i data-lucide="edit-2" style="width:12px; height:12px;"></i> Editar</button>
                    ${deleteButton}
                </div>
            </td>
        `;

        tableBody.appendChild(tr);
    });

    lucide.createIcons();
}

window.openUserModal = async (usrId = null) => {
    const modal = document.getElementById('modal-user');
    const title = document.getElementById('modal-user-title');
    const form = document.getElementById('form-add-user');

    form.reset();
    document.getElementById('user-editing-id').value = usrId || '';

    const passwordInput = document.getElementById('user-password');
    const passwordHelp = document.getElementById('user-password-help');

    // Enable all perms checks by default
    document.querySelectorAll('input[name="user-perms"]').forEach(cb => {
        cb.disabled = false;
        cb.checked = true;
    });

    if (usrId) {
        title.textContent = 'Editar Usuário';
        passwordInput.required = false;
        passwordHelp.style.display = 'block';

        const users = await StorageManager.getUsers();
        const usr = users.find(u => u.id === usrId);
        if (usr) {
            document.getElementById('user-username').value = usr.username;
            document.getElementById('user-role').value = usr.role;
            document.getElementById('user-must-change-password').checked = (usr.mustChangePassword === 1);

            // Set checkboxes
            if (usr.role === 'master' || usr.permissions === 'all') {
                document.querySelectorAll('input[name="user-perms"]').forEach(cb => {
                    cb.checked = true;
                    cb.disabled = true;
                });
            } else {
                const permsList = (usr.permissions || '').split(',');
                document.querySelectorAll('input[name="user-perms"]').forEach(cb => {
                    cb.checked = permsList.includes(cb.value);
                });
            }
        }
    } else {
        title.textContent = 'Cadastrar Novo Usuário';
        passwordInput.required = true;
        passwordHelp.style.display = 'none';
        document.getElementById('user-must-change-password').checked = false;

        // Default role select triggers defaults
        document.getElementById('user-role').value = 'editor';
        handleUserRoleChange('editor');
    }

    modal.classList.add('active');
    lucide.createIcons();
};

window.handleUserRoleChange = (role) => {
    const checkBoxes = document.querySelectorAll('input[name="user-perms"]');

    if (role === 'master') {
        checkBoxes.forEach(cb => {
            cb.checked = true;
            cb.disabled = true;
        });
    } else if (role === 'editor') {
        checkBoxes.forEach(cb => {
            cb.disabled = false;
            // Editors get standard events, staff, and scale permissions, but no financials or user management!
            const isOperational = ['events:read', 'events:write', 'events:delete', 'staff:read', 'staff:write', 'staff:delete', 'scales:write'].includes(cb.value);
            cb.checked = isOperational;
        });
    } else if (role === 'visualizer') {
        checkBoxes.forEach(cb => {
            cb.disabled = false;
            // Visualizers get read-only access to events and staff!
            const isRead = ['events:read', 'staff:read'].includes(cb.value);
            cb.checked = isRead;
        });
    }
};

window.saveUserForm = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    const id = document.getElementById('user-editing-id').value;
    const username = document.getElementById('user-username').value.trim();
    const password = document.getElementById('user-password').value;
    const role = document.getElementById('user-role').value;
    const mustChangePassword = document.getElementById('user-must-change-password').checked ? 1 : 0;

    // Get checked checkboxes
    let permsStr = 'all';
    if (role !== 'master') {
        const checkedBoxes = document.querySelectorAll('input[name="user-perms"]:checked');
        permsStr = Array.from(checkedBoxes).map(cb => cb.value).join(',');
    }

    if (!username) {
        showToast('O nome de usuário é obrigatório.', 'danger');
        return;
    }

    let res;
    if (id) {
        // Edit User
        res = await StorageManager.updateUser(id, {
            username,
            password: password || undefined,
            role,
            permissions: permsStr,
            mustChangePassword
        });
    } else {
        // Add User
        res = await StorageManager.addUser({
            username,
            password,
            role,
            permissions: permsStr,
            mustChangePassword
        });
    }

    if (res.success) {
        showToast(id ? 'Usuário atualizado com sucesso!' : 'Novo usuário cadastrado com sucesso!', 'success');
        closeAllModals();

        // If they edited their own profile, sync local storage session
        if (id && window.currentUser && window.currentUser.id === id) {
            window.currentUser.username = username;
            window.currentUser.role = role;
            window.currentUser.permissions = permsStr;
            localStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));
            checkAuthentication();
        }

        await navigateTo(currentView);
    } else {
        showToast('Erro ao gravar dados do usuário. Tente outro nome de usuário.', 'danger');
    }
    }, 'Salvando...', 'saveUserForm');
};

window.deleteUserConfirm = async (id, name) => {
    if (!hasPermission('users:delete') && (window.currentUser && window.currentUser.role !== 'master')) {
        showToast('Você não tem permissão para excluir usuários!', 'danger');
        return;
    }
    const confirmed = await showCustomConfirm('Excluir Usuário', `Tem certeza de que deseja excluir permanentemente o usuário "${name}" do sistema?`, 'trash-2');
    if (confirmed) {
        try {
            const res = await StorageManager.deleteUser(id);
            if (res.success) {
                showToast(`Usuário "${name}" excluído.`, 'info');
                await renderUsersList();
            } else {
                showToast('Erro ao excluir usuário.', 'danger');
            }
        } catch (e) {
            showToast('Erro ao processar exclusão no servidor.', 'danger');
        }
    }
};

// --- 🎲 ROULETTE / SORTEIO PREMIUM MODULE ---
async function renderRaffle() {
    const now = new Date();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const curYear = String(now.getFullYear());

    const monthSelectStart = document.getElementById('raffle-month-start');
    const yearSelectStart = document.getElementById('raffle-year-start');
    const monthSelectEnd = document.getElementById('raffle-month-end');
    const yearSelectEnd = document.getElementById('raffle-year-end');
    const winnersInput = document.getElementById('raffle-winners-count');

    if (monthSelectStart) monthSelectStart.value = curMonth;
    if (yearSelectStart) yearSelectStart.value = curYear;
    if (monthSelectEnd) monthSelectEnd.value = curMonth;
    if (yearSelectEnd) yearSelectEnd.value = curYear;
    if (winnersInput) winnersInput.value = 1;

    // Hide roulette and winners blocks
    document.getElementById('raffle-roulette-section').style.display = 'none';
    document.getElementById('raffle-winners-section').style.display = 'none';
    document.getElementById('raffle-winners-grid').innerHTML = '';

    lucide.createIcons();
}

async function startRaffle() {
    const monthStart = document.getElementById('raffle-month-start').value;
    const yearStart = document.getElementById('raffle-year-start').value;
    const monthEnd = document.getElementById('raffle-month-end').value;
    const yearEnd = document.getElementById('raffle-year-end').value;
    const winnersCount = parseInt(document.getElementById('raffle-winners-count').value) || 1;

    const startPeriod = `${yearStart}-${monthStart}`;
    const endPeriod = `${yearEnd}-${monthEnd}`;

    if (startPeriod > endPeriod) {
        showToast('O período inicial não pode ser maior que o período final!', 'danger');
        return;
    }

    const events = await StorageManager.getEvents();

    // Filter events: date YYYY-MM-DD falls within startPeriod and endPeriod & not canceled
    const eligibleEvents = events.filter(evt => {
        const evtPeriod = evt.date.substring(0, 7);
        return evtPeriod >= startPeriod && evtPeriod <= endPeriod && evt.status !== 'canceled';
    });

    if (eligibleEvents.length === 0) {
        showToast('Nenhum evento localizado no período selecionado!', 'danger');
        return;
    }

    if (winnersCount < 1) {
        showToast('A quantidade de vencedores deve ser pelo menos 1!', 'danger');
        return;
    }

    if (winnersCount > eligibleEvents.length) {
        showToast(`Número de vencedores (${winnersCount}) excede a quantidade de eventos cadastrados (${eligibleEvents.length})!`, 'danger');
        return;
    }

    // Disable inputs and buttons during draw
    document.getElementById('btn-start-raffle').disabled = true;
    document.getElementById('raffle-month-start').disabled = true;
    document.getElementById('raffle-year-start').disabled = true;
    document.getElementById('raffle-month-end').disabled = true;
    document.getElementById('raffle-year-end').disabled = true;
    document.getElementById('raffle-winners-count').disabled = true;

    // Reset views
    document.getElementById('raffle-roulette-section').style.display = 'block';
    document.getElementById('raffle-winners-section').style.display = 'none';
    document.getElementById('raffle-winners-grid').innerHTML = '';

    const pool = [...eligibleEvents];
    const winners = [];

    // We will do sequential rolls
    let currentRollIndex = 0;

    async function executeNextRoll() {
        if (currentRollIndex >= winnersCount) {
            // Sorteio concluído!
            document.getElementById('raffle-status-title').textContent = 'Sorteio concluído! Parabéns aos vencedores! 🎉';

            // Re-enable controls
            document.getElementById('btn-start-raffle').disabled = false;
            document.getElementById('raffle-month-start').disabled = false;
            document.getElementById('raffle-year-start').disabled = false;
            document.getElementById('raffle-month-end').disabled = false;
            document.getElementById('raffle-year-end').disabled = false;
            document.getElementById('raffle-winners-count').disabled = false;
            return;
        }

        document.getElementById('raffle-status-title').textContent = `Sorteando vencedor ${currentRollIndex + 1} de ${winnersCount}... 🎲`;

        // Pick a random event from the pool
        const randPoolIndex = Math.floor(Math.random() * pool.length);
        const winnerEvent = pool[randPoolIndex];

        // Remove from pool
        pool.splice(randPoolIndex, 1);
        winners.push(winnerEvent);

        // Setup horizontal strip
        const totalStripCards = 40;
        const winnerSlotIndex = 28; // landed card index

        const stripEl = document.getElementById('roulette-strip');
        stripEl.innerHTML = '';
        stripEl.style.transition = 'none';
        stripEl.style.transform = 'translateX(0)';

        // Populate strip
        const stripItems = [];
        for (let i = 0; i < totalStripCards; i++) {
            if (i === winnerSlotIndex) {
                stripItems.push(winnerEvent);
            } else {
                const randomEvt = eligibleEvents[Math.floor(Math.random() * eligibleEvents.length)];
                stripItems.push(randomEvt);
            }
        }

        stripItems.forEach((evt, idx) => {
            const card = document.createElement('div');
            card.className = 'roulette-item';
            if (idx === winnerSlotIndex) {
                card.id = `winner-card-roll-${currentRollIndex}`;
            }
            card.innerHTML = `
                <div>
                    <div class="roulette-item-title">${evt.clientName}</div>
                    <div class="roulette-item-date">${evt.date.split('-').reverse().join('/')}</div>
                </div>
                <div class="roulette-item-creator">
                    <i data-lucide="user" style="width: 10px; height: 10px;"></i>
                    <span>${evt.createdBy || 'sistema'}</span>
                </div>
            `;
            stripEl.appendChild(card);
        });
        lucide.createIcons();

        // Calculate deterministic scroll translation to center winner card
        const containerWidth = document.querySelector('.roulette-wrapper').clientWidth;
        const centerPos = containerWidth / 2;
        const cardWidth = 180;
        const cardGap = 12;
        const cardTotalWidth = cardWidth + cardGap;

        // translation = centerPos - (cardIndex * cardTotalWidth + cardWidth/2)
        const targetTranslation = centerPos - (winnerSlotIndex * cardTotalWidth + (cardWidth / 2));

        // Add random micro-offset to feel realistic
        const microOffset = Math.floor(Math.random() * 80) - 40;
        const finalTranslateX = targetTranslation + microOffset;

        // Visual ticks tracking
        let lastLoggedIndex = -1;
        const tickInterval = setInterval(() => {
            const style = window.getComputedStyle(stripEl);
            const matrix = new WebKitCSSMatrix(style.transform);
            const currentX = matrix.m41;

            // Current index under the needle
            const passingIndex = Math.floor((Math.abs(currentX) + centerPos) / cardTotalWidth);
            if (passingIndex !== lastLoggedIndex && passingIndex >= 0 && passingIndex < totalStripCards) {
                lastLoggedIndex = passingIndex;
                const pointer = document.querySelector('.roulette-pointer');
                if (pointer) {
                    pointer.style.transform = 'translateX(-50%) scaleX(1.4)';
                    setTimeout(() => {
                        pointer.style.transform = 'translateX(-50%) scaleX(1)';
                    }, 60);
                }
            }
        }, 30);

        // Trigger GPU-accelerated spin reflow
        stripEl.offsetHeight;

        // Calculate spin time dynamically depending on number of events (more events = longer spin)
        const numEvents = eligibleEvents.length;
        let spinDurationSeconds = 5;
        if (numEvents > 50) {
            spinDurationSeconds = 9;
        } else if (numEvents > 15) {
            spinDurationSeconds = 7;
        }

        stripEl.style.transition = `transform ${spinDurationSeconds}s cubic-bezier(0.1, 0.85, 0.25, 1)`;
        stripEl.style.transform = `translateX(${finalTranslateX}px)`;

        // Wait for spin completion
        setTimeout(() => {
            clearInterval(tickInterval);

            // Highlight winning card in the carousel
            const winnerCarouselCard = document.getElementById(`winner-card-roll-${currentRollIndex}`);
            if (winnerCarouselCard) {
                winnerCarouselCard.classList.add('winner-glow');
            }

            // Add winner to grid showcase with celebrate bounce
            const winnersSection = document.getElementById('raffle-winners-section');
            const winnersGrid = document.getElementById('raffle-winners-grid');
            winnersSection.style.display = 'block';

            const wCard = document.createElement('div');
            wCard.className = 'winner-card';
            wCard.innerHTML = `
                <div class="winner-name" onclick="if(document.fullscreenElement) document.exitFullscreen(); openEventModal('${winnerEvent.id}');" style="cursor: pointer; text-decoration: underline; color: var(--primary-green-glow); transition: var(--transition-fast);" onmouseover="this.style.color='var(--secondary-yellow-glow)'" onmouseout="this.style.color='var(--primary-green-glow)'" title="Clique para abrir o cadastro do evento">
                    ${winnerEvent.clientName}
                </div>
                <div class="winner-details">
                    <div>📅 <b>Data do Evento:</b> ${winnerEvent.date.split('-').reverse().join('/')}</div>
                    <div>👤 <b>Quem Cadastrou:</b> <strong>${winnerEvent.createdBy || 'sistema'}</strong></div>
                </div>
            `;
            winnersGrid.appendChild(wCard);

            // Sound/Toast celebration
            showToast(`Vencedor sorteado: "${winnerEvent.clientName}"! 🏆`, 'success');
            if (typeof window.triggerConfetti === 'function') {
                window.triggerConfetti();
            }

            // Move to next roll
            currentRollIndex++;
            setTimeout(executeNextRoll, 1800);

        }, spinDurationSeconds * 1000 + 200);
    }

    // Start sequential draws
    executeNextRoll();
}

// --- 🌐 EXPOSE CORE SPA CONTROLLERS TO GLOBAL WINDOW OBJECT ---
window.openEventModal = openEventModal;
window.openStaffModal = openStaffModal;
window.closeAllModals = closeAllModals;
window.saveEventForm = saveEventForm;
window.saveStaffForm = saveStaffForm;
window.navigateTo = navigateTo;
window.showToast = showToast;
window.renderUsersList = renderUsersList;
window.openUserModal = openUserModal;
window.handleUserRoleChange = handleUserRoleChange;
window.saveUserForm = saveUserForm;
window.renderRaffle = renderRaffle;
window.startRaffle = startRaffle;
window.renderPayments = renderPayments;
window.renderAuditLog = renderAuditLog;
window.filterAuditLogs = filterAuditLogs;
window.openAuditDetailsModal = openAuditDetailsModal;

function toggleMobileSidebar() {
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar && overlay) {
        const isOpen = sidebar.classList.toggle('mobile-open');
        overlay.classList.toggle('active');

        // Prevent body scroll behind drawer on mobile
        if (isOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
    }
}
window.toggleMobileSidebar = toggleMobileSidebar;

// --- 💬 WHATSAPP TEMPLATE ENGINE CONTROLLERS ---
window.activeWhatsAppEventId = null;

window.openWhatsAppShareModal = async (eventId) => {
    window.activeWhatsAppEventId = eventId;
    const events = await StorageManager.getEvents();
    const evt = events.find(e => e.id === eventId);
    if (!evt) return;

    const scales = await StorageManager.getEventScale(eventId);
    const hasForneiro = scales.some(s => s.role === 'forneiro');
    if (!hasForneiro) {
        showCustomAlert('Forneiro não Escalado', 'Não é possível compartilhar a escala no WhatsApp porque **não há nenhum forneiro escalado** para este evento. Por favor, escale um forneiro primeiro!', 'alert-triangle');
        return;
    }

    const employees = await StorageManager.getEmployees();

    // Group scales by role
    const roleCounts = {};
    scales.forEach(s => {
        let r = s.role;
        if (r === 'forneiro') r = 'forneiro';
        else if (r === 'garcom') r = 'garçom';
        else if (r === 'garcom_bebida') r = 'garçom bebida';
        else if (r === 'copeira') r = 'copeira';
        else r = 'apoio';
        roleCounts[r] = (roleCounts[r] || 0) + 1;
    });

    const staffLines = Object.keys(roleCounts).map(role => {
        let suffix = '';
        if (role === 'forneiro' && evt.hasFreight === 1 && parseFloat(evt.freightValue || 0) > 0) {
            suffix = ` (+ Frete: R$ ${parseFloat(evt.freightValue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`;
        }
        return `${roleCounts[role]} ${role}${suffix}`;
    }).join('\n');

    // Format Date from YYYY-MM-DD to DD/MM/YY
    let dateStr = evt.date;
    try {
        const parts = evt.date.split('-');
        if (parts.length === 3) {
            dateStr = `${parts[2]}/${parts[1]}/${parts[0].substring(2)}`;
        }
    } catch (e) { }

    const totalVal = parseFloat(evt.price) || 0;
    const paidVal = parseFloat(evt.paidAmount) || 0;
    const remainingVal = totalVal - paidVal;

    let remainingText = '';
    if (remainingVal > 0) {
        remainingText = `*Falta acertar o restante:* R$ ${remainingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} que será no pix \nEstou no aguardo!\n\n`;
    } else {
        remainingText = `*Já pagou tudo* ✅\n\n`;
    }

    let electricOvenText = '';
    if (evt.electricOven === 1) {
        electricOvenText = `\n*OBS: FORNO ELÉTRICO* ⚡\n`;
    }

    let guestDetailsText = `*Quantidade exata de convidados:* ${evt.guests}`;
    if (parseInt(evt.contractChildren) > 0) {
        guestDetailsText += `\nAdultos: ${evt.contractAdults || 0} | Crianças: ${evt.contractChildren || 0}`;
    }

    // Build the exact WhatsApp template requested by the user
    let text = `*Nome completo:* ${evt.clientName}

*Endereço da festa:* 
${evt.location || ''}

*Horário que irá começar:* ${evt.time}hrs 

${guestDetailsText}
${electricOvenText}
${remainingText}*Equipe:*
${staffLines ? staffLines : 'Nenhum profissional escalado'}  

*Tipo de evento:* 
${evt.package} 

*Data do evento:*
${dateStr}

*Contato do contratante:* ${evt.clientPhone ? `wa.me/55${evt.clientPhone.replace(/\D/g, '')}` : 'Não cadastrado'}`;

    document.getElementById('whatsapp-text-content').value = text;
    document.getElementById('modal-whatsapp-share').classList.add('active');
    lucide.createIcons();
};

window.copyWhatsAppMessage = () => {
    const text = document.getElementById('whatsapp-text-content').value;
    window.copyTextToClipboard(text).then(() => {
        showToast('Escala copiada com sucesso!', 'success');
    }).catch(err => {
        showToast('Erro ao copiar texto.', 'danger');
    });
};

window.sendWhatsAppMessage = () => {
    const text = document.getElementById('whatsapp-text-content').value;
    const encodedText = encodeURIComponent(text);
    const url = `https://api.whatsapp.com/send?text=${encodedText}`;
    window.open(url, '_blank');
    showToast('Abrindo WhatsApp...', 'success');
};

// --- 🎫 USER PROFILE DROPDOWN MENU & MODALS LOGIC ---
window.toggleUserProfileMenu = (event) => {
    if (event) event.stopPropagation();
    const popover = document.getElementById('user-profile-popover');
    if (popover) {
        const isShown = popover.style.display === 'flex';
        popover.style.display = isShown ? 'none' : 'flex';
    }
};

document.addEventListener('click', () => {
    const popover = document.getElementById('user-profile-popover');
    if (popover) {
        popover.style.display = 'none';
    }
});

window.openSupportModal = () => {
    closeAllModals();
    const modal = document.getElementById('modal-support');
    if (modal) {
        document.getElementById('form-add-ticket').reset();
        document.getElementById('ticket-image-preview-container').style.display = 'none';
        document.getElementById('ticket-image-preview').src = '';
        window.activeTicketImageBase64 = null;
        modal.classList.add('active');
        lucide.createIcons();
    }
};

window.openChangePasswordModal = (forced = false) => {
    closeAllModals();
    const modal = document.getElementById('modal-change-password');
    if (modal) {
        window.isPasswordChangeForced = forced;
        document.getElementById('form-change-password').reset();
        window.validatePasswordStrengthIndicator();

        const closeBtn = modal.querySelector('.modal-close');
        const cancelBtn = modal.querySelector('.modal-footer .btn-secondary');
        if (forced) {
            if (closeBtn) closeBtn.style.display = 'none';
            if (cancelBtn) cancelBtn.style.display = 'none';
        } else {
            if (closeBtn) closeBtn.style.display = '';
            if (cancelBtn) cancelBtn.style.display = '';
        }

        modal.classList.add('active');
        lucide.createIcons();
    }
};

window.openReleaseNotesModal = () => {
    closeAllModals();
    const modal = document.getElementById('modal-release-notes');
    if (modal) {
        modal.classList.add('active');
        lucide.createIcons();
    }
};

window.activeTicketImageBase64 = null;

window.previewTicketImage = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        showToast('Por favor, selecione apenas arquivos de imagem!', 'danger');
        event.target.value = '';
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        window.activeTicketImageBase64 = e.target.result;
        const container = document.getElementById('ticket-image-preview-container');
        const img = document.getElementById('ticket-image-preview');
        if (container && img) {
            img.src = e.target.result;
            container.style.display = 'block';
        }
    };
    reader.readAsDataURL(file);
};

window.removeTicketImage = () => {
    const fileInput = document.getElementById('ticket-image');
    if (fileInput) fileInput.value = '';
    window.activeTicketImageBase64 = null;
    const container = document.getElementById('ticket-image-preview-container');
    if (container) container.style.display = 'none';
};

window.submitSupportTicket = async (event) => {
    event.preventDefault();
    return window.withButtonLock(event, async () => {
    if (!window.currentUser) {
        showToast('Você precisa estar logado para abrir um chamado!', 'danger');
        return;
    }

    const type = document.getElementById('ticket-type').value;
    const description = document.getElementById('ticket-description').value.trim();

    if (!description) {
        showToast('A descrição é obrigatória!', 'danger');
        return;
    }

    const ticketData = {
        type,
        description,
        image: window.activeTicketImageBase64 || null,
        createdBy: window.currentUser.username
    };

    const res = await StorageManager.addTicket(ticketData);
    if (res.success) {
        showToast('Chamado de suporte enviado com sucesso! 🎫', 'success');
        closeAllModals();

        if (currentView === 'tickets') {
            await renderTicketsList();
        }
    } else {
        showToast('Erro ao enviar chamado de suporte.', 'danger');
    }
    }, 'Enviando...', 'submitSupportTicket');
};

window.validatePasswordStrengthIndicator = () => {
    const newPwd = document.getElementById('pwd-new').value;

    const rules = {
        length: newPwd.length >= 8,
        upper: /[A-Z]/.test(newPwd),
        lower: /[a-z]/.test(newPwd),
        number: /[0-9]/.test(newPwd),
        special: /[!@#$%^&*(),.?":{}|<>]/.test(newPwd)
    };

    for (const key in rules) {
        const el = document.getElementById(`rule-${key}`);
        if (el) {
            if (rules[key]) {
                el.className = 'pwd-rule text-success';
                el.style.color = 'var(--primary-green-glow)';
            } else {
                el.className = 'pwd-rule text-danger';
                el.style.color = 'var(--accent-red-glow)';
            }
        }
    }
};

window.submitChangePassword = async (event) => {
    event.preventDefault();
    if (!window.currentUser) return;
    return window.withButtonLock(event, async () => {

    const currentPassword = document.getElementById('pwd-current').value;
    const newPassword = document.getElementById('pwd-new').value;
    const confirmPassword = document.getElementById('pwd-confirm').value;

    if (newPassword !== confirmPassword) {
        showToast('As senhas não coincidem!', 'danger');
        return;
    }

    const minLength = 8;
    const hasUpper = /[A-Z]/.test(newPassword);
    const hasLower = /[a-z]/.test(newPassword);
    const hasDigit = /[0-9]/.test(newPassword);
    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(newPassword);

    if (newPassword.length < minLength || !hasUpper || !hasLower || !hasDigit || !hasSpecial) {
        showToast('A nova senha não atende aos requisitos de segurança!', 'danger');
        return;
    }

    const res = await StorageManager.changePassword(window.currentUser.id, currentPassword, newPassword);
    if (res.success) {
        showToast('Senha alterada com sucesso! 🔑', 'success');

        if (window.isPasswordChangeForced) {
            window.isPasswordChangeForced = false;
            window.currentUser.mustChangePassword = 0;

            if (localStorage.getItem('pizza_home_active_user')) {
                localStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));
            } else if (sessionStorage.getItem('pizza_home_active_user')) {
                sessionStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));
            }

            closeAllModals();
            checkAuthentication();
        } else {
            closeAllModals();
        }
    } else {
        showToast(res.message || 'Erro ao alterar a senha.', 'danger');
    }
    }, 'Alterando...', 'submitChangePassword');
};

async function renderTicketsList() {
    const container = document.getElementById('tickets-cards-container');
    if (!container) return;

    container.innerHTML = '';

    if (!window.currentUser) {
        container.innerHTML = `
            <div class="glass-card" style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-muted);">
                <i data-lucide="shield-alert" style="width: 48px; height: 48px; margin-bottom: 12px; display: inline-block;"></i>
                <p style="font-size: 14px; font-weight: 600;">Faça login para gerenciar chamados.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    const isAdmin = window.currentUser.username === 'admin';
    const btnCreateTicket = document.getElementById('btn-create-ticket-view');
    if (btnCreateTicket) {
        btnCreateTicket.style.display = 'inline-flex';
    }

    const tickets = await StorageManager.getTickets(isAdmin ? null : window.currentUser.username);
    if (tickets.length === 0) {
        container.innerHTML = `
            <div class="glass-card" style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-muted);">
                <i data-lucide="ticket" style="width: 48px; height: 48px; margin-bottom: 12px; display: inline-block;"></i>
                <p style="font-size: 14px; font-weight: 600;">Nenhum chamado de suporte encontrado.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    tickets.forEach(tkt => {
        const card = document.createElement('div');
        card.className = `ticket-card ${tkt.status === 'resolved' ? 'resolved-opacity' : ''}`;

        let typeLabel = tkt.type;
        if (tkt.type === 'bug') typeLabel = 'Bug';
        if (tkt.type === 'erro') typeLabel = 'Erro';
        if (tkt.type === 'melhorias') typeLabel = 'Melhoria';
        if (tkt.type === 'outros') typeLabel = 'Outros';

        let imgHtml = '';
        if (tkt.image) {
            imgHtml = `
                <img src="${tkt.image}" class="ticket-image-attachment" onclick="openTicketImageModal('${tkt.id}')" title="Clique para ampliar">
                <div class="modal-overlay" id="modal-zoom-image-${tkt.id}" onclick="closeZoomModal('${tkt.id}')" style="z-index: 2000;">
                    <div style="max-width: 90%; max-height: 90%; pointer-events: auto;">
                        <img src="${tkt.image}" style="max-width: 100%; max-height: 90vh; border-radius: var(--border-radius-lg); box-shadow: var(--shadow-lg); object-fit: contain;">
                    </div>
                </div>
            `;
        }

        let dateFormatted = tkt.createdAt;
        try {
            const parts = tkt.createdAt.split(' ');
            if (parts.length === 2) {
                dateFormatted = parts[0].split('-').reverse().join('/') + ' ' + parts[1];
            }
        } catch (e) { }

        let actionsHtml = '';
        if (isAdmin) {
            actionsHtml = tkt.status === 'open'
                ? `<button class="btn btn-primary btn-sm" onclick="toggleTicketStatus('${tkt.id}', 'resolved')" style="padding: 6px 12px; display: inline-flex; align-items: center; gap: 4px;"><i data-lucide="check" style="width: 14px; height: 14px;"></i> Concluir</button>`
                : `<button class="btn btn-secondary btn-sm" onclick="toggleTicketStatus('${tkt.id}', 'open')" style="padding: 6px 12px; display: inline-flex; align-items: center; gap: 4px;"><i data-lucide="rotate-ccw" style="width: 14px; height: 14px;"></i> Reabrir</button>`;
        }

        const chatButton = `<button class="btn btn-secondary btn-sm" onclick="openTicketChat('${tkt.id}')" style="padding: 6px 12px; display: inline-flex; align-items: center; gap: 4px; margin-right: 6px;"><i data-lucide="message-square" style="width: 14px; height: 14px;"></i> Chat</button>`;

        const statusBadge = tkt.status === 'open'
            ? `<span class="badge badge-pending">Aberto</span>`
            : `<span class="badge badge-scaled">Concluído</span>`;

        card.innerHTML = `
            <div class="ticket-header">
                <span class="ticket-type-badge ticket-type-${tkt.type}">${typeLabel}</span>
                ${statusBadge}
            </div>
            <div class="ticket-body">
                <p class="ticket-desc">${tkt.description}</p>
                ${imgHtml}
            </div>
            <div class="ticket-footer">
                <div class="ticket-meta">
                    <span>Enviado por: <strong>${tkt.createdBy}</strong></span>
                    <span>Data: ${dateFormatted}</span>
                </div>
                <div style="display: flex;">
                    ${chatButton}
                    ${actionsHtml}
                </div>
            </div>
        `;
        container.appendChild(card);
    });

    lucide.createIcons();
}

window.openTicketImageModal = (id) => {
    const m = document.getElementById(`modal-zoom-image-${id}`);
    if (m) m.classList.add('active');
};

window.closeZoomModal = (id) => {
    const m = document.getElementById(`modal-zoom-image-${id}`);
    if (m) m.classList.remove('active');
};

window.toggleTicketStatus = async (id, status) => {
    const res = await StorageManager.updateTicketStatus(id, status);
    if (res.success) {
        showToast(status === 'resolved' ? 'Chamado marcado como Concluído! ✅' : 'Chamado reaberto! 🔄', 'success');
        await renderTicketsList();
        if (window.checkNotifications) await window.checkNotifications();
    } else {
        showToast('Erro ao atualizar status do chamado.', 'danger');
    }
};

window.renderTicketsList = renderTicketsList;

window.activeChatTicketId = null;
window.chatIntervalId = null;

window.openTicketChat = async (ticketId) => {
    closeAllModals();
    window.activeChatTicketId = ticketId;

    const modal = document.getElementById('modal-ticket-chat');
    if (!modal) return;

    // Fetch individual ticket to populate the header card
    const tickets = await StorageManager.getTickets();
    const tkt = tickets.find(t => t.id === ticketId);
    if (!tkt) {
        showToast('Chamado não localizado.', 'danger');
        return;
    }

    document.getElementById('chat-active-ticket-id').value = ticketId;
    document.getElementById('chat-modal-title').textContent = `Chat do Chamado #${ticketId.substring(4, 8)}`;

    let typeLabel = tkt.type;
    if (tkt.type === 'bug') typeLabel = 'Bug';
    if (tkt.type === 'erro') typeLabel = 'Erro';
    if (tkt.type === 'melhorias') typeLabel = 'Melhoria';
    if (tkt.type === 'outros') typeLabel = 'Outros';

    const typeBadge = document.getElementById('chat-ticket-type');
    typeBadge.className = `ticket-type-badge ticket-type-${tkt.type}`;
    typeBadge.textContent = typeLabel;

    const statusBadge = document.getElementById('chat-ticket-status');
    statusBadge.className = `badge ${tkt.status === 'open' ? 'badge-pending' : 'badge-scaled'}`;
    statusBadge.textContent = tkt.status === 'open' ? 'Aberto' : 'Concluído';

    document.getElementById('chat-ticket-desc').textContent = tkt.description;

    const imgContainer = document.getElementById('chat-ticket-image-container');
    const imgEl = document.getElementById('chat-ticket-image');
    if (tkt.image) {
        imgEl.src = tkt.image;
        imgContainer.style.display = 'block';
    } else {
        imgContainer.style.display = 'none';
        imgEl.src = '';
    }

    document.getElementById('chat-ticket-author').innerHTML = `Criado por: <strong>${tkt.createdBy}</strong>`;

    let dateFormatted = tkt.createdAt;
    try {
        const parts = tkt.createdAt.split(' ');
        if (parts.length === 2) {
            dateFormatted = parts[0].split('-').reverse().join('/') + ' ' + parts[1];
        }
    } catch (e) { }
    document.getElementById('chat-ticket-date').textContent = `Data: ${dateFormatted}`;

    document.getElementById('chat-input-message').value = '';

    await loadChatMessages(ticketId);

    modal.classList.add('active');
    lucide.createIcons();

    if (window.chatIntervalId) clearInterval(window.chatIntervalId);
    window.chatIntervalId = setInterval(async () => {
        if (window.activeChatTicketId === ticketId && modal.classList.contains('active')) {
            await loadChatMessages(ticketId, false);
        } else {
            clearInterval(window.chatIntervalId);
        }
    }, 3000);
};

window.openTicketChatImageZoom = () => {
    const ticketId = window.activeChatTicketId;
    if (ticketId) {
        window.openTicketImageModal(ticketId);
    }
};

async function loadChatMessages(ticketId, shouldScroll = true) {
    const container = document.getElementById('chat-messages-container');
    if (!container) return;

    const messages = await StorageManager.getTicketMessages(ticketId);

    const currentBubbleCount = container.querySelectorAll('.chat-bubble').length;
    if (currentBubbleCount === messages.length && !shouldScroll) {
        return;
    }

    container.innerHTML = '';

    if (messages.length === 0) {
        container.innerHTML = `
            <div style="text-align: center; padding: 20px 0; color: var(--text-muted); font-size: 12px; font-style: italic;">
                Nenhuma mensagem trocada. Inicie a conversa abaixo.
            </div>
        `;
        return;
    }

    messages.forEach(msg => {
        const bubble = document.createElement('div');
        const isSentByMe = window.currentUser && msg.sender === window.currentUser.username;
        bubble.className = `chat-bubble ${isSentByMe ? 'sent' : 'received'}`;

        let dateFormatted = msg.createdAt;
        try {
            const parts = msg.createdAt.split(' ');
            if (parts.length === 2) {
                dateFormatted = parts[0].split('-').reverse().join('/') + ' ' + parts[1].substring(0, 5);
            }
        } catch (e) { }

        const senderLabel = (!isSentByMe) ? `<span class="chat-sender-name">${msg.sender}</span>` : '';

        bubble.innerHTML = `
            ${senderLabel}
            <div>${msg.message}</div>
            <span class="chat-time">${dateFormatted}</span>
        `;
        container.appendChild(bubble);
    });

    if (shouldScroll) {
        setTimeout(() => {
            container.scrollTop = container.scrollHeight;
        }, 50);
    }
}

window.sendChatMessage = async (event) => {
    event.preventDefault();
    if (!window.currentUser || !window.activeChatTicketId) return;
    return window.withButtonLock(event, async () => {

    const input = document.getElementById('chat-input-message');
    const message = input.value.trim();
    if (!message) return;

    const ticketId = window.activeChatTicketId;
    const sender = window.currentUser.username;

    const res = await StorageManager.sendChatMessage(ticketId, sender, message);
    if (res.success) {
        input.value = '';
        await loadChatMessages(ticketId, true);
    } else {
        showToast('Erro ao enviar mensagem.', 'danger');
    }
    }, null, 'sendChatMessage');
};

// --- 📊 SYSTEM AUDIT LOG SYSTEM FRONTEND ENGINE ---
window.allAuditLogs = [];

function getAuditActionBadgeHtml(action) {
    let actionLabel = action;
    let actionClass = 'badge-pending';
    let extraStyle = '';

    if (action === 'INSERT') {
        actionLabel = 'INSERIR';
        actionClass = 'badge-scaled';
    } else if (action === 'UPDATE') {
        actionLabel = 'ALTERAR';
        actionClass = 'badge-pending';
    } else if (action === 'DELETE') {
        actionLabel = 'EXCLUIR';
        actionClass = 'badge-canceled';
    } else if (action === 'LOGIN') {
        actionLabel = 'LOGIN';
        actionClass = 'badge-scaled';
        extraStyle = 'background: var(--primary-green-glow); color: #fff;';
    } else if (action === 'IMPORT') {
        actionLabel = 'IMPORTAR';
        actionClass = 'badge-scaled';
        extraStyle = 'background: var(--primary-green-glow); color: #fff;';
    } else if (action === 'CLEAR') {
        actionLabel = 'LIMPAR';
        actionClass = 'badge-canceled';
    } else if (action === 'UPDATE_UNAVAILABILITIES') {
        actionLabel = 'ALT. DATAS';
        actionClass = 'badge-pending';
    }

    return `<span class="badge ${actionClass}" style="${extraStyle}">${actionLabel}</span>`;
}

async function renderAuditLog() {
    const tableBody = document.getElementById('audit-list-tbody');
    if (!tableBody) return;

    tableBody.innerHTML = `
        <tr>
            <td colspan="5" style="text-align: center; padding: 40px; color: var(--text-muted);">
                <div class="spinner" style="margin: 0 auto 12px auto; width: 24px; height: 24px; border: 2px solid var(--border-glass); border-top-color: var(--primary-green-glow); border-radius: 50%; animation: spin 1s linear infinite;"></div>
                Carregando registros de auditoria...
            </td>
        </tr>
    `;

    try {
        const logs = await StorageManager.getAuditLogs();
        window.allAuditLogs = Array.isArray(logs) ? logs : [];

        // Populate user filter dynamically
        const userFilterEl = document.getElementById('audit-filter-user');
        if (userFilterEl) {
            const currentVal = userFilterEl.value;
            const uniqueUsers = [...new Set(window.allAuditLogs.map(l => l.user).filter(Boolean))].sort();
            userFilterEl.innerHTML = '<option value="">Todos Usuários</option>';
            uniqueUsers.forEach(user => {
                const opt = document.createElement('option');
                opt.value = user;
                opt.textContent = user;
                userFilterEl.appendChild(opt);
            });
            if (uniqueUsers.includes(currentVal)) {
                userFilterEl.value = currentVal;
            }
        }

        filterAuditLogs();
    } catch (err) {
        console.error('Erro ao renderizar auditoria:', err);
        tableBody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align: center; padding: 40px; color: var(--accent-red-glow);">
                    Erro ao carregar os logs de auditoria do servidor.
                </td>
            </tr>
        `;
    }
}

function filterAuditLogs(resetPage = true) {
    const tableBody = document.getElementById('audit-list-tbody');
    if (!tableBody) return;

    const query = document.getElementById('audit-search').value.toLowerCase().trim();
    const userFilterEl = document.getElementById('audit-filter-user');
    const userFilter = userFilterEl ? userFilterEl.value : '';
    const actionFilter = document.getElementById('audit-filter-action').value;
    const entityFilter = document.getElementById('audit-filter-entity').value;

    const filtered = window.allAuditLogs.filter(log => {
        // Query match (user, action, entity, details)
        const userMatch = (log.user || '').toLowerCase().includes(query);
        const actionMatchQuery = (log.action || '').toLowerCase().includes(query);
        const entityMatchQuery = (log.entity || '').toLowerCase().includes(query);
        const detailsMatch = (log.details || '').toLowerCase().includes(query);
        const matchesSearch = !query || userMatch || actionMatchQuery || entityMatchQuery || detailsMatch;

        // User Filter match
        const matchesUser = !userFilter || log.user === userFilter;

        // Action Filter match
        const matchesAction = !actionFilter || log.action === actionFilter;

        // Entity Filter match
        const matchesEntity = !entityFilter || log.entity === entityFilter;

        return matchesSearch && matchesUser && matchesAction && matchesEntity;
    });

    // Pagination logic
    const logsPerPage = 15;
    window.auditCurrentPage = window.auditCurrentPage || 1;
    if (resetPage) {
        window.auditCurrentPage = 1;
    }

    const totalLogs = filtered.length;
    const totalPages = Math.ceil(totalLogs / logsPerPage);

    // Clamp current page
    if (window.auditCurrentPage < 1) window.auditCurrentPage = 1;
    if (window.auditCurrentPage > totalPages) window.auditCurrentPage = totalPages;

    const startIndex = (window.auditCurrentPage - 1) * logsPerPage;
    const endIndex = Math.min(startIndex + logsPerPage, totalLogs);
    const paginated = filtered.slice(startIndex, endIndex);

    // Update Pagination UI elements
    const pagContainer = document.getElementById('audit-pagination-container');
    const pagInfo = document.getElementById('audit-pagination-info');

    if (pagContainer) {
        if (totalLogs > logsPerPage) {
            pagContainer.style.display = 'flex';
            if (pagInfo) {
                pagInfo.textContent = `Exibindo ${totalLogs === 0 ? 0 : startIndex + 1}-${endIndex} de ${totalLogs} registros (Pág. ${window.auditCurrentPage}/${totalPages})`;
            }
            renderAuditPagination(totalPages);
        } else {
            pagContainer.style.display = 'none';
        }
    }

    tableBody.innerHTML = '';

    if (paginated.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align: center; padding: 40px; color: var(--text-muted);">
                    Nenhum registro de auditoria encontrado com os filtros aplicados.
                </td>
            </tr>
        `;
        return;
    }

    // Entity mapping dictionary
    const entityMap = {
        'event': 'Evento',
        'employee': 'Colaborador',
        'user': 'Usuário',
        'scale': 'Escala',
        'payment': 'Acerto Freelancer',
        'config': 'Configuração',
        'ticket': 'Suporte',
        'database': 'Banco de Dados'
    };

    paginated.forEach(log => {
        const tr = document.createElement('tr');

        // Date time parsing and formatting
        let formattedDate = log.timestamp;
        try {
            const dateObj = new Date(log.timestamp);
            if (!isNaN(dateObj.getTime())) {
                const day = String(dateObj.getDate()).padStart(2, '0');
                const month = String(dateObj.getMonth() + 1).padStart(2, '0');
                const year = dateObj.getFullYear();
                const hours = String(dateObj.getHours()).padStart(2, '0');
                const minutes = String(dateObj.getMinutes()).padStart(2, '0');
                const seconds = String(dateObj.getSeconds()).padStart(2, '0');
                formattedDate = `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
            }
        } catch (e) { }

        // Action Badge mapping
        let actionBadge = getAuditActionBadgeHtml(log.action);

        const entityLabel = entityMap[log.entity] || log.entity;

        // Details content
        const detailsText = log.details || '-';

        // Action Buttons. Detail comparisons are only relevant if we have old_state or new_state
        const hasDetailsButton = log.old_state || log.new_state;
        const actionBtnHtml = hasDetailsButton
            ? `<button class="btn btn-secondary btn-sm" onclick="openAuditDetailsModal(${log.id})" style="padding: 4px 8px; display: inline-flex; align-items: center; gap: 4px;"><i data-lucide="eye" style="width: 12px; height: 12px;"></i> Detalhes</button>`
            : `<span style="font-size: 11px; color: var(--text-muted); font-style: italic;">Sem diff</span>`;

        tr.innerHTML = `
            <td data-label="Data / Hora"><span style="font-family: monospace; font-size: 12px;">${formattedDate}</span></td>
            <td data-label="Usuário"><strong style="color: var(--text-pure);">${log.user}</strong></td>
            <td data-label="Ação / Entidade">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    ${actionBadge}
                    <span style="font-size: 11px; color: var(--text-secondary); background: rgba(255,255,255,0.05); padding: 2px 6px; border-radius: 4px;">${entityLabel}</span>
                </div>
            </td>
            <td data-label="Detalhes"><span style="font-size: 13px; line-height: 1.4;">${detailsText}</span></td>
            <td style="text-align: right;">${actionBtnHtml}</td>
        `;

        tableBody.appendChild(tr);
    });

    lucide.createIcons();
}

window.changeAuditPage = (delta) => {
    window.auditCurrentPage = (window.auditCurrentPage || 1) + delta;
    filterAuditLogs(false);
};

function renderAuditPagination(totalPages) {
    const container = document.getElementById('audit-pagination-buttons');
    if (!container) return;
    container.innerHTML = '';

    if (totalPages <= 1) return;

    // Previous Button
    const prevBtn = document.createElement('button');
    prevBtn.className = 'btn btn-secondary btn-sm';
    prevBtn.style.padding = '6px 12px';
    prevBtn.style.fontSize = '12px';
    prevBtn.style.height = '32px';
    prevBtn.textContent = 'Anterior';
    prevBtn.disabled = (window.auditCurrentPage === 1);
    prevBtn.onclick = () => window.changeAuditPage(-1);
    container.appendChild(prevBtn);

    const range = 1;
    const pages = [];

    for (let i = 1; i <= totalPages; i++) {
        if (
            i === 1 ||
            i === totalPages ||
            (i >= window.auditCurrentPage - range && i <= window.auditCurrentPage + range)
        ) {
            pages.push(i);
        } else if (pages[pages.length - 1] !== '...') {
            pages.push('...');
        }
    }

    pages.forEach(p => {
        if (p === '...') {
            const dots = document.createElement('span');
            dots.style.color = 'var(--text-muted)';
            dots.style.padding = '0 4px';
            dots.textContent = '...';
            container.appendChild(dots);
        } else {
            const btn = document.createElement('button');
            btn.className = p === window.auditCurrentPage ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
            btn.style.padding = '6px 12px';
            btn.style.fontSize = '12px';
            btn.style.height = '32px';
            btn.textContent = p;
            btn.onclick = () => {
                window.auditCurrentPage = p;
                filterAuditLogs(false);
            };
            container.appendChild(btn);
        }
    });

    // Next Button
    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn btn-secondary btn-sm';
    nextBtn.style.padding = '6px 12px';
    nextBtn.style.fontSize = '12px';
    nextBtn.style.height = '32px';
    nextBtn.textContent = 'Próximo';
    nextBtn.disabled = (window.auditCurrentPage === totalPages);
    nextBtn.onclick = () => window.changeAuditPage(1);
    container.appendChild(nextBtn);
}

function openAuditDetailsModal(logId) {
    const log = window.allAuditLogs.find(l => l.id === logId);
    if (!log) {
        showToast('Log de auditoria não localizado.', 'danger');
        return;
    }

    // Populate metadata
    document.getElementById('audit-detail-user').textContent = log.user;

    let formattedDate = log.timestamp;
    try {
        const dateObj = new Date(log.timestamp);
        if (!isNaN(dateObj.getTime())) {
            const day = String(dateObj.getDate()).padStart(2, '0');
            const month = String(dateObj.getMonth() + 1).padStart(2, '0');
            const year = dateObj.getFullYear();
            const hours = String(dateObj.getHours()).padStart(2, '0');
            const minutes = String(dateObj.getMinutes()).padStart(2, '0');
            const seconds = String(dateObj.getSeconds()).padStart(2, '0');
            formattedDate = `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
        }
    } catch (e) { }
    document.getElementById('audit-detail-time').textContent = formattedDate;

    // Action Badge
    let actionBadge = getAuditActionBadgeHtml(log.action);
    const actionContainer = document.getElementById('audit-detail-action');
    actionContainer.innerHTML = actionBadge;

    const entityMap = {
        'event': 'Evento',
        'employee': 'Colaborador',
        'user': 'Usuário',
        'scale': 'Escala',
        'payment': 'Acerto Freelancer',
        'config': 'Configuração',
        'ticket': 'Suporte',
        'database': 'Banco de Dados'
    };
    document.getElementById('audit-detail-entity').textContent = entityMap[log.entity] || log.entity;

    const tbody = document.getElementById('audit-diff-tbody');
    tbody.innerHTML = '';

    let oldState = null;
    let newState = null;

    try {
        if (log.old_state) oldState = JSON.parse(log.old_state);
    } catch (e) {
        console.error('Erro ao fazer parse do old_state:', e);
    }

    try {
        if (log.new_state) newState = JSON.parse(log.new_state);
    } catch (e) {
        console.error('Erro ao fazer parse do new_state:', e);
    }

    // Collect all unique keys from both states
    const allKeys = new Set();
    if (oldState && typeof oldState === 'object') {
        Object.keys(oldState).forEach(k => allKeys.add(k));
    }
    if (newState && typeof newState === 'object') {
        Object.keys(newState).forEach(k => allKeys.add(k));
    }

    // Exclude password and image/binary base64 attributes to prevent visual clutter
    const excludedKeys = ['password', 'image', 'contractSignature', 'company_logo'];
    excludedKeys.forEach(k => allKeys.delete(k));

    // Translation mapping
    const fieldTranslations = {
        // Event
        'clientName': 'Nome do Cliente',
        'date': 'Data do Evento',
        'time': 'Horário de Início',
        'duration': 'Duração (Horas)',
        'extraHours': 'Horas Extras',
        'guests': 'Nº de Convidados',
        'package': 'Pacote',
        'price': 'Preço Total (R$)',
        'paidAmount': 'Valor Pago (R$)',
        'location': 'Local do Evento',
        'status': 'Status do Evento',
        'notes': 'Observações',
        'clientPhone': 'Telefone do Cliente',
        'createdBy': 'Criado Por',
        'contractSigned': 'Contrato Assinado',
        'contractSignatureName': 'Nome do Signatário',
        'contractSignatureCPF': 'CPF do Signatário',
        'contractSignatureDate': 'Data da Assinatura',
        'contractAdults': 'Convidados Adultos',
        'contractChildren': 'Convidados Crianças',
        'contractPaymentMethod': 'Forma de Pagamento',
        'contractDuration': 'Duração Contrato (Horas)',

        // Employee
        'name': 'Nome',
        'role': 'Função',
        'contract': 'Tipo de Contrato',
        'rate': 'Valor Diária Padrão (R$)',
        'pixType': 'Tipo de Chave PIX',
        'pixKey': 'Chave PIX',
        'active': 'Cadastro Ativo',
        'phone': 'Telefone',
        'unavailableDates': 'Datas Bloqueadas',

        // User
        'username': 'Nome de Usuário',
        'permissions': 'Permissões Específicas',

        // Ticket
        'type': 'Tipo de Chamado',
        'description': 'Descrição do Chamado',

        // Scale
        'eventId': 'ID do Evento',
        'employeeId': 'ID do Colaborador',

        // Payment
        'paidAt': 'Data/Hora Pagamento',

        // Config
        'company_name': 'Nome da Empresa',
        'company_cnpj': 'CNPJ da Empresa',
        'company_address': 'Endereço da Empresa'
    };

    // Helper value formatter for nice display
    const formatVal = (val, fieldName) => {
        if (val === null || val === undefined) return '';
        if (typeof val === 'boolean') return val ? 'Sim' : 'Não';
        if (fieldName === 'active' || fieldName === 'contractSigned') {
            return val ? 'Sim' : 'Não';
        }
        if (fieldName === 'date' && typeof val === 'string' && val.includes('-')) {
            return val.split('-').reverse().join('/');
        }
        if (fieldName === 'price' || fieldName === 'paidAmount' || fieldName === 'rate') {
            return `R$ ${parseFloat(val).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
        }
        if (typeof val === 'object') return JSON.stringify(val);
        return String(val);
    };

    const areValuesEqual = (val1, val2) => {
        if (val1 === val2) return true;
        if (val1 === undefined || val1 === null || val2 === undefined || val2 === null) {
            return val1 === val2;
        }
        if (Array.isArray(val1) && Array.isArray(val2)) {
            if (val1.length !== val2.length) return false;
            const sorted1 = [...val1].sort();
            const sorted2 = [...val2].sort();
            return sorted1.every((v, i) => v === sorted2[i]);
        }
        if (typeof val1 === 'object' && typeof val2 === 'object') {
            return JSON.stringify(val1) === JSON.stringify(val2);
        }
        return String(val1) === String(val2);
    };

    let diffCount = 0;

    Array.from(allKeys).sort().forEach(key => {
        const oldValRaw = oldState ? oldState[key] : undefined;
        const newValRaw = newState ? newState[key] : undefined;

        // Perform comparison
        if (!areValuesEqual(oldValRaw, newValRaw)) {
            diffCount++;
            const fieldLabel = fieldTranslations[key] || key;

            const tr = document.createElement('tr');

            const isDateArr = (key === 'unavailableDates');
            const isPermArr = (key === 'permissions');
            const isArrayField = isDateArr || isPermArr || (Array.isArray(oldValRaw) || Array.isArray(newValRaw));

            let oldTd = '';
            let newTd = '';

            if (isArrayField) {
                const oldArr = Array.isArray(oldValRaw) ? oldValRaw : [];
                const newArr = Array.isArray(newValRaw) ? newValRaw : [];

                const formatItem = (item) => {
                    if (isDateArr) {
                        if (typeof item === 'string' && item.includes('-')) {
                            return item.split('-').reverse().join('/');
                        }
                        return String(item);
                    }
                    if (isPermArr) {
                        const permMap = {
                            'audit:access': 'Auditoria 📊',
                            'events:write': 'Eventos 📅',
                            'employees:write': 'Colaboradores 👥',
                            'users:write': 'Usuários 🔑',
                            'payments:write': 'Pagamentos 💰',
                            'config:write': 'Configurações ⚙️',
                            'tickets:write': 'Suporte 🛠️'
                        };
                        return permMap[item] || item;
                    }
                    return String(item);
                };

                if (log.action === 'INSERT') {
                    oldTd = `<span style="color: var(--text-muted); font-style: italic;">(Vazio)</span>`;
                    const formattedNew = [...newArr].sort().map(formatItem).join(', ');
                    newTd = formattedNew !== ''
                        ? `<div style="color: var(--primary-green-glow); font-weight: 600;">${formattedNew}</div>`
                        : `<span style="color: var(--text-muted); font-style: italic;">(Nenhum item)</span>`;
                } else if (log.action === 'DELETE') {
                    const formattedOld = [...oldArr].sort().map(formatItem).join(', ');
                    oldTd = formattedOld !== ''
                        ? `<span style="color: var(--accent-red-glow); text-decoration: line-through;">${formattedOld}</span>`
                        : `<span style="color: var(--text-muted); font-style: italic;">(Nenhum item)</span>`;
                    newTd = `<span style="color: var(--text-muted); font-style: italic;">(Excluído)</span>`;
                } else {
                    // UPDATE
                    const formattedOld = [...oldArr].sort().map(formatItem).join(', ');
                    oldTd = formattedOld !== '' ? formattedOld : `<span style="color: var(--text-muted); font-style: italic;">(Vazio)</span>`;

                    const added = newArr.filter(x => !oldArr.includes(x));
                    const removed = oldArr.filter(x => !newArr.includes(x));

                    let newTdContent = '';
                    if (added.length > 0) {
                        const formattedAdded = [...added].sort().map(formatItem).join(', ');
                        const label = isDateArr ? 'Bloqueou' : 'Adicionou';
                        newTdContent += `<div style="color: var(--primary-green-glow); font-weight: 600; margin-bottom: 4px;">➕ <strong>${label}:</strong> ${formattedAdded}</div>`;
                    }
                    if (removed.length > 0) {
                        const formattedRemoved = [...removed].sort().map(formatItem).join(', ');
                        const label = isDateArr ? 'Liberou' : 'Removeu';
                        newTdContent += `<div style="color: var(--accent-red-glow); font-weight: 600;">🔓 <strong>${label}:</strong> ${formattedRemoved}</div>`;
                    }

                    if (newTdContent === '') {
                        const formattedNew = [...newArr].sort().map(formatItem).join(', ');
                        newTdContent = formattedNew !== '' ? formattedNew : `<span style="color: var(--text-muted); font-style: italic;">(Vazio)</span>`;
                    }
                    newTd = newTdContent;
                }
            } else {
                // Non-array field
                const oldValFormatted = oldValRaw !== undefined ? formatVal(oldValRaw, key) : '';
                const newValFormatted = newValRaw !== undefined ? formatVal(newValRaw, key) : '';

                if (log.action === 'INSERT') {
                    oldTd = `<span style="color: var(--text-muted); font-style: italic;">(Vazio)</span>`;
                    newTd = `<span style="color: var(--primary-green-glow); font-weight: 600;">${newValFormatted}</span>`;
                } else if (log.action === 'DELETE') {
                    oldTd = `<span style="color: var(--accent-red-glow); text-decoration: line-through;">${oldValFormatted}</span>`;
                    newTd = `<span style="color: var(--text-muted); font-style: italic;">(Excluído)</span>`;
                } else {
                    oldTd = oldValFormatted !== ''
                        ? `<span style="color: var(--accent-red-glow); text-decoration: line-through;">${oldValFormatted}</span>`
                        : `<span style="color: var(--text-muted); font-style: italic;">(Vazio)</span>`;
                    newTd = newValFormatted !== ''
                        ? `<span style="color: var(--primary-green-glow); font-weight: 600;">${newValFormatted}</span>`
                        : `<span style="color: var(--text-muted); font-style: italic;">(Vazio)</span>`;
                }
            }

            tr.innerHTML = `
                <td style="word-break: break-word; white-space: normal; overflow-wrap: break-word;"><strong>${fieldLabel}</strong></td>
                <td style="word-break: break-word; white-space: normal; overflow-wrap: break-word;">${oldTd}</td>
                <td style="word-break: break-word; white-space: normal; overflow-wrap: break-word;">${newTd}</td>
            `;
            tbody.appendChild(tr);
        }
    });

    if (diffCount === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="3" style="text-align: center; color: var(--text-muted); padding: 20px;">
                    Nenhuma diferença detectável nos campos.
                </td>
            </tr>
        `;
    }

    document.getElementById('modal-audit-details').classList.add('active');
    lucide.createIcons();
}

// --- 🔔 NOTIFICATIONS SYSTEM CLIENT ENGINE ---
window.toggleNotificationMenu = (event) => {
    if (event) event.stopPropagation();
    const popover = document.getElementById('notification-popover');
    if (popover) {
        const isShown = popover.style.display === 'flex';
        popover.style.display = isShown ? 'none' : 'flex';
        if (!isShown) {
            window.checkNotifications(); // Refresh notifications list
        }
    }
};

// Click outside helper to auto-close notifications menu
document.addEventListener('click', (e) => {
    const popover = document.getElementById('notification-popover');
    const bellBtn = document.getElementById('notification-bell-btn');
    if (popover && bellBtn && !popover.contains(e.target) && !bellBtn.contains(e.target)) {
        popover.style.display = 'none';
    }
});

window.checkNotifications = async () => {
    if (!window.currentUser) return;

    const notifications = await StorageManager.getNotifications(window.currentUser.username);

    const badge = document.getElementById('notification-badge');
    const unreadCount = notifications.filter(n => !n.isRead).length;

    if (badge) {
        if (unreadCount > 0) {
            badge.textContent = unreadCount;
            badge.style.display = 'block';
        } else {
            badge.style.display = 'none';
        }
    }

    const container = document.getElementById('notifications-list-container');
    if (container) {
        container.innerHTML = '';
        if (notifications.length === 0) {
            container.innerHTML = `
                <div style="text-align: center; padding: 16px 0; color: var(--text-muted); font-size: 12px;">
                    Nenhuma notificação por enquanto.
                </div>
            `;
            return;
        }

        notifications.forEach(n => {
            const el = document.createElement('div');
            el.style.background = n.isRead ? 'rgba(255,255,255,0.02)' : 'rgba(46, 213, 115, 0.08)';
            el.style.border = '1px solid ' + (n.isRead ? 'var(--border-glass)' : 'rgba(46, 213, 115, 0.25)');
            el.style.borderRadius = 'var(--border-radius-sm)';
            el.style.padding = '8px 32px 8px 10px';
            el.style.fontSize = '12px';
            el.style.color = n.isRead ? 'var(--text-secondary)' : 'var(--text-pure)';
            el.style.display = 'flex';
            el.style.flexDirection = 'column';
            el.style.gap = '4px';
            el.style.position = 'relative';
            el.style.transition = 'all 0.2s ease';

            const isPixNotif = n.message.toLowerCase().includes('comprovante pix');
            if (isPixNotif) {
                el.style.cursor = 'pointer';
                el.title = 'Clique para ver o contrato e liberar o PIX';

                el.addEventListener('mouseenter', () => {
                    el.style.background = 'rgba(234, 179, 8, 0.1)';
                    el.style.borderColor = 'rgba(234, 179, 8, 0.4)';
                });
                el.addEventListener('mouseleave', () => {
                    el.style.background = n.isRead ? 'rgba(255,255,255,0.02)' : 'rgba(46, 213, 115, 0.08)';
                    el.style.borderColor = n.isRead ? 'var(--border-glass)' : 'rgba(46, 213, 115, 0.25)';
                });

                el.addEventListener('click', async (e) => {
                    if (e.target.closest('.delete-notif-btn')) return;

                    const popover = document.getElementById('notification-popover');
                    if (popover) popover.style.display = 'none';

                    const match = n.message.match(/com\s+"([^"]+)"/i);
                    const clientName = (match && match[1]) ? match[1] : '';

                    await navigateTo('contracts', clientName);
                });
            }

            let timeFormatted = n.createdAt;
            try {
                const parts = n.createdAt.split(' ');
                if (parts.length === 2) {
                    timeFormatted = parts[0].split('-').reverse().join('/') + ' ' + parts[1];
                }
            } catch (e) { }

            el.innerHTML = `
                <div style="line-height: 1.4; padding-right: 4px;">${n.message}</div>
                <div style="font-size: 10px; color: var(--text-muted); text-align: left; margin-top: 4px;">${timeFormatted}</div>
                <button class="delete-notif-btn" onclick="deleteNotification(event, '${n.id}')" title="Excluir Notificação" style="position: absolute; top: 6px; right: 6px; background: none; border: none; padding: 4px; color: var(--text-muted); cursor: pointer; display: flex; align-items: center; justify-content: center; border-radius: 4px; transition: var(--transition-fast);" onmouseover="this.style.color='var(--accent-red-glow)'; this.style.background='rgba(255, 255, 255, 0.05)';" onmouseout="this.style.color='var(--text-muted)'; this.style.background='none';">
                    <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                </button>
            `;
            container.appendChild(el);
        });

        lucide.createIcons();
    }
};

window.deleteNotification = async (event, id) => {
    if (event) event.stopPropagation();
    try {
        const res = await StorageManager.deleteNotification(id);
        if (res.success) {
            await window.checkNotifications();
            showToast('Notificação excluída!', 'success');
        } else {
            showToast('Erro ao excluir notificação.', 'error');
        }
    } catch (e) {
        console.error(e);
        showToast('Erro ao excluir notificação.', 'error');
    }
};

window.markAllNotificationsRead = async (event) => {
    if (event) event.stopPropagation();
    if (!window.currentUser) return;

    const res = await StorageManager.markNotificationsRead(window.currentUser.username);
    if (res.success) {
        await window.checkNotifications();
        showToast('Notificações marcadas como lidas!', 'success');
    }
};

// Polling interval loop to check for active notifications
setInterval(() => {
    if (window.currentUser && window.checkNotifications) {
        window.checkNotifications();
    }
}, 10000); // 10 seconds interval

// --- 👤 USER PROFILE EDITING AND AVATAR HANDLERS ---
window.updateSidebarAvatar = () => {
    const avatarWrapper = document.querySelector('.sidebar-footer .avatar-wrapper');
    const displayUsername = document.getElementById('sidebar-display-username');
    if (!avatarWrapper || !window.currentUser) return;

    if (displayUsername) {
        displayUsername.textContent = window.currentUser.username;
    }

    if (window.currentUser.profile_picture) {
        avatarWrapper.innerHTML = `<img src="${window.currentUser.profile_picture}" alt="Avatar">`;
    } else {
        const initials = (window.currentUser.username || 'PH').substring(0, 2).toUpperCase();
        avatarWrapper.innerHTML = initials;
    }
};

window.openUserProfileModal = () => {
    closeAllModals();
    const modal = document.getElementById('modal-user-profile');
    if (!modal || !window.currentUser) return;

    // Reset change password inputs
    document.getElementById('profile-pwd-current').value = '';
    document.getElementById('profile-pwd-new').value = '';
    document.getElementById('profile-pwd-confirm').value = '';

    // Set fields
    document.getElementById('profile-username').value = window.currentUser.username;

    // Set contracts page limit if they have permission contracts:access
    const pageGroup = document.getElementById('profile-contracts-per-page-group');
    if (hasPermission('contracts:access')) {
        pageGroup.style.display = 'block';
        document.getElementById('profile-contracts-per-page').value = window.currentUser.contracts_per_page || 12;
    } else {
        pageGroup.style.display = 'none';
        document.getElementById('profile-contracts-per-page').value = '';
    }

    // Set image preview
    const previewCircle = document.getElementById('profile-picture-preview-circle');
    if (window.currentUser.profile_picture) {
        previewCircle.innerHTML = `<img src="${window.currentUser.profile_picture}" alt="Avatar">`;
    } else {
        const initials = (window.currentUser.username || 'PH').substring(0, 2).toUpperCase();
        previewCircle.innerHTML = initials;
    }

    // Save current image base64 locally in state so we can refer to it when submitting or deleting
    window.profileImageTempBase64 = window.currentUser.profile_picture || null;

    modal.classList.add('active');
};

window.handleProfilePictureUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    if (file.size > 1 * 1024 * 1024) { // 1MB limit check before canvas processing just in case
        showToast('Escolha uma imagem menor que 1MB.', 'danger');
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
            // Resize to 128x128 for excellent profile avatar display and small base64 payload size
            const canvas = document.createElement('canvas');
            canvas.width = 128;
            canvas.height = 128;
            const ctx = canvas.getContext('2d');

            // Draw cropped to square
            const size = Math.min(img.width, img.height);
            const sx = (img.width - size) / 2;
            const sy = (img.height - size) / 2;

            ctx.drawImage(img, sx, sy, size, size, 0, 0, 128, 128);

            const base64 = canvas.toDataURL('image/jpeg', 0.85); // JPEG compression
            window.profileImageTempBase64 = base64;

            const previewCircle = document.getElementById('profile-picture-preview-circle');
            if (previewCircle) {
                previewCircle.innerHTML = `<img src="${base64}" alt="Avatar">`;
            }
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
};

window.removeProfilePicture = () => {
    window.profileImageTempBase64 = null;
    const previewCircle = document.getElementById('profile-picture-preview-circle');
    if (previewCircle && window.currentUser) {
        const initials = (window.currentUser.username || 'PH').substring(0, 2).toUpperCase();
        previewCircle.innerHTML = initials;
    }
    // Reset file input value
    const fileInput = document.getElementById('profile-picture-file');
    if (fileInput) fileInput.value = '';
};

window.submitUserProfile = async (event) => {
    if (event) event.preventDefault();
    if (!window.currentUser) return;
    return window.withButtonLock(event || '#modal-user-profile .btn-primary', async () => {

    const username = document.getElementById('profile-username').value.trim();
    if (!username) {
        showToast('Nome de usuário é obrigatório.', 'danger');
        return;
    }

    const contractsPerPageVal = document.getElementById('profile-contracts-per-page').value;
    const contracts_per_page = contractsPerPageVal ? parseInt(contractsPerPageVal) : 12;

    const currentPassword = document.getElementById('profile-pwd-current').value;
    const newPassword = document.getElementById('profile-pwd-new').value;
    const confirmPassword = document.getElementById('profile-pwd-confirm').value;

    const profileData = {
        username,
        profile_picture: window.profileImageTempBase64,
        contracts_per_page
    };

    if (currentPassword || newPassword || confirmPassword) {
        if (!currentPassword || !newPassword || !confirmPassword) {
            showToast('Para alterar a senha, preencha todos os campos de senha.', 'danger');
            return;
        }
        if (newPassword !== confirmPassword) {
            showToast('A nova senha e a confirmação não coincidem!', 'danger');
            return;
        }
        profileData.currentPassword = currentPassword;
        profileData.newPassword = newPassword;
    }

    const res = await StorageManager.updateProfile(window.currentUser.id, profileData);
    if (res.success && res.user) {
        // Update window.currentUser and local storage session
        window.currentUser = res.user;

        if (localStorage.getItem('pizza_home_active_user')) {
            localStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));
        } else if (sessionStorage.getItem('pizza_home_active_user')) {
            sessionStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));
        } else {
            localStorage.setItem('pizza_home_active_user', JSON.stringify(window.currentUser));
        }

        // Update sidebar and view
        window.updateSidebarAvatar();
        closeAllModals();
        showToast('Perfil atualizado com sucesso!', 'success');

        // If they had contracts open, re-render to apply pagination changes
        if (currentView === 'contracts') {
            window.contractsCurrentPage = 1;
            await renderContracts();
        }
    } else {
        showToast(res.error || 'Erro ao atualizar perfil.', 'danger');
    }
    }, 'Salvando...', 'submitUserProfile');
};

// --- 📄 CONTRACTS PAGINATION HANDLER ---
window.changeContractsPage = async (delta) => {
    window.contractsCurrentPage = (window.contractsCurrentPage || 1) + delta;
    await renderContracts();
};

window.handleContractsSearch = async () => {
    const input = document.getElementById('contracts-search-input');
    if (input) {
        window.contractsSearchQuery = input.value.trim().toLowerCase();
        window.contractsCurrentPage = 1;
        await renderContracts();
    }
};

window.renderContractsPagination = (totalPages) => {
    const container = document.getElementById('contracts-pagination-buttons');
    if (!container) return;
    container.innerHTML = '';

    if (totalPages <= 1) return;

    // Previous Button
    const prevBtn = document.createElement('button');
    prevBtn.className = 'btn btn-secondary btn-sm';
    prevBtn.style.padding = '6px 12px';
    prevBtn.style.fontSize = '12px';
    prevBtn.style.height = '32px';
    prevBtn.textContent = 'Anterior';
    prevBtn.disabled = (window.contractsCurrentPage === 1);
    prevBtn.onclick = () => window.changeContractsPage(-1);
    container.appendChild(prevBtn);

    const range = 1; // Number of pages to show around current page
    const pages = [];

    for (let i = 1; i <= totalPages; i++) {
        if (
            i === 1 ||
            i === totalPages ||
            (i >= window.contractsCurrentPage - range && i <= window.contractsCurrentPage + range)
        ) {
            pages.push(i);
        } else if (pages[pages.length - 1] !== '...') {
            pages.push('...');
        }
    }

    pages.forEach(p => {
        if (p === '...') {
            const el = document.createElement('span');
            el.textContent = '...';
            el.style.color = 'var(--text-muted)';
            el.style.padding = '0 4px';
            el.style.fontSize = '13px';
            container.appendChild(el);
        } else {
            const btn = document.createElement('button');
            btn.className = p === window.contractsCurrentPage ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
            btn.style.padding = '6px 12px';
            btn.style.fontSize = '12px';
            btn.style.height = '32px';
            btn.style.minWidth = '32px';
            btn.textContent = p;
            btn.onclick = async () => {
                window.contractsCurrentPage = p;
                await renderContracts();
            };
            container.appendChild(btn);
        }
    });

    // Next Button
    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn btn-secondary btn-sm';
    nextBtn.style.padding = '6px 12px';
    nextBtn.style.fontSize = '12px';
    nextBtn.style.height = '32px';
    nextBtn.textContent = 'Próximo';
    nextBtn.disabled = (window.contractsCurrentPage === totalPages);
    nextBtn.onclick = () => window.changeContractsPage(1);
    container.appendChild(nextBtn);
};

// --- 🎲 RAFFLE FULLSCREEN CONTROLLER ---
window.toggleRaffleFullscreen = () => {
    const section = document.getElementById('view-raffle');
    if (!section) return;

    if (!document.fullscreenElement) {
        section.requestFullscreen().then(() => {
            section.classList.add('fullscreen-mode');
            const btn = document.getElementById('btn-raffle-fullscreen');
            if (btn) btn.innerHTML = '<i data-lucide="minimize" style="width: 14px; height: 14px;"></i> Sair da Tela Cheia';
            lucide.createIcons();
        }).catch(err => {
            showToast('Erro ao entrar em tela cheia: ' + err.message, 'danger');
        });
    } else {
        document.exitFullscreen();
    }
};

document.addEventListener('fullscreenchange', () => {
    const section = document.getElementById('view-raffle');
    const btn = document.getElementById('btn-raffle-fullscreen');
    if (!section || !btn) return;

    if (document.fullscreenElement) {
        section.classList.add('fullscreen-mode');
        btn.innerHTML = '<i data-lucide="minimize" style="width: 14px; height: 14px;"></i> Sair da Tela Cheia';
    } else {
        section.classList.remove('fullscreen-mode');
        btn.innerHTML = '<i data-lucide="maximize" style="width: 14px; height: 14px;"></i> Tela Cheia';
    }
    lucide.createIcons();
});

// --- 📊 EXCEL / CSV BULK IMPORTER HANDLERS ---
let parsedImportData = [];

window.downloadImportTemplate = () => {
    try {
        const headers = [
            ["Cliente", "Data", "Horário", "Local", "Preço", "Valor Pago", "Convidados", "Pacote", "Telefone", "Observações", "Tipo Evento"],
            ["Exemplo da Silva", "2026-05-25", "19:30", "Rua das Acacias, 123", "2500.00", "2500.00", "80", "Ouro", "(19) 99999-8888", "Levar bebidas extras", "Festa Infantil"]
        ];
        const ws = XLSX.utils.aoa_to_sheet(headers);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Modelo Importacao");
        XLSX.writeFile(wb, "modelo_importacao_pizza_home.xlsx");
        showToast('Modelo de planilha baixado!', 'success');
    } catch (e) {
        console.error(e);
        showToast('Erro ao gerar modelo de download.', 'error');
    }
};

window.handleImportFileSelect = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    processImportFile(file);
};

function processImportFile(file) {
    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];

            // Convert worksheet to JSON (header is row 0)
            const rawRows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
            if (rawRows.length === 0) {
                showToast('A planilha está vazia!', 'error');
                return;
            }

            const headers = rawRows[0].map(h => h ? h.toString().trim() : '');

            // Map columns
            const clientIdx = headers.findIndex(h => h.toLowerCase() === 'cliente');
            const dateIdx = headers.findIndex(h => h.toLowerCase() === 'data');
            const timeIdx = headers.findIndex(h => h.toLowerCase() === 'horário' || h.toLowerCase() === 'horario');
            const locationIdx = headers.findIndex(h => h.toLowerCase() === 'local');
            const priceIdx = headers.findIndex(h => h.toLowerCase() === 'preço' || h.toLowerCase() === 'preco');
            const paidAmountIdx = headers.findIndex(h => h.toLowerCase() === 'valor pago' || h.toLowerCase() === 'valorpago');
            const guestsIdx = headers.findIndex(h => h.toLowerCase() === 'convidados');
            const packageIdx = headers.findIndex(h => h.toLowerCase() === 'pacote');
            const phoneIdx = headers.findIndex(h => h.toLowerCase() === 'telefone');
            const notesIdx = headers.findIndex(h => h.toLowerCase() === 'observações' || h.toLowerCase() === 'observacoes');
            const typeIdx = headers.findIndex(h => h.toLowerCase() === 'tipo evento' || h.toLowerCase() === 'tipo_evento' || h.toLowerCase() === 'tipo');

            if (clientIdx === -1 || dateIdx === -1 || timeIdx === -1 || locationIdx === -1) {
                showToast('A planilha deve conter as colunas obrigatórias: Cliente, Data, Horário e Local.', 'error');
                return;
            }

            parsedImportData = [];
            for (let i = 1; i < rawRows.length; i++) {
                const row = rawRows[i];
                if (!row || row.length === 0 || !row[clientIdx]) continue; // Skip empty rows

                // Convert Excel serial date to YYYY-MM-DD if needed
                let eventDate = row[dateIdx];
                if (typeof eventDate === 'number') {
                    // Excel serial date format
                    const dateObj = XLSX.SSF.parse_date_code(eventDate);
                    eventDate = `${dateObj.y}-${String(dateObj.m).padStart(2, '0')}-${String(dateObj.d).padStart(2, '0')}`;
                } else if (eventDate) {
                    eventDate = eventDate.toString().trim();
                }

                // Format time
                let eventTime = row[timeIdx];
                if (typeof eventTime === 'number') {
                    // Excel time (fraction of a day)
                    const totalSeconds = Math.round(eventTime * 24 * 60 * 60);
                    const hours = Math.floor(totalSeconds / 3600);
                    const minutes = Math.floor((totalSeconds % 3600) / 60);
                    eventTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
                } else if (eventTime) {
                    eventTime = eventTime.toString().trim();
                }

                parsedImportData.push({
                    clientName: row[clientIdx]?.toString().trim() || '',
                    date: eventDate || '',
                    time: eventTime || '',
                    location: row[locationIdx]?.toString().trim() || '',
                    price: priceIdx !== -1 ? parseFloat(row[priceIdx]) || 0 : 0,
                    paidAmount: paidAmountIdx !== -1 ? parseFloat(row[paidAmountIdx]) || 0 : 0,
                    guests: guestsIdx !== -1 ? parseInt(row[guestsIdx]) || 10 : 10,
                    package: packageIdx !== -1 ? row[packageIdx]?.toString().trim() || 'Bronze' : 'Bronze',
                    clientPhone: phoneIdx !== -1 ? row[phoneIdx]?.toString().trim() || '' : '',
                    notes: notesIdx !== -1 ? row[notesIdx]?.toString().trim() || '' : '',
                    eventType: typeIdx !== -1 ? row[typeIdx]?.toString().trim() || '' : '',
                    status: 'completed'
                });
            }

            if (parsedImportData.length === 0) {
                showToast('Nenhum evento válido encontrado para importação.', 'error');
                return;
            }

            // Show Preview Area
            document.getElementById('import-preview-area').style.display = 'block';
            document.getElementById('import-preview-count').textContent = `${parsedImportData.length} evento(s)`;

            const tbody = document.getElementById('import-preview-tbody');
            tbody.innerHTML = '';
            // Show only first 5 rows in preview
            parsedImportData.slice(0, 5).forEach(row => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${row.clientName}</td>
                    <td>${row.date}</td>
                    <td>${row.time}</td>
                    <td>${row.location}</td>
                    <td>R$ ${row.price.toFixed(2)}</td>
                `;
                tbody.appendChild(tr);
            });
            if (parsedImportData.length > 5) {
                const tr = document.createElement('tr');
                tr.innerHTML = `<td colspan="5" style="text-align: center; color: var(--text-muted);">...e mais ${parsedImportData.length - 5} eventos...</td>`;
                tbody.appendChild(tr);
            }

            showToast('Planilha carregada! Verifique a pré-visualização abaixo.', 'success');
        } catch (err) {
            console.error(err);
            showToast('Erro ao ler a planilha. Verifique se o formato é válido.', 'error');
        }
    };
    reader.readAsArrayBuffer(file);
}

window.cancelImportPreview = () => {
    parsedImportData = [];
    document.getElementById('import-file-input').value = '';
    document.getElementById('import-preview-area').style.display = 'none';
};

window.submitBulkImport = async () => {
    const btn = document.getElementById('btn-confirm-bulk-import');
    if (!btn) return;
    btn.disabled = true;
    btn.innerHTML = '<i class="spinner-border spinner-border-sm"></i> Importando...';

    try {
        const res = await StorageManager.bulkImportEvents(parsedImportData);
        if (res.success) {
            showToast(`${res.count} eventos importados com sucesso!`, 'success');
            window.cancelImportPreview();

            // Reload views
            if (typeof window.loadEvents === 'function') window.loadEvents();
            if (typeof window.loadDashboard === 'function') window.loadDashboard();
        } else {
            showToast('Erro ao importar eventos: ' + (res.error || 'Erro desconhecido'), 'error');
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="check"></i> Confirmar Importação';
            lucide.createIcons();
        }
    } catch (err) {
        console.error(err);
        showToast('Erro ao enviar dados para importação.', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="check"></i> Confirmar Importação';
        lucide.createIcons();
    }
};

// --- 🤖 TELEGRAM AUTOMATED BACKUP FRONTEND ENGINE ---
window.toggleTelegramSettingsFields = (checked) => {
    const badge = document.getElementById('settings-telegram-status-badge');
    if (badge) {
        if (checked) {
            badge.textContent = 'ATIVADO';
            badge.style.background = 'rgba(46, 213, 115, 0.15)';
            badge.style.color = 'var(--primary-green-glow)';
            badge.style.borderColor = 'rgba(46, 213, 115, 0.3)';
        } else {
            badge.textContent = 'DESATIVADO';
            badge.style.background = 'rgba(239, 68, 68, 0.15)';
            badge.style.color = '#ef4444';
            badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
        }
    }
};

window.updateTelegramSettings = async (event) => {
    event.preventDefault();
    if (!window.currentUser || window.currentUser.username !== 'admin') return;

    const enabled = document.getElementById('settings-telegram-enabled').checked ? '1' : '0';
    const token = document.getElementById('settings-telegram-token').value.trim();
    const chatId = document.getElementById('settings-telegram-chatid').value.trim();

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                telegram_backup_enabled: enabled,
                telegram_bot_token: token,
                telegram_chat_id: chatId,
                requesterUsername: window.currentUser.username
            })
        });

        if (res.ok) {
            showToast('Configurações do Telegram salvas!', 'success');
            await renderSettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar configurações.', 'danger');
    }
};

window.testTelegramBackup = async () => {
    const btn = document.getElementById('btn-test-telegram-backup');
    if (!btn) return;

    const token = document.getElementById('settings-telegram-token').value.trim();
    const chatId = document.getElementById('settings-telegram-chatid').value.trim();

    if (!token || !chatId) {
        showToast('Preencha o Token do Bot e o Chat ID para realizar o teste.', 'warning');
        return;
    }

    btn.disabled = true;
    const oldHtml = btn.innerHTML;
    btn.innerHTML = '<i class="spinner-border spinner-border-sm"></i> Enviando...';

    try {
        const res = await fetch('/api/backup/telegram-test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                botToken: token,
                chatId: chatId,
                requesterUsername: window.currentUser.username
            })
        });

        const data = await res.json();
        if (res.ok && data.success) {
            showToast('Backup enviado para o Telegram com sucesso!', 'success');
            await renderSettings();
        } else {
            showToast('Falha no envio: ' + (data.error || 'Erro desconhecido'), 'danger');
        }
    } catch (e) {
        console.error(e);
        showToast('Erro de conexão ao testar backup.', 'danger');
    } finally {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
        lucide.createIcons();
    }
};

// --- 🤖 DISCORD AUTOMATED BACKUP FRONTEND ENGINE ---
window.toggleDiscordSettingsFields = (checked) => {
    const badge = document.getElementById('settings-discord-status-badge');
    if (badge) {
        if (checked) {
            badge.textContent = 'ATIVADO';
            badge.style.background = 'rgba(46, 213, 115, 0.15)';
            badge.style.color = 'var(--primary-green-glow)';
            badge.style.borderColor = 'rgba(46, 213, 115, 0.3)';
        } else {
            badge.textContent = 'DESATIVADO';
            badge.style.background = 'rgba(239, 68, 68, 0.15)';
            badge.style.color = '#ef4444';
            badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
        }
    }
};

window.updateDiscordSettings = async (event) => {
    event.preventDefault();
    if (!window.currentUser || window.currentUser.username !== 'admin') return;

    const enabled = document.getElementById('settings-discord-enabled').checked ? '1' : '0';
    const webhookUrl = document.getElementById('settings-discord-webhook').value.trim();

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                discord_backup_enabled: enabled,
                discord_webhook_url: webhookUrl,
                requesterUsername: window.currentUser.username
            })
        });

        if (res.ok) {
            showToast('Configurações do Discord salvas!', 'success');
            await renderSettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar configurações.', 'danger');
    }
};

window.testDiscordBackup = async () => {
    const btn = document.getElementById('btn-test-discord-backup');
    if (!btn) return;

    const webhookUrl = document.getElementById('settings-discord-webhook').value.trim();

    if (!webhookUrl) {
        showToast('Preencha a URL do Webhook do Discord para realizar o teste.', 'warning');
        return;
    }

    btn.disabled = true;
    const oldHtml = btn.innerHTML;
    btn.innerHTML = '<i class="spinner-border spinner-border-sm"></i> Enviando...';

    try {
        const res = await fetch('/api/backup/discord-test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                webhookUrl: webhookUrl,
                requesterUsername: window.currentUser.username
            })
        });

        const data = await res.json();
        if (res.ok && data.success) {
            showToast('Backup enviado para o Discord com sucesso!', 'success');
            await renderSettings();
        } else {
            showToast('Falha no envio: ' + (data.error || 'Erro desconhecido'), 'danger');
        }
    } catch (e) {
        console.error(e);
        showToast('Erro de conexão ao testar backup.', 'danger');
    } finally {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
        lucide.createIcons();
    }
};

window.updateBackupTime = async (event) => {
    event.preventDefault();
    if (!window.currentUser || window.currentUser.username !== 'admin') return;

    const time = document.getElementById('settings-backup-time').value;

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                backup_time: time,
                requesterUsername: window.currentUser.username
            })
        });

        if (res.ok) {
            showToast('Horário de backup automático atualizado!', 'success');
            await renderSettings();
        } else {
            const err = await res.json();
            showToast('Erro ao salvar: ' + err.error, 'danger');
        }
    } catch (e) {
        showToast('Erro de rede ao salvar horário.', 'danger');
    }
};

// --- BULK UPDATE STAFF RATE ---
window.openBulkUpdateModal = () => {
    if (!hasPermission('staff:write')) {
        showToast('Você não tem permissão para editar colaboradores.', 'danger');
        return;
    }
    document.getElementById('form-bulk-update').reset();
    document.getElementById('bulk-old-value').value = '';
    document.getElementById('modal-bulk-update').classList.add('active');
};

window.updateBulkOldValuePreview = async () => {
    const role = document.getElementById('bulk-update-role').value;
    const oldInput = document.getElementById('bulk-old-value');
    if (!role) {
        oldInput.value = '';
        return;
    }

    try {
        const employees = await StorageManager.getEmployees();
        const targetEmps = employees.filter(e => {
            const rolesList = e.role === 'both' ? ['forneiro', 'garcom'] : (e.role || '').split(',');
            return rolesList.includes(role);
        });

        if (targetEmps.length > 0) {
            oldInput.value = targetEmps[0].rate ? parseFloat(targetEmps[0].rate).toFixed(2) : '0.00';
        } else {
            oldInput.value = 'Nenhum colaborador encontrado';
        }
    } catch(e) {
        console.error('Error fetching employees for bulk preview', e);
    }
};

window.submitBulkUpdate = async () => {
    const role = document.getElementById('bulk-update-role').value;
    const newValue = document.getElementById('bulk-new-value').value;

    if (!role || !newValue) {
        showToast('Preencha a função e o novo valor.', 'danger');
        return;
    }

    try {
        const employees = await StorageManager.getEmployees();
        const targetEmps = employees.filter(e => {
            const rolesList = e.role === 'both' ? ['forneiro', 'garcom'] : (e.role || '').split(',');
            return rolesList.includes(role);
        });

        if (targetEmps.length === 0) {
            showToast('Nenhum colaborador com essa função foi encontrado.', 'warning');
            return;
        }

        const btn = document.querySelector('#form-bulk-update button[type="submit"]');
        const oldHtml = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader"></i> Atualizando...';
        lucide.createIcons();

        let updatedCount = 0;
        for (const emp of targetEmps) {
            emp.rate = parseFloat(newValue);
            await StorageManager.updateEmployee(emp.id, emp);
            updatedCount++;
        }

        showToast(`${updatedCount} colaborador(es) atualizado(s) com sucesso!`, 'success');
        document.getElementById('modal-bulk-update').classList.remove('active');
        await renderStaffList();
    } catch (e) {
        console.error('Erro no ajuste em lote:', e);
        showToast('Erro ao atualizar colaboradores em lote.', 'danger');
    } finally {
        const btn = document.querySelector('#form-bulk-update button[type="submit"]');
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="check-circle"></i> Atualizar Todos';
            lucide.createIcons();
        }
    }
};
