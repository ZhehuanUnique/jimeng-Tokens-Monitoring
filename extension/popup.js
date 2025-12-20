// 弹出窗口脚本

// 加载账号列表（通过background script，统一处理，避免CSP限制）
async function loadAccounts() {
    try {
        // 先检查服务器是否有主界面选择的账号
        try {
            const syncResponse = await fetch('http://localhost:8080/api/sync-account');
            if (syncResponse.ok) {
                const syncData = await syncResponse.json();
                if (syncData.success && syncData.account) {
                    console.log('[扩展Popup] 检测到主界面选择的账号:', syncData.account);
                    // 同步到chrome.storage
                    await chrome.storage.local.set({ currentVirtualAccount: syncData.account });
                    console.log('[扩展Popup] ✅ 已从主界面同步账号到chrome.storage:', syncData.account);
                }
            }
        } catch (e) {
            console.log('[扩展Popup] 无法从服务器获取账号（服务器可能未运行）');
        }
        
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
                console.log('[扩展Popup] 加载账号列表，当前chrome.storage中的账号:', current.currentVirtualAccount);
                if (current.currentVirtualAccount) {
                    select.value = current.currentVirtualAccount;
                    updateStatus(current.currentVirtualAccount);
                    console.log('[扩展Popup] 已设置下拉框值为:', current.currentVirtualAccount);
                } else {
                    console.log('[扩展Popup] chrome.storage中没有账号，下拉框保持默认值');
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
    console.log(`[扩展Popup] 🔄 下拉框值变化: ${account}`);
    
    if (account) {
        console.log(`[扩展Popup] 🔄 用户选择账号: ${account}`);
        
        // 先读取当前值，确认变化
        const before = await chrome.storage.local.get(['currentVirtualAccount']);
        console.log(`[扩展Popup] 保存前，chrome.storage中的账号: ${before.currentVirtualAccount}`);
        
        // 保存到chrome.storage（这会触发chrome.storage.onChanged事件）
        try {
            await chrome.storage.local.set({ currentVirtualAccount: account });
            console.log(`[扩展Popup] ✅ 已调用chrome.storage.local.set，账号: ${account}`);
        } catch (e) {
            console.error(`[扩展Popup] ❌ 保存失败:`, e);
            alert('保存账号失败: ' + e.message);
            return;
        }
        
        // 立即验证保存是否成功
        const verify = await chrome.storage.local.get(['currentVirtualAccount']);
        console.log(`[扩展Popup] 验证结果: chrome.storage中的账号 = ${verify.currentVirtualAccount}`);
        
        if (verify.currentVirtualAccount === account) {
            console.log(`[扩展Popup] ✅ 验证成功！chrome.storage中的账号: ${verify.currentVirtualAccount}`);
        } else {
            console.error(`[扩展Popup] ❌ 验证失败！期望: ${account}, 实际: ${verify.currentVirtualAccount}`);
            alert(`账号保存失败！期望: ${account}, 实际: ${verify.currentVirtualAccount}`);
            return;
        }
        
        updateStatus(account);
        
        // 通知所有即梦相关的标签页更新
        const tabs = await chrome.tabs.query({});
        let notifiedCount = 0;
        for (const tab of tabs) {
            if (tab.url && (tab.url.includes('jimeng.jianying.com') || tab.url.includes('localhost:8080/proxy/jimeng'))) {
                try {
                    await chrome.tabs.sendMessage(tab.id, { action: 'accountChanged', account: account });
                    console.log(`[扩展Popup] ✅ 已通知标签页 ${tab.id} 更新账号为: ${account}`);
                    notifiedCount++;
                } catch (e) {
                    // 忽略无法发送消息的标签页（可能是权限问题或content script未加载）
                    console.log(`[扩展Popup] ⚠️ 无法通知标签页 ${tab.id}:`, e.message);
                }
            }
        }
        
        if (notifiedCount === 0) {
            console.log(`[扩展Popup] ⚠️ 没有找到可通知的标签页，请刷新即梦网站页面`);
        } else {
            console.log(`[扩展Popup] ✅ 已通知 ${notifiedCount} 个标签页更新账号`);
        }
    } else {
        console.log(`[扩展Popup] 用户清空账号选择`);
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

