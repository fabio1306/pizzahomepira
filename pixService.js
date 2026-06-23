const https = require('https');

/**
 * Helper to make native HTTPS requests returning a Fetch-like interface
 */
function makeHttpsRequest(url, options = {}) {
    return new Promise((resolve, reject) => {
        try {
            const urlObj = new URL(url);
            const reqOptions = {
                method: options.method || 'GET',
                hostname: urlObj.hostname,
                port: urlObj.port || 443,
                path: urlObj.pathname + urlObj.search,
                headers: options.headers || {},
            };
            
            const req = https.request(reqOptions, (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    const buffer = Buffer.concat(chunks);
                    resolve({
                        ok: res.statusCode >= 200 && res.statusCode < 300,
                        status: res.statusCode,
                        headers: res.headers,
                        json: async () => JSON.parse(buffer.toString('utf8')),
                        buffer: async () => buffer,
                        text: async () => buffer.toString('utf8')
                    });
                });
            });
            
            req.on('error', (err) => reject(err));
            
            if (options.body) {
                req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
            }
            req.end();
        } catch (err) {
            reject(err);
        }
    });
}

/**
 * Pizza Home PIX Payment Service
 * Supports: Mercado Pago, Asaas, and Simulation Mode (Mock)
 */
class PixService {
    /**
     * Generates a dynamic PIX payment
     * @param {number} amount Total value of the deposit (sinal)
     * @param {string} description Payment description
     * @param {object} clientInfo { name, cpf, email, phone }
     * @param {object} config System config settings (token, provider, standard key)
     * @returns {object} { success: true, pixId, copiaCola, qrCodeBase64, status: 'pending' }
     */
    static async generatePayment(amount, description, clientInfo, config) {
        const provider = config.pix_gateway_provider || 'mock';
        const token = config.pix_gateway_token || '';
        const standardKey = config.pix_standard_key || '';

        console.log(`[PixService] Generating payment of R$ ${amount} via ${provider}...`);

        if (provider === 'mercadopago') {
            return await this.generateMercadoPago(amount, description, clientInfo, token);
        } else if (provider === 'asaas') {
            return await this.generateAsaas(amount, description, clientInfo, token);
        } else {
            // Fallback to Mock Simulation Mode
            return await this.generateMock(amount, description, clientInfo, standardKey);
        }
    }

    /**
     * Queries payment status from the provider
     * @param {string} pixId Transaction ID from the provider
     * @param {object} config System config settings
     * @returns {string} 'pending', 'approved', or 'rejected'
     */
    static async checkStatus(pixId, config) {
        const provider = config.pix_gateway_provider || 'mock';
        const token = config.pix_gateway_token || '';

        if (provider === 'mercadopago') {
            return await this.checkMercadoPagoStatus(pixId, token);
        } else if (provider === 'asaas') {
            return await this.checkAsaasStatus(pixId, token);
        } else {
            // For mock payments, if pixId starts with 'approved_mock_', it is already approved
            if (pixId && pixId.startsWith('approved_mock_')) {
                return 'approved';
            }
            return 'pending';
        }
    }

