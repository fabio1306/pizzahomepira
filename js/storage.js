/* 🍕 Pizza Home - DB-Driven REST API Storage Client */

const API_BASE = ''; // Same origin

// Token JWT do sistema (salvo no login, no mesmo lugar que o usuário: local ou de sessão)
window.getSystemToken = function () {
    return localStorage.getItem('pizza_home_user_token') || sessionStorage.getItem('pizza_home_user_token');
};
window.setSystemToken = function (token, remember) {
    if (remember) {
        localStorage.setItem('pizza_home_user_token', token);
        sessionStorage.removeItem('pizza_home_user_token');
    } else {
        sessionStorage.setItem('pizza_home_user_token', token);
        localStorage.removeItem('pizza_home_user_token');
    }
};
window.clearSystemSession = function () {
    ['pizza_home_active_user', 'pizza_home_user_token'].forEach(k => {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
    });
};

// Intercept window.fetch to automatically inject X-Audit-User and Authorization headers
const originalFetch = window.fetch;
let sessionExpiredHandled = false;
window.fetch = function (url, options = {}) {
    const isApi = typeof url === 'string' && (url.startsWith('/api') || url.includes('/api/'));
    let sentToken = false;
    if (isApi) {
        options.headers = options.headers || {};
        const isAdminApi = url.includes('/api/admin/');
        const token = isAdminApi
            ? (localStorage.getItem('pizza_home_admin_token') || sessionStorage.getItem('pizza_home_admin_token'))
            : window.getSystemToken();
        if (token && !options.headers['Authorization'] && !options.headers['authorization']) {
            options.headers['Authorization'] = `Bearer ${token}`;
            sentToken = !isAdminApi;
        }
        let userStr = localStorage.getItem('pizza_home_active_user') || sessionStorage.getItem('pizza_home_active_user');
        if (userStr) {
            try {
                const username = JSON.parse(userStr).username;
                if (username) {
                    options.headers['X-Audit-User'] = username;
                }
            } catch (e) {}
        }
    }
    const request = originalFetch(url, options);
    if (!isApi) return request;
    return request.then(res => {
        // Renovação automática do token enviada pelo servidor
        const refreshed = res.headers.get('X-Refresh-Token');
        if (refreshed) {
            window.setSystemToken(refreshed, !!localStorage.getItem('pizza_home_user_token'));
        }
        // Sessão expirada/inválida: volta para a tela de login (uma única vez)
        if (res.status === 401 && sentToken && !sessionExpiredHandled) {
            sessionExpiredHandled = true;
            window.clearSystemSession();
            localStorage.setItem('pizza_home_logout_reason', 'expired');
            setTimeout(() => location.reload(), 50);
        }
        return res;
    });
};

class StorageManager {
    static init() {
        // Handled completely by Node.js server automatically!
    }

    static async checkHealth() {
        try {
            const res = await fetch(`${API_BASE}/api/health`);
            return await res.json();
        } catch (e) {
            return { status: 'offline', dbConnected: false };
        }
    }

