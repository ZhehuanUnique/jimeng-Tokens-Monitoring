// 弹出窗口脚本

// 加载账号列表（通过background script，统一处理，避免CSP限制）
async function loadAccounts() {
    try {
        // 通过消息传递给background script获取账号列表
        chrome.runtime.sendMessage({ action: 'getAccounts' }, async (response) => {
            if (response && response.success) {
                const accounts = response.accounts;
                
                const select = document.getElementById('accountSelect');
                select.innerHTML = '<option value="">请选择虚拟账号...</option>';
                
                accounts.forEach(account => {
                    if (account.status === 'active') {
                        const option = document.createElement('option');
                        option.value = account.virtualAccount;
                        option.textContent = account.virtualAccount;
                        select.appendChild(option);
                    }
                });
                
                // 加载当前选中的账号
                const current = await chrome.storage.local.get(['currentVirtualAccount']);
                if (current.currentVirtualAccount) {
                    select.value = current.currentVirtualAccount;
                    updateStatus(current.currentVirtualAccount);
                }
                
                document.getElementById('loading').style.display = 'none';
                document.getElementById('content').style.display = 'block';
            } else {
                document.getElementById('loading').textContent = '无法连接到服务器';
                console.error('加载账号失败:', response?.error || '未知错误');
            }
        });
    } catch (error) {
        document.getElementById('loading').textContent = '无法连接到服务器';
        console.error('加载账号失败:', error);
    }
}

// 更新状态显示
function updateStatus(account) {
    const statusDiv = document.getElementById('status');
    if (account) {
        statusDiv.textContent = `正在监控: ${account}`;
        statusDiv.className = 'status active';
        statusDiv.style.display = 'block';
    } else {
        statusDiv.textContent = '未选择账号';
        statusDiv.className = 'status inactive';
        statusDiv.style.display = 'block';
    }
}

// 账号选择变化
document.getElementById('accountSelect').addEventListener('change', async (e) => {
    const account = e.target.value;
    if (account) {
        await chrome.storage.local.set({ currentVirtualAccount: account });
        updateStatus(account);
        
        // 通知当前标签页更新
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url && tab.url.includes('jimeng.jianying.com')) {
            chrome.tabs.sendMessage(tab.id, { action: 'accountChanged', account: account });
        }
    } else {
        await chrome.storage.local.remove(['currentVirtualAccount']);
        updateStatus(null);
    }
});

// 打开管理界面
document.getElementById('openAdminBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'http://localhost:8080/admin.html' });
});

// 初始化
loadAccounts();

