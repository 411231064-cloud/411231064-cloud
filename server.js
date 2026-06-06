const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const MENU_FILE = path.join(DATA_DIR, 'menu.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');

// MIME type mapping
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif':  'image/gif',
    '.svg':  'image/svg+xml',
    '.ico':  'image/x-icon',
    '.webp': 'image/webp',
    '.woff': 'font/woff',
    '.woff2':'font/woff2',
    '.ttf':  'font/ttf',
    '.csv':  'text/csv; charset=utf-8',
};

// Helper: Read JSON file
function readJsonFile(filePath) {
    try {
        if (!fs.existsSync(filePath)) return [];
        const data = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(data);
    } catch (e) {
        console.error(`Error reading ${filePath}:`, e);
        return [];
    }
}

// Helper: Write JSON file
function writeJsonFile(filePath, data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error(`Error writing ${filePath}:`, e);
        return false;
    }
}

// Serve a static file from the public directory.
function serveStatic(filePath, res) {
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h1>404 - File Not Found</h1>');
            return;
        }
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(data);
    });
}

// Parse JSON body
function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (e) {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

// Main request handler
const server = http.createServer(async (req, res) => {
    // Basic CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Modern URL parsing
    const baseURL = `http://${req.headers.host}`;
    const parsedUrl = new URL(req.url, baseURL);
    const pathname = parsedUrl.pathname;

    // ─── API Routes ────────────────────────────────────────

    // GET /api/menu
    if (req.method === 'GET' && pathname === '/api/menu') {
        const isAdmin = parsedUrl.searchParams.get('admin') === 'true';
        let menu = readJsonFile(MENU_FILE);
        
        if (!isAdmin) {
            // Filter out inactive and out-of-stock items for customers
            menu = menu.filter(item => item.active && item.stock > 0);
        }
        
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(menu));
        return;
    }

    // PUT /api/menu/:id
    if (req.method === 'PUT' && pathname.startsWith('/api/menu/')) {
        const id = parseInt(pathname.split('/').pop());
        try {
            const updates = await parseBody(req);
            let menu = readJsonFile(MENU_FILE);
            const index = menu.findIndex(m => m.id === id);
            
            if (index !== -1) {
                menu[index] = { ...menu[index], ...updates };
                writeJsonFile(MENU_FILE, menu);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, item: menu[index] }));
            } else {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Item not found' }));
            }
        } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: e.message }));
        }
        return;
    }

    // GET /api/orders
    if (req.method === 'GET' && pathname === '/api/orders') {
        const orders = readJsonFile(ORDERS_FILE);
        // Sort newest first
        orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(orders));
        return;
    }

    // POST /api/orders
    if (req.method === 'POST' && pathname === '/api/orders') {
        try {
            const data = await parseBody(req);

            // Validation
            if (!data.name || !data.phone || !data.items || !data.items.length) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Invalid data' }));
                return;
            }

            // Generate order ID
            const orderId = 'ORD-' + (Math.floor(Math.random() * 9000) + 1000);
            
            // Prepare order
            const order = {
                order_id: orderId,
                customer_name: data.name,
                phone: data.phone,
                table: data.table || 'Takeaway',
                order_type: data.order_type || 'Dine-In',
                items: data.items,
                payment_method: data.payment_method || 'Cash',
                subtotal: data.subtotal || 0,
                tax: data.tax || 0,
                grand_total: data.grand_total || 0,
                status: 'Pending',
                created_at: new Date().toISOString()
            };

            // Save order
            const orders = readJsonFile(ORDERS_FILE);
            orders.push(order);
            writeJsonFile(ORDERS_FILE, orders);

            // Deduct stock
            let menu = readJsonFile(MENU_FILE);
            data.items.forEach(orderItem => {
                const menuItem = menu.find(m => m.id === orderItem.id);
                if (menuItem && menuItem.stock !== undefined) {
                    menuItem.stock = Math.max(0, menuItem.stock - orderItem.qty);
                }
            });
            writeJsonFile(MENU_FILE, menu);

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, message: 'Order placed', order_id: orderId }));
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: err.message }));
        }
        return;
    }

    // PUT /api/orders/:id/status
    if (req.method === 'PUT' && pathname.match(/^\/api\/orders\/[^\/]+\/status$/)) {
        const parts = pathname.split('/');
        const id = parts[3];
        try {
            const body = await parseBody(req);
            let orders = readJsonFile(ORDERS_FILE);
            const index = orders.findIndex(o => o.order_id === id);
            
            if (index !== -1) {
                orders[index].status = body.status;
                writeJsonFile(ORDERS_FILE, orders);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, order: orders[index] }));
            } else {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Order not found' }));
            }
        } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: e.message }));
        }
        return;
    }

    // GET /api/orders/export
    if (req.method === 'GET' && pathname === '/api/orders/export') {
        const orders = readJsonFile(ORDERS_FILE);
        let csv = 'Tanggal,Nama Customer,Tipe Pesanan,No Meja / Panggilan,Jumlah Item,Detail Pesanan,Total Harga,Status\n';
        
        orders.forEach(o => {
            const date = new Date(o.created_at).toLocaleString('id-ID');
            const name = `"${o.customer_name}"`;
            
            const orderType = o.order_type === 'Dine-In' ? 'Makan di Tempat' : 'Pesan Bungkus';
            const tableNum = `"${o.table}"`;
            
            let jumlahItem = 0;
            let detailPesanan = "";
            if (o.items && o.items.length > 0) {
                o.items.forEach(item => {
                    jumlahItem += item.qty;
                    detailPesanan += `${item.qty}x ${item.name} | `;
                });
            }
            if (detailPesanan.length > 0) {
                detailPesanan = `"${detailPesanan.slice(0, -3)}"`; // remove trailing " | "
            } else {
                detailPesanan = '""';
            }

            csv += `"${date}",${name},"${orderType}",${tableNum},${jumlahItem},${detailPesanan},${o.grand_total},"${o.status}"\n`;
        });

        res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename=rekap_pesanan.csv'
        });
        res.end(csv);
        return;
    }

    // POST /api/admin/login
    if (req.method === 'POST' && pathname === '/api/admin/login') {
        try {
            const data = await parseBody(req);
            if (data.username === 'admin' && data.password === 'admin123') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, token: 'fake-jwt-token-123' }));
            } else {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: 'Invalid credentials' }));
            }
        } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Invalid request' }));
        }
        return;
    }

    // GET /api/qr-url
    if (req.method === 'GET' && pathname === '/api/qr-url') {
        const os = require('os');
        const nets = os.networkInterfaces();
        let ipAddress = 'localhost';
        
        // Find local IPv4 address, prioritizing Wi-Fi/Ethernet over Virtual adapters
        for (const name of Object.keys(nets)) {
            // Ignore virtual adapters
            if (name.toLowerCase().includes('vethernet') || name.toLowerCase().includes('virtual') || name.toLowerCase().includes('vmware')) {
                continue;
            }
            for (const net of nets[name]) {
                if (net.family === 'IPv4' && !net.internal) {
                    ipAddress = net.address;
                    break;
                }
            }
            if (ipAddress !== 'localhost') break;
        }

        const appUrl = `http://${ipAddress}:${PORT}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ url: appUrl }));
        return;
    }

    // ─── Static File Serving ───────────────────────────────
    let filePath;
    if (pathname === '/' || pathname === '') {
        filePath = path.join(PUBLIC_DIR, 'index.html');
    } else {
        // Prevent directory traversal
        const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
        filePath = path.join(PUBLIC_DIR, safePath);
    }

    // Security: ensure resolved path is within PUBLIC_DIR
    if (!filePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403, { 'Content-Type': 'text/html' });
        res.end('<h1>403 - Forbidden</h1>');
        return;
    }

    // Check if the path is a directory and serve index.html if it is
    try {
        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
            filePath = path.join(filePath, 'index.html');
        }
    } catch (e) {
        // Ignore errors here, serveStatic will catch missing files
    }

    serveStatic(filePath, res);
});

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
}

server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  ┌──────────────────────────────────────┐`);
    console.log(`  │                                      │`);
    console.log(`  │   🍜 Bakmi Premium - KP Agung        │`);
    console.log(`  │   Server running on Node.js          │`);
    console.log(`  │                                      │`);
    console.log(`  │   Local:   http://localhost:${PORT}      │`);
    console.log(`  │   Network: Available on your IP      │`);
    console.log(`  │                                      │`);
    console.log(`  └──────────────────────────────────────┘\n`);
});