    // --- EMPLOYEES REST CLIENT ---
    static async getEmployees() {
        try {
            const res = await fetch(`${API_BASE}/api/employees`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao buscar colaboradores:', e);
            return [];
        }
    }

    static async addEmployee(employeeData) {
        try {
            const res = await fetch(`${API_BASE}/api/employees`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(employeeData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao adicionar colaborador:', e);
            return null;
        }
    }

    static async updateEmployee(id, updatedData) {
        try {
            const res = await fetch(`${API_BASE}/api/employees/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(updatedData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao atualizar colaborador:', e);
            return null;
        }
    }

    static async deleteEmployee(id) {
        try {
            const res = await fetch(`${API_BASE}/api/employees/${id}`, {
                method: 'DELETE'
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao deletar colaborador:', e);
            return null;
        }
    }

    // --- EVENTS REST CLIENT ---
    static async getEvents() {
        try {
            const res = await fetch(`${API_BASE}/api/events`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao buscar eventos:', e);
            return [];
        }
    }

    static async addEvent(eventData) {
        try {
            const res = await fetch(`${API_BASE}/api/events`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(eventData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao adicionar evento:', e);
            return null;
        }
    }

    static async updateEvent(id, updatedData) {
        try {
            const res = await fetch(`${API_BASE}/api/events/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(updatedData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao atualizar evento:', e);
            return null;
        }
    }

    static async deleteEvent(id) {
        try {
            const res = await fetch(`${API_BASE}/api/events/${id}`, {
                method: 'DELETE'
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao deletar evento:', e);
            return null;
        }
    }

    // --- SCALES / SCHEDULING REST CLIENT ---
    static async getScales() {
        try {
            const res = await fetch(`${API_BASE}/api/scales`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao buscar escalas:', e);
            return {};
        }
    }

    static async getEventScale(eventId) {
        const scales = await this.getScales();
        return scales[eventId] || [];
    }

    static async assignStaffToEvent(eventId, employeeId, role, rate, goesWithCargo, baseArrivalTime) {
        try {
            const res = await fetch(`${API_BASE}/api/scales/assign`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ eventId, employeeId, role, rate, goesWithCargo, baseArrivalTime })
            });
            return await res.json(); // Returns { success, message } from server
        } catch (e) {
            console.error('Erro ao escalar funcionário:', e);
            return { success: false, message: 'Erro de comunicação com o servidor MySQL.' };
        }
    }

    static async removeStaffFromEvent(eventId, employeeId) {
        try {
            const res = await fetch(`${API_BASE}/api/scales/remove`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ eventId, employeeId })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao remover funcionário da escala:', e);
            return { success: false };
        }
    }

    static checkSchedulingConflict(employeeId, targetEventId) {
        // Handled securely on the server! We return null here since conflict check
        // is embedded in assignStaffToEvent on Express database transactions.
        return null;
    }

    // --- PAYMENTS REST CLIENT ---
    static async getPayments() {
        try {
            const res = await fetch(`${API_BASE}/api/payments`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao buscar pagamentos:', e);
            return {};
        }
    }

    static async isPaid(eventId, employeeId) {
        const payments = await this.getPayments();
        return !!payments[`${eventId}_${employeeId}`];
    }

    static async markPaymentStatus(eventId, employeeId, isPaid) {
        try {
            const res = await fetch(`${API_BASE}/api/payments/status`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ eventId, employeeId, isPaid })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao registrar status do pagamento:', e);
            return { success: false };
        }
    }

    // --- ANALYTICAL & FINANCIAL REST CLIENT ---
    static async getDashboardMetrics() {
        try {
            const res = await fetch(`${API_BASE}/api/dashboard-metrics`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao obter métricas de desempenho:', e);
            return {
                thisMonthRevenue: 0,
                thisMonthCosts: 0,
                thisMonthEvents: 0,
                pendingScalesCount: 0,
                totalPendingPayments: 0,
                totalStaffCount: 0
            };
        }
    }

    // --- BACKUP REST CLIENT ---
    static async exportDataAsJSON() {
        try {
            const res = await fetch(`${API_BASE}/api/backup/export`);
            const data = await res.json();
            return JSON.stringify(data, null, 2);
        } catch (e) {
            console.error('Erro ao exportar backup do banco:', e);
            return '{}';
        }
    }

    static async importDataFromJSON(jsonString) {
        try {
            const res = await fetch(`${API_BASE}/api/backup/import`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: jsonString
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao importar backup no banco:', e);
            return { success: false, message: 'Falha ao restaurar banco no servidor Node.' };
        }
    }

    // --- USERS REST CLIENT ---
    static async getUsers() {
        try {
            const res = await fetch(`${API_BASE}/api/users`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao buscar usuários:', e);
            return [];
        }
    }

    static async addUser(userData) {
        try {
            const res = await fetch(`${API_BASE}/api/users`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(userData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao adicionar usuário:', e);
            return { success: false };
        }
    }

    static async updateUser(id, userData) {
        try {
            const res = await fetch(`${API_BASE}/api/users/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(userData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao atualizar usuário:', e);
            return { success: false };
        }
    }

    static async updateProfile(id, profileData) {
        try {
            const res = await fetch(`${API_BASE}/api/users/profile/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(profileData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao atualizar perfil do usuário:', e);
            return { success: false, error: 'Sem comunicação com o servidor!' };
        }
    }

    static async deleteUser(id) {
        try {
            const res = await fetch(`${API_BASE}/api/users/${id}`, {
                method: 'DELETE'
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao deletar usuário:', e);
            return { success: false };
        }
    }

    static async loginUser(username, password, recaptchaToken = null) {
        try {
            const res = await fetch(`${API_BASE}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password, recaptchaToken })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao realizar autenticação:', e);
            return { success: false, message: 'Sem comunicação com o servidor!' };
        }
    }

    // --- TICKETS REST CLIENT ---
    static async getTickets(createdBy = null) {
        try {
            const url = createdBy 
                ? `${API_BASE}/api/tickets?createdBy=${encodeURIComponent(createdBy)}`
                : `${API_BASE}/api/tickets`;
            const res = await fetch(url);
            return await res.json();
        } catch (e) {
            console.error('Erro ao buscar chamados:', e);
            return [];
        }
    }

    static async addTicket(ticketData) {
        try {
            const res = await fetch(`${API_BASE}/api/tickets`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(ticketData)
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao adicionar chamado:', e);
            return { success: false };
        }
    }

    static async updateTicketStatus(id, status) {
        try {
            const res = await fetch(`${API_BASE}/api/tickets/${id}/status`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao atualizar status do chamado:', e);
            return { success: false };
        }
    }

    static async changePassword(userId, currentPassword, newPassword) {
        try {
            const res = await fetch(`${API_BASE}/api/auth/change-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, currentPassword, newPassword })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao alterar senha:', e);
            return { success: false, message: 'Sem comunicação com o servidor!' };
        }
    }

    // --- NOTIFICATIONS REST CLIENT ---
    static async getNotifications(username) {
        try {
            const res = await fetch(`${API_BASE}/api/notifications?username=${encodeURIComponent(username)}`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao obter notificações:', e);
            return [];
        }
    }

    static async markNotificationsRead(username) {
        try {
            const res = await fetch(`${API_BASE}/api/notifications/read-all`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao marcar notificações como lidas:', e);
            return { success: false };
        }
    }

    static async deleteNotification(id) {
        try {
            const res = await fetch(`${API_BASE}/api/notifications/${id}`, {
                method: 'DELETE'
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao excluir notificação:', e);
            return { success: false };
        }
    }

    static async bulkImportEvents(events) {
        try {
            const res = await fetch(`${API_BASE}/api/events/bulk-import`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ events })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao importar eventos em lote:', e);
            return { success: false, error: 'Sem comunicação com o servidor' };
        }
    }

    // --- CHAT MESSAGES REST CLIENT ---
    static async getTicketMessages(ticketId) {
        try {
            const res = await fetch(`${API_BASE}/api/tickets/${ticketId}/messages`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao obter mensagens do chat:', e);
            return [];
        }
    }

    static async sendChatMessage(ticketId, sender, message) {
        try {
            const res = await fetch(`${API_BASE}/api/tickets/${ticketId}/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sender, message })
            });
            return await res.json();
        } catch (e) {
            console.error('Erro ao enviar mensagem no chat:', e);
            return { success: false };
        }
    }

    // --- AUDIT LOGS REST CLIENT ---
    static async getAuditLogs() {
        try {
            const res = await fetch(`${API_BASE}/api/audit`);
            return await res.json();
        } catch (e) {
            console.error('Erro ao obter logs de auditoria:', e);
            return [];
        }
    }
}


