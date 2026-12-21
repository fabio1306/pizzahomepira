/* 🍕 Pizza Home - Full-Stack Express Server & HeidiSQL (MySQL) DB Connector */

require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const PixService = require('./pixService');

const app = express();
const PORT = process.env.PORT || 3009;
const SYSTEM_VERSION = '1.0.32';
// Segredo JWT: usa a variável de ambiente; se não existir, gera um aleatório e guarda em uploads/.jwt_secret
// (pasta persistida pelo volume Docker). Antes havia um valor fixo no código, o que permitia forjar tokens.
const JWT_SECRET = (() => {
    if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
    const secretFile = path.join(__dirname, 'uploads', '.jwt_secret');
    try {
        if (fs.existsSync(secretFile)) {
            const saved = fs.readFileSync(secretFile, 'utf8').trim();
            if (saved.length >= 32) return saved;
        }
        fs.mkdirSync(path.dirname(secretFile), { recursive: true });
        const generated = require('crypto').randomBytes(48).toString('hex');
        fs.writeFileSync(secretFile, generated, { mode: 0o600 });
        console.warn('⚠️  JWT_SECRET não definido — segredo aleatório gerado em uploads/.jwt_secret');
        return generated;
    } catch (e) {
        console.warn('⚠️  Não foi possível persistir o segredo JWT; usando um temporário (logins expiram ao reiniciar).', e.message);
        return require('crypto').randomBytes(48).toString('hex');
    }
})();

// Password Hashing and Verification Utilities
function hashPassword(plainPassword) {
    if (!plainPassword) return '';
    if (plainPassword.startsWith('$2a$') || plainPassword.startsWith('$2b$')) {
        return plainPassword;
    }
    return bcrypt.hashSync(plainPassword, 10);
}

function verifyPassword(inputPassword, storedPassword) {
    if (!storedPassword || !inputPassword) return false;
    if (storedPassword.startsWith('$2a$') || storedPassword.startsWith('$2b$')) {
        return bcrypt.compareSync(inputPassword, storedPassword);
    }
    return inputPassword === storedPassword;
}


// Enable CORS and body parsers
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
// ===================== AUTENTICAÇÃO DA API =====================
// Toda rota /api exige login (token JWT do sistema), exceto as públicas abaixo.
// /api/admin/* usa sua própria verificação (requireAdminAuth).
const SYSTEM_TOKEN_TTL = '12h';
const PUBLIC_API_ROUTES = [
    /^\/api\/auth\/login\/?$/,
    /^\/api\/admin\//,
    /^\/api\/public\//,
    /^\/api\/health\/?$/,
    /^\/api\/version\/?$/,
    // Página de contrato do cliente (link enviado ao cliente)
    /^\/api\/events\/[^/]+\/(sign|pix-status|upload-receipt)\/?$/
];

function signSystemToken(user) {
    return jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: SYSTEM_TOKEN_TTL });
}

function requireApiAuth(req, res, next) {
    if (!req.path.startsWith('/api/')) return next();
    if (PUBLIC_API_ROUTES.some(rx => rx.test(req.path))) return next();

    const header = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ success: false, error: 'Login necessário.', code: 'AUTH_REQUIRED' });

    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
        return res.status(401).json({ success: false, error: 'Sessão expirada. Faça login novamente.', code: 'AUTH_EXPIRED' });
    }
    // Tokens do painel do site (/admin) não dão acesso ao sistema de gestão
    if (decoded.type === 'admin') {
        return res.status(401).json({ success: false, error: 'Login do sistema necessário.', code: 'AUTH_REQUIRED' });
    }

    req.user = { id: decoded.id, username: decoded.username, role: decoded.role };
    // A identidade vem SEMPRE do token — nunca do que o navegador diz
    req.headers['x-audit-user'] = decoded.username;
    if (req.body && typeof req.body === 'object' && 'requesterUsername' in req.body) {
        req.body.requesterUsername = decoded.username;
    }

    // Renovação automática: se faltar menos de 3h para expirar, devolve um token novo
    if (decoded.exp && decoded.exp * 1000 - Date.now() < 3 * 3600 * 1000) {
        res.setHeader('X-Refresh-Token', signSystemToken(decoded));
    }
    next();
}
app.use(requireApiAuth);


// Clean URL Redirect Middleware
app.use((req, res, next) => {
    if (req.path.endsWith('.html')) {
        let cleanPath = req.path.replace(/\.html$/, '');
        if (cleanPath === '/colaborador_agenda') {
            cleanPath = '/colaborador';
        } else if (cleanPath === '/index') {
            cleanPath = '/sistema';
        }
        const query = req.url.substring(req.path.length);
        return res.redirect(301, cleanPath + query);
    }
    next();
});

// Clean routes for website, collaborator, system and client contract pages
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'home.html'));
});

app.get('/sistema', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/colaborador', (req, res) => {
    res.sendFile(path.join(__dirname, 'colaborador_agenda.html'));
});

app.get('/contrato', (req, res) => {
    res.sendFile(path.join(__dirname, 'contrato.html'));
});

app.get('/privacidade', (req, res) => {
    res.sendFile(path.join(__dirname, 'privacidade.html'));
});

app.get('/home', (req, res) => {
    res.sendFile(path.join(__dirname, 'home.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin.html'));
});

// --- PORTABLE WEBSITE ADMIN API ENDPOINTS ---
const siteDataPath = path.join(__dirname, 'site_data.json');
const galleryDir = path.join(__dirname, 'img', 'gallery');

// Ensure gallery folder exists
if (!fs.existsSync(galleryDir)) {
    fs.mkdirSync(galleryDir, { recursive: true });
}

// Function to read site data
function readSiteData() {
    let data;
    try {
        if (fs.existsSync(siteDataPath)) {
            const raw = fs.readFileSync(siteDataPath, 'utf8');
            data = JSON.parse(raw);
        }
    } catch (e) {
        console.error("Error reading site_data.json:", e.message);
    }
    
    if (!data) {
        data = {
            users: [
                {
                    username: "admin",
                    password: "admin123",
                    role: "master"
                }
            ],
            topAnnouncement: "🍕 Atendemos Piracicaba e região em um raio de até 200km!",
            whatsappNumber: "5519996690579",
            whatsappText: "Olá, gostaria de solicitar um orçamento para o rodízio de pizza!",
            instagramUrl: "https://www.instagram.com/pizzahome_piracicaba/",
            phonePira: "(19) 9 9669-0579",
            phoneSaoCarlos: "(16) 9 9767-6613",
            popups: [],
            gallery: [],
            rolePermissions: {
                editor: {
                    actions: ["upload_images", "delete_images", "create_popups", "delete_popups"],
                    pages: ["edit_announcement", "edit_contacts", "edit_socials", "edit_popups", "edit_gallery"]
                }
            }
        };
        writeSiteData(data);
    }

    // Automatically migrate from adminPassword to users array
    if (data.adminPassword) {
        data.users = [
            {
                username: "admin",
                password: data.adminPassword,
                role: "master"
            }
        ];
        delete data.adminPassword;
        writeSiteData(data);
    }

    if (!data.users || !Array.isArray(data.users)) {
        data.users = [
            {
                username: "admin",
                password: "admin123",
                role: "master"
            }
        ];
        writeSiteData(data);
    }

    // Automatically migrate from single popup config to popups list
    if (data.popup && !data.popups) {
        data.popups = [
            {
                id: String(Date.now()),
                active: data.popup.active === true,
                title: data.popup.title || "Novidade Especial",
                message: data.popup.message || "",
                imageUrl: data.popup.imageUrl || "",
                linkUrl: "",
                startDate: "",
                endDate: ""
            }
        ];
        delete data.popup;
        writeSiteData(data);
    }

    if (!data.popups) {
        data.popups = [];
        writeSiteData(data);
    }

    // Automatically setup rolePermissions config
    if (!data.rolePermissions || Array.isArray(data.rolePermissions.editor)) {
        data.rolePermissions = {
            editor: {
                actions: ["upload_images", "delete_images", "create_popups", "delete_popups"],
                pages: ["edit_announcement", "edit_contacts", "edit_socials", "edit_popups", "edit_gallery"]
            }
        };
        writeSiteData(data);
    }

    // Automatically setup/migrate gallery config with default pictures
    if (!data.gallery || data.gallery.length === 0) {
        data.gallery = [
            { id: "g1", url: "img/gallery1.jpg", published: true, title: "Buffet Completo Pizza Home" },
            { id: "g2", url: "img/gallery2.jpg", published: true, title: "Rodízio a Domicílio" },
            { id: "g3", url: "img/gallery3.jpg", published: true, title: "Forno de Pizza Profissional" },
            { id: "g4", url: "img/gallery4.png", published: true, title: "Pizzaiolos Preparando Ingredientes" },
            { id: "g5", url: "img/gallery5.jpg", published: true, title: "Pizzas de Sabores Nobres" },
            { id: "g6", url: "img/gallery6.jpg", published: true, title: "Atendimento Diferenciado" },
            { id: "g7", url: "img/gallery7.jpg", published: true, title: "Massa Fina e Crocante" }
        ];
        writeSiteData(data);
    } else if (data.gallery.length > 0 && typeof data.gallery[0] === 'string') {
        data.gallery = data.gallery.map((img, idx) => ({
            id: `mig_${idx}_${Date.now()}`,
            url: img,
            published: true,
            title: ""
        }));
        writeSiteData(data);
    }

    return data;
}

// Function to write site data
function writeSiteData(data) {
    try {
        fs.writeFileSync(siteDataPath, JSON.stringify(data, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error("Error writing site_data.json:", e.message);
        return false;
    }
}

// Check permissions utilities
function hasActionPermission(role, actionName, data) {
    if (role === 'master') return true;
    const actions = data.rolePermissions?.[role]?.actions || [];
    return actions.includes(actionName);
}

function hasPagePermission(role, pageName, data) {
    if (role === 'master') return true;
    const pages = data.rolePermissions?.[role]?.pages || [];
    return pages.includes(pageName);
}

// Public API: Get website data and gallery (exclui usuários e permissões de roles da resposta pública)
// Página de contrato do cliente: só os dados DESTE evento e da empresa (antes baixava todos os eventos)
app.get('/api/public/contract/:id', async (req, res) => {
    try {
        const [rows] = await dbPool.query(`
            SELECT id, clientName, clientPhone, DATE_FORMAT(date, "%Y-%m-%d") as date, time, duration, guests, price, paidAmount, location, status,
                   contractSigned, contractSignature, contractSignatureName, contractSignatureCPF,
                   contractAdults, contractChildren, contractPaymentMethod, contractDuration, courtesy, discount
            FROM events WHERE id = ?`, [req.params.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Contrato não encontrado.' });
        res.json(rows[0]);
    } catch (err) {
        console.error('Erro em /api/public/contract:', err);
        res.status(500).json({ error: 'Erro ao carregar contrato.' });
    }
});

app.get('/api/public/company-info', async (req, res) => {
    try {
        const [rows] = await dbPool.query("SELECT cfg_key, cfg_value FROM configs WHERE cfg_key IN ('company_name', 'company_cnpj', 'company_address', 'company_logo')");
        const info = {};
        rows.forEach(r => { info[r.cfg_key] = r.cfg_value; });
        res.json(info);
    } catch (err) {
        res.status(500).json({ error: 'Erro ao carregar dados da empresa.' });
    }
});

app.get('/api/public/site-data', (req, res) => {
    const data = readSiteData();
    const { users, rolePermissions, popups, ...publicData } = data;
    
    // Find the active scheduled popup based on current datetime
    const now = new Date();
    const activePopup = (popups || []).find(p => {
        if (!p.active) return false;
        if (p.startDate && new Date(p.startDate) > now) return false;
        if (p.endDate && new Date(p.endDate) < now) return false;
        return true;
    });

    publicData.popup = activePopup || null;
    res.json(publicData);
});

// Admin API: Login with username and password
app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, error: "Usuário e senha necessários." });
    }
    const data = readSiteData();
    const user = data.users.find(u => u.username.toLowerCase() === username.trim().toLowerCase() && verifyPassword(password, u.password));
    
    if (user) {
        // Transparent migration to bcrypt hash
        if (user.password && !user.password.startsWith('$2a$') && !user.password.startsWith('$2b$')) {
            user.password = hashPassword(password);
            writeSiteData(data);
        }
        const token = jwt.sign(
            { username: user.username, role: user.role, type: 'admin' },
            JWT_SECRET,
            { expiresIn: '4h' }
        );
        res.json({ success: true, token, username: user.username, role: user.role });
    } else {
        res.status(401).json({ success: false, error: "Usuário ou senha incorreta." });
    }
});

// Auth middleware for admin endpoints
const requireAdminAuth = (req, res, next) => {
    const tokenHeader = req.headers['authorization'];
    if (!tokenHeader) {
        return res.status(401).json({ success: false, error: "Acesso não autorizado." });
    }
    
    const token = tokenHeader.replace("Bearer ", "").trim();
    
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.adminUser = {
            username: decoded.username,
            role: decoded.role
        };
        return next();
    } catch (err) {
        res.status(401).json({ success: false, error: "Sessão inválida ou expirada." });
    }
};

