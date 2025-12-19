const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { createProxyMiddleware } = require('http-proxy-middleware');
const iconv = require('iconv-lite');

const app = express();
const PORT = 8080;

// 中间件
app.use(cors());
app.use(express.json());

// 处理根路径和HTML文件以确保UTF-8编码
function serveHtmlFile(req, res, next) {
  let filePath;
  if (req.path === '/' || req.path === '') {
    filePath = path.join(__dirname, 'public', 'index.html');
  } else {
    filePath = path.join(__dirname, 'public', req.path);
  }
  
  // 只处理HTML文件或根路径
  if (!filePath.endsWith('.html') && req.path !== '/' && req.path !== '') {
    return next();
  }
  
  // 如果文件存在，手动读取并设置正确的编码
  if (fs.existsSync(filePath)) {
    fs.readFile(filePath, (err, buffer) => {
      if (err) {
        return next(err);
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Content-Length', buffer.length);
      res.end(buffer);
    });
  } else {
    next();
  }
}

// 手动处理JavaScript文件以确保UTF-8编码
function serveJsFile(req, res, next) {
  const filePath = path.join(__dirname, 'public', req.path);
  
  if (!filePath.endsWith('.js')) {
    return next();
  }
  
  if (fs.existsSync(filePath)) {
    // 读取文件原始字节
    fs.readFile(filePath, (err, buffer) => {
      if (err) {
        return next(err);
      }
      
      // 确保响应头正确设置
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      
      // 直接发送原始Buffer，确保UTF-8编码不变
      res.setHeader('Content-Length', buffer.length);
      res.end(buffer);
    });
  } else {
    next();
  }
}

// 先处理根路径
app.get('/', serveHtmlFile);
// 然后处理其他HTML文件
app.get(/\.html$/, serveHtmlFile);
// 处理JavaScript文件
app.get(/\.js$/, serveJsFile);

// 静态文件服务，处理CSS等其他文件
app.use(express.static('public', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.css')) {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// 反向代理配置 - 代理即梦网站
const jimengProxy = createProxyMiddleware({
  target: 'https://jimeng.jianying.com',
  changeOrigin: true,
  secure: true,
  followRedirects: true,
  pathRewrite: {
    '^/proxy/jimeng': '', // 移除 /proxy/jimeng 前缀
  },
  selfHandleResponse: true, // 需要手动处理响应以重写 HTML 内容
  onProxyRes: function (proxyRes, req, res) {
    // 移除阻止 iframe 嵌入的响应头
    delete proxyRes.headers['x-frame-options'];
    delete proxyRes.headers['content-security-policy'];
    delete proxyRes.headers['x-content-security-policy'];
    delete proxyRes.headers['frame-options'];
    
    const contentType = proxyRes.headers['content-type'] || '';
    
    // 只处理 HTML 内容
    if (contentType.includes('text/html')) {
      const chunks = [];
      
      proxyRes.on('data', function (chunk) {
        chunks.push(chunk);
      });
      
      proxyRes.on('end', function () {
        try {
          // 合并所有 chunks
          const buffer = Buffer.concat(chunks);
          
          // 检测原始编码
          let detectedEncoding = 'utf8';
          const charsetMatch = contentType.match(/charset=([^;,\s]+)/i);
          if (charsetMatch) {
            detectedEncoding = charsetMatch[1].toLowerCase();
          }
          
          // 解码为字符串（尝试多种编码）
          let body;
          const encodingsToTry = [detectedEncoding, 'utf8', 'gbk', 'gb2312', 'big5'];
          let decoded = false;
          
          for (const enc of encodingsToTry) {
            if (enc && iconv.encodingExists(enc)) {
              try {
                const testBody = iconv.decode(buffer, enc);
                // 检查是否包含正常的HTML标签，确保解码成功
                if (testBody.includes('<html') || testBody.includes('<HTML') || testBody.includes('<!DOCTYPE')) {
                  body = testBody;
                  decoded = true;
                  break;
                }
              } catch (e) {
                // 继续尝试下一个编码
              }
            }
          }
          
          // 如果都失败，使用UTF-8作为最后手段
          if (!decoded) {
            body = buffer.toString('utf8');
          }
          
          // 只做必要的路径重写，避免破坏编码
          // 重写绝对 URL
          body = body.replace(/https?:\/\/jimeng\.jianying\.com/gi, '/proxy/jimeng');
          
          // 重写相对路径（只处理 href, src, action）
          body = body.replace(/(href|src|action)=(["'])(\/)(?!proxy\/jimeng)/gi, '$1=$2/proxy/jimeng$3');
          
          // 处理 CSS url() 中的相对路径
          body = body.replace(/url\((["']?)(\/)(?!proxy\/jimeng)/gi, 'url($1/proxy/jimeng$2');
          
          // 禁用反 iframe 检测（保守处理）
          body = body.replace(/if\s*\(\s*top\s*!==\s*self\s*\)/gi, 'if(false)');
          body = body.replace(/if\s*\(\s*window\.top\s*!==\s*window\.self\s*\)/gi, 'if(false)');
          
          // 确保HTML头部有正确的charset声明
          if (body.includes('<head>') && !body.match(/<meta[^>]*charset/i)) {
            body = body.replace(/<head>/i, '<head>\n<meta charset="UTF-8">');
          } else if (body.match(/<meta[^>]*charset[^>]*>/i)) {
            // 替换现有的charset为UTF-8
            body = body.replace(/<meta[^>]*charset[^>]*>/i, '<meta charset="UTF-8">');
          }
          
          // 转换为UTF-8 Buffer
          const newBody = Buffer.from(body, 'utf8');
          
          // 设置响应头
          res.setHeader('Content-Length', newBody.length);
          // 强制设置为UTF-8
          let finalContentType = contentType.split(';')[0].trim();
          finalContentType = finalContentType + '; charset=utf-8';
          res.setHeader('Content-Type', finalContentType);
          res.end(newBody);
        } catch (error) {
          console.error('处理 HTML 内容错误:', error);
          // 出错时直接返回原始内容
          res.end(Buffer.concat(chunks));
        }
      });
    } else {
      // 非 HTML 内容（JS/CSS等）也需要确保编码正确
      // 对于JavaScript和CSS，强制设置为UTF-8
      if (contentType.includes('javascript') || contentType.includes('text/css')) {
        const chunks = [];
        proxyRes.on('data', function (chunk) {
          chunks.push(chunk);
        });
        proxyRes.on('end', function () {
          const buffer = Buffer.concat(chunks);
          let finalContentType = contentType.split(';')[0].trim();
          finalContentType = finalContentType + '; charset=utf-8';
          res.setHeader('Content-Type', finalContentType);
          res.end(buffer);
        });
      } else {
        // 其他内容直接传递
        proxyRes.pipe(res);
      }
    }
  },
  onError: function (err, req, res) {
    console.error('代理错误:', err);
    res.status(500).send('代理服务错误: ' + err.message);
  },
  logLevel: 'silent'
});

// 代理路由 - 所有 /proxy/jimeng/* 的请求都代理到即梦网站
app.use('/proxy/jimeng', jimengProxy);

// 数据文件路径
const ACCOUNTS_FILE = path.join(__dirname, 'data', 'accounts.json');
const USAGE_FILE = path.join(__dirname, 'data', 'usage.json');

// 确保数据目录存在
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// 初始化数据文件
function initDataFiles() {
  if (!fs.existsSync(ACCOUNTS_FILE)) {
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify([], null, 2));
  }
  if (!fs.existsSync(USAGE_FILE)) {
    fs.writeFileSync(USAGE_FILE, JSON.stringify([], null, 2));
  }
}

// 读取账号数据
function readAccounts() {
  try {
    const data = fs.readFileSync(ACCOUNTS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return [];
  }
}

// 写入账号数据
function writeAccounts(accounts) {
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
}

// 读取使用记录
function readUsage() {
  try {
    const data = fs.readFileSync(USAGE_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return [];
  }
}

// 写入使用记录
function writeUsage(usage) {
  try {
    // 确保数据目录存在
    const dataDir = path.dirname(USAGE_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    
    const jsonData = JSON.stringify(usage, null, 2);
    fs.writeFileSync(USAGE_FILE, jsonData, 'utf8');
    console.log(`[Server] Successfully wrote ${usage.length} usage records to ${USAGE_FILE}`);
  } catch (error) {
    console.error(`[Server] Error writing usage file: ${error.message}`);
    console.error(`[Server] File path: ${USAGE_FILE}`);
    throw error;
  }
}

// 初始化
initDataFiles();

// API路由

// 获取所有账号
app.get('/api/accounts', (req, res) => {
  const accounts = readAccounts();
  res.json(accounts);
});

// 创建虚拟账号
app.post('/api/accounts', (req, res) => {
  const { virtualAccount, jimengAccount, password, notes } = req.body;
  
  if (!virtualAccount) {
    return res.status(400).json({ error: '虚拟账号名称不能为空' });
  }

  const accounts = readAccounts();
  
  // 检查虚拟账号是否已存在
  if (accounts.find(acc => acc.virtualAccount === virtualAccount)) {
    return res.status(400).json({ error: '虚拟账号已存在' });
  }

  const newAccount = {
    id: Date.now().toString(),
    virtualAccount,
    jimengAccount: jimengAccount || '',
    password: password || '',
    notes: notes || '',
    createdAt: new Date().toISOString(),
    status: 'active'
  };

  accounts.push(newAccount);
  writeAccounts(accounts);

  res.json({ success: true, account: newAccount });
});

// 更新账号信息
app.put('/api/accounts/:id', (req, res) => {
  const { id } = req.params;
  const { virtualAccount, jimengAccount, password, notes, status } = req.body;

  const accounts = readAccounts();
  const index = accounts.findIndex(acc => acc.id === id);

  if (index === -1) {
    return res.status(404).json({ error: '账号不存在' });
  }

  if (virtualAccount) accounts[index].virtualAccount = virtualAccount;
  if (jimengAccount !== undefined) accounts[index].jimengAccount = jimengAccount;
  if (password !== undefined) accounts[index].password = password;
  if (notes !== undefined) accounts[index].notes = notes;
  if (status !== undefined) accounts[index].status = status;

  writeAccounts(accounts);
  res.json({ success: true, account: accounts[index] });
});

// 删除账号
app.delete('/api/accounts/:id', (req, res) => {
  const { id } = req.params;
  const accounts = readAccounts();
  const filtered = accounts.filter(acc => acc.id !== id);
  
  if (filtered.length === accounts.length) {
    return res.status(404).json({ error: '账号不存在' });
  }

  writeAccounts(filtered);
  res.json({ success: true });
});

// 获取积分使用记录
app.get('/api/usage', (req, res) => {
  const { virtualAccount } = req.query;
  let usage = readUsage();

  if (virtualAccount) {
    usage = usage.filter(u => u.virtualAccount === virtualAccount);
  }

  res.json(usage);
});

// 记录积分使用
app.post('/api/usage', (req, res) => {
  try {
    const { virtualAccount, points, description, jimengAccount } = req.body;

    console.log(`[Server] Received usage record request:`, {
      virtualAccount,
      points,
      description,
      jimengAccount
    });

    if (!virtualAccount || !points) {
      console.log(`[Server] Validation failed: missing virtualAccount or points`);
      return res.status(400).json({ error: '虚拟账号和积分数量不能为空' });
    }

    const usage = readUsage();
    const newRecord = {
      id: Date.now().toString(),
      virtualAccount,
      jimengAccount: jimengAccount || '',
      points: parseFloat(points),
      description: description || '',
      createdAt: new Date().toISOString()
    };

    usage.push(newRecord);
    
    try {
      writeUsage(usage);
      console.log(`[Server] ✅ Successfully saved usage record:`, newRecord);
      res.json({ success: true, record: newRecord });
    } catch (writeError) {
      console.error(`[Server] ❌ Failed to write usage file:`, writeError);
      res.status(500).json({ 
        error: '写入文件失败', 
        details: writeError.message 
      });
    }
  } catch (error) {
    console.error(`[Server] ❌ Error in /api/usage:`, error);
    res.status(500).json({ 
      error: '服务器错误', 
      details: error.message 
    });
  }
});

// 删除积分使用记录
app.delete('/api/usage/:id', (req, res) => {
  const { id } = req.params;
  const usage = readUsage();
  const filtered = usage.filter(u => u.id !== id);
  
  if (filtered.length === usage.length) {
    return res.status(404).json({ error: '记录不存在' });
  }

  writeUsage(filtered);
  res.json({ success: true });
});

// 获取账号统计信息
app.get('/api/stats', (req, res) => {
  const accounts = readAccounts();
  const usage = readUsage();

  const stats = accounts.map(account => {
    const accountUsage = usage.filter(u => u.virtualAccount === account.virtualAccount);
    const totalPoints = accountUsage.reduce((sum, u) => sum + u.points, 0);
    
    return {
      ...account,
      totalPoints,
      usageCount: accountUsage.length,
      lastUsed: accountUsage.length > 0 
        ? accountUsage[accountUsage.length - 1].createdAt 
        : null
    };
  });

  res.json(stats);
});

// 获取单个账号的详细信息
app.get('/api/accounts/:virtualAccount/details', (req, res) => {
  const { virtualAccount } = req.params;
  const accounts = readAccounts();
  const usage = readUsage();

  const account = accounts.find(acc => acc.virtualAccount === virtualAccount);
  if (!account) {
    return res.status(404).json({ error: '账号不存在' });
  }

  const accountUsage = usage.filter(u => u.virtualAccount === virtualAccount);
  const totalPoints = accountUsage.reduce((sum, u) => sum + u.points, 0);

  res.json({
    account,
    usage: accountUsage,
    totalPoints,
    usageCount: accountUsage.length
  });
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log(`Admin interface: http://localhost:${PORT}/admin.html`);
});

