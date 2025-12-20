const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { createProxyMiddleware } = require('http-proxy-middleware');
const iconv = require('iconv-lite');
const zlib = require('zlib');

const app = express();
const PORT = 8080;

// 中间件
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  credentials: true
}));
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
  onProxyReq: function (proxyReq, req, res) {
    // 添加CORS预检请求支持
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.status(200).end();
      return;
    }
  },
  onProxyRes: function (proxyRes, req, res) {
    // 移除阻止 iframe 嵌入的响应头
    delete proxyRes.headers['x-frame-options'];
    delete proxyRes.headers['content-security-policy'];
    delete proxyRes.headers['x-content-security-policy'];
    delete proxyRes.headers['frame-options'];
    
    // 添加CORS头，允许跨域请求
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    
    const contentType = proxyRes.headers['content-type'] || '';
    const contentEncoding = (proxyRes.headers['content-encoding'] || '').toLowerCase();
    
    // 检查是否需要解压
    let decompressStream = null;
    if (contentEncoding === 'gzip') {
      decompressStream = zlib.createGunzip();
      console.log('[代理] 检测到gzip压缩，将解压');
    } else if (contentEncoding === 'deflate') {
      decompressStream = zlib.createInflate();
      console.log('[代理] 检测到deflate压缩，将解压');
    } else if (contentEncoding === 'br') {
      decompressStream = zlib.createBrotliDecompress();
      console.log('[代理] 检测到brotli压缩，将解压');
    }
    
    // 移除Content-Encoding头（因为我们发送的是未压缩的内容）
    delete proxyRes.headers['content-encoding'];
    delete proxyRes.headers['content-length']; // 内容长度会改变
    
    // 对于非文本内容（图片、字体、视频等），直接传递，不进行编码处理
    if (contentType.includes('image/') || 
        contentType.includes('font/') || 
        contentType.includes('video/') || 
        contentType.includes('audio/') ||
        contentType.includes('application/octet-stream') ||
        contentType.includes('application/font') ||
        contentType.includes('application/json') ||
        contentType.includes('application/xml')) {
      // 直接传递二进制内容
      // 如果有压缩，需要解压
      if (decompressStream) {
        const chunks = [];
        decompressStream.on('data', function (chunk) {
          chunks.push(chunk);
        });
        decompressStream.on('end', function () {
          const buffer = Buffer.concat(chunks);
          Object.keys(proxyRes.headers).forEach(key => {
            if (key !== 'content-length' && key !== 'content-encoding') {
              res.setHeader(key, proxyRes.headers[key]);
            }
          });
          res.setHeader('Content-Length', buffer.length);
          res.end(buffer);
        });
        decompressStream.on('error', function (err) {
          console.error('[代理] 二进制内容解压错误:', err);
          if (!res.headersSent) {
            res.status(500).send('解压错误');
          }
        });
        proxyRes.pipe(decompressStream);
      } else {
        Object.keys(proxyRes.headers).forEach(key => {
          res.setHeader(key, proxyRes.headers[key]);
        });
        proxyRes.pipe(res);
      }
      return;
    }
    
    // 处理HTML内容 - 需要URL重写，但保持原始编码
    if (contentType.includes('text/html')) {
      const chunks = [];
      
      // 如果有压缩，先解压；否则直接使用proxyRes
      if (decompressStream) {
        decompressStream.on('data', function (chunk) {
          chunks.push(chunk);
        });
        
        decompressStream.on('end', function () {
          processHtmlContent(chunks);
        });
        
        decompressStream.on('error', function (err) {
          console.error('[代理] 解压错误:', err);
          if (!res.headersSent) {
            res.status(500).send('解压错误');
          }
        });
        
        // 将proxyRes pipe到解压流
        proxyRes.pipe(decompressStream);
      } else {
        proxyRes.on('data', function (chunk) {
          chunks.push(chunk);
        });
        
        proxyRes.on('end', function () {
          processHtmlContent(chunks);
        });
      }
      
      // 处理HTML内容的函数
      function processHtmlContent(chunks) {
        try {
          const buffer = Buffer.concat(chunks);
          
          console.log('[代理] 收到HTML内容，buffer长度:', buffer.length);
          
          // 如果buffer为空，直接返回
          if (buffer.length === 0) {
            console.warn('[代理] 收到空响应');
            res.status(204).end();
            return;
          }
          
          // 检测编码（从Content-Type）
          let detectedEncoding = 'utf8';
          const charsetMatch = contentType.match(/charset=([^;,\s]+)/i);
          if (charsetMatch) {
            detectedEncoding = charsetMatch[1].toLowerCase();
          }
          
          // 尝试解码（只对HTML内容）
          let body = '';
          let success = false;
          
          // 方法1: 优先使用UTF-8（大多数现代网站使用UTF-8）
          try {
            body = buffer.toString('utf8');
            // 检查是否包含HTML标签（更宽松的检查）
            // 只要body不为空且长度合理，就认为成功
            if (body && body.length > 100 && (
                body.includes('<html') || body.includes('<HTML') || body.includes('<!DOCTYPE') || 
                body.includes('<head') || body.includes('<HEAD') || body.includes('<body') || body.includes('<BODY') ||
                body.trim().startsWith('<!') || body.trim().startsWith('<html') ||
                body.includes('<script') || body.includes('<style'))) {
              success = true;
              console.log('[代理] HTML使用UTF-8编码，长度:', body.length);
            } else if (body && body.length > 100) {
              // 即使没有明显的HTML标签，如果内容足够长，也认为可能是HTML
              // 检查是否包含常见的HTML字符
              const htmlChars = body.match(/[<>]/g);
              if (htmlChars && htmlChars.length > 10) {
                success = true;
                console.log('[代理] HTML使用UTF-8编码（通过字符检测），长度:', body.length);
              }
            }
          } catch (e) {
            console.error('[代理] UTF-8解码异常:', e.message);
          }
          
          // 方法2: 如果UTF-8失败，尝试从HTML meta标签检测编码
          if (!success) {
            try {
              const preview = buffer.slice(0, Math.min(5000, buffer.length)).toString('utf8');
              const metaMatch = preview.match(/<meta[^>]*charset\s*=\s*["']?([^"'\s>]+)/i);
              if (metaMatch) {
                const metaEncoding = metaMatch[1].toLowerCase();
                if (iconv.encodingExists(metaEncoding) && metaEncoding !== 'utf8' && metaEncoding !== 'utf-8') {
                  try {
                    body = iconv.decode(buffer, metaEncoding);
                    if (body && body.length > 0 && (body.includes('<html') || body.includes('<HTML') || body.includes('<!DOCTYPE') || 
                        body.includes('<head') || body.includes('<HEAD'))) {
                      success = true;
                      console.log(`[代理] HTML使用meta标签检测的编码: ${metaEncoding}，长度: ${body.length}`);
                    }
                  } catch (e) {
                    console.error(`[代理] 编码 ${metaEncoding} 解码失败:`, e.message);
                  }
                }
              }
            } catch (e) {
              console.error('[代理] 预览解码失败:', e.message);
            }
          }
          
          // 方法3: 如果还是失败，尝试使用Content-Type中指定的编码
          if (!success && detectedEncoding && detectedEncoding !== 'utf8' && detectedEncoding !== 'utf-8') {
            try {
              if (iconv.encodingExists(detectedEncoding)) {
                body = iconv.decode(buffer, detectedEncoding);
                if (body && body.length > 0 && (body.includes('<html') || body.includes('<HTML') || body.includes('<!DOCTYPE') || 
                    body.includes('<head') || body.includes('<HEAD'))) {
                  success = true;
                  console.log(`[代理] HTML使用Content-Type指定的编码: ${detectedEncoding}，长度: ${body.length}`);
                }
              }
            } catch (e) {
              console.error(`[代理] Content-Type编码 ${detectedEncoding} 解码失败:`, e.message);
            }
          }
          
          // 如果所有解码都失败，强制使用UTF-8（即使可能乱码，也要做URL重写）
          if (!success || !body || body.length === 0) {
            console.warn('[代理] 解码失败，强制使用UTF-8进行URL重写，原始buffer长度:', buffer.length);
            // 强制使用UTF-8解码，即使可能乱码
            try {
              body = buffer.toString('utf8');
              if (!body || body.length === 0) {
                // 如果UTF-8也失败，直接返回原始内容
                console.error('[代理] UTF-8解码也失败，直接返回原始内容');
                Object.keys(proxyRes.headers).forEach(key => {
                  if (key !== 'content-length') {
                    res.setHeader(key, proxyRes.headers[key]);
                  }
                });
                res.setHeader('Content-Length', buffer.length);
                res.end(buffer);
                return;
              }
              // 标记为成功，继续处理（即使可能乱码，也要做URL重写）
              success = true;
              console.log('[代理] 强制使用UTF-8，body长度:', body.length, '，将进行URL重写');
            } catch (e) {
              console.error('[代理] 强制UTF-8解码异常:', e.message);
              // 如果异常，直接返回原始内容
              Object.keys(proxyRes.headers).forEach(key => {
                if (key !== 'content-length') {
                  res.setHeader(key, proxyRes.headers[key]);
                }
              });
              res.setHeader('Content-Length', buffer.length);
              res.end(buffer);
              return;
            }
          }
          
          // 确保body是字符串且不为空
          if (!body || typeof body !== 'string' || body.length === 0) {
            console.error('[代理] body无效，直接返回原始内容');
            Object.keys(proxyRes.headers).forEach(key => {
              if (key !== 'content-length') {
                res.setHeader(key, proxyRes.headers[key]);
              }
            });
            res.setHeader('Content-Length', buffer.length);
            res.end(buffer);
            return;
          }
          
          // 只做必要的URL重写
          try {
            const originalLength = body.length;
            
            // 1. 重写绝对URL
            body = body.replace(/https?:\/\/jimeng\.jianying\.com/gi, '/proxy/jimeng');
            
            // 2. 重写相对路径（href, src, action等属性）
            body = body.replace(/(href|src|action|data-src|data-href)=(["'])(\/)(?!proxy\/jimeng)/gi, '$1=$2/proxy/jimeng$3');
            
            // 3. 重写CSS中的url()
            body = body.replace(/url\((["']?)(\/)(?!proxy\/jimeng)/gi, 'url($1/proxy/jimeng$2');
            
            // 4. 重写JavaScript中的URL字符串
            body = body.replace(/(["'])(\/api\/|\/static\/|\/assets\/|\/js\/|\/css\/|\/images\/)/gi, '$1/proxy/jimeng$2');
            
            // 5. 重写fetch/XMLHttpRequest中的URL
            body = body.replace(/(fetch|XMLHttpRequest|axios)\(["'](\/)(?!proxy\/jimeng)/gi, '$1("\/proxy\/jimeng$2');
            
            // 6. 禁用反 iframe 检测
            body = body.replace(/if\s*\(\s*top\s*!==\s*self\s*\)/gi, 'if(false)');
            body = body.replace(/if\s*\(\s*window\.top\s*!==\s*window\.self\s*\)/gi, 'if(false)');
            
            console.log('[代理] URL重写完成，原始长度:', originalLength, '，重写后长度:', body.length);
          } catch (e) {
            console.error('[代理] URL重写失败:', e);
            // 如果重写失败，至少尝试基本的替换
            try {
              body = body.replace(/https?:\/\/jimeng\.jianying\.com/gi, '/proxy/jimeng');
            } catch (e2) {
              console.error('[代理] 基本URL替换也失败:', e2);
            }
          }
          
          // 转换回UTF-8 Buffer
          let modifiedBuffer;
          try {
            modifiedBuffer = Buffer.from(body, 'utf8');
            console.log('[代理] 转换为Buffer成功，长度:', modifiedBuffer.length);
          } catch (e) {
            console.error('[代理] 转换为Buffer失败:', e);
            // 如果转换失败，使用原始buffer
            modifiedBuffer = buffer;
          }
          
          // 设置响应头
          Object.keys(proxyRes.headers).forEach(key => {
            if (key !== 'content-length' && key !== 'content-type') {
              res.setHeader(key, proxyRes.headers[key]);
            }
          });
          res.setHeader('Content-Length', modifiedBuffer.length);
          res.setHeader('Content-Type', contentType.split(';')[0].trim() + '; charset=utf-8');
          res.end(modifiedBuffer);
        } catch (error) {
          console.error('[代理] 处理HTML错误:', error);
          if (!res.headersSent) {
            res.status(500).send('代理处理错误: ' + error.message);
          }
        }
      }
      
      return; // 重要：处理完HTML后返回，不再执行后面的代码
    } else {
      // 非HTML内容（JS、CSS、JSON等）直接传递，不做处理
      // 如果有压缩，需要解压后再传递
      if (decompressStream) {
        const chunks = [];
        decompressStream.on('data', function (chunk) {
          chunks.push(chunk);
        });
        decompressStream.on('end', function () {
          try {
            const buffer = Buffer.concat(chunks);
            // 复制所有响应头（除了content-length，因为解压后长度会变）
            Object.keys(proxyRes.headers).forEach(key => {
              if (key !== 'content-length' && key !== 'content-encoding') {
                res.setHeader(key, proxyRes.headers[key]);
              }
            });
            res.setHeader('Content-Length', buffer.length);
            res.end(buffer);
          } catch (error) {
            console.error('[代理] 处理非HTML内容错误:', error);
            if (!res.headersSent) {
              res.status(500).send('代理处理错误');
            }
          }
        });
        decompressStream.on('error', function (err) {
          console.error('[代理] 解压错误:', err);
          if (!res.headersSent) {
            res.status(500).send('解压错误');
          }
        });
        proxyRes.pipe(decompressStream);
      } else {
        // 没有压缩，直接传递
        // 复制所有响应头
        Object.keys(proxyRes.headers).forEach(key => {
          res.setHeader(key, proxyRes.headers[key]);
        });
        proxyRes.pipe(res);
      }
      return;
    }
    
    proxyRes.on('error', function (err) {
      console.error('[代理] 响应流错误:', err);
      if (!res.headersSent) {
        res.status(500).send('代理错误');
      }
    });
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
// 账号同步API（用于主界面选择账号后，扩展可以获取）
let lastSelectedAccount = null;
app.post('/api/sync-account', (req, res) => {
    try {
        const { account } = req.body;
        if (account) {
            lastSelectedAccount = account;
            console.log(`[Server] 账号已同步: ${account}`);
            res.json({ success: true, account: account });
        } else {
            res.status(400).json({ success: false, error: '账号不能为空' });
        }
    } catch (error) {
        console.error('[Server] 同步账号失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/sync-account', (req, res) => {
    // 扩展可以调用这个API获取主界面选择的账号
    res.json({ success: true, account: lastSelectedAccount });
});

// 会话管理：用于区分不同用户的使用
const activeSessions = new Map(); // sessionId -> {account, startTime, lastActivity}
const RECENT_USAGE_WINDOW = 60000; // 60秒内的使用记录视为可能冲突

app.post('/api/register-session', (req, res) => {
    try {
        const { sessionId, account, startTime } = req.body;
        if (sessionId && account) {
            activeSessions.set(sessionId, {
                account: account,
                startTime: startTime || Date.now(),
                lastActivity: Date.now()
            });
            console.log(`[Server] 会话已注册: ${sessionId} (账号: ${account})`);
            res.json({ success: true, sessionId: sessionId });
        } else {
            res.status(400).json({ success: false, error: '会话ID和账号不能为空' });
        }
    } catch (error) {
        console.error('[Server] 注册会话失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 生成按钮点击记录
app.post('/api/generate-button-clicked', (req, res) => {
    try {
        const { sessionId, account, timestamp } = req.body;
        if (sessionId && account) {
            // 更新会话的最后活动时间
            if (activeSessions.has(sessionId)) {
                activeSessions.get(sessionId).lastActivity = timestamp || Date.now();
                activeSessions.get(sessionId).hasClickedGenerate = true;
                activeSessions.get(sessionId).generateClickTime = timestamp || Date.now();
            }
            console.log(`[Server] 生成按钮点击记录: ${sessionId} (账号: ${account})`);
            res.json({ success: true });
        } else {
            res.status(400).json({ success: false, error: '会话ID和账号不能为空' });
        }
    } catch (error) {
        console.error('[Server] 记录生成按钮点击失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 冲突检测API
app.get('/api/check-conflict', (req, res) => {
    try {
        const { account, points, time } = req.query;
        const currentTime = parseInt(time) || Date.now();
        
        // 检查最近60秒内是否有其他会话也在使用相同账号
        const recentSessions = [];
        for (const [sessionId, sessionData] of activeSessions.entries()) {
            if (sessionData.account === account && 
                (currentTime - sessionData.lastActivity) < RECENT_USAGE_WINDOW) {
                recentSessions.push({
                    sessionId: sessionId,
                    account: sessionData.account,
                    lastActivity: sessionData.lastActivity
                });
            }
        }
        
        if (recentSessions.length > 1) {
            res.json({
                hasConflict: true,
                message: `检测到 ${recentSessions.length} 个活跃会话在使用账号 ${account}，可能存在冲突`
            });
        } else {
            res.json({ hasConflict: false, message: '' });
        }
    } catch (error) {
        console.error('[Server] 冲突检测失败:', error);
        res.json({ hasConflict: false, message: '冲突检测失败' });
    }
});

app.get('/api/accounts', (req, res) => {
  const accounts = readAccounts();
  res.json(accounts);
});

// 创建虚拟账号
app.post('/api/accounts', (req, res) => {
  const { virtualAccount, jimengAccount, notes } = req.body;
  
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
  const { virtualAccount, jimengAccount, notes, status } = req.body;

  const accounts = readAccounts();
  const index = accounts.findIndex(acc => acc.id === id);

  if (index === -1) {
    return res.status(404).json({ error: '账号不存在' });
  }

  if (virtualAccount) accounts[index].virtualAccount = virtualAccount;
  if (jimengAccount !== undefined) accounts[index].jimengAccount = jimengAccount;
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
    const { virtualAccount, points, description, jimengAccount, sessionId, timestamp } = req.body;
  
  // 更新会话活动时间
  if (sessionId && activeSessions.has(sessionId)) {
    activeSessions.get(sessionId).lastActivity = timestamp || Date.now();
  }
  
  // 检查是否有其他会话在同一时间段内也在使用（冲突检测）
  if (sessionId) {
    const currentTime = timestamp || Date.now();
    const recentSessions = [];
    for (const [sid, sessionData] of activeSessions.entries()) {
      if (sessionData.account === virtualAccount && 
          sid !== sessionId &&
          (currentTime - sessionData.lastActivity) < 60000) { // 60秒内
        recentSessions.push({
          sessionId: sid,
          account: sessionData.account,
          lastActivity: sessionData.lastActivity
        });
      }
    }
    
    if (recentSessions.length > 0) {
      console.warn(`[Server] ⚠️ 检测到可能的冲突：账号 ${virtualAccount} 在60秒内有 ${recentSessions.length} 个活跃会话`);
      console.warn(`[Server] ⚠️ 当前记录会话: ${sessionId}, 其他会话: ${recentSessions.map(s => s.sessionId).join(', ')}`);
    }
  }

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