    // --- MERCADO PAGO INTEGRATION ---
    static async generateMercadoPago(amount, description, clientInfo, token) {
        if (!token) {
            throw new Error('Token de acesso do Mercado Pago não configurado.');
        }

        try {
            const cleanCPF = (clientInfo.cpf || '').replace(/\D/g, '');
            const body = {
                transaction_amount: parseFloat(amount),
                description: description || 'Sinal - Pizza Home',
                payment_method_id: 'pix',
                payer: {
                    email: clientInfo.email || 'financeiro@pizzahome.com.br',
                    first_name: (clientInfo.name || 'Cliente').split(' ')[0],
                    last_name: (clientInfo.name || 'Cliente').split(' ').slice(1).join(' ') || 'Silva',
                    identification: {
                        type: 'CPF',
                        number: cleanCPF || '00000000000'
                    }
                }
            };

            const response = await makeHttpsRequest('https://api.mercadopago.com/v1/payments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(body)
            });

            const data = await response.json();
            if (!response.ok) {
                console.error('[PixService] Mercado Pago Error Data:', data);
                throw new Error(data.message || 'Erro de comunicação com o Mercado Pago.');
            }

            const transactionDetails = data.point_of_interaction?.transaction_data;
            if (!transactionDetails) {
                throw new Error('Mercado Pago não retornou os dados do PIX.');
            }

            return {
                success: true,
                pixId: String(data.id),
                copiaCola: transactionDetails.qr_code,
                qrCodeBase64: `data:image/png;base64,${transactionDetails.qr_code_base64}`,
                status: 'pending'
            };
        } catch (err) {
            console.error('[PixService] Mercado Pago Exception:', err.message);
            throw err;
        }
    }

    static async checkMercadoPagoStatus(pixId, token) {
        if (!token) return 'pending';
        try {
            const response = await makeHttpsRequest(`https://api.mercadopago.com/v1/payments/${pixId}`, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });
            if (response.ok) {
                const data = await response.json();
                if (data.status === 'approved') return 'approved';
                if (data.status === 'rejected' || data.status === 'cancelled') return 'rejected';
            }
        } catch (err) {
            console.error('[PixService] Error checking Mercado Pago status:', err.message);
        }
        return 'pending';
    }

    // --- ASAAS INTEGRATION ---
    static async generateAsaas(amount, description, clientInfo, token) {
        if (!token) {
            throw new Error('Token da API do Asaas não configurado.');
        }

        try {
            // 1. Create payment (cobranca)
            const body = {
                billingType: 'PIX',
                value: parseFloat(amount),
                dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0], // 24h expiration
                description: description || 'Sinal - Pizza Home',
                customerName: clientInfo.name || 'Cliente Pizza Home',
                cpfCnpj: (clientInfo.cpf || '').replace(/\D/g, '')
            };

            const response = await makeHttpsRequest('https://www.asaas.com/api/v3/payments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'access_token': token
                },
                body: JSON.stringify(body)
            });

            const data = await response.json();
            if (!response.ok) {
                console.error('[PixService] Asaas Error Data:', data);
                throw new Error((data.errors && data.errors[0]?.description) || 'Erro de comunicação com o Asaas.');
            }

            const paymentId = data.id;

            // 2. Fetch PIX QR Code & CopiaCola
            const qrResponse = await makeHttpsRequest(`https://www.asaas.com/api/v3/payments/${paymentId}/pixQrCode`, {
                method: 'GET',
                headers: { 'access_token': token }
            });

            const qrData = await qrResponse.json();
            if (!qrResponse.ok) {
                console.error('[PixService] Asaas QR Error Data:', qrData);
                throw new Error('Erro ao obter QR Code Pix do Asaas.');
            }

            return {
                success: true,
                pixId: paymentId,
                copiaCola: qrData.payload,
                qrCodeBase64: `data:image/png;base64,${qrData.encodedImage}`,
                status: 'pending'
            };
        } catch (err) {
            console.error('[PixService] Asaas Exception:', err.message);
            throw err;
        }
    }

    static async checkAsaasStatus(paymentId, token) {
        if (!token) return 'pending';
        try {
            const response = await makeHttpsRequest(`https://www.asaas.com/api/v3/payments/${paymentId}`, {
                method: 'GET',
                headers: { 'access_token': token }
            });
            if (response.ok) {
                const data = await response.json();
                if (data.status === 'RECEIVED' || data.status === 'CONFIRMED') return 'approved';
                if (data.status === 'OVERDUE' || data.status === 'REFUNDED') return 'rejected';
            }
        } catch (err) {
            console.error('[PixService] Error checking Asaas status:', err.message);
        }
        return 'pending';
    }

    // --- MOCK SIMULATION MODE ---
    static async generateMock(amount, description, clientInfo, standardKey) {
        const key = standardKey || 'financeiro@pizzahome.com.br';
        const formattedAmount = parseFloat(amount).toFixed(2);
        
        // Basic BR Code generator format
        const keyPart = `26830014br.gov.bcb.pix2561${key}`;
        const amountPart = `5405${formattedAmount}`;
        const payloadBase = `000201010212${keyPart}520400005303986${amountPart}5802BR5910Pizza Home6009PIRACICABA62070503***`;
        
        const copiaCola = `${payloadBase}6304E21D`; 
        
        // Generate QR code using a free public API
        const qrCodeApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(copiaCola)}`;
        
        let qrCodeBase64 = '';
        try {
            const imgRes = await makeHttpsRequest(qrCodeApiUrl);
            if (imgRes.ok) {
                const buffer = await imgRes.buffer();
                qrCodeBase64 = `data:image/png;base64,${buffer.toString('base64')}`;
            }
        } catch (e) {
            console.warn('[PixService] Failed to fetch mock QR Code image, falling back to direct URL API:', e.message);
        }

        if (!qrCodeBase64) {
            qrCodeBase64 = qrCodeApiUrl;
        }

        const mockId = `mock_${Date.now()}`;

        return {
            success: true,
            pixId: mockId,
            copiaCola: copiaCola,
            qrCodeBase64: qrCodeBase64,
            status: 'pending'
        };
    }
}

module.exports = PixService;