// Admin API: Save site text and configurations
app.post('/api/admin/site-data', requireAdminAuth, (req, res) => {
    const data = readSiteData();
    
    const { topAnnouncement, whatsappNumber, whatsappText, instagramUrl, phonePira, phoneSaoCarlos } = req.body;

    if (topAnnouncement !== undefined && !hasPagePermission(req.adminUser.role, 'edit_announcement', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para alterar o anúncio do topo." });
    }
    if ((phonePira !== undefined || phoneSaoCarlos !== undefined) && !hasPagePermission(req.adminUser.role, 'edit_contacts', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para alterar contatos de telefone." });
    }
    if ((whatsappNumber !== undefined || whatsappText !== undefined || instagramUrl !== undefined) && !hasPagePermission(req.adminUser.role, 'edit_socials', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para alterar links de redes sociais." });
    }

    if (topAnnouncement !== undefined) data.topAnnouncement = topAnnouncement;
    if (whatsappNumber !== undefined) data.whatsappNumber = whatsappNumber;
    if (whatsappText !== undefined) data.whatsappText = whatsappText;
    if (instagramUrl !== undefined) data.instagramUrl = instagramUrl;
    if (phonePira !== undefined) data.phonePira = phonePira;
    if (phoneSaoCarlos !== undefined) data.phoneSaoCarlos = phoneSaoCarlos;

    if (writeSiteData(data)) {
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar os dados." });
    }
});

// Admin API: Get all popups
app.get('/api/admin/popups', requireAdminAuth, (req, res) => {
    const data = readSiteData();
    if (!hasPagePermission(req.adminUser.role, 'edit_popups', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para visualizar popups." });
    }
    res.json(data.popups || []);
});

// Admin API: Create new popup
app.post('/api/admin/popups', requireAdminAuth, (req, res) => {
    const data = readSiteData();
    if (!hasPagePermission(req.adminUser.role, 'edit_popups', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para gerenciar popups." });
    }
    if (!hasActionPermission(req.adminUser.role, 'create_popups', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão do grupo para criar popups." });
    }
    
    const { title, message, active, linkUrl, startDate, endDate, imageUrl } = req.body;
    if (!title || !message) {
        return res.status(400).json({ success: false, error: "Título e mensagem são obrigatórios." });
    }

    const newPopup = {
        id: String(Date.now()),
        active: active === true,
        title,
        message,
        linkUrl: linkUrl || "",
        startDate: startDate || "",
        endDate: endDate || "",
        imageUrl: imageUrl || ""
    };

    data.popups.push(newPopup);

    if (writeSiteData(data)) {
        res.json({ success: true, popup: newPopup });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar popup." });
    }
});

// Admin API: Edit popup
app.put('/api/admin/popups/:id', requireAdminAuth, (req, res) => {
    const data = readSiteData();
    if (!hasPagePermission(req.adminUser.role, 'edit_popups', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para editar popups." });
    }
    
    const popupId = req.params.id;
    const { title, message, active, linkUrl, startDate, endDate, imageUrl } = req.body;
    
    const popup = data.popups.find(p => p.id === popupId);
    if (!popup) {
        return res.status(404).json({ success: false, error: "Popup não localizado." });
    }

    if (title !== undefined) popup.title = title;
    if (message !== undefined) popup.message = message;
    if (active !== undefined) popup.active = active === true;
    if (linkUrl !== undefined) popup.linkUrl = linkUrl;
    if (startDate !== undefined) popup.startDate = startDate;
    if (endDate !== undefined) popup.endDate = endDate;
    if (imageUrl !== undefined) popup.imageUrl = imageUrl;

    if (writeSiteData(data)) {
        res.json({ success: true, popup });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar popup." });
    }
});

// Admin API: Delete popup
app.delete('/api/admin/popups/:id', requireAdminAuth, (req, res) => {
    const data = readSiteData();
    if (!hasPagePermission(req.adminUser.role, 'edit_popups', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para excluir popups." });
    }
    if (!hasActionPermission(req.adminUser.role, 'delete_popups', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão do grupo para excluir popups." });
    }

    const popupId = req.params.id;
    const popupIndex = data.popups.findIndex(p => p.id === popupId);
    if (popupIndex === -1) {
        return res.status(404).json({ success: false, error: "Popup não localizado." });
    }

    const popup = data.popups[popupIndex];
    if (popup.imageUrl && popup.imageUrl.startsWith("img/gallery/")) {
        const filename = popup.imageUrl.split('/').pop();
        const filePath = path.join(galleryDir, filename);
        try {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        } catch (e) {
            console.error("Error deleting physical popup file:", e);
        }
    }

    data.popups.splice(popupIndex, 1);

    if (writeSiteData(data)) {
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar lista após exclusão." });
    }
});

// Admin API: Get all users (master only)
app.get('/api/admin/users', requireAdminAuth, (req, res) => {
    if (req.adminUser.role !== 'master') {
        return res.status(403).json({ success: false, error: "Apenas administradores masters podem gerenciar usuários." });
    }
    const data = readSiteData();
    const safeUsers = data.users.map(u => ({ username: u.username, role: u.role }));
    res.json(safeUsers);
});

// Admin API: Create new user (master only)
app.post('/api/admin/users', requireAdminAuth, (req, res) => {
    if (req.adminUser.role !== 'master') {
        return res.status(403).json({ success: false, error: "Apenas administradores masters podem criar usuários." });
    }
    const { username, password, role } = req.body;
    if (!username || !password || !role) {
        return res.status(400).json({ success: false, error: "Todos os campos são obrigatórios." });
    }
    
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername.length < 3) {
        return res.status(400).json({ success: false, error: "Nome de usuário deve ter pelo menos 3 caracteres." });
    }

    const data = readSiteData();
    if (data.users.some(u => u.username.toLowerCase() === cleanUsername)) {
        return res.status(400).json({ success: false, error: "Este usuário já existe." });
    }

    data.users.push({
        username: username.trim(),
        password: password,
        role: role
    });

    if (writeSiteData(data)) {
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar o usuário." });
    }
});

// Admin API: Edit user password
app.put('/api/admin/users/:username', requireAdminAuth, (req, res) => {
    const usernameParam = req.params.username.toLowerCase();
    const isSelf = req.adminUser.username.toLowerCase() === usernameParam;
    
    if (req.adminUser.role !== 'master' && !isSelf) {
        return res.status(403).json({ success: false, error: "Acesso negado." });
    }

    const { password, role } = req.body;
    const data = readSiteData();
    const user = data.users.find(u => u.username.toLowerCase() === usernameParam);

    if (!user) {
        return res.status(404).json({ success: false, error: "Usuário não localizado." });
    }

    if (password && password.trim() !== "") {
        user.password = password;
    }
    
    if (role && req.adminUser.role === 'master' && !isSelf) {
        user.role = role;
    }

    if (writeSiteData(data)) {
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: "Erro ao atualizar o usuário." });
    }
});

// Admin API: Delete user (master only, cannot delete self)
app.delete('/api/admin/users/:username', requireAdminAuth, (req, res) => {
    if (req.adminUser.role !== 'master') {
        return res.status(403).json({ success: false, error: "Apenas administradores masters podem excluir usuários." });
    }
    
    const usernameParam = req.params.username.toLowerCase();
    if (req.adminUser.username.toLowerCase() === usernameParam) {
        return res.status(400).json({ success: false, error: "Você não pode excluir o seu próprio usuário logado." });
    }

    const data = readSiteData();
    const userIndex = data.users.findIndex(u => u.username.toLowerCase() === usernameParam);
    if (userIndex === -1) {
        return res.status(404).json({ success: false, error: "Usuário não localizado." });
    }

    data.users.splice(userIndex, 1);

    if (writeSiteData(data)) {
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: "Erro ao remover o usuário." });
    }
});

// Admin API: Get Group permissions (master only)
app.get('/api/admin/permissions', requireAdminAuth, (req, res) => {
    if (req.adminUser.role !== 'master') {
        return res.status(403).json({ success: false, error: "Acesso restrito." });
    }
    const data = readSiteData();
    res.json(data.rolePermissions || { editor: [] });
});

// Admin API: Save Group permissions (master only)
app.post('/api/admin/permissions', requireAdminAuth, (req, res) => {
    if (req.adminUser.role !== 'master') {
        return res.status(403).json({ success: false, error: "Apenas administradores masters podem alterar permissões de grupos." });
    }
    
    const { editor } = req.body;
    if (!editor || !Array.isArray(editor)) {
        return res.status(400).json({ success: false, error: "Formato de permissões inválido." });
    }

    const data = readSiteData();
    data.rolePermissions = {
        editor: editor
    };

    if (writeSiteData(data)) {
        res.json({ success: true });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar as permissões." });
    }
});

// Admin API: Upload gallery or popup image
app.post('/api/admin/gallery/upload', requireAdminAuth, (req, res) => {
    const { fileData, fileName, isPopup } = req.body;
    if (!fileData || !fileName) {
        return res.status(400).json({ success: false, error: "Arquivo ou nome ausente." });
    }

    const data = readSiteData();
    if (isPopup) {
        if (!hasPagePermission(req.adminUser.role, 'edit_popups', data) || !hasActionPermission(req.adminUser.role, 'create_popups', data)) {
            return res.status(403).json({ success: false, error: "Sem permissão de grupo ou página para carregar imagem no popup." });
        }
    } else {
        if (!hasPagePermission(req.adminUser.role, 'edit_gallery', data) || !hasActionPermission(req.adminUser.role, 'upload_images', data)) {
            return res.status(403).json({ success: false, error: "Sem permissão de grupo ou página para fazer upload na galeria." });
        }
    }

    try {
        const base64Content = fileData.split(';base64,').pop();
        const buffer = Buffer.from(base64Content, 'base64');
        const cleanName = `${Date.now()}_${fileName.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
        
        const filePath = path.join(galleryDir, cleanName);
        fs.writeFileSync(filePath, buffer);

        const relativePath = `img/gallery/${cleanName}`;

        if (!isPopup) {
            const newImg = {
                id: String(Date.now()),
                url: relativePath,
                published: true,
                title: fileName.split('.').slice(0, -1).join('.')
            };
            data.gallery.push(newImg);
            writeSiteData(data);
        }

        res.json({ success: true, path: relativePath });
    } catch (err) {
        console.error("Error uploading image:", err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin API: Edit gallery image metadata (title, published status)
app.put('/api/admin/gallery/:id', requireAdminAuth, (req, res) => {
    const data = readSiteData();
    if (!hasPagePermission(req.adminUser.role, 'edit_gallery', data)) {
        return res.status(403).json({ success: false, error: "Sem permissão de página para editar a galeria." });
    }

    const itemId = req.params.id;
    const { title, published } = req.body;

    const item = (data.gallery || []).find(g => g.id === itemId);
    if (!item) {
        return res.status(404).json({ success: false, error: "Imagem não localizada na galeria." });
    }

    if (title !== undefined) item.title = title;
    if (published !== undefined) item.published = published === true;

    if (writeSiteData(data)) {
        res.json({ success: true, item });
    } else {
        res.status(500).json({ success: false, error: "Erro ao salvar alteração na imagem." });
    }
});

// Admin API: Delete image (by ID or filename)
app.delete('/api/admin/gallery/:idOrFilename', requireAdminAuth, (req, res) => {
    const param = req.params.idOrFilename;
    const data = readSiteData();

    if (param.includes('.')) {
        // Delete popup image by filename
        const filename = param;
        const relativePath = `img/gallery/${filename}`;
        
        if (!hasPagePermission(req.adminUser.role, 'edit_popups', data) || !hasActionPermission(req.adminUser.role, 'delete_popups', data)) {
            return res.status(403).json({ success: false, error: "Sem permissão de grupo ou página para excluir imagem do popup." });
        }
        
        try {
            const filePath = path.join(galleryDir, filename);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
            data.popups.forEach(p => {
                if (p.imageUrl === relativePath) p.imageUrl = "";
            });
            writeSiteData(data);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    } else {
        // Delete gallery item by ID
        const itemId = param;
        if (!hasPagePermission(req.adminUser.role, 'edit_gallery', data) || !hasActionPermission(req.adminUser.role, 'delete_images', data)) {
            return res.status(403).json({ success: false, error: "Sem permissão de grupo ou página para remover imagem da galeria." });
        }

        const itemIndex = (data.gallery || []).findIndex(g => g.id === itemId);
        if (itemIndex === -1) {
            return res.status(404).json({ success: false, error: "Imagem não localizada." });
        }

        const item = data.gallery[itemIndex];
        if (item.url.startsWith("img/gallery/")) {
            const filename = item.url.split('/').pop();
            const filePath = path.join(galleryDir, filename);
            try {
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            } catch (e) {
                console.error("Error deleting physical file:", e);
            }
        }

        data.gallery.splice(itemIndex, 1);
        writeSiteData(data);
        res.json({ success: true });
    }
});

// Arquivos estáticos: SOMENTE pastas públicas.
// (Antes a raiz inteira era pública, expondo server.js, site_data.json com senhas, docker-compose.yml etc.)
const STATIC_OPTS = { dotfiles: 'ignore', index: false };
['css', 'js', 'img', 'assets'].forEach(dir => {
    app.use('/' + dir, express.static(path.join(__dirname, dir), STATIC_OPTS));
});
// Uploads: nunca deixar o navegador executar HTML/SVG enviado por usuário
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
    ...STATIC_OPTS,
    setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (!/.(png|jpe?g|gif|webp|pdf)$/i.test(filePath)) {
            res.setHeader('Content-Disposition', 'attachment');
        }
    }
}));
['manifest.json', 'sw.js', 'favicon.ico', 'robots.txt', 'sitemap.xml'].forEach(file => {
    app.get('/' + file, (req, res) => {
        const abs = path.join(__dirname, file);
        if (!fs.existsSync(abs)) return res.status(404).end();
        res.sendFile(abs);
    });
});

// MySQL DB Connection Configuration (HeidiSQL Local Host or Environment Variables)
const dbConfig = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'PizzaHomePira',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

let dbPool;

// Connect to Database and Initialize Tables
async function initDatabase() {
    try {
        // Create a temporary connection to increase max_allowed_packet globally
        const tempConn = await mysql.createConnection(dbConfig);
        try {
            await tempConn.query("SET GLOBAL max_allowed_packet = 67108864"); // 64MB
            console.log('✅ Configurado max_allowed_packet globalmente para 64MB no MySQL');
        } catch (err) {
            console.warn('⚠️ Não foi possível configurar max_allowed_packet globalmente:', err.message);
        }
        await tempConn.end();

        // Initialize connection pool
        dbPool = mysql.createPool(dbConfig);
        
        // Test connection
        const connection = await dbPool.getConnection();
        console.log('✅ Conectado com sucesso ao HeidiSQL (MySQL): Banco PizzaHomePira!');
        
        // Output connection packet size limit
        const [packetCheck] = await connection.query("SELECT @@session.max_allowed_packet as val");
        console.log(`ℹ️ Limite de pacote ativo na conexão: ${(packetCheck[0].val / (1024 * 1024)).toFixed(1)} MB`);
        
        connection.release();

        // 1. Create table `employees`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS employees (
                id VARCHAR(50) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                role VARCHAR(50) NOT NULL,
                contract VARCHAR(50) NOT NULL,
                rate DECIMAL(10, 2) NOT NULL,
                pixType VARCHAR(50) NOT NULL,
                pixKey VARCHAR(255) NOT NULL,
                active TINYINT(1) DEFAULT 1,
                phone VARCHAR(50) NOT NULL,
                starred TINYINT(1) DEFAULT 0
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // Migration query to add starred to employees if it does not exist
        try {
            await dbPool.query("ALTER TABLE employees ADD COLUMN IF NOT EXISTS starred TINYINT(1) DEFAULT 0");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE employees ADD COLUMN starred TINYINT(1) DEFAULT 0");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration employees starred error:', err.message);
                }
            }
        }

        // Migration query to add magicToken to employees if it does not exist
        try {
            await dbPool.query("ALTER TABLE employees ADD COLUMN IF NOT EXISTS magicToken VARCHAR(50) UNIQUE DEFAULT NULL");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE employees ADD COLUMN magicToken VARCHAR(50) UNIQUE DEFAULT NULL");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration employees magicToken error:', err.message);
                }
            }
        }

        // Migration query to add cpf to employees if it does not exist
        try {
            await dbPool.query("ALTER TABLE employees ADD COLUMN IF NOT EXISTS cpf VARCHAR(14) DEFAULT ''");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE employees ADD COLUMN cpf VARCHAR(14) DEFAULT ''");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration employees cpf error:', err.message);
                }
            }
        }

        // Migration query to add password to employees if it does not exist
        try {
            await dbPool.query("ALTER TABLE employees ADD COLUMN IF NOT EXISTS password VARCHAR(255) DEFAULT NULL");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE employees ADD COLUMN password VARCHAR(255) DEFAULT NULL");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration employees password error:', err.message);
                }
            }
        }

        // Generate magicToken for existing employees lacking one
        try {
            const [rows] = await dbPool.query("SELECT id FROM employees WHERE magicToken IS NULL OR magicToken = ''");
            if (rows.length > 0) {
                const crypto = require('crypto');
                for (const row of rows) {
                    const token = crypto.randomBytes(16).toString('hex');
                    await dbPool.query("UPDATE employees SET magicToken = ? WHERE id = ?", [token, row.id]);
                }
                console.log(`✅ Gerados tokens mágicos para ${rows.length} colaboradores existentes.`);
            }
        } catch (tokenErr) {
            console.error('Erro ao gerar tokens mágicos para colaboradores existentes:', tokenErr.message);
        }

        // Create table `employee_unavailabilities` for blocked dates
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS employee_unavailabilities (
                employee_id VARCHAR(50) NOT NULL,
                date DATE NOT NULL,
                period VARCHAR(20) DEFAULT 'full_day',
                start_time VARCHAR(10) DEFAULT NULL,
                end_time VARCHAR(10) DEFAULT NULL,
                notes VARCHAR(255) DEFAULT NULL,
                PRIMARY KEY (employee_id, date),
                FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        const unavailMigrations = [
            { col: 'period', definition: "VARCHAR(20) DEFAULT 'full_day'" },
            { col: 'start_time', definition: "VARCHAR(10) DEFAULT NULL" },
            { col: 'end_time', definition: "VARCHAR(10) DEFAULT NULL" },
            { col: 'notes', definition: "VARCHAR(255) DEFAULT NULL" }
        ];

        for (const migration of unavailMigrations) {
            try {
                await dbPool.query(`ALTER TABLE employee_unavailabilities ADD COLUMN IF NOT EXISTS ${migration.col} ${migration.definition}`);
            } catch (migrationErr) {
                try {
                    await dbPool.query(`ALTER TABLE employee_unavailabilities ADD COLUMN ${migration.col} ${migration.definition}`);
                } catch (err) {
                    if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                        console.log(`Migration employee_unavailabilities ${migration.col} error:`, err.message);
                    }
                }
            }
        }

        // 2. Create table `events`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS events (
                id VARCHAR(50) PRIMARY KEY,
                clientName VARCHAR(255) NOT NULL,
                date DATE NOT NULL,
                time VARCHAR(10) NOT NULL,
                duration INT DEFAULT 4,
                extraHours INT DEFAULT 0,
                guests INT NOT NULL,
                package VARCHAR(255) NOT NULL,
                price DECIMAL(10, 2) NOT NULL,
                location VARCHAR(255) NOT NULL,
                status VARCHAR(50) DEFAULT 'pending',
                notes TEXT,
                clientPhone VARCHAR(50) DEFAULT '',
                createdBy VARCHAR(255) DEFAULT '',
                paidAmount DECIMAL(10, 2) DEFAULT 0.00,
                eventType VARCHAR(100) DEFAULT '',
                ovens INT DEFAULT 1
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // Migration query to add eventType if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS eventType VARCHAR(100) DEFAULT ''");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE events ADD COLUMN eventType VARCHAR(100) DEFAULT ''");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration events eventType column error:', err.message);
                }
            }
        }

        // Migration query to add ovens if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS ovens INT DEFAULT 1");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE events ADD COLUMN ovens INT DEFAULT 1");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration events ovens column error:', err.message);
                }
            }
        }

        // Migration query to add electricOven if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS electricOven TINYINT(1) DEFAULT 0");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE events ADD COLUMN electricOven TINYINT(1) DEFAULT 0");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration events electricOven column error:', err.message);
                }
            }
        }

        // Migration query to add extraHours if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS extraHours INT DEFAULT 0");
        } catch (migrationErr) {
            console.log('Migration events extraHours column skip or error:', migrationErr.message);
        }

        // Migration query to add clientPhone if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS clientPhone VARCHAR(50) DEFAULT ''");
        } catch (migrationErr) {
            console.log('Migration events clientPhone column skip or error:', migrationErr.message);
        }

        // Migration query to add createdBy if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS createdBy VARCHAR(255) DEFAULT ''");
        } catch (migrationErr) {
            console.log('Migration events createdBy column skip or error:', migrationErr.message);
        }

        // Migration query to add paidAmount if it does not exist
        try {
            await dbPool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS paidAmount DECIMAL(10, 2) DEFAULT 0.00");
        } catch (migrationErr) {
            console.log('Migration events paidAmount column skip or error:', migrationErr.message);
        }

        // Migration queries for contract columns in events table
        const contractMigrations = [
            { col: 'contractSigned', definition: 'TINYINT(1) DEFAULT 0' },
            { col: 'contractSignature', definition: 'LONGTEXT DEFAULT NULL' },
            { col: 'contractSignatureDate', definition: 'DATETIME DEFAULT NULL' },
            { col: 'contractSignatureName', definition: 'VARCHAR(255) DEFAULT \'\'' },
            { col: 'contractSignatureCPF', definition: 'VARCHAR(50) DEFAULT \'\'' },
            { col: 'contractAdults', definition: 'INT DEFAULT 0' },
            { col: 'contractChildren', definition: 'INT DEFAULT 0' },
            { col: 'contractPaymentMethod', definition: 'VARCHAR(50) DEFAULT \'Pix\'' },
            { col: 'contractDuration', definition: 'INT DEFAULT 4' }
        ];

        for (const migration of contractMigrations) {
            try {
                await dbPool.query(`ALTER TABLE events ADD COLUMN IF NOT EXISTS ${migration.col} ${migration.definition}`);
            } catch (migrationErr) {
                try {
                    await dbPool.query(`ALTER TABLE events ADD COLUMN ${migration.col} ${migration.definition}`);
                } catch (err) {
                    if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                        console.log(`Migration events ${migration.col} error:`, err.message);
                    }
                }
            }
        }

        // Migration queries for PIX & Payment History columns in events table
        const pixMigrations = [
            { col: 'pixId', definition: 'VARCHAR(255) DEFAULT \'\'' },
            { col: 'pixCopiaCola', definition: 'TEXT DEFAULT NULL' },
            { col: 'pixQrCode', definition: 'LONGTEXT DEFAULT NULL' },
            { col: 'pixStatus', definition: 'VARCHAR(50) DEFAULT \'pending\'' },
            { col: 'pixReceiptPath', definition: 'VARCHAR(255) DEFAULT \'\'' },
            { col: 'pixReceiptData', definition: 'LONGTEXT DEFAULT NULL' },
            { col: 'courtesy', definition: 'TINYINT(1) DEFAULT 0' },
            { col: 'discount', definition: 'DECIMAL(10, 2) DEFAULT 0.00' },
            { col: 'hasFreight', definition: 'TINYINT(1) DEFAULT 0' },
            { col: 'freightValue', definition: 'DECIMAL(10, 2) DEFAULT 0.00' },
            { col: 'paymentHistory', definition: 'LONGTEXT DEFAULT NULL' }
        ];

        for (const migration of pixMigrations) {
            try {
                await dbPool.query(`ALTER TABLE events ADD COLUMN IF NOT EXISTS ${migration.col} ${migration.definition}`);
            } catch (migrationErr) {
                try {
                    await dbPool.query(`ALTER TABLE events ADD COLUMN ${migration.col} ${migration.definition}`);
                } catch (err) {
                    if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                        console.log(`Migration events ${migration.col} error:`, err.message);
                    }
                }
            }
        }

        // 3. Create table `scales`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS scales (
                eventId VARCHAR(50) NOT NULL,
                employeeId VARCHAR(50) NOT NULL,
                role VARCHAR(50) NOT NULL DEFAULT 'garcom',
                rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                PRIMARY KEY (eventId, employeeId),
                FOREIGN KEY (eventId) REFERENCES events(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // Migration query to add role & rate to scales if they do not exist
        try {
            await dbPool.query("ALTER TABLE scales ADD COLUMN IF NOT EXISTS role VARCHAR(50) NOT NULL DEFAULT 'garcom'");
            await dbPool.query("ALTER TABLE scales ADD COLUMN IF NOT EXISTS rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00");
        } catch (migrationErr) {
            console.log('Migration status info:', migrationErr.message);
        }

        // Migration query to add goesWithCargo & baseArrivalTime to scales if they do not exist
        try {
            await dbPool.query("ALTER TABLE scales ADD COLUMN IF NOT EXISTS goesWithCargo TINYINT(1) DEFAULT 0");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE scales ADD COLUMN goesWithCargo TINYINT(1) DEFAULT 0");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration scales goesWithCargo column error:', err.message);
                }
            }
        }

        try {
            await dbPool.query("ALTER TABLE scales ADD COLUMN IF NOT EXISTS baseArrivalTime VARCHAR(10) DEFAULT ''");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE scales ADD COLUMN baseArrivalTime VARCHAR(10) DEFAULT ''");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration scales baseArrivalTime column error:', err.message);
                }
            }
        }

        // 4. Create table `payments`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS payments (
                eventId VARCHAR(50) NOT NULL,
                employeeId VARCHAR(50) NOT NULL,
                paidAt DATETIME NOT NULL,
                PRIMARY KEY (eventId, employeeId)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // 5. Create table `users`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id VARCHAR(50) PRIMARY KEY,
                username VARCHAR(255) NOT NULL UNIQUE,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(50) NOT NULL DEFAULT 'admin',
                permissions TEXT,
                mustChangePassword TINYINT(1) DEFAULT 0,
                profile_picture LONGTEXT,
                contracts_per_page INT DEFAULT 12
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // Migration query to add mustChangePassword to users if it does not exist
        try {
            await dbPool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS mustChangePassword TINYINT(1) DEFAULT 0");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE users ADD COLUMN mustChangePassword TINYINT(1) DEFAULT 0");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration users mustChangePassword error:', err.message);
                }
            }
        }

        // Migration query to add profile_picture to users if it does not exist
        try {
            await dbPool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_picture LONGTEXT");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE users ADD COLUMN profile_picture LONGTEXT");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration users profile_picture error:', err.message);
                }
            }
        }

        // Migration query to add contracts_per_page to users if it does not exist
        try {
            await dbPool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS contracts_per_page INT DEFAULT 12");
        } catch (migrationErr) {
            try {
                await dbPool.query("ALTER TABLE users ADD COLUMN contracts_per_page INT DEFAULT 12");
            } catch (err) {
                if (!err.message.includes('Duplicate column') && !err.message.includes('already exists')) {
                    console.log('Migration users contracts_per_page error:', err.message);
                }
            }
        }

        // 6. Create table `tickets`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS tickets (
                id VARCHAR(50) PRIMARY KEY,
                type VARCHAR(50) NOT NULL,
                description TEXT NOT NULL,
                image LONGTEXT,
                createdBy VARCHAR(255) NOT NULL,
                createdAt DATETIME NOT NULL,
                status VARCHAR(50) DEFAULT 'open'
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // 7. Create table `notifications`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS notifications (
                id VARCHAR(50) PRIMARY KEY,
                username VARCHAR(255) NOT NULL,
                message TEXT NOT NULL,
                isRead TINYINT(1) DEFAULT 0,
                createdAt DATETIME NOT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // 8. Create table `ticket_messages`
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS ticket_messages (
                id VARCHAR(50) PRIMARY KEY,
                ticketId VARCHAR(50) NOT NULL,
                sender VARCHAR(255) NOT NULL,
                message TEXT NOT NULL,
                createdAt DATETIME NOT NULL,
                FOREIGN KEY (ticketId) REFERENCES tickets(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // 9. Create table `configs` for system and company customization
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS configs (
                cfg_key VARCHAR(50) PRIMARY KEY,
                cfg_value LONGTEXT
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // Create table `geocode_cache` for caching geocoding addresses
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS geocode_cache (
                query_key VARCHAR(255) PRIMARY KEY,
                lat DOUBLE NOT NULL,
                lon DOUBLE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);
        for (const col of ['precision_level VARCHAR(20) DEFAULT NULL', 'source VARCHAR(20) DEFAULT NULL']) {
            try { await dbPool.query('ALTER TABLE geocode_cache ADD COLUMN IF NOT EXISTS ' + col); } catch (e) { try { await dbPool.query('ALTER TABLE geocode_cache ADD COLUMN ' + col); } catch (e2) { /* coluna já existe */ } }
        }

        // 10. Create table `audit_logs` to log system audit records
        await dbPool.query(`
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                user VARCHAR(255) NOT NULL,
                action VARCHAR(100) NOT NULL,
                entity VARCHAR(100) NOT NULL,
                entity_id VARCHAR(100) NOT NULL,
                old_state LONGTEXT NULL,
                new_state LONGTEXT NULL,
                details TEXT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);

        // Seed default config settings if configs is empty
        const [configRows] = await dbPool.query('SELECT COUNT(*) as count FROM configs');
        if (configRows[0].count === 0) {
            console.log('🌱 Tabela de configurações vazia. Semeando configurações padrões...');
            await dbPool.query(`
                INSERT INTO configs (cfg_key, cfg_value) VALUES 
                ('company_name', 'DOM PIZZA'),
                ('company_cnpj', '12.345.678/0001-90'),
                ('company_address', 'Rua Manoel Ferreira Grosso, 376 - Vila Sônia - Piracicaba/SP'),
                ('company_logo', 'img/logo.png')
            `);
        }

        // Seed default vehicles if not exists
        const [vehicleRows] = await dbPool.query("SELECT COUNT(*) as count FROM configs WHERE cfg_key = 'company_vehicles'");
        if (vehicleRows[0].count === 0) {
            console.log('🌱 Semeando veículos padrões...');
            const defaultVehicles = [
                { id: 'v_doblo', name: 'Doblo', plate: 'AAA-1111', type: 'city', capacity: 3 },
                { id: 'v_fiorino', name: 'Fiorino', plate: 'BBB-2222', type: 'city', capacity: 3 },
                { id: 'v_long1', name: 'Veículo Viagem 1', plate: 'CCC-3333', type: 'outras', capacity: 3 },
                { id: 'v_long2', name: 'Veículo Viagem 2', plate: 'DDD-4444', type: 'outras', capacity: 3 }
            ];
            await dbPool.query(
                "INSERT INTO configs (cfg_key, cfg_value) VALUES ('company_vehicles', ?)",
                [JSON.stringify(defaultVehicles)]
            );
        }

        // Seed default PIX and lock configs if they do not exist
        const defaultPixConfigs = [
            { key: 'pix_automation_enabled', value: 'false' },
            { key: 'pix_gateway_provider', value: 'mock' },
            { key: 'pix_gateway_token', value: '' },
            { key: 'pix_deposit_percentage', value: '20' },
            { key: 'pix_standard_key', value: '' },
            { key: 'unavailability_lock_enabled', value: 'false' },
            { key: 'unavailability_lock_days', value: '3' }
        ];

        for (const cfg of defaultPixConfigs) {
            try {
                await dbPool.query(
                    "INSERT IGNORE INTO configs (cfg_key, cfg_value) VALUES (?, ?)",
                    [cfg.key, cfg.value]
                );
            } catch (err) {
                console.log(`Error seeding config ${cfg.key}:`, err.message);
            }
        }

        // Seed default master admin if no users exist
        const [userRows] = await dbPool.query('SELECT COUNT(*) as count FROM users');
        if (userRows[0].count === 0) {
            console.log('🌱 Tabela de usuários vazia. Semeando administrador padrão (admin/admin)...');
            await dbPool.query(`
                INSERT INTO users (id, username, password, role, permissions)
                VALUES ('user_admin', 'admin', 'admin', 'master', 'all')
            `);
        }

        console.log('🏁 Tabelas do Banco de Dados verificadas/criadas com sucesso.');

        // Seeding desativado para garantir um banco de dados 100% limpo e pronto para testes
        // await seedDatabase();

    } catch (err) {
        console.error('❌ Falha crítica ao conectar ou inicializar o banco de dados no HeidiSQL.');
        console.error('Certifique-se de que o MySQL está ligado e o banco "PizzaHomePira" foi criado.');
        console.error('Erro:', err.message);
    }
}

// --- SYSTEM AUDIT LOG SYSTEM HELPERS ---
async function logAudit(user, action, entity, entityId, oldState, newState, details) {
    try {
        await dbPool.query(
            `INSERT INTO audit_logs (user, action, entity, entity_id, old_state, new_state, details) 
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                user || 'sistema',
                action,
                entity,
                entityId,
                oldState ? JSON.stringify(oldState) : null,
                newState ? JSON.stringify(newState) : null,
                details || null
            ]
        );
    } catch (err) {
        console.error('Erro ao registrar log de auditoria no MySQL:', err);
    }
}

async function getEntityState(entityType, id) {
    try {
        if (entityType === 'employee') {
            const [rows] = await dbPool.query('SELECT * FROM employees WHERE id = ?', [id]);
            if (rows[0]) {
                const [unavail] = await dbPool.query('SELECT DATE_FORMAT(date, "%Y-%m-%d") as dateStr, period, start_time as startTime, end_time as endTime, notes FROM employee_unavailabilities WHERE employee_id = ?', [id]);
                rows[0].starred = !!rows[0].starred;
                rows[0].unavailableDates = unavail.map(u => ({ date: u.dateStr, period: u.period || 'full_day', startTime: u.startTime || null, endTime: u.endTime || null, notes: u.notes || '' }));
            }
            return rows[0] || null;
        } else if (entityType === 'event') {
            const [rows] = await dbPool.query('SELECT * FROM events WHERE id = ?', [id]);
            return rows[0] || null;
        } else if (entityType === 'user') {
            const [rows] = await dbPool.query('SELECT id, username, role, permissions, mustChangePassword, profile_picture, contracts_per_page FROM users WHERE id = ?', [id]);
            return rows[0] || null;
        } else if (entityType === 'config') {
            const [rows] = await dbPool.query('SELECT * FROM configs');
            const configs = {};
            rows.forEach(r => configs[r.cfg_key] = r.cfg_value);
            return configs;
        } else if (entityType === 'scale') {
            const [rows] = await dbPool.query('SELECT * FROM scales WHERE id = ?', [id]);
            return rows[0] || null;
        } else if (entityType === 'payment') {
            const parts = id.split(':');
            const [rows] = await dbPool.query('SELECT * FROM payments WHERE eventId = ? AND employeeId = ?', [parts[0], parts[1]]);
            return rows[0] || null;
        } else if (entityType === 'ticket') {
            const [rows] = await dbPool.query('SELECT * FROM tickets WHERE id = ?', [id]);
            return rows[0] || null;
        }
    } catch (e) {
        console.error(`Erro ao obter estado da entidade ${entityType} (${id}):`, e);
    }
    return null;
}

// Seed Mock Data in HeidiSQL if tables are empty
async function seedDatabase() {
    try {
        const [empRows] = await dbPool.query('SELECT COUNT(*) as count FROM employees');
        if (empRows[0].count === 0) {
            console.log('🌱 Tabela de colaboradores vazia. Semeando dados iniciais...');
            const defaultEmployees = [
                ['emp_1', 'Roberto Carlos da Silva', 'forneiro', 'freelancer', 180.00, 'CPF', '123.456.789-00', 1, '11999998888'],
                ['emp_2', 'Amanda Souza Ramos', 'garcom', 'freelancer', 140.00, 'E-mail', 'amanda.souza@gmail.com', 1, '11988887777'],
                ['emp_3', 'Bruno Lima Fonseca', 'both', 'freelancer', 200.00, 'Celular', '+5511977776666', 1, '11977776666'],
                ['emp_4', 'Carlos Henrique Rodrigues', 'forneiro', 'registrado', 150.00, 'Chave Aleatória', 'a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6', 1, '11966665555'],
                ['emp_5', 'Juliana Ferreira Silva', 'garcom', 'freelancer', 140.00, 'E-mail', 'juju.silva.garconete@outlook.com', 1, '11955554444'],
                ['emp_6', 'Marcos André Santos', 'forneiro', 'freelancer', 180.00, 'CPF', '987.654.321-11', 1, '11944443333'],
                ['emp_7', 'Patrícia Oliveira Costa', 'garcom', 'registrado', 130.00, 'Celular', '+5511933332222', 1, '11933332222'],
                ['emp_8', 'Leandro Alves Neto', 'both', 'freelancer', 200.00, 'CPF', '444.555.666-77', 1, '11922221111']
            ];
            await dbPool.query(
                'INSERT INTO employees (id, name, role, contract, rate, pixType, pixKey, active, phone) VALUES ?',
                [defaultEmployees]
            );
        }

        const [evtRows] = await dbPool.query('SELECT COUNT(*) as count FROM events');
        if (evtRows[0].count === 0) {
            console.log('🌱 Tabela de eventos vazia. Semeando dados iniciais...');
            const today = new Date();
            const getRelativeDate = (offset) => {
                const d = new Date();
                d.setDate(today.getDate() + offset);
                return d.toISOString().split('T')[0];
            };

            const defaultEvents = [
                ['evt_1', 'Ana Paula & Pedro (Casamento)', getRelativeDate(-3), '18:00', 6, 120, 'Premium Gourmet', 5400.00, 'Espaço Jardins, Av. Europa 450 - SP', 'completed', 'Evento social formal. Exigido uniforme completo de gala.'],
                ['evt_2', 'Aniversário de 60 anos Sr. Geraldo', getRelativeDate(1), '19:30', 4, 45, 'Classic Comfort', 2800.00, 'Residencial Alphaville 3, Alameda das Flores 89 - Barueri', 'pending', 'Algumas pizzas veganas/sem glúten solicitadas.'],
                ['evt_3', 'Confraternização Anual TechCorp', getRelativeDate(4), '13:00', 5, 200, 'Premium Gold Master', 11500.00, 'Chácara Recanto Verde, Estrada da Cantareira KM 14.5 - SP', 'scaled', 'Mega evento corporativo.'],
                ['evt_4', 'Chá de Bebê da Clara', getRelativeDate(8), '16:00', 4, 35, 'Bronze Classic', 1950.00, 'Salão de Festas Edifício Tatuapé, Rua Apucarana 1200 - SP', 'pending', 'Focar em pizzas doces no final!'],
                ['evt_5', 'Rodízio Corporativo Advocacia Mendes', getRelativeDate(-7), '20:00', 4, 60, 'Gourmet Gold', 3600.00, 'Escritório Central, Av. Paulista 2000 - 14º andar', 'completed', 'Forneiros devem assar no terraço gourmet.']
            ];

            for (const evt of defaultEvents) {
                await dbPool.query(
                    'INSERT INTO events (id, clientName, date, time, duration, guests, package, price, location, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    evt
                );
            }

            // Seed Scales
            await dbPool.query('INSERT INTO scales (eventId, employeeId) VALUES ?', [[
                ['evt_1', 'emp_1'], ['evt_1', 'emp_2'], ['evt_1', 'emp_3'], ['evt_1', 'emp_5'], ['evt_1', 'emp_7'],
                ['evt_3', 'emp_1'], ['evt_3', 'emp_2'], ['evt_3', 'emp_3'], ['evt_3', 'emp_5'], ['evt_3', 'emp_6'], ['evt_3', 'emp_7'], ['evt_3', 'emp_8'],
                ['evt_5', 'emp_4'], ['evt_5', 'emp_5'], ['evt_5', 'emp_8']
            ]]);

            // Seed Payments
            const seedPayments = [
                ['evt_1', 'emp_1', new Date()],
                ['evt_1', 'emp_2', new Date()],
                ['evt_1', 'emp_5', new Date()],
                ['evt_5', 'emp_4', new Date()],
                ['evt_5', 'emp_5', new Date()],
                ['evt_5', 'emp_8', new Date()]
            ];
            for (const p of seedPayments) {
                await dbPool.query('INSERT INTO payments (eventId, employeeId, paidAt) VALUES (?, ?, ?)', p);
            }

            console.log('🌱 Banco de dados semeado com sucesso!');
        }
    } catch (err) {
        console.error('⚠️ Erro ao semear dados iniciais:', err.message);
    }
}

// ==============================================
// 🛠️ REST API ENDPOINTS

// --- 👥 EMPLOYEES ENDPOINTS ---
app.get('/api/employees', async (req, res) => {
    try {
        const [rows] = await dbPool.query('SELECT * FROM employees ORDER BY name ASC');
        const [unavail] = await dbPool.query('SELECT employee_id, DATE_FORMAT(date, "%Y-%m-%d") as dateStr, period, start_time as startTime, end_time as endTime, notes FROM employee_unavailabilities');
        
        const unavailMap = {};
        unavail.forEach(u => {
            if (!unavailMap[u.employee_id]) {
                unavailMap[u.employee_id] = [];
            }
            unavailMap[u.employee_id].push({
                date: u.dateStr,
                period: u.period || 'full_day',
                startTime: u.startTime || null,
                endTime: u.endTime || null,
                notes: u.notes || ''
            });
        });

        const employees = rows.map(emp => ({
            ...emp,
            starred: !!emp.starred,
            unavailableDates: unavailMap[emp.id] || []
        }));

        res.json(employees);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/employees', async (req, res) => {
    try {
        const { name, role, contract, rate, pixType, pixKey, phone, starred, unavailableDates, cpf } = req.body;
        const id = 'emp_' + Date.now();
        const isStarred = starred ? 1 : 0;
        const cleanCpf = cpf ? cpf.replace(/\D/g, '') : '';
        const crypto = require('crypto');
        const magicToken = crypto.randomBytes(16).toString('hex');
        await dbPool.query(
            'INSERT INTO employees (id, name, role, contract, rate, pixType, pixKey, active, phone, starred, magicToken, cpf) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)',
            [id, name, role, contract, parseFloat(rate) || 0, pixType, pixKey, phone.replace(/\D/g, ''), isStarred, magicToken, cleanCpf]
        );

        if (Array.isArray(unavailableDates) && unavailableDates.length > 0) {
            for (const dateStr of unavailableDates) {
                await dbPool.query('INSERT IGNORE INTO employee_unavailabilities (employee_id, date) VALUES (?, ?)', [id, dateStr]);
            }
        }

        const [newEmp] = await dbPool.query('SELECT * FROM employees WHERE id = ?', [id]);
        const result = {
            ...newEmp[0],
            starred: !!newEmp[0].starred,
            unavailableDates: unavailableDates || []
        };
        
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'INSERT', 'employee', id, null, result, `Colaborador "${name}" cadastrado.`);

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/employees/:id', async (req, res) => {
    try {
        const { name, role, contract, rate, pixType, pixKey, phone, active, starred, unavailableDates, cpf } = req.body;
        const { id } = req.params;
        
        const oldState = await getEntityState('employee', id);

        const isStarred = starred ? 1 : 0;
        const cleanCpf = cpf ? cpf.replace(/\D/g, '') : '';
        const isActive = (active === 0 || active === false || active === '0') ? 0 : 1;
        await dbPool.query(
            'UPDATE employees SET name = ?, role = ?, contract = ?, rate = ?, pixType = ?, pixKey = ?, phone = ?, active = ?, starred = ?, cpf = ? WHERE id = ?',
            [name, role, contract, parseFloat(rate) || 0, pixType, pixKey, phone.replace(/\D/g, ''), isActive, isStarred, cleanCpf, id]
        );

        // Update unavailable dates
        await dbPool.query('DELETE FROM employee_unavailabilities WHERE employee_id = ?', [id]);
        if (Array.isArray(unavailableDates) && unavailableDates.length > 0) {
            for (const dateStr of unavailableDates) {
                await dbPool.query('INSERT IGNORE INTO employee_unavailabilities (employee_id, date) VALUES (?, ?)', [id, dateStr]);
            }
        }

        const newState = await getEntityState('employee', id);
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'UPDATE', 'employee', id, oldState, newState, `Colaborador "${name}" atualizado.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/employees/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const oldState = await getEntityState('employee', id);

        // Verify if employee is linked to any scales or payments
        const [scalesCount] = await dbPool.query('SELECT COUNT(*) as count FROM scales WHERE employeeId = ?', [id]);
        const [paymentsCount] = await dbPool.query('SELECT COUNT(*) as count FROM payments WHERE employeeId = ?', [id]);
        
        if (scalesCount[0].count > 0 || paymentsCount[0].count > 0) {
            return res.status(400).json({
                error: 'Não é possível excluir o colaborador porque ele possui escalas ou pagamentos vinculados. Se ele não trabalha mais conosco, por favor, altere seu status para "Desativado".'
            });
        }

        await dbPool.query('DELETE FROM employee_unavailabilities WHERE employee_id = ?', [id]);
        await dbPool.query('DELETE FROM employees WHERE id = ?', [id]);

        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'DELETE', 'employee', id, oldState, null, `Colaborador "${oldState?.name || id}" excluído.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/employees/:id/reset-password', async (req, res) => {
    try {
        const { id } = req.params;
        await dbPool.query('UPDATE employees SET password = NULL WHERE id = ?', [id]);
        
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        const [empRows] = await dbPool.query('SELECT name FROM employees WHERE id = ?', [id]);
        const empName = empRows.length > 0 ? empRows[0].name : id;
        await logAudit(auditUser, 'UPDATE', 'employee', id, { password: '[SET]' }, { password: null }, `Senha do colaborador "${empName}" resetada pelo administrador.`);
        
        res.json({ success: true, message: 'Senha resetada com sucesso!' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 🍕 EVENTS ENDPOINTS ---
app.get('/api/events', async (req, res) => {
    try {
        // Automatically transition active events scheduled in the past to 'completed'
        await dbPool.query(
            "UPDATE events SET status = 'completed' WHERE date < CURDATE() AND status IN ('pending', 'scaled')"
        );

        const [rows] = await dbPool.query(`
            SELECT 
                id, clientName, DATE_FORMAT(date, "%Y-%m-%d") as date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone, createdBy,
                contractSigned, contractSignature, DATE_FORMAT(contractSignatureDate, "%Y-%m-%d %H:%i:%s") as contractSignatureDate, contractSignatureName, contractSignatureCPF,
                contractAdults, contractChildren, contractPaymentMethod, contractDuration, eventType,
                courtesy, discount, pixId, pixCopiaCola, pixQrCode, pixStatus, pixReceiptPath, ovens, electricOven, paymentHistory
            FROM events 
            ORDER BY date DESC
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/events', async (req, res) => {
    try {
        const { 
            clientName, date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone, createdBy,
            contractAdults, contractChildren, contractPaymentMethod, contractDuration, eventType,
            courtesy, discount, ovens, hasFreight, freightValue, electricOven, paymentHistory
        } = req.body;
        const id = 'evt_' + Date.now();
        await dbPool.query(
            `INSERT INTO events (
                id, clientName, date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone, createdBy,
                contractAdults, contractChildren, contractPaymentMethod, contractDuration, contractSigned, eventType,
                courtesy, discount, ovens, hasFreight, freightValue, electricOven, paymentHistory
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                id, clientName, date, time, parseInt(duration) || 4, parseInt(extraHours) || 0, parseInt(guests) || 10, package, parseFloat(price) || 0, parseFloat(paidAmount) || 0, location, status || 'pending', notes || '', clientPhone || '', createdBy || '',
                parseInt(contractAdults) || 0, parseInt(contractChildren) || 0, contractPaymentMethod || 'Pix', parseInt(contractDuration) || parseInt(duration) || 4, eventType || '',
                parseInt(courtesy) || 0, parseFloat(discount) || 0, parseInt(ovens) || 1, parseInt(hasFreight) || 0, parseFloat(freightValue) || 0, parseInt(electricOven) || 0, JSON.stringify(paymentHistory || [])
            ]
        );
        const [newEvt] = await dbPool.query('SELECT * FROM events WHERE id = ?', [id]);
        
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'INSERT', 'event', id, null, newEvt[0], `Evento para "${clientName}" cadastrado.`);

        res.json(newEvt[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/events/:id', async (req, res) => {
    try {
        const { 
            clientName, date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone,
            contractAdults, contractChildren, contractPaymentMethod, contractDuration, contractSigned, eventType,
            courtesy, discount, ovens, hasFreight, freightValue, electricOven, paymentHistory
        } = req.body;
        const { id } = req.params;
        
        const oldState = await getEntityState('event', id);

        const finalContractSigned = (contractSigned !== undefined) 
            ? ((contractSigned == 1 || contractSigned === true || contractSigned === 'true') ? 1 : 0)
            : ((oldState && oldState.contractSigned) ? 1 : 0);

        await dbPool.query(
            `UPDATE events SET 
                clientName = ?, date = ?, time = ?, duration = ?, extraHours = ?, guests = ?, package = ?, price = ?, paidAmount = ?, location = ?, status = ?, notes = ?, clientPhone = ?,
                contractAdults = ?, contractChildren = ?, contractPaymentMethod = ?, contractDuration = ?, contractSigned = ?, eventType = ?,
                courtesy = ?, discount = ?, ovens = ?, hasFreight = ?, freightValue = ?, electricOven = ?, paymentHistory = ?
             WHERE id = ?`,
            [
                clientName, date, time, parseInt(duration) || 4, parseInt(extraHours) || 0, parseInt(guests) || 10, package, parseFloat(price) || 0, parseFloat(paidAmount) || 0, location, status, notes || '', clientPhone || '', 
                parseInt(contractAdults) || 0, parseInt(contractChildren) || 0, contractPaymentMethod || 'Pix', parseInt(contractDuration) || 4, finalContractSigned, eventType || '',
                parseInt(courtesy) || 0, parseFloat(discount) || 0, parseInt(ovens) || 1, parseInt(hasFreight) || 0, parseFloat(freightValue) || 0, parseInt(electricOven) || 0, JSON.stringify(paymentHistory || []),
                id
            ]
        );

        const newState = await getEntityState('event', id);
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'UPDATE', 'event', id, oldState, newState, `Evento para "${clientName}" atualizado.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Endpoint for client digital contract signing
app.post('/api/events/:id/sign', async (req, res) => {
    try {
        const { id } = req.params;
        const { signatureName, signatureCPF, signatureData } = req.body;
        
        if (!signatureName || !signatureCPF || !signatureData) {
            return res.status(400).json({ error: 'Nome, CPF e Assinatura são obrigatórios.' });
        }
        
        const oldState = await getEntityState('event', id);

        await dbPool.query(
            `UPDATE events SET 
                contractSigned = 1,
                contractSignatureName = ?,
                contractSignatureCPF = ?,
                contractSignature = ?,
                contractSignatureDate = NOW()
             WHERE id = ?`,
            [signatureName, signatureCPF, signatureData, id]
        );
        
        const newState = await getEntityState('event', id);
        const auditUser = req.headers['x-audit-user'] || 'cliente';
        await logAudit(auditUser, 'UPDATE', 'event', id, oldState, newState, `Contrato do evento de "${newState?.clientName || id}" assinado digitalmente por ${signatureName}.`);

        // Notify creator
        const [eventRows] = await dbPool.query('SELECT clientName, createdBy FROM events WHERE id = ?', [id]);
        if (eventRows.length > 0) {
            const eventObj = eventRows[0];
            if (eventObj.createdBy) {
                const notifId = 'notif_' + Date.now();
                const msg = `O contrato do seu evento com "${eventObj.clientName}" foi assinado!`;
                await dbPool.query(
                    'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                    [notifId, eventObj.createdBy, msg, new Date()]
                );
            }
        }

        res.json({ success: true, message: 'Contrato assinado com sucesso!' });
    } catch (err) {
        console.error("Erro ao assinar contrato:", err);
        let userMessage = 'Erro interno do servidor ao registrar a assinatura.';
        if (err.message.includes('max_allowed_packet')) {
            userMessage = 'O tamanho da imagem de assinatura excede o limite do banco de dados. Tente desenhar de forma mais simples.';
        } else if (err.message.includes('connection') || err.code === 'ECONNREFUSED') {
            userMessage = 'Erro de conexão com o banco de dados. Tente novamente mais tarde.';
        }
        res.status(500).json({ error: userMessage });
    }
});

// Ensure upload directory exists
const receiptsDir = path.join(__dirname, 'uploads', 'receipts');
if (!fs.existsSync(receiptsDir)) {
    fs.mkdirSync(receiptsDir, { recursive: true });
}

// GET status of PIX payment (and generate if not present and automation is enabled)
app.get('/api/events/:id/pix-status', async (req, res) => {
    try {
        const { id } = req.params;

        // 1. Get event details
        const [eventRows] = await dbPool.query('SELECT * FROM events WHERE id = ?', [id]);
        if (eventRows.length === 0) {
            return res.status(404).json({ error: 'Evento não encontrado.' });
        }
        const event = eventRows[0];

        // 2. Get system configs
        const [configRows] = await dbPool.query('SELECT * FROM configs');
        const configs = {};
        configRows.forEach(r => configs[r.cfg_key] = r.cfg_value);

        const automationEnabled = configs.pix_automation_enabled === 'true';

        if (!automationEnabled) {
            return res.json({ 
                status: 'not_applicable',
                message: 'Automação PIX desativada nas configurações.' 
            });
        }

        // 3. If already approved, return details
        const depositPercentage = parseFloat(configs.pix_deposit_percentage || 20);
        const totalAmount = parseFloat(event.price) || 0;
        const discountAmount = parseFloat(event.discount || 0);
        const courtesyVal = parseInt(event.courtesy || 0);
        
        let sinalAmount = 0;
        if (courtesyVal !== 1) {
            sinalAmount = (totalAmount - discountAmount) * (depositPercentage / 100);
            if (sinalAmount < 0) sinalAmount = 0;
        }

        if (event.pixStatus === 'approved') {
            return res.json({
                status: 'approved',
                pixId: event.pixId,
                copiaCola: event.pixCopiaCola,
                qrCodeBase64: event.pixQrCode,
                receiptPath: event.pixReceiptPath,
                sinalAmount: sinalAmount
            });
        }

        // 4. If payment is pending and we have a transaction ID, check it
        if (event.pixStatus === 'pending' && event.pixId && !event.pixId.startsWith('mock_')) {
            const providerStatus = await PixService.checkStatus(event.pixId, configs);
            if (providerStatus === 'approved') {
                // Update event to approved and increase paidAmount by sinalAmount
                const newPaidAmount = (parseFloat(event.paidAmount) || 0) + sinalAmount;
                await dbPool.query(
                    "UPDATE events SET pixStatus = 'approved', paidAmount = ? WHERE id = ?",
                    [newPaidAmount, id]
                );
                await logAudit('sistema', 'UPDATE', 'event', id, event, { ...event, pixStatus: 'approved', paidAmount: newPaidAmount }, `Pagamento PIX do sinal de R$ ${sinalAmount} confirmado automaticamente para o evento ${id}.`);
                
                if (event.createdBy) {
                    const notifId = 'notif_' + Date.now();
                    const msg = `O pagamento do sinal para o seu evento com "${event.clientName}" foi confirmado automaticamente!`;
                    await dbPool.query(
                        'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                        [notifId, event.createdBy, msg, new Date()]
                    );
                }
                
                return res.json({
                    status: 'approved',
                    pixId: event.pixId,
                    copiaCola: event.pixCopiaCola,
                    qrCodeBase64: event.pixQrCode,
                    receiptPath: event.pixReceiptPath,
                    sinalAmount: sinalAmount
                });
            }
        }

        // 5. If no PIX has been generated yet, generate it now!
        if (!event.pixId) {
            try {
                const clientInfo = {
                    name: event.clientName,
                    cpf: event.contractSignatureCPF || '',
                    email: event.createdBy || 'financeiro@pizzahome.com.br',
                    phone: event.clientPhone || ''
                };
                const description = `Sinal 20% - Evento de ${event.clientName} (${event.date})`;

                const payment = await PixService.generatePayment(sinalAmount, description, clientInfo, configs);

                if (payment.success) {
                    await dbPool.query(
                        "UPDATE events SET pixId = ?, pixCopiaCola = ?, pixQrCode = ?, pixStatus = 'pending' WHERE id = ?",
                        [payment.pixId, payment.copiaCola, payment.qrCodeBase64, id]
                    );

                    return res.json({
                        status: 'pending',
                        pixId: payment.pixId,
                        copiaCola: payment.copiaCola,
                        qrCodeBase64: payment.qrCodeBase64,
                        receiptPath: event.pixReceiptPath,
                        sinalAmount: sinalAmount
                    });
                }
            } catch (genErr) {
                console.error('[server.js] Error generating PIX payment:', genErr.message);
                return res.status(500).json({ error: 'Erro ao gerar cobrança PIX: ' + genErr.message });
            }
        }

        // 6. Return current details
        return res.json({
            status: event.pixStatus || 'pending',
            pixId: event.pixId,
            copiaCola: event.pixCopiaCola,
            qrCodeBase64: event.pixQrCode,
            receiptPath: event.pixReceiptPath,
            sinalAmount: sinalAmount
        });

    } catch (err) {
        console.error('Error in GET /api/events/:id/pix-status:', err);
        res.status(500).json({ error: err.message });
    }
});

// POST endpoint for client to upload receipt
app.post('/api/events/:id/upload-receipt', async (req, res) => {
    try {
        const { id } = req.params;
        const { receiptData, fileName } = req.body;

        if (!receiptData || !fileName) {
            return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
        }

        const [eventRows] = await dbPool.query('SELECT clientName, createdBy FROM events WHERE id = ?', [id]);
        if (eventRows.length === 0) {
            return res.status(404).json({ error: 'Evento não encontrado.' });
        }

        const relativePath = `/api/events/${id}/receipt`;

        // Save base64 string directly inside database field `pixReceiptData` and update `pixReceiptPath`
        await dbPool.query(
            "UPDATE events SET pixReceiptPath = ?, pixReceiptData = ? WHERE id = ?",
            [relativePath, receiptData, id]
        );

        // Fallback: Also save on disk
        try {
            const base64Data = receiptData.split(';base64,').pop();
            const buffer = Buffer.from(base64Data, 'base64');
            const fileExt = path.extname(fileName) || '.png';
            const newFileName = `receipt_${id}_${Date.now()}${fileExt}`;
            const filePath = path.join(receiptsDir, newFileName);
            fs.writeFileSync(filePath, buffer);
        } catch (fsErr) {
            console.error('[server.js] FS Warning (could not save fallback receipt file):', fsErr.message);
        }

        await logAudit('cliente', 'UPDATE', 'event', id, null, null, `Comprovante de pagamento PIX enviado pelo cliente para o evento de "${eventRows[0].clientName}".`);

        // Notify creator
        const clientName = eventRows[0].clientName;
        const createdBy = eventRows[0].createdBy;
        if (createdBy) {
            const notifId = 'notif_' + Date.now();
            const msg = `O comprovante PIX do seu evento com "${clientName}" foi enviado!`;
            await dbPool.query(
                'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                [notifId, createdBy, msg, new Date()]
            );
        }

        res.json({ success: true, receiptPath: relativePath });
    } catch (err) {
        console.error('Error saving receipt:', err);
        res.status(500).json({ error: 'Erro ao salvar comprovante no servidor.' });
    }
});

// GET endpoint to display/serve payment receipt directly from database (avoiding pop-up blocker issues with data-URIs)
app.get('/api/events/:id/receipt', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await dbPool.query('SELECT pixReceiptData, pixReceiptPath FROM events WHERE id = ?', [id]);
        
        if (rows.length === 0) {
            return res.status(404).send('Comprovante não encontrado.');
        }

        const dataUri = rows[0].pixReceiptData;
        const fallbackPath = rows[0].pixReceiptPath;

        if (dataUri && dataUri.startsWith('data:')) {
            const match = dataUri.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
                const contentType = match[1];
                const base64Data = match[2];
                const buffer = Buffer.from(base64Data, 'base64');
                res.setHeader('Content-Type', contentType);
                return res.send(buffer);
            }
        }

        // If no base64 data exists in DB, fallback to the file path (if it points to local filesystem)
        if (fallbackPath && fallbackPath.startsWith('/uploads/')) {
            const absoluteFilePath = path.join(__dirname, fallbackPath);
            if (fs.existsSync(absoluteFilePath)) {
                return res.sendFile(absoluteFilePath);
            }
        }

        return res.status(404).send('Arquivo do comprovante não localizado.');
    } catch (err) {
        res.status(500).send('Erro interno ao obter comprovante: ' + err.message);
    }
});

// POST endpoint for manual admin PIX confirmation
app.post('/api/events/:id/confirm-payment-manual', async (req, res) => {
    try {
        const { id } = req.params;
        const { requesterUsername } = req.body;

        const [eventRows] = await dbPool.query('SELECT * FROM events WHERE id = ?', [id]);
        if (eventRows.length === 0) {
            return res.status(404).json({ error: 'Evento não encontrado.' });
        }
        const event = eventRows[0];

        const [configRows] = await dbPool.query('SELECT cfg_value FROM configs WHERE cfg_key = "pix_deposit_percentage"');
        const depositPercentage = parseFloat((configRows[0] && configRows[0].cfg_value) || 20);

        const totalAmount = parseFloat(event.price) || 0;
        const discountAmount = parseFloat(event.discount || 0);
        const courtesyVal = parseInt(event.courtesy || 0);

        let sinalAmount = 0;
        if (courtesyVal !== 1) {
            sinalAmount = (totalAmount - discountAmount) * (depositPercentage / 100);
            if (sinalAmount < 0) sinalAmount = 0;
        }

        const newPaidAmount = (parseFloat(event.paidAmount) || 0) + sinalAmount;

        // If the payment is already approved, just return success
        if (event.pixStatus === 'approved') {
            return res.json({ success: true, message: 'Pagamento já estava aprovado.' });
        }

        // Set status to approved and mock ID if none exists
        const pixId = event.pixId || `approved_mock_manual_${Date.now()}`;

        await dbPool.query(
            "UPDATE events SET pixStatus = 'approved', paidAmount = ?, pixId = ? WHERE id = ?",
            [newPaidAmount, pixId, id]
        );

        await logAudit(requesterUsername || 'admin', 'UPDATE', 'event', id, event, { ...event, pixStatus: 'approved', paidAmount: newPaidAmount }, `Pagamento PIX do sinal de R$ ${sinalAmount} confirmado manualmente pelo administrador.`);

        if (event.createdBy) {
            const notifId = 'notif_' + Date.now();
            const msg = `O pagamento do sinal para o seu evento com "${event.clientName}" foi confirmado manualmente!`;
            await dbPool.query(
                'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                [notifId, event.createdBy, msg, new Date()]
            );
        }

        res.json({ success: true, message: 'Pagamento confirmado com sucesso!' });
    } catch (err) {
        console.error('Error confirming payment:', err);
        res.status(500).json({ error: err.message });
    }
});

// GET endpoints for dynamic system configs
app.get('/api/settings', async (req, res) => {
    try {
        const [rows] = await dbPool.query('SELECT * FROM configs');
        const settings = {};
        rows.forEach(r => {
            settings[r.cfg_key] = r.cfg_value;
        });
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST endpoint to update company customization (admin only)
app.post('/api/settings', async (req, res) => {
    try {
        const { 
            company_name, company_cnpj, company_address, company_logo, company_vehicles, 
            pix_automation_enabled, pix_gateway_provider, pix_gateway_token, pix_deposit_percentage, pix_standard_key,
            telegram_backup_enabled, telegram_bot_token, telegram_chat_id,
            discord_backup_enabled, discord_webhook_url, backup_time,
            limit_ovens_per_day, unavailability_lock_enabled, unavailability_lock_days,
            requesterUsername 
        } = req.body;
        
        if (requesterUsername !== 'admin') {
            return res.status(403).json({ error: 'Acesso negado. Apenas o administrador master pode alterar as configurações.' });
        }

        const oldState = await getEntityState('config', 'all');

        const updates = {
            company_name,
            company_cnpj,
            company_address,
            company_logo,
            company_vehicles,
            pix_automation_enabled,
            pix_gateway_provider,
            pix_gateway_token,
            pix_deposit_percentage,
            pix_standard_key,
            telegram_backup_enabled,
            telegram_bot_token,
            telegram_chat_id,
            discord_backup_enabled,
            discord_webhook_url,
            backup_time,
            limit_ovens_per_day,
            unavailability_lock_enabled,
            unavailability_lock_days
        };

        for (const [key, val] of Object.entries(updates)) {
            if (val !== undefined) {
                await dbPool.query(
                    'INSERT INTO configs (cfg_key, cfg_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE cfg_value = ?',
                    [key, String(val), String(val)]
                );
            }
        }
        
        const newState = await getEntityState('config', 'all');
        const auditUser = req.headers['x-audit-user'] || requesterUsername || 'admin';
        await logAudit(auditUser, 'UPDATE', 'config', 'company_settings', oldState, newState, 'Configurações da empresa atualizadas.');

        res.json({ success: true, message: 'Configurações da empresa atualizadas com sucesso!' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



app.delete('/api/events/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const oldState = await getEntityState('event', id);

        await dbPool.query('DELETE FROM scales WHERE eventId = ?', [id]);
        await dbPool.query('DELETE FROM payments WHERE eventId = ?', [id]);
        await dbPool.query('DELETE FROM events WHERE id = ?', [id]);
        
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'DELETE', 'event', id, oldState, null, `Evento para "${oldState?.clientName || id}" excluído.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/events/bulk-import', async (req, res) => {
    const connection = await dbPool.getConnection();
    try {
        await connection.beginTransaction();
        const { events } = req.body;
        if (!Array.isArray(events) || events.length === 0) {
            return res.status(400).json({ error: 'Nenhum evento fornecido.' });
        }

        const insertedCount = events.length;
        for (const evt of events) {
            const id = 'evt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
            
            // Insert into MySQL
            await connection.query(
                `INSERT INTO events (
                    id, clientName, date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone, createdBy,
                    contractAdults, contractChildren, contractPaymentMethod, contractDuration, contractSigned, eventType,
                    courtesy, discount
                ) VALUES (?, ?, ?, ?, 4, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', 0, 0, 'Pix', 4, 1, ?, 0, 0)`,
                [
                    id, 
                    evt.clientName, 
                    evt.date, 
                    evt.time, 
                    parseInt(evt.guests) || 10, 
                    evt.package || 'Bronze', 
                    parseFloat(evt.price) || 0, 
                    parseFloat(evt.paidAmount) || 0, 
                    evt.location, 
                    evt.status || 'completed', 
                    evt.notes || '', 
                    evt.clientPhone || '', 
                    evt.eventType || ''
                ]
            );
        }

        await connection.commit();
        
        // Log general audit record
        const auditUser = req.headers['x-audit-user'] || 'admin';
        await logAudit(auditUser, 'INSERT', 'event', 'bulk_import', null, null, `Importação em lote concluída: ${insertedCount} eventos importados.`);

        res.json({ success: true, count: insertedCount });
    } catch (err) {
        await connection.rollback();
        console.error('Error during bulk event import:', err);
        res.status(500).json({ error: 'Erro ao importar eventos: ' + err.message });
    } finally {
        connection.release();
    }
});

// --- ⚖️ SCALES ENDPOINTS ---
app.get('/api/scales', async (req, res) => {
    try {
        const [rows] = await dbPool.query('SELECT * FROM scales');
        // Group by eventId
        const scalesMap = {};
        rows.forEach(row => {
            if (!scalesMap[row.eventId]) {
                scalesMap[row.eventId] = [];
            }
            scalesMap[row.eventId].push({
                employeeId: row.employeeId,
                role: row.role,
                rate: row.rate,
                goesWithCargo: row.goesWithCargo || 0,
                baseArrivalTime: row.baseArrivalTime || ''
            });
        });
        res.json(scalesMap);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/scales/assign', async (req, res) => {
    try {
        const { eventId, employeeId, role, rate, goesWithCargo, baseArrivalTime } = req.body;
        
        // 1. Get targets
        const [evts] = await dbPool.query('SELECT * FROM events WHERE id = ?', [eventId]);
        if (evts.length === 0) return res.status(404).json({ error: 'Evento não localizado.' });
        const targetEvent = evts[0];

        // 2. Check for date conflict on same day (scaled or completed events)
        const [conflictingEvents] = await dbPool.query(`
            SELECT e.* FROM events e 
            JOIN scales s ON e.id = s.eventId 
            WHERE s.employeeId = ? AND e.date = ? AND e.id != ? AND e.status IN ('scaled', 'completed')
        `, [employeeId, targetEvent.date, eventId]);

        if (conflictingEvents.length > 0) {
            return res.json({ 
                success: false, 
                message: `Conflito! Colaborador já está escalado no evento: "${conflictingEvents[0].clientName}" no mesmo dia.` 
            });
        }

        const [oldRows] = await dbPool.query('SELECT * FROM scales WHERE eventId = ? AND employeeId = ?', [eventId, employeeId]);
        const oldState = oldRows[0] || null;

        // 3. Assign with custom role and rate
        await dbPool.query(`
            INSERT INTO scales (eventId, employeeId, role, rate, goesWithCargo, baseArrivalTime) 
            VALUES (?, ?, ?, ?, ?, ?) 
            ON DUPLICATE KEY UPDATE role = VALUES(role), rate = VALUES(rate), goesWithCargo = VALUES(goesWithCargo), baseArrivalTime = VALUES(baseArrivalTime)
        `, [eventId, employeeId, role || 'garcom', parseFloat(rate) || 0, parseInt(goesWithCargo) || 0, baseArrivalTime || '']);
        
        // 4. Auto update event status if pending
        if (targetEvent.status === 'pending') {
            await dbPool.query('UPDATE events SET status = "scaled" WHERE id = ?', [eventId]);
        }

        const [newRows] = await dbPool.query('SELECT * FROM scales WHERE eventId = ? AND employeeId = ?', [eventId, employeeId]);
        const newState = newRows[0];
        
        const [empRows] = await dbPool.query('SELECT name FROM employees WHERE id = ?', [employeeId]);
        const empName = empRows[0]?.name || employeeId;

        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, oldState ? 'UPDATE' : 'INSERT', 'scale', `${eventId}:${employeeId}`, oldState, newState, `Colaborador "${empName}" escalado no evento de "${targetEvent.clientName}" como ${role || 'garcom'} (Valor: R$ ${rate}).`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/scales/remove', async (req, res) => {
    try {
        const { eventId, employeeId } = req.body;

        const [oldRows] = await dbPool.query('SELECT * FROM scales WHERE eventId = ? AND employeeId = ?', [eventId, employeeId]);
        const oldState = oldRows[0] || null;

        await dbPool.query('DELETE FROM scales WHERE eventId = ? AND employeeId = ?', [eventId, employeeId]);
        
        // If scale is now empty, set back to pending
        const [rows] = await dbPool.query('SELECT COUNT(*) as count FROM scales WHERE eventId = ?', [eventId]);
        if (rows[0].count === 0) {
            await dbPool.query('UPDATE events SET status = "pending" WHERE id = ? AND status = "scaled"', [eventId]);
        }

        const [empRows] = await dbPool.query('SELECT name FROM employees WHERE id = ?', [employeeId]);
        const empName = empRows[0]?.name || employeeId;
        const [evtRows] = await dbPool.query('SELECT clientName FROM events WHERE id = ?', [eventId]);
        const clientName = evtRows[0]?.clientName || eventId;

        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'DELETE', 'scale', `${eventId}:${employeeId}`, oldState, null, `Colaborador "${empName}" removido da escala do evento de "${clientName}".`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 💰 PAYMENTS ENDPOINTS ---
app.get('/api/payments', async (req, res) => {
    try {
        const [rows] = await dbPool.query('SELECT * FROM payments');
        const paymentsMap = {};
        rows.forEach(row => {
            paymentsMap[`${row.eventId}_${row.employeeId}`] = row.paidAt;
        });
        res.json(paymentsMap);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/payments/status', async (req, res) => {
    try {
        const { eventId, employeeId, isPaid } = req.body;

        const oldState = await getEntityState('payment', `${eventId}:${employeeId}`);

        if (isPaid) {
            await dbPool.query(
                'INSERT INTO payments (eventId, employeeId, paidAt) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE paidAt = ?',
                [eventId, employeeId, new Date(), new Date()]
            );
        } else {
            await dbPool.query('DELETE FROM payments WHERE eventId = ? AND employeeId = ?', [eventId, employeeId]);
        }

        const newState = await getEntityState('payment', `${eventId}:${employeeId}`);

        const [empRows] = await dbPool.query('SELECT name FROM employees WHERE id = ?', [employeeId]);
        const empName = empRows[0]?.name || employeeId;
        const [evtRows] = await dbPool.query('SELECT clientName FROM events WHERE id = ?', [eventId]);
        const clientName = evtRows[0]?.clientName || eventId;

        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(
            auditUser, 
            isPaid ? 'INSERT' : 'DELETE', 
            'payment', 
            `${eventId}:${employeeId}`, 
            oldState, 
            newState, 
            `Status de pagamento do colaborador "${empName}" no evento de "${clientName}" alterado para: ${isPaid ? 'PAGO' : 'PENDENTE'}.`
        );

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 📊 ANALYTICAL METRICS ENDPOINT ---
app.get('/api/dashboard-metrics', async (req, res) => {
    try {
        const now = new Date();
        const curMonth = now.getMonth() + 1; // 1-indexed
        const curYear = now.getFullYear();

        // Automatically transition active events scheduled in the past to 'completed'
        await dbPool.query(
            "UPDATE events SET status = 'completed' WHERE date < CURDATE() AND status IN ('pending', 'scaled')"
        );

        // 1. Get all events
        const [events] = await dbPool.query('SELECT * FROM events');
        
        // 2. Get all employees
        const [employees] = await dbPool.query('SELECT * FROM employees');
        
        // 3. Get all scales
        const [scales] = await dbPool.query('SELECT * FROM scales');
        
        // 4. Get all payments
        const [payments] = await dbPool.query('SELECT * FROM payments');

        let thisMonthRevenue = 0;
        let thisMonthCosts = 0;
        let thisMonthEvents = 0;
        let pendingScalesCount = 0;

        events.forEach(evt => {
            const evtDate = new Date(evt.date);
            const isThisMonth = (evtDate.getMonth() + 1) === curMonth && evtDate.getFullYear() === curYear;

            if (isThisMonth) {
                thisMonthEvents++;
                if (evt.status !== 'canceled') {
                    thisMonthRevenue += parseFloat(evt.price) || 0;
                    
                    // Add costs of staff
                    const staffList = scales.filter(s => s.eventId === evt.id);
                    staffList.forEach(sRow => {
                        thisMonthCosts += parseFloat(sRow.rate !== undefined ? sRow.rate : 0) || 0;
                    });
                }
            }

            if (evt.status === 'pending') {
                pendingScalesCount++;
            }
        });

        // Total payments pending due in completed events
        let totalPendingPayments = 0;
        const paymentsSet = new Set(payments.map(p => `${p.eventId}_${p.employeeId}`));
        
        events.forEach(evt => {
            if (evt.status === 'completed') {
                const staffList = scales.filter(s => s.eventId === evt.id);
                staffList.forEach(sRow => {
                    if (!paymentsSet.has(`${evt.id}_${sRow.employeeId}`)) {
                        totalPendingPayments += parseFloat(sRow.rate !== undefined ? sRow.rate : 0) || 0;
                    }
                });
            }
        });

        res.json({
            thisMonthRevenue,
            thisMonthCosts,
            thisMonthEvents,
            pendingScalesCount,
            totalPendingPayments,
            totalStaffCount: employees.length
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Backup restore database
app.post('/api/backup/import', async (req, res) => {
    try {
        const { employees, events, scales, payments, users } = req.body;
        
        if (!employees || !events) {
            return res.status(400).json({ error: 'Formato JSON inválido.' });
        }

        // Clean tables
        await dbPool.query('DELETE FROM payments');
        await dbPool.query('DELETE FROM scales');
        await dbPool.query('DELETE FROM events');
        await dbPool.query('DELETE FROM employees');

        // Restore Employees
        for (const emp of employees) {
            await dbPool.query(
                'INSERT INTO employees (id, name, role, contract, rate, pixType, pixKey, active, phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [emp.id, emp.name, emp.role, emp.contract, emp.rate, emp.pixType, emp.pixKey, emp.active, emp.phone]
            );
        }

        // Restore Events
        for (const evt of events) {
            await dbPool.query(
                `INSERT INTO events (
                    id, clientName, date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone, createdBy,
                    contractSigned, contractSignature, contractSignatureDate, contractSignatureName, contractSignatureCPF,
                    contractAdults, contractChildren, contractPaymentMethod, contractDuration, eventType,
                    courtesy, discount, pixId, pixCopiaCola, pixQrCode, pixStatus, pixReceiptPath, pixReceiptData
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    evt.id, evt.clientName, evt.date, evt.time, evt.duration, evt.extraHours || 0, evt.guests, evt.package, evt.price, evt.paidAmount || 0, evt.location, evt.status, evt.notes, evt.clientPhone || '', evt.createdBy || '',
                    evt.contractSigned || 0, evt.contractSignature || null, evt.contractSignatureDate || null, evt.contractSignatureName || '', evt.contractSignatureCPF || '',
                    evt.contractAdults || 0, evt.contractChildren || 0, evt.contractPaymentMethod || 'Pix', evt.contractDuration || evt.duration || 4, evt.eventType || '',
                    evt.courtesy || 0, evt.discount || 0, evt.pixId || '', evt.pixCopiaCola || null, evt.pixQrCode || null, evt.pixStatus || 'pending', evt.pixReceiptPath || '', evt.pixReceiptData || null
                ]
            );
        }

        // Restore Scales
        if (scales) {
            for (const evtId in scales) {
                for (const item of scales[evtId]) {
                    if (typeof item === 'object' && item !== null) {
                        await dbPool.query(
                            'INSERT IGNORE INTO scales (eventId, employeeId, role, rate) VALUES (?, ?, ?, ?)',
                            [evtId, item.employeeId, item.role || 'garcom', item.rate || 0]
                        );
                    } else {
                        await dbPool.query(
                            'INSERT IGNORE INTO scales (eventId, employeeId) VALUES (?, ?)',
                            [evtId, item]
                        );
                    }
                }
            }
        }

        // Restore Payments
        if (payments) {
            for (const key in payments) {
                const parts = key.split('_');
                if (parts.length >= 2) {
                    const evtId = parts[0];
                    const empId = parts[1];
                    await dbPool.query(
                        'INSERT INTO payments (eventId, employeeId, paidAt) VALUES (?, ?, ?)',
                        [evtId, empId, new Date(payments[key])]
                    );
                }
            }
        }

        // Restore Users if present in backup, otherwise preserve default admin
        if (users && users.length > 0) {
            await dbPool.query('DELETE FROM users');
            for (const usr of users) {
                await dbPool.query(
                    'INSERT IGNORE INTO users (id, username, password, role, permissions) VALUES (?, ?, ?, ?, ?)',
                    [usr.id, usr.username, usr.password, usr.role, usr.permissions]
                );
            }
        }

        const auditUser = req.headers['x-audit-user'] || 'admin';
        await logAudit(auditUser, 'IMPORT', 'database', 'all', null, { employeesCount: employees.length, eventsCount: events.length }, 'Backup de dados importado com sucesso.');

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Clear Database Truncation Endpoint
app.post('/api/backup/clear', async (req, res) => {
    try {
        await dbPool.query('DELETE FROM payments');
        await dbPool.query('DELETE FROM scales');
        await dbPool.query('DELETE FROM events');
        await dbPool.query('DELETE FROM employees');
        
        const auditUser = req.headers['x-audit-user'] || 'admin';
        await logAudit(auditUser, 'CLEAR', 'database', 'all', null, null, 'Banco de dados completamente zerado.');

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

async function generateBackupJSON() {
    const [employees] = await dbPool.query('SELECT * FROM employees');
    const [events] = await dbPool.query(`
        SELECT 
            id, clientName, DATE_FORMAT(date, "%Y-%m-%d") as date, time, duration, extraHours, guests, package, price, paidAmount, location, status, notes, clientPhone, createdBy,
            contractSigned, contractSignature, DATE_FORMAT(contractSignatureDate, "%Y-%m-%d %H:%i:%s") as contractSignatureDate, contractSignatureName, contractSignatureCPF,
            contractAdults, contractChildren, contractPaymentMethod, contractDuration, eventType,
            courtesy, discount, pixId, pixCopiaCola, pixQrCode, pixStatus, pixReceiptPath, pixReceiptData
        FROM events
    `);
    const [scalesRows] = await dbPool.query('SELECT * FROM scales');
    const [paymentsRows] = await dbPool.query('SELECT * FROM payments');
    const [users] = await dbPool.query('SELECT id, username, password, role, permissions FROM users');

    // Group scales
    const scales = {};
    scalesRows.forEach(row => {
        if (!scales[row.eventId]) scales[row.eventId] = [];
        scales[row.eventId].push({
            employeeId: row.employeeId,
            role: row.role,
            rate: row.rate
        });
    });

    // Group payments
    const payments = {};
    paymentsRows.forEach(row => {
        payments[`${row.eventId}_${row.employeeId}`] = row.paidAt;
    });

    return {
        employees,
        events,
        scales,
        payments,
        users
    };
}

const https = require('https');

const zlib = require('zlib');
const url = require('url');

function crc32(buf) {
    let crc = ~0;
    for (let i = 0; i < buf.length; i++) {
        crc ^= buf[i];
        for (let j = 0; j < 8; j++) {
            crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
    }
    return ~crc;
}

function createZipArchive(filename, contentString) {
    const fileBuf = Buffer.from(contentString, 'utf-8');
    const compressed = zlib.deflateRawSync(fileBuf);
    const crc = crc32(fileBuf);
    const filenameBuf = Buffer.from(filename, 'utf-8');
    
    const date = new Date();
    const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xFFFF;
    const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xFFFF;

    // 1. Local File Header
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0); // Signature
    lfh.writeUInt16LE(20, 4);          // Version needed
    lfh.writeUInt16LE(0, 6);           // General flag
    lfh.writeUInt16LE(8, 8);           // Deflate
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeInt32LE(crc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(fileBuf.length, 22);
    lfh.writeUInt16LE(filenameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    
    const localFile = Buffer.concat([lfh, filenameBuf, compressed]);

    // 2. Central Directory Header
    const cdfh = Buffer.alloc(46);
    cdfh.writeUInt32LE(0x02014b50, 0);
    cdfh.writeUInt16LE(20, 4);
    cdfh.writeUInt16LE(20, 6);
    cdfh.writeUInt16LE(0, 8);
    cdfh.writeUInt16LE(8, 10);
    cdfh.writeUInt16LE(dosTime, 12);
    cdfh.writeUInt16LE(dosDate, 14);
    cdfh.writeInt32LE(crc, 16);
    cdfh.writeUInt32LE(compressed.length, 20);
    cdfh.writeUInt32LE(fileBuf.length, 24);
    cdfh.writeUInt16LE(filenameBuf.length, 28);
    cdfh.writeUInt16LE(0, 30);
    cdfh.writeUInt16LE(0, 32);
    cdfh.writeUInt16LE(0, 34);
    cdfh.writeUInt16LE(0, 36);
    cdfh.writeUInt32LE(0, 38);
    cdfh.writeUInt32LE(0, 42); // Offset
    
    const centralDirectory = Buffer.concat([cdfh, filenameBuf]);

    // 3. End of Central Directory
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(centralDirectory.length, 12);
    eocd.writeUInt32LE(localFile.length, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([localFile, centralDirectory, eocd]);
}

function sendTelegramDocument(token, chatId, filename, contentBuffer) {
    return new Promise((resolve, reject) => {
        const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
        const contentType = filename.endsWith('.zip') ? 'application/zip' : 'application/json';
        
        let parts = [];
        
        parts.push(Buffer.from(
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="chat_id"\r\n\r\n` +
            `${chatId}\r\n`
        ));
        
        parts.push(Buffer.from(
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="document"; filename="${filename}"\r\n` +
            `Content-Type: ${contentType}\r\n\r\n`
        ));
        parts.push(contentBuffer);
        parts.push(Buffer.from('\r\n'));
        
        parts.push(Buffer.from(`--${boundary}--\r\n`));
        
        const bodyBuffer = Buffer.concat(parts);
        
        const options = {
            hostname: 'api.telegram.org',
            port: 443,
            path: `/bot${token}/sendDocument`,
            method: 'POST',
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': bodyBuffer.length
            }
        };
        
        const req = https.request(options, (res) => {
            let resBody = '';
            res.on('data', (chunk) => resBody += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve({ success: true, response: resBody });
                } else {
                    resolve({ success: false, error: `Status ${res.statusCode}: ${resBody}` });
                }
            });
        });
        
        req.on('error', (e) => {
            resolve({ success: false, error: e.message });
        });
        
        req.write(bodyBuffer);
        req.end();
    });
}

function sendDiscordWebhookDocument(webhookUrl, filename, contentBuffer, textContent) {
    return new Promise((resolve, reject) => {
        try {
            const parsedUrl = url.parse(webhookUrl);
            const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
            const contentType = filename.endsWith('.zip') ? 'application/zip' : 'application/json';
            
            let parts = [];
            
            if (textContent) {
                parts.push(Buffer.from(
                    `--${boundary}\r\n` +
                    `Content-Disposition: form-data; name="content"\r\n\r\n` +
                    `${textContent}\r\n`
                ));
            }
            
            parts.push(Buffer.from(
                `--${boundary}\r\n` +
                `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
                `Content-Type: ${contentType}\r\n\r\n`
            ));
            parts.push(contentBuffer);
            parts.push(Buffer.from('\r\n'));
            
            parts.push(Buffer.from(`--${boundary}--\r\n`));
            
            const bodyBuffer = Buffer.concat(parts);
            
            const options = {
                hostname: parsedUrl.hostname,
                port: 443,
                path: parsedUrl.path || parsedUrl.pathname,
                method: 'POST',
                headers: {
                    'Content-Type': `multipart/form-data; boundary=${boundary}`,
                    'Content-Length': bodyBuffer.length
                }
            };
            
            const req = https.request(options, (res) => {
                let resBody = '';
                res.on('data', (chunk) => resBody += chunk);
                res.on('end', () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve({ success: true, response: resBody });
                    } else {
                        resolve({ success: false, error: `Status ${res.statusCode}: ${resBody}` });
                    }
                });
            });
            
            req.on('error', (e) => {
                resolve({ success: false, error: e.message });
            });
            
            req.write(bodyBuffer);
            req.end();
        } catch (e) {
            resolve({ success: false, error: e.message });
        }
    });
}

// Export Database Backup JSON
app.get('/api/backup/export', async (req, res) => {
    try {
        const backupData = await generateBackupJSON();
        res.json(backupData);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Test Telegram Backup connection and send document (.ZIP)
app.post('/api/backup/telegram-test', async (req, res) => {
    try {
        const { botToken, chatId, requesterUsername } = req.body;
        if (requesterUsername !== 'admin') {
            return res.status(403).json({ error: 'Acesso negado.' });
        }
        if (!botToken || !chatId) {
            return res.status(400).json({ error: 'Token do bot e Chat ID são obrigatórios.' });
        }
        
        const backupData = await generateBackupJSON();
        const jsonContent = JSON.stringify(backupData, null, 2);
        
        const jsonFilename = `pizza_home_backup_${Date.now()}.json`;
        const zipFilename = `pizza_home_backup_teste_${Date.now()}.zip`;
        const zipBuffer = createZipArchive(jsonFilename, jsonContent);
        
        const telRes = await sendTelegramDocument(botToken, chatId, zipFilename, zipBuffer);
        if (telRes.success) {
            const now = new Date();
            await dbPool.query(
                'INSERT INTO configs (cfg_key, cfg_value) VALUES ("telegram_backup_last_run", ?) ON DUPLICATE KEY UPDATE cfg_value = ?',
                [now, now]
            );
            res.json({ success: true, message: 'Backup enviado com sucesso para o Telegram!' });
        } else {
            res.status(500).json({ error: 'Erro ao enviar para o Telegram: ' + telRes.error });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Test Discord Webhook connection and send document (.ZIP)
app.post('/api/backup/discord-test', async (req, res) => {
    try {
        const { webhookUrl, requesterUsername } = req.body;
        if (requesterUsername !== 'admin') {
            return res.status(403).json({ error: 'Acesso negado.' });
        }
        if (!webhookUrl) {
            return res.status(400).json({ error: 'URL do Webhook é obrigatória.' });
        }
        
        const backupData = await generateBackupJSON();
        const jsonContent = JSON.stringify(backupData, null, 2);
        
        const jsonFilename = `pizza_home_backup_${Date.now()}.json`;
        const zipFilename = `pizza_home_backup_teste_${Date.now()}.zip`;
        const zipBuffer = createZipArchive(jsonFilename, jsonContent);
        
        const discRes = await sendDiscordWebhookDocument(webhookUrl, zipFilename, zipBuffer, "🤖 **Pizza Home**: Teste de envio de Backup do Banco de Dados (.ZIP) bem-sucedido!");
        if (discRes.success) {
            const now = new Date();
            await dbPool.query(
                'INSERT INTO configs (cfg_key, cfg_value) VALUES ("discord_backup_last_run", ?) ON DUPLICATE KEY UPDATE cfg_value = ?',
                [now, now]
            );
            res.json({ success: true, message: 'Backup enviado com sucesso para o Discord!' });
        } else {
            res.status(500).json({ error: 'Erro ao enviar para o Discord: ' + discRes.error });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Background daily automated backup scheduler (runs every 5 minutes to check target time today)
setInterval(async () => {
    try {
        const [rows] = await dbPool.query(
            'SELECT cfg_key, cfg_value FROM configs WHERE cfg_key IN ("telegram_backup_enabled", "telegram_bot_token", "telegram_chat_id", "telegram_backup_last_run", "discord_backup_enabled", "discord_webhook_url", "discord_backup_last_run", "backup_time")'
        );
        const configs = {};
        rows.forEach(r => configs[r.cfg_key] = r.cfg_value);
        
        const telEnabled = configs.telegram_backup_enabled === '1' && configs.telegram_bot_token && configs.telegram_chat_id;
        const discEnabled = configs.discord_backup_enabled === '1' && configs.discord_webhook_url;
        
        if (!telEnabled && !discEnabled) {
            return;
        }
        
        const now = new Date();
        const backupTimeStr = configs.backup_time || '03:00';
        const [targetHour, targetMinute] = backupTimeStr.split(':').map(Number);
        
        const targetTimeToday = new Date();
        targetTimeToday.setHours(targetHour, targetMinute, 0, 0);
        
        // If we haven't reached the target time today, do not run
        if (now < targetTimeToday) {
            return;
        }
        
        // Let's generate the backup package (only once, if we actually need to send it)
        let backupPayload = null;
        let jsonContent = null;
        let zipBuffer = null;
        
        async function getBackupData() {
            if (!backupPayload) {
                backupPayload = await generateBackupJSON();
                jsonContent = JSON.stringify(backupPayload, null, 2);
                
                const jsonFilename = `pizza_home_backup_${now.toISOString().split('T')[0]}.json`;
                zipBuffer = createZipArchive(jsonFilename, jsonContent);
            }
            return { zipBuffer };
        }
        
        // 1. Check Telegram Backup
        if (telEnabled) {
            const lastRunStr = configs.telegram_backup_last_run;
            let shouldRunTel = false;
            if (!lastRunStr) {
                shouldRunTel = true;
            } else {
                const lastRun = new Date(lastRunStr);
                if (lastRun.toDateString() !== now.toDateString()) {
                    shouldRunTel = true;
                }
            }
            
            if (shouldRunTel) {
                console.log('[server.js] Running automated daily database backup to Telegram...');
                const { zipBuffer } = await getBackupData();
                const zipFilename = `pizza_home_backup_auto_${now.toISOString().split('T')[0]}.zip`;
                
                const telRes = await sendTelegramDocument(configs.telegram_bot_token, configs.telegram_chat_id, zipFilename, zipBuffer);
                if (telRes.success) {
                    console.log('[server.js] Automated backup sent to Telegram successfully.');
                    await dbPool.query(
                        'INSERT INTO configs (cfg_key, cfg_value) VALUES ("telegram_backup_last_run", ?) ON DUPLICATE KEY UPDATE cfg_value = ?',
                        [now, now]
                    );
                } else {
                    console.error('[server.js] Automated backup to Telegram failed:', telRes.error);
                }
            }
        }
        
        // 2. Check Discord Backup
        if (discEnabled) {
            const lastRunStr = configs.discord_backup_last_run;
            let shouldRunDisc = false;
            if (!lastRunStr) {
                shouldRunDisc = true;
            } else {
                const lastRun = new Date(lastRunStr);
                if (lastRun.toDateString() !== now.toDateString()) {
                    shouldRunDisc = true;
                }
            }
            
            if (shouldRunDisc) {
                console.log('[server.js] Running automated daily database backup to Discord...');
                const { zipBuffer } = await getBackupData();
                const zipFilename = `pizza_home_backup_auto_${now.toISOString().split('T')[0]}.zip`;
                
                const discRes = await sendDiscordWebhookDocument(configs.discord_webhook_url, zipFilename, zipBuffer, `🤖 **Pizza Home**: Backup automático diário (.ZIP) gerado em ${now.toLocaleString('pt-BR')}!`);
                if (discRes.success) {
                    console.log('[server.js] Automated backup sent to Discord successfully.');
                    await dbPool.query(
                        'INSERT INTO configs (cfg_key, cfg_value) VALUES ("discord_backup_last_run", ?) ON DUPLICATE KEY UPDATE cfg_value = ?',
                        [now, now]
                    );
                } else {
                    console.error('[server.js] Automated backup to Discord failed:', discRes.error);
                }
            }
        }
        
    } catch (e) {
        console.error('[server.js] Error in automated backup scheduler:', e.message);
    }
}, 5 * 60 * 1000);

// --- 🔐 AUTH & USER MANAGEMENT REST API ENDPOINTS ---
app.post('/api/auth/login', async (req, res) => {
    try {
        const { username, password, recaptchaToken } = req.body;
        
        // Detect if request is running on localhost/local environment
        const isLocalhost = req.headers.host && (req.headers.host.includes('localhost') || req.headers.host.includes('127.0.0.1'));
        
        if (!isLocalhost) {
            // Google reCAPTCHA Verification
            if (!recaptchaToken) {
                return res.json({ success: false, message: 'Verificação do reCAPTCHA é obrigatória!' });
            }
            
            const secretKey = '6LfpsCgtAAAAAAnjxEZJ8s4r8WjvNb7nCSpzxvvb';
            const verifyUrl = 'https://www.google.com/recaptcha/api/siteverify';
            
            const verifyResponse = await fetch(verifyUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `secret=${secretKey}&response=${recaptchaToken}`
            });
            
            const verifyData = await verifyResponse.json();
            if (!verifyData.success) {
                return res.json({ success: false, message: 'Falha na validação do Captcha!' });
            }
        }
        
        const [rows] = await dbPool.query('SELECT * FROM users WHERE username = ?', [username]);
        if (rows.length === 0 || !verifyPassword(password, rows[0].password)) {
            return res.json({ success: false, message: 'Usuário ou senha incorretos!' });
        }
        
        const user = rows[0];

        // Transparent migration to bcrypt hash in MySQL
        if (user.password && !user.password.startsWith('$2a$') && !user.password.startsWith('$2b$')) {
            const hashed = hashPassword(password);
            await dbPool.query('UPDATE users SET password = ? WHERE id = ?', [hashed, user.id]);
            user.password = hashed;
        }

        const token = signSystemToken(user);
        
        await logAudit(username, 'LOGIN', 'user', user.id, null, { username: user.username, role: user.role }, `Usuário "${username}" realizou login no sistema.`);
        const { password: _omitPassword, ...safeUser } = user;
        res.json({ success: true, token, user: safeUser });
    } catch (err) {
        console.error('Error in POST /api/auth/login:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/users', async (req, res) => {
    try {
        const [rows] = await dbPool.query('SELECT id, username, role, permissions, mustChangePassword FROM users ORDER BY username ASC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/users/check-status/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await dbPool.query('SELECT id, role, permissions FROM users WHERE id = ?', [id]);
        if (rows.length === 0) {
            return res.status(404).json({ error: 'Usuário não localizado.' });
        }
        res.json({ success: true, role: rows[0].role, permissions: rows[0].permissions });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/users', async (req, res) => {
    try {
        const { username, password, role, permissions, mustChangePassword } = req.body;
        const id = 'usr_' + Date.now();
        const hashedPassword = hashPassword(password);
        await dbPool.query(
            'INSERT INTO users (id, username, password, role, permissions, mustChangePassword) VALUES (?, ?, ?, ?, ?, ?)',
            [id, username, hashedPassword, role || 'editor', permissions || '', mustChangePassword || 0]
        );
        
        const [newUser] = await dbPool.query('SELECT id, username, role, permissions, mustChangePassword FROM users WHERE id = ?', [id]);
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'INSERT', 'user', id, null, newUser[0], `Usuário "${username}" cadastrado.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/users/:id', async (req, res) => {
    try {
        const { username, password, role, permissions, mustChangePassword } = req.body;
        const { id } = req.params;
        
        const oldState = await getEntityState('user', id);

        if (password) {
            const hashedPassword = hashPassword(password);
            await dbPool.query(
                'UPDATE users SET username = ?, password = ?, role = ?, permissions = ?, mustChangePassword = ? WHERE id = ?',
                [username, hashedPassword, role, permissions, mustChangePassword || 0, id]
            );
        } else {
            await dbPool.query(
                'UPDATE users SET username = ?, role = ?, permissions = ?, mustChangePassword = ? WHERE id = ?',
                [username, role, permissions, mustChangePassword || 0, id]
            );
        }

        const newState = await getEntityState('user', id);
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'UPDATE', 'user', id, oldState, newState, `Usuário "${username}" atualizado.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/users/profile/:id', async (req, res) => {
    try {
        const { username, profile_picture, contracts_per_page, currentPassword, newPassword } = req.body;
        const { id } = req.params;

        // 1. Fetch user by ID
        const [userRows] = await dbPool.query('SELECT * FROM users WHERE id = ?', [id]);
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'Usuário não localizado.' });
        }
        const user = userRows[0];

        // 2. Check if username changed and if it is unique
        if (username && username !== user.username) {
            const [takenRows] = await dbPool.query('SELECT id FROM users WHERE username = ? AND id != ?', [username, id]);
            if (takenRows.length > 0) {
                return res.status(400).json({ error: 'Este nome de usuário já está em uso.' });
            }
        }

        const oldState = await getEntityState('user', id);

        // 3. Handle password change if requested
        let passwordToUpdate = user.password;
        if (currentPassword || newPassword) {
            if (!currentPassword || !newPassword) {
                return res.status(400).json({ error: 'Para alterar a senha, informe a senha atual e a nova senha.' });
            }
            if (!verifyPassword(currentPassword, user.password)) {
                return res.status(400).json({ error: 'Senha atual incorreta!' });
            }
            
            // Password validation
            const minLength = 8;
            const hasUpper = /[A-Z]/.test(newPassword);
            const hasLower = /[a-z]/.test(newPassword);
            const hasDigit = /[0-9]/.test(newPassword);
            const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(newPassword);
            
            if (newPassword.length < minLength || !hasUpper || !hasLower || !hasDigit || !hasSpecial) {
                return res.status(400).json({ 
                    error: 'A nova senha deve ter no mínimo 8 caracteres, contendo pelo menos uma letra maiúscula, uma letra minúscula, um número e um caractere especial (ex: !@#$).' 
                });
            }
            passwordToUpdate = hashPassword(newPassword);
        }

        // 4. Update user profile details
        const updatedMustChangePassword = (currentPassword || newPassword) ? 0 : user.mustChangePassword;
        
        await dbPool.query(
            'UPDATE users SET username = ?, password = ?, profile_picture = ?, contracts_per_page = ?, mustChangePassword = ? WHERE id = ?',
            [username || user.username, passwordToUpdate, profile_picture !== undefined ? profile_picture : user.profile_picture, contracts_per_page !== undefined ? parseInt(contracts_per_page) : user.contracts_per_page, updatedMustChangePassword, id]
        );

        // 5. Fetch updated state for return and auditing
        const [updatedRows] = await dbPool.query('SELECT id, username, role, permissions, mustChangePassword, profile_picture, contracts_per_page FROM users WHERE id = ?', [id]);
        const updatedUser = updatedRows[0];

        const auditUser = req.headers['x-audit-user'] || username || 'sistema';
        await logAudit(auditUser, 'UPDATE', 'user', id, oldState, updatedUser, `Perfil do usuário "${username}" atualizado por ele mesmo.`);

        res.json({ success: true, user: updatedUser });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/users/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        // Prevent deleting the last master admin
        const [rows] = await dbPool.query('SELECT COUNT(*) as count FROM users WHERE role = "master"');
        const [user] = await dbPool.query('SELECT * FROM users WHERE id = ?', [id]);
        
        if (user.length > 0 && user[0].role === 'master' && rows[0].count <= 1) {
            return res.status(400).json({ error: 'Não é permitido excluir o único usuário administrador master!' });
        }
        
        const oldState = await getEntityState('user', id);

        await dbPool.query('DELETE FROM users WHERE id = ?', [id]);

        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'DELETE', 'user', id, oldState, null, `Usuário "${oldState?.username || id}" excluído.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 🎫 TICKETS REST API ENDPOINTS ---
app.post('/api/tickets', async (req, res) => {
    try {
        const { type, description, image, createdBy } = req.body;
        const id = 'tkt_' + Date.now();
        await dbPool.query(
            'INSERT INTO tickets (id, type, description, image, createdBy, createdAt, status) VALUES (?, ?, ?, ?, ?, ?, "open")',
            [id, type, description, image || null, createdBy, new Date()]
        );

        // Notify admin when a new ticket is opened by any user
        if (createdBy !== 'admin') {
            const notifId = 'notif_' + Date.now();
            const typeStr = type === 'bug' ? 'BUG' : (type === 'erro' ? 'ERRO' : (type === 'melhorias' ? 'MELHORIA' : 'OUTRO'));
            const msg = `Novo chamado (${typeStr}) por ${createdBy}: "${description.substring(0, 30)}${description.length > 30 ? '...' : ''}"`;
            await dbPool.query(
                'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, "admin", ?, 0, ?)',
                [notifId, msg, new Date()]
            );
        }

        const newState = await getEntityState('ticket', id);
        const auditUser = req.headers['x-audit-user'] || createdBy || 'sistema';
        await logAudit(auditUser, 'INSERT', 'ticket', id, null, newState, `Chamado de suporte aberto: "${type}" por ${createdBy}.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/tickets', async (req, res) => {
    try {
        const { createdBy } = req.query;
        let query = 'SELECT id, type, description, image, createdBy, DATE_FORMAT(createdAt, "%Y-%m-%d %H:%i:%s") as createdAt, status FROM tickets';
        let params = [];
        
        if (createdBy && createdBy !== 'admin') {
            query += ' WHERE createdBy = ?';
            params.push(createdBy);
        }
        
        query += ' ORDER BY createdAt DESC';
        
        const [rows] = await dbPool.query(query, params);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/tickets/:id/messages', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await dbPool.query(
            'SELECT id, ticketId, sender, message, DATE_FORMAT(createdAt, "%Y-%m-%d %H:%i:%s") as createdAt FROM ticket_messages WHERE ticketId = ? ORDER BY createdAt ASC',
            [id]
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/tickets/:id/messages', async (req, res) => {
    try {
        const { id } = req.params;
        const { sender, message } = req.body;
        const msgId = 'msg_' + Date.now();
        
        // 1. Insert chat message
        await dbPool.query(
            'INSERT INTO ticket_messages (id, ticketId, sender, message, createdAt) VALUES (?, ?, ?, ?, ?)',
            [msgId, id, sender, message, new Date()]
        );
        
        // 2. Fetch ticket to know who to notify
        const [tickets] = await dbPool.query('SELECT * FROM tickets WHERE id = ?', [id]);
        if (tickets.length > 0) {
            const ticket = tickets[0];
            const recipient = sender === 'admin' ? ticket.createdBy : 'admin';
            
            // Notify the other party (if they are not the sender)
            if (sender !== recipient) {
                const notifId = 'notif_' + Date.now();
                const previewMsg = message.substring(0, 30) + (message.length > 30 ? '...' : '');
                const notifText = sender === 'admin' 
                    ? `Nova mensagem do suporte sobre o chamado: "${previewMsg}"`
                    : `Nova mensagem de ${sender} no chamado #${ticket.id.substring(4, 8)}: "${previewMsg}"`;
                
                await dbPool.query(
                    'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                    [notifId, recipient, notifText, new Date()]
                );
            }
        }
        
        const newState = { ticketId: id, sender, message: message.substring(0, 50) + (message.length > 50 ? '...' : '') };
        const auditUser = req.headers['x-audit-user'] || sender || 'sistema';
        await logAudit(auditUser, 'INSERT', 'ticket', id, null, newState, `Mensagem de suporte enviada por ${sender} no chamado #${id.substring(4,8)}.`);

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/tickets/:id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const { id } = req.params;
        
        // 1. Fetch ticket to get creator info
        const [tickets] = await dbPool.query('SELECT * FROM tickets WHERE id = ?', [id]);
        if (tickets.length === 0) {
            return res.status(404).json({ error: 'Chamado não localizado.' });
        }
        const ticket = tickets[0];
        
        const oldState = await getEntityState('ticket', id);

        // 2. Update status
        await dbPool.query('UPDATE tickets SET status = ? WHERE id = ?', [status, id]);
        
        const newState = await getEntityState('ticket', id);
        const auditUser = req.headers['x-audit-user'] || 'sistema';
        await logAudit(auditUser, 'UPDATE', 'ticket', id, oldState, newState, `Status do chamado #${id.substring(4,8)} alterado de "${oldState?.status}" para "${status}".`);

        // 3. Notify creator
        const notifId = 'notif_' + Date.now();
        const statusStr = status === 'resolved' ? 'CONCLUÍDO' : 'REABERTO';
        const msg = `Seu chamado sobre "${ticket.description.substring(0, 30)}${ticket.description.length > 30 ? '...' : ''}" foi marcado como ${statusStr}.`;
        await dbPool.query(
            'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
            [notifId, ticket.createdBy, msg, new Date()]
        );
        
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 🔔 NOTIFICATIONS REST API ENDPOINTS ---
app.get('/api/notifications', async (req, res) => {
    try {
        const { username } = req.query;
        if (!username) {
            return res.status(400).json({ error: 'Parâmetro username é obrigatório.' });
        }
        const [rows] = await dbPool.query(
            'SELECT id, username, message, isRead, DATE_FORMAT(createdAt, "%Y-%m-%d %H:%i:%s") as createdAt FROM notifications WHERE username = ? ORDER BY createdAt DESC LIMIT 30',
            [username]
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/notifications/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await dbPool.query('DELETE FROM notifications WHERE id = ?', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/notifications/read-all', async (req, res) => {
    try {
        const { username } = req.body;
        if (!username) {
            return res.status(400).json({ error: 'Parâmetro username é obrigatório.' });
        }
        await dbPool.query('UPDATE notifications SET isRead = 1 WHERE username = ?', [username]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 🔐 CHANGE PASSWORD API ENDPOINT ---
app.post('/api/auth/change-password', async (req, res) => {
    try {
        const { userId, currentPassword, newPassword } = req.body;
        
        // 1. Fetch user by ID
        const [rows] = await dbPool.query('SELECT * FROM users WHERE id = ?', [userId]);
        if (rows.length === 0) {
            return res.json({ success: false, message: 'Usuário não localizado!' });
        }
        const user = rows[0];
        
        // 2. Validate current password
        if (user.password !== currentPassword) {
            return res.json({ success: false, message: 'Senha atual incorreta!' });
        }
        
        // 3. Validate new password strength
        const minLength = 8;
        const hasUpper = /[A-Z]/.test(newPassword);
        const hasLower = /[a-z]/.test(newPassword);
        const hasDigit = /[0-9]/.test(newPassword);
        const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(newPassword);
        
        if (newPassword.length < minLength || !hasUpper || !hasLower || !hasDigit || !hasSpecial) {
            return res.json({ 
                success: false, 
                message: 'A nova senha deve ter no mínimo 8 caracteres, contendo pelo menos uma letra maiúscula, uma letra minúscula, um número e um caractere especial (ex: !@#$).' 
            });
        }
        
        const oldState = { id: user.id, username: user.username, role: user.role, permissions: user.permissions };

        // 4. Update password
        await dbPool.query('UPDATE users SET password = ?, mustChangePassword = 0 WHERE id = ?', [newPassword, userId]);
        
        const newState = { ...oldState };
        const auditUser = req.headers['x-audit-user'] || user.username || 'sistema';
        await logAudit(auditUser, 'UPDATE', 'user', userId, oldState, newState, `Senha do usuário "${user.username}" alterada.`);

        res.json({ success: true, message: 'Senha alterada com sucesso!' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET Audit logs endpoint (restricted to audit:access permission)
app.get('/api/audit', async (req, res) => {
    try {
        const username = req.headers['x-audit-user'];
        if (!username) {
            return res.status(401).json({ error: 'Identificação do usuário necessária no cabeçalho X-Audit-User.' });
        }
        
        // Check user permission in DB
        const [userRows] = await dbPool.query('SELECT role, permissions FROM users WHERE username = ?', [username]);
        if (userRows.length === 0) {
            return res.status(403).json({ error: 'Usuário não encontrado no banco.' });
        }
        
        const user = userRows[0];
        const hasAccess = user.role === 'master' || user.permissions === 'all' || (user.permissions || '').split(',').includes('audit:access');
        if (!hasAccess) {
            return res.status(403).json({ error: 'Acesso negado. Você não possui permissão para visualizar a auditoria.' });
        }

        const [rows] = await dbPool.query('SELECT * FROM audit_logs ORDER BY timestamp DESC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ===================== GEOCODIFICAÇÃO (rotas / logística) =====================
// Precisão: 'exact' (número da casa) > 'street' (rua certa, sem número) > 'approximate' (CEP/bairro/cidade)
const GEO_PRECISION_RANK = { exact: 3, street: 2, approximate: 1 };
const GEO_BIAS_LOCATION = '-47.6493,-22.7253'; // Piracicaba (lon,lat) — usado só para desempate, não restringe

function geoNormalizeText(str) {
    return String(str || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ').trim();
}

function geoCityMatches(expectedCity, ...candidates) {
    const exp = geoNormalizeText(expectedCity);
    if (!exp) return true;
    return candidates.some(c => {
        const n = geoNormalizeText(c);
        return n && (n === exp || n.includes(exp) || exp.includes(n));
    });
}

// Confere se o nome da rua retornado corresponde ao pedido (evita "Rua Manoel Ferreira" virar "Rua Manoel Rodrigues Ferreira")
const GEO_STREET_STOPWORDS = new Set(['rua', 'r', 'avenida', 'av', 'alameda', 'travessa', 'rodovia', 'estrada', 'praca', 'largo', 'via', 'de', 'da', 'do', 'das', 'dos', 'e']);
function geoStreetMatches(expectedStreet, matchedText) {
    const tokens = geoNormalizeText(expectedStreet).split(' ').filter(t => t.length > 1 && !GEO_STREET_STOPWORDS.has(t));
    if (tokens.length === 0) return true;
    const matchedTokens = geoNormalizeText(matchedText).split(' ').filter(t => t.length > 1 && !GEO_STREET_STOPWORDS.has(t));
    // Sequência dos tokens da rua pedida precisa aparecer contígua no endereço encontrado
    for (let i = 0; i + tokens.length <= matchedTokens.length; i++) {
        if (tokens.every((t, k) => matchedTokens[i + k] === t)) return true;
    }
    return false;
}

function geoCacheKey(prefix, text) {
    return `${prefix}:${String(text || '').trim().toLowerCase().replace(/\s+/g, ' ')}`.slice(0, 250);
}

async function geoCacheGet(key) {
    if (!dbPool) return null;
    let rows;
    try { [rows] = await dbPool.query('SELECT lat, lon, precision_level, source FROM geocode_cache WHERE query_key = ?', [key]); }
    catch (e) { console.warn('geocode cache indisponível:', e.message); return null; }
    if (!rows || rows.length === 0) return null;
    return {
        lat: parseFloat(rows[0].lat),
        lon: parseFloat(rows[0].lon),
        precision: rows[0].precision_level || 'approximate',
        source: rows[0].source || 'cache'
    };
}

async function geoCacheSet(key, lat, lon, precision, source) {
    if (!dbPool) return;
    await dbPool.query(
        `INSERT INTO geocode_cache (query_key, lat, lon, precision_level, source) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE lat = VALUES(lat), lon = VALUES(lon), precision_level = VALUES(precision_level), source = VALUES(source), created_at = CURRENT_TIMESTAMP`,
        [key, lat, lon, precision, source]
    );
}

async function geoFetchJson(url, timeoutMs = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const r = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'PizzaHomeLogistics/3.0', 'Accept-Language': 'pt-BR' }
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
    } finally {
        clearTimeout(timer);
    }
}

// ArcGIS: escolhe o melhor candidato que esteja NA CIDADE esperada, priorizando o tipo mais preciso
async function geocodeArcGIS(query, expectedCity, expectedStreet) {
    const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json` +
        `&SingleLine=${encodeURIComponent(query)}&countryCode=BRA&location=${GEO_BIAS_LOCATION}` +
        `&outFields=Addr_type,City,Subregion,Region,Neighborhood,AddNum&maxLocations=6`;
    const data = await geoFetchJson(url);
    const candidates = Array.isArray(data && data.candidates) ? data.candidates : [];

    const typePrecision = (t) => {
        if (['PointAddress', 'Subaddress', 'StreetAddress'].includes(t)) return 'exact';
        if (['StreetAddressExt', 'StreetInt', 'StreetBetween', 'StreetName', 'StreetMidBlock'].includes(t)) return 'street';
        return 'approximate';
    };

    const scored = candidates
        .filter(c => c && c.location && Number.isFinite(c.location.x) && Number.isFinite(c.location.y) && c.score >= 80)
        .filter(c => geoCityMatches(expectedCity, c.attributes?.City, c.attributes?.Subregion, c.address))
        .map(c => {
            let precision = typePrecision(c.attributes?.Addr_type);
            if (precision !== 'approximate' && expectedStreet && !geoStreetMatches(expectedStreet, c.address)) precision = 'approximate';
            return { c, precision };
        })
        .sort((a, b) => (GEO_PRECISION_RANK[b.precision] - GEO_PRECISION_RANK[a.precision]) || (b.c.score - a.c.score));

    if (scored.length === 0) return null;
    const best = scored[0];
    return {
        lat: best.c.location.y,
        lon: best.c.location.x,
        precision: best.precision,
        source: 'arcgis',
        matchedAddress: best.c.address
    };
}

// Nominatim (OSM): busca estruturada quando há rua/cidade, livre caso contrário
async function geocodeNominatim(query, parts) {
    let url;
    if (parts.street && parts.city) {
        const streetParam = parts.number ? `${parts.number} ${parts.street}` : parts.street;
        url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=3&countrycodes=br` +
            `&street=${encodeURIComponent(streetParam)}&city=${encodeURIComponent(parts.city)}` +
            (parts.state ? `&state=${encodeURIComponent(parts.state)}` : '');
    } else {
        url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=3&countrycodes=br&q=${encodeURIComponent(query)}`;
    }
    const data = await geoFetchJson(url);
    if (!Array.isArray(data) || data.length === 0) return null;

    const match = data.find(d => {
        const a = d.address || {};
        return geoCityMatches(parts.city, a.city, a.town, a.village, a.municipality, d.display_name);
    });
    if (!match) return null;

    const addrType = match.addresstype || match.type || '';
    let precision = 'approximate';
    if (['house', 'building', 'house_number'].includes(addrType) || (match.address && match.address.house_number)) precision = 'exact';
    else if (['road', 'street', 'residential', 'pedestrian', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street'].includes(addrType)) precision = 'street';
    if (precision !== 'approximate' && parts.street && !geoStreetMatches(parts.street, (match.address && match.address.road) || match.display_name)) precision = 'approximate';

    return {
        lat: parseFloat(match.lat),
        lon: parseFloat(match.lon),
        precision,
        source: 'nominatim',
        matchedAddress: match.display_name
    };
}

// GET /api/geocode?q=...&city=...&state=...&street=...&number=...&raw=...
// - raw: endereço original do evento (usado para achar pino ajustado manualmente)
// - city/street/number: ajudam a validar o resultado e evitar cair em outra cidade
app.get('/api/geocode', async (req, res) => {
    try {
        const query = String(req.query.q || '').trim();
        if (!query) return res.status(400).json({ error: 'Parâmetro q é obrigatório.' });
        const forceRefresh = req.query.refresh === '1';
        const parts = {
            street: String(req.query.street || '').trim(),
            number: String(req.query.number || '').trim(),
            city: String(req.query.city || '').trim(),
            state: String(req.query.state || '').trim()
        };
        const raw = String(req.query.raw || '').trim();

        // 1. Pino ajustado manualmente (compartilhado entre todos os usuários/dispositivos)
        if (raw && !forceRefresh) {
            const override = await geoCacheGet(geoCacheKey('override', raw));
            if (override) return res.json({ ...override, precision: 'custom', source: 'override' });
        }

        const cacheKey = geoCacheKey(`v3|${geoNormalizeText(parts.city)}`, query);
        if (!forceRefresh) {
            const cached = await geoCacheGet(cacheKey);
            if (cached) return res.json({ ...cached, cached: true });
        }

        // 2. ArcGIS e Nominatim — fica com o resultado mais preciso
        let best = null;
        try {
            best = await geocodeArcGIS(query, parts.city, parts.street);
        } catch (e) {
            console.warn('ArcGIS geocode falhou:', e.message);
        }
        if (!best || best.precision !== 'exact') {
            try {
                const osm = await geocodeNominatim(query, parts);
                if (osm && (!best || GEO_PRECISION_RANK[osm.precision] > GEO_PRECISION_RANK[best.precision])) best = osm;
            } catch (e) {
                console.warn('Nominatim geocode falhou:', e.message);
            }
        }

        if (!best) return res.status(404).json({ error: 'Endereço não localizado.' });

        geoCacheSet(cacheKey, best.lat, best.lon, best.precision, best.source).catch(e => console.warn('Falha ao gravar cache de geocode:', e.message));
        res.json(best);
    } catch (err) {
        console.error('Erro no geocode proxy:', err);
        res.status(500).json({ error: err.message });
    }
});

// POST pino ajustado manualmente (arrastado no mapa). Envie { raw, lat, lon } — ou { raw, reset: true } para remover.
app.post('/api/geocode/override', async (req, res) => {
    try {
        const raw = String((req.body && (req.body.raw || req.body.q)) || '').trim();
        if (!raw) return res.status(400).json({ error: 'Parâmetro raw é obrigatório.' });
        const key = geoCacheKey('override', raw);

        if (req.body.reset) {
            await dbPool.query('DELETE FROM geocode_cache WHERE query_key = ?', [key]);
            return res.json({ success: true, reset: true });
        }

        const lat = Number(req.body.lat);
        const lon = Number(req.body.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            return res.status(400).json({ error: 'lat e lon inválidos.' });
        }
        await geoCacheSet(key, lat, lon, 'custom', 'override');
        res.json({ success: true, lat, lon });
    } catch (err) {
        console.error('Erro ao salvar override de geocode:', err);
        res.status(500).json({ error: err.message });
    }
});

// GET /api/route?points=lat,lon;lat,lon;... — proxy OSRM com cache em memória (evita bloqueio do servidor público)
const routeCache = new Map();
app.get('/api/route', async (req, res) => {
    try {
        const pts = String(req.query.points || '').split(';')
            .map(p => p.split(',').map(Number))
            .filter(p => p.length === 2 && p.every(Number.isFinite));
        if (pts.length < 2 || pts.length > 25) return res.status(400).json({ error: 'Informe entre 2 e 25 pontos.' });

        const key = pts.map(p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';');
        const hit = routeCache.get(key);
        if (hit && Date.now() - hit.t < 6 * 60 * 60 * 1000) return res.json(hit.data);

        const coords = pts.map(p => `${p[1]},${p[0]}`).join(';');
        const data = await geoFetchJson(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`, 12000);
        if (!data || !Array.isArray(data.routes) || !data.routes[0]) return res.status(502).json({ error: 'Rota não encontrada.' });

        const r = data.routes[0];
        const payload = {
            distance: r.distance,
            duration: r.duration,
            legs: (r.legs || []).map(l => ({ distance: l.distance, duration: l.duration })),
            geometry: r.geometry
        };
        if (routeCache.size > 500) routeCache.delete(routeCache.keys().next().value);
        routeCache.set(key, { t: Date.now(), data: payload });
        res.json(payload);
    } catch (err) {
        console.warn('Erro no proxy de rota:', err.message);
        res.status(502).json({ error: 'Serviço de rotas indisponível.' });
    }
});

// GET logistics layout for a date
app.get('/api/logistics/:date', async (req, res) => {
    try {
        const { date } = req.params;
        const [rows] = await dbPool.query('SELECT cfg_value FROM configs WHERE cfg_key = ?', [`logistics_${date}`]);
        if (rows.length > 0) {
            res.json(JSON.parse(rows[0].cfg_value));
        } else {
            res.json(null);
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST logistics layout for a date (and sync driver scales)
app.post('/api/logistics/:date', async (req, res) => {
    try {
        const { date } = req.params;
        const { data, requesterUsername } = req.body;
        
        // Save layout configuration in configs table
        await dbPool.query(
            'INSERT INTO configs (cfg_key, cfg_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE cfg_value = ?',
            [`logistics_${date}`, JSON.stringify(data), JSON.stringify(data)]
        );

        // Update driver assignments in scales table for all events on this date
        // 1. Get all events on this date
        const [events] = await dbPool.query('SELECT id FROM events WHERE date = ?', [date]);
        const eventIds = events.map(e => e.id);
        
        if (eventIds.length > 0) {
            // Delete existing scales with role 'motorista' for these events
            await dbPool.query('DELETE FROM scales WHERE eventId IN (?) AND role = "motorista"', [eventIds]);
            
            // Collect new scale insertions
            const scaleInserts = [];

            // data contains: { vehicles: { [vehicleId]: { driverId, trips: [ { eventIds: [...] } ] } } }
            if (data && data.vehicles) {
                for (const [vId, vInfo] of Object.entries(data.vehicles)) {
                    if (vInfo.driverId && vInfo.trips) {
                        // Get driver standard rate
                        const [empRows] = await dbPool.query('SELECT rate FROM employees WHERE id = ?', [vInfo.driverId]);
                        const driverRate = empRows.length > 0 ? parseFloat(empRows[0].rate) : 120.00;
                        
                        vInfo.trips.forEach(trip => {
                            if (trip.eventIds) {
                                trip.eventIds.forEach(evtId => {
                                    if (eventIds.includes(evtId)) {
                                        scaleInserts.push([
                                            evtId,
                                            vInfo.driverId,
                                            'motorista',
                                            driverRate
                                        ]);
                                    }
                                });
                            }
                        });
                    }
                }
            }

            if (scaleInserts.length > 0) {
                await dbPool.query(
                    'INSERT INTO scales (eventId, employeeId, role, rate) VALUES ?',
                    [scaleInserts]
                );
            }
        }
        
        res.json({ success: true });
    } catch (err) {
        console.error("Logistics save error:", err);
        res.status(500).json({ error: err.message });
    }
});

// --- 📅 PUBLIC FREELANCER AGENDA LINK ENDPOINTS ---

// GET collaborator details, unavailabilities and upcoming events
app.get('/api/public/agenda/:token', async (req, res) => {
    try {
        const { token } = req.params;
        
        // Find employee by magicToken and ensure they are active
        const [empRows] = await dbPool.query(
            'SELECT id, name, role FROM employees WHERE magicToken = ? AND active = 1',
            [token]
        );
        
        if (empRows.length === 0) {
            return res.status(404).json({ error: 'Link de agenda inválido ou colaborador inativo.' });
        }
        
        const employee = empRows[0];
        
        // Fetch unavailable dates
        const [unavailRows] = await dbPool.query(
            'SELECT DATE_FORMAT(date, "%Y-%m-%d") as dateStr FROM employee_unavailabilities WHERE employee_id = ?',
            [employee.id]
        );
        const unavailabilities = unavailRows.map(u => u.dateStr);
        
        // Fetch lock settings from configs
        const [configRows] = await dbPool.query(
            'SELECT cfg_key, cfg_value FROM configs WHERE cfg_key IN ("unavailability_lock_enabled", "unavailability_lock_days")'
        );
        let lockEnabled = 'false';
        let lockDays = 3;
        configRows.forEach(r => {
            if (r.cfg_key === 'unavailability_lock_enabled') lockEnabled = r.cfg_value;
            if (r.cfg_key === 'unavailability_lock_days') lockDays = parseInt(r.cfg_value) || 3;
        });
        
        // Fetch upcoming scaled events
        const [eventRows] = await dbPool.query(
            `SELECT 
                e.id, 
                e.clientName, 
                DATE_FORMAT(e.date, "%Y-%m-%d") as dateStr, 
                e.time, 
                e.location, 
                e.hasFreight, 
                e.freightValue, 
                s.role as scaledRole, 
                s.rate as scaledRate,
                s.goesWithCargo,
                s.baseArrivalTime
             FROM events e
             JOIN scales s ON e.id = s.eventId
             WHERE s.employeeId = ? AND e.date >= CURDATE() AND e.status NOT IN ('completed', 'canceled')
             ORDER BY e.date ASC, e.time ASC`,
            [employee.id]
        );
        
        res.json({
            employee: {
                id: employee.id,
                name: employee.name,
                role: employee.role
            },
            unavailabilities,
            events: eventRows,
            lockEnabled,
            lockDays
        });
    } catch (err) {
        console.error("Public agenda GET error:", err);
        res.status(500).json({ error: err.message });
    }
});

// POST update collaborator unavailable dates
app.post('/api/public/agenda/:token/unavailabilities', async (req, res) => {
    try {
        const { token } = req.params;
        const { dates } = req.body; // Expects an array: ["2026-06-25", ...]
        
        // Find employee by magicToken and ensure active
        const [empRows] = await dbPool.query(
            'SELECT id, name FROM employees WHERE magicToken = ? AND active = 1',
            [token]
        );
        
        if (empRows.length === 0) {
            return res.status(404).json({ error: 'Link de agenda inválido ou colaborador inativo.' });
        }
        
        const employee = empRows[0];
        
        // Fetch lock settings from configs
        const [configRows] = await dbPool.query(
            'SELECT cfg_key, cfg_value FROM configs WHERE cfg_key IN ("unavailability_lock_enabled", "unavailability_lock_days")'
        );
        let lockEnabled = 'false';
        let lockDays = 3;
        configRows.forEach(r => {
            if (r.cfg_key === 'unavailability_lock_enabled') lockEnabled = r.cfg_value;
            if (r.cfg_key === 'unavailability_lock_days') lockDays = parseInt(r.cfg_value) || 3;
        });

        // 1. Get existing unavailabilities in database before wipe
        const [unavailRows] = await dbPool.query(
            'SELECT DATE_FORMAT(date, "%Y-%m-%d") as dateStr, period, start_time as startTime, end_time as endTime, notes FROM employee_unavailabilities WHERE employee_id = ?',
            [employee.id]
        );
        const existingMap = {};
        unavailRows.forEach(u => {
            existingMap[u.dateStr] = {
                date: u.dateStr,
                period: u.period || 'full_day',
                startTime: u.startTime || null,
                endTime: u.endTime || null,
                notes: u.notes || ''
            };
        });
        const existingDates = Object.keys(existingMap);

        // Normalize incoming items (can be array of strings or array of objects)
        const incomingMap = {};
        (dates || []).forEach(item => {
            if (typeof item === 'string') {
                incomingMap[item] = { date: item, period: 'full_day', startTime: null, endTime: null, notes: '' };
            } else if (item && item.date) {
                incomingMap[item.date] = {
                    date: item.date,
                    period: item.period || 'full_day',
                    startTime: item.startTime || null,
                    endTime: item.endTime || null,
                    notes: item.notes || ''
                };
            }
        });

        // 2. Validate and enforce lock date values
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        const isLocked = (dateStr) => {
            const target = new Date(dateStr + 'T00:00:00');
            // Today and past dates are always locked
            if (target <= today) {
                return true;
            }
            if (lockEnabled === 'true') {
                const diffTime = target - today;
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                return diffDays <= lockDays;
            }
            return false;
        };
        
        const finalMap = {};
        // Keep original state for locked dates
        existingDates.forEach(d => {
            if (isLocked(d)) {
                finalMap[d] = existingMap[d];
            }
        });
        // Apply unlocked dates from incoming
        Object.keys(incomingMap).forEach(d => {
            if (!isLocked(d)) {
                finalMap[d] = incomingMap[d];
            }
        });

        const datesToSave = Object.keys(finalMap);
        const newlyBlocked = datesToSave.filter(d => !existingDates.includes(d));
        const newlyAvailable = existingDates.filter(d => !datesToSave.includes(d));

        // 3. Clear existing unavailabilities
        await dbPool.query('DELETE FROM employee_unavailabilities WHERE employee_id = ?', [employee.id]);
        
        // 4. Insert updated list
        for (const dateStr of datesToSave) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                const item = finalMap[dateStr];
                await dbPool.query(
                    'INSERT IGNORE INTO employee_unavailabilities (employee_id, date, period, start_time, end_time, notes) VALUES (?, ?, ?, ?, ?, ?)',
                    [employee.id, item.date, item.period || 'full_day', item.startTime || null, item.endTime || null, item.notes || '']
                );
            }
        }
        
        const formatUnavailDesc = (item) => {
            if (!item) return 'Dia Inteiro';
            const period = item.period || 'full_day';
            if (period === 'full_day') return 'Dia Inteiro';
            if (period === 'lunch') return 'Indisponível no Almoço';
            if (period === 'dinner') return 'Indisponível à Noite';
            if (period === 'available_until') return `Disponível apenas até às ${item.startTime || '17:00'}`;
            return 'Período Específico';
        };

        // 5. Send notifications to all logged-in system users for newly blocked or updated dates
        const updatedDates = datesToSave.filter(d => existingDates.includes(d) && JSON.stringify(existingMap[d]) !== JSON.stringify(finalMap[d]));

        if (newlyBlocked.length > 0 || updatedDates.length > 0) {
            try {
                const [users] = await dbPool.query('SELECT username FROM users');
                
                for (const d of newlyBlocked) {
                    const parts = d.split('-');
                    const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
                    const item = finalMap[d];
                    const desc = formatUnavailDesc(item);
                    const noteExtra = item && item.notes ? ` (Obs: ${item.notes})` : '';
                    const notificationMsg = `${employee.name} marcou indisponibilidade no dia ${formattedDate} [${desc}]${noteExtra}.`;
                    
                    for (const u of users) {
                        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
                        await dbPool.query(
                            'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                            [notifId, u.username, notificationMsg, new Date()]
                        );
                    }
                }

                for (const d of updatedDates) {
                    const parts = d.split('-');
                    const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
                    const item = finalMap[d];
                    const desc = formatUnavailDesc(item);
                    const noteExtra = item && item.notes ? ` (Obs: ${item.notes})` : '';
                    const notificationMsg = `${employee.name} alterou a indisponibilidade do dia ${formattedDate} para: ${desc}${noteExtra}.`;
                    
                    for (const u of users) {
                        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
                        await dbPool.query(
                            'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                            [notifId, u.username, notificationMsg, new Date()]
                        );
                    }
                }
            } catch (notifErr) {
                console.error("Error creating notifications for new/updated unavailabilities:", notifErr);
            }
        }

        // 6. Send notifications to all logged-in system users for newly available dates
        if (newlyAvailable.length > 0) {
            try {
                const [users] = await dbPool.query('SELECT username FROM users');
                for (const d of newlyAvailable) {
                    const parts = d.split('-');
                    const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
                    const notificationMsg = `${employee.name} ficou disponível novamente no dia ${formattedDate}.`;
                    
                    for (const u of users) {
                        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
                        await dbPool.query(
                            'INSERT INTO notifications (id, username, message, isRead, createdAt) VALUES (?, ?, ?, 0, ?)',
                            [notifId, u.username, notificationMsg, new Date()]
                        );
                    }
                }
            } catch (notifErr) {
                console.error("Error creating notifications for new availabilities:", notifErr);
            }
        }
        
        // Log to audit logs
        await logAudit(
            'public-link', 
            'UPDATE_UNAVAILABILITIES', 
            'employee', 
            employee.id, 
            null, 
            { unavailableDates: datesToSave }, 
            `Colaborador "${employee.name}" atualizou suas datas de indisponibilidade via link público.`
        );
        
        res.json({ success: true });
    } catch (err) {
        console.error("Public agenda POST error:", err);
        res.status(500).json({ error: err.message });
    }
});

// POST check CPF for public agenda portal
app.post('/api/public/agenda/check-cpf', async (req, res) => {
    try {
        const { cpf } = req.body;
        if (!cpf) {
            return res.json({ success: false, error: 'CPF é obrigatório.' });
        }
        
        const cleanCpf = cpf.replace(/\D/g, '');
        if (cleanCpf.length !== 11) {
            return res.json({ success: false, error: 'CPF deve conter 11 dígitos.' });
        }
        
        const [rows] = await dbPool.query(
            "SELECT id, name, active, password FROM employees WHERE REPLACE(REPLACE(cpf, '.', ''), '-', '') = ?",
            [cleanCpf]
        );
        
        if (rows.length === 0) {
            return res.json({ success: false, error: 'CPF não cadastrado no sistema.' });
        }
        
        const employee = rows[0];
        if (employee.active === 0) {
            return res.json({ success: false, error: 'Cadastro do colaborador está inativo.' });
        }
        
        const hasPassword = !!employee.password;
        res.json({
            success: true,
            name: employee.name,
            hasPassword
        });
    } catch (err) {
        console.error("Error in check-cpf:", err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST set first password for public agenda portal
app.post('/api/public/agenda/set-password', async (req, res) => {
    try {
        const { cpf, password } = req.body;
        if (!cpf || !password) {
            return res.json({ success: false, error: 'CPF e senha são obrigatórios.' });
        }
        
        if (password.length < 6) {
            return res.json({ success: false, error: 'A senha deve conter no mínimo 6 caracteres.' });
        }
        
        const cleanCpf = cpf.replace(/\D/g, '');
        const [rows] = await dbPool.query(
            "SELECT id, name, active, password, magicToken FROM employees WHERE REPLACE(REPLACE(cpf, '.', ''), '-', '') = ? AND active = 1",
            [cleanCpf]
        );
        
        if (rows.length === 0) {
            return res.json({ success: false, error: 'Colaborador não localizado ou inativo.' });
        }
        
        const employee = rows[0];
        if (employee.password) {
            return res.json({ success: false, error: 'Senha já cadastrada para este colaborador.' });
        }
        
        // Save the new password
        await dbPool.query("UPDATE employees SET password = ? WHERE id = ?", [hashPassword(password), employee.id]);
        
        await logAudit(
            'public-portal', 
            'UPDATE', 
            'employee', 
            employee.id, 
            { password: null }, 
            { password: '[SET]' }, 
            `Colaborador "${employee.name}" cadastrou sua primeira senha de acesso.`
        );
        
        res.json({
            success: true,
            token: employee.magicToken
        });
    } catch (err) {
        console.error("Error in set-password:", err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST login with CPF and password
app.post('/api/public/agenda/login', async (req, res) => {
    try {
        const { cpf, password } = req.body;
        if (!cpf || !password) {
            return res.json({ success: false, error: 'CPF e senha são obrigatórios.' });
        }
        
        const cleanCpf = cpf.replace(/\D/g, '');
        const [rows] = await dbPool.query(
            "SELECT id, name, active, password, magicToken FROM employees WHERE REPLACE(REPLACE(cpf, '.', ''), '-', '') = ? AND active = 1",
            [cleanCpf]
        );
        
        if (rows.length === 0) {
            return res.json({ success: false, error: 'Colaborador não localizado ou inativo.' });
        }
        
        const employee = rows[0];
        if (!employee.password) {
            return res.json({ success: false, error: 'Colaborador ainda não cadastrou uma senha.' });
        }
        
        if (!verifyPassword(password, employee.password)) {
            return res.json({ success: false, error: 'Senha incorreta.' });
        }

        // Migration transparent password to bcrypt if plain text
        if (employee.password && !employee.password.startsWith('$2a$') && !employee.password.startsWith('$2b$')) {
            await dbPool.query("UPDATE employees SET password = ? WHERE id = ?", [hashPassword(password), employee.id]);
        }
        
        res.json({
            success: true,
            token: employee.magicToken
        });
    } catch (err) {
        console.error("Error in public login:", err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET system version (used for client-side update check)
app.get('/api/version', (req, res) => {
    res.json({ version: SYSTEM_VERSION });
});

// GET system health status
app.get('/api/health', async (req, res) => {
    let dbConnected = false;
    try {
        if (dbPool) {
            await dbPool.query('SELECT 1');
            dbConnected = true;
        }
    } catch (err) {
        dbConnected = false;
    }
    res.json({
        status: 'ok',
        version: SYSTEM_VERSION,
        dbConnected,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

// Global Centralized Error Handling Middleware
app.use((err, req, res, next) => {
    console.error('❌ Erro não capturado no servidor:', err);
    if (res.headersSent) {
        return next(err);
    }
    res.status(500).json({ success: false, error: 'Erro interno no servidor.' });
});

// Start Server and database pool
app.listen(PORT, async () => {
    console.log(`\n=============================================================`);
    console.log(`🚀 Sistema Pizza Home Rodando na Porta http://localhost:${PORT}`);
    console.log(`=============================================================\n`);
    await initDatabase();
});
