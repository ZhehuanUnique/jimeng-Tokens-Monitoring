// 后台服务脚本
chrome.runtime.onInstalled.addListener(() => {
    console.log('即梦AI工具积分监控扩展已安装');
});

// 监听来自内容脚本和弹出窗口的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'recordUsage') {
        // 处理积分记录请求（异步处理）
        recordUsage(request.data)
            .then(result => {
                sendResponse({ success: true, result: result });
            })
            .catch(error => {
                console.error('记录积分失败:', error);
                sendResponse({ success: false, error: error.message });
            });
        // 返回true表示会异步调用sendResponse
        return true;
    }
    
    if (request.action === 'getAccounts') {
        // 处理获取账号列表请求
        getAccounts()
            .then(accounts => {
                sendResponse({ success: true, accounts: accounts });
            })
            .catch(error => {
                console.error('获取账号列表失败:', error);
                sendResponse({ success: false, error: error.message });
            });
        return true;
    }
    
    if (request.action === 'syncAccountFromMain') {
        // 处理从主界面同步账号的请求
        const account = request.account;
        if (account) {
            chrome.storage.local.set({ currentVirtualAccount: account }, () => {
                console.log('[Background] ✅ 已从主界面同步账号到chrome.storage:', account);
                sendResponse({ success: true, account: account });
            });
        } else {
            sendResponse({ success: false, error: '账号不能为空' });
        }
        return true;
    }
});

// 记录积分使用
async function recordUsage(data) {
    try {
        console.log('[Background] 收到积分记录请求:', data);
        
        const response = await fetch('http://localhost:8080/api/usage', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });
        
        if (response.ok) {
            const result = await response.json();
            console.log('[Background] ✅ 积分记录成功:', result);
            return result;
        } else {
            const errorText = await response.text();
            let error;
            try {
                error = JSON.parse(errorText);
            } catch (e) {
                error = { error: errorText || `HTTP ${response.status}` };
            }
            console.error('[Background] ❌ 记录失败 - 响应状态:', response.status, error);
            throw new Error(error.error || `HTTP ${response.status}: 记录失败`);
        }
    } catch (error) {
        console.error('[Background] ❌ 记录积分异常:', error);
        // 如果是网络错误，提供更友好的错误信息
        if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
            throw new Error('无法连接到服务器 (http://localhost:8080)，请确保服务器正在运行');
        }
        throw error;
    }
}

// 获取账号列表
async function getAccounts() {
    try {
        const response = await fetch('http://localhost:8080/api/accounts');
        if (response.ok) {
            const accounts = await response.json();
            return accounts;
        } else {
            throw new Error('获取账号列表失败');
        }
    } catch (error) {
        console.error('获取账号列表失败:', error);
        throw error;
    }
}

