window.DashboardCharts = {
    revenueChartInstance: null,
    staffChartInstance: null,

    async renderCharts() {
        if (!window.Chart) {
            console.error('[DashboardCharts] Chart.js not loaded!');
            return;
        }

        if (window.hasPermission && !window.hasPermission('dashboard:charts')) {
            console.log('[DashboardCharts] User lacks dashboard:charts permission. Hiding charts.');
            const chartsContainer = document.getElementById('dashboard-charts-container');
            if (chartsContainer) chartsContainer.style.display = 'none';
            return;
        }

        try {
            console.log('[DashboardCharts] Fetching data...');
            const events = await StorageManager.getEvents();
            const staff = await StorageManager.getEmployees();
            
            console.log(`[DashboardCharts] Fetched ${events.length} events and ${staff.length} staff members.`);

            this.renderRevenueChart(events);
            this.renderStaffChart(staff, events);
        } catch (error) {
            console.error('[DashboardCharts] Error rendering dashboard charts:', error);
        }
    },

    renderRevenueChart(events) {
        const ctx = document.getElementById('revenueChart');
        if (!ctx) {
            console.error('[DashboardCharts] revenueChart canvas not found!');
            return;
        }

        // Group by month (0-11)
        const currentYear = new Date().getFullYear();
        const monthlyRevenue = new Array(12).fill(0);
        const monthlyCosts = new Array(12).fill(0);

        events.forEach(evt => {
            if (!evt.date) return;
            const eventDate = new Date(evt.date + 'T12:00:00');
            if (eventDate.getFullYear() === currentYear && evt.status !== 'canceled') {
                const month = eventDate.getMonth();
                const contractVal = parseFloat(evt.price || evt.contractValue) || 0; // Check evt.price and evt.contractValue
                monthlyRevenue[month] += contractVal;

                // Calculate costs from staff scale
                let totalCost = 0;
                if (evt.scale && Array.isArray(evt.scale)) {
                    evt.scale.forEach(member => {
                        totalCost += parseFloat(member.amountPaid || member.payAmount || member.agreedValue || 0);
                    });
                }
                monthlyCosts[month] += totalCost;
            }
        });

        const labels = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

        if (this.revenueChartInstance) {
            this.revenueChartInstance.destroy();
        }

        this.revenueChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Receitas (R$)',
                        data: monthlyRevenue,
                        borderColor: '#22c55e',
                        backgroundColor: 'rgba(34, 197, 94, 0.1)',
                        borderWidth: 2,
                        tension: 0.3,
                        fill: true
                    },
                    {
                        label: 'Custos Staff (R$)',
                        data: monthlyCosts,
                        borderColor: '#ef4444',
                        backgroundColor: 'rgba(239, 68, 68, 0.1)',
                        borderWidth: 2,
                        tension: 0.3,
                        fill: true
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#e2e8f0' } }
                },
                scales: {
                    x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255,255,255,0.05)' } },
                    y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255,255,255,0.05)' } }
                }
            }
        });
    },

    renderStaffChart(staffList, events) {
        const ctx = document.getElementById('staffRoleChart');
        if (!ctx) return;

        // Group by roles scaled
        const roleCounts = {};
        let totalScaled = 0;
        
        events.forEach(evt => {
            if (evt.status !== 'canceled' && evt.scale && Array.isArray(evt.scale)) {
                evt.scale.forEach(member => {
                    const role = member.role || 'Outros';
                    roleCounts[role] = (roleCounts[role] || 0) + 1;
                    totalScaled++;
                });
            }
        });

        // Fallback for empty data so the chart is not completely gray/invisible
        if (totalScaled === 0) {
            roleCounts['Nenhum'] = 1;
        }

        const labels = Object.keys(roleCounts);
        const data = Object.values(roleCounts);

        if (this.staffChartInstance) {
            this.staffChartInstance.destroy();
        }

        this.staffChartInstance = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: data,
                    backgroundColor: totalScaled === 0 ? ['#334155'] : [
                        '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#64748b'
                    ],
                    borderWidth: 0,
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'right', labels: { color: '#e2e8f0' } },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                if (totalScaled === 0) return ' Sem dados';
                                let label = context.label || '';
                                if (label) label += ': ';
                                label += context.parsed;
                                return label;
                            }
                        }
                    }
                }
            }
        });
    }
};
