const API_BASE = 'http://localhost:8080/api';

// 初始化
document.addEventListener('DOMContentLoaded', () => {
    loadAccounts();
    setupEventListeners();
});

// 加载账号列表
async function loadAccounts() {
    try {
        const response = await fetch(`${API_BASE}/accounts`);
        const accounts = await response.json();
        
        const selector = document.getElementById('accountSelector');
        selector.innerHTML = '<option value="">选择虚拟账号...</option>';
        
        accounts.forEach(account => {
            if (account.status === 'active') {
                const option = document.createElement('option');
                option.value = account.virtualAccount;
                option.textContent = account.virtualAccount;
                selector.appendChild(option);
            }
        });
    } catch (error) {
        console.error('加载账号失败:', error);
    }
}

// 设置事件监听
function setupEventListeners() {
    // 管理界面按钮
    document.getElementById('adminBtn').addEventListener('click', () => {
        window.location.href = 'admin.html';
    });

    // 积分统计按钮
    document.getElementById('statsBtn').addEventListener('click', () => {
        showStats();
    });

    // 账号选择变化
    const accountSelector = document.getElementById('accountSelector');
    accountSelector.addEventListener('change', (e) => {
        const virtualAccount = e.target.value;
        const openBtn = document.getElementById('openJimengBtn');
        const accountInfo = document.getElementById('accountInfo');
        const currentAccount = document.getElementById('currentAccount');
        
        if (virtualAccount) {
            openBtn.disabled = false;
            accountInfo.style.display = 'block';
            currentAccount.textContent = virtualAccount;
            console.log('当前使用账号:', virtualAccount);
        } else {
            openBtn.disabled = true;
            accountInfo.style.display = 'none';
        }
    });

    // 打开即梦网站按钮
    document.getElementById('openJimengBtn').addEventListener('click', () => {
        openJimengWebsite();
    });

    // 关闭模态框
    const modal = document.getElementById('statsModal');
    const closeBtn = modal.querySelector('.close');
    closeBtn.addEventListener('click', () => {
        modal.style.display = 'none';
    });

    window.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.style.display = 'none';
        }
    });
}

// 打开即梦网站
function openJimengWebsite() {
    const selector = document.getElementById('accountSelector');
    const virtualAccount = selector.value;
    
    if (!virtualAccount) {
        alert('请先选择一个虚拟账号！');
        return;
    }

    // 在新窗口打开即梦网站
    const jimengUrl = 'https://jimeng.jianying.com/ai-tool/home/?type=image';
    const newWindow = window.open(jimengUrl, '_blank', 'width=1400,height=900');
    
    if (newWindow) {
        console.log(`账号 ${virtualAccount} 打开了即梦网站`);
        
        // 记录打开时间（用于计算使用时长）
        sessionStorage.setItem('jimengStartTime', new Date().toISOString());
        sessionStorage.setItem('currentAccount', virtualAccount);
        
        // 提示用户安装扩展（如果还没有）
        setTimeout(() => {
            // 尝试通过 localStorage 传递账号信息给新窗口
            // 注意：由于跨域限制，这只能在同一域名下工作
            try {
                localStorage.setItem('jimeng_virtual_account', virtualAccount);
            } catch (e) {
                console.log('无法设置localStorage（跨域限制）');
            }
            
            // 显示提示信息
            const tip = document.createElement('div');
            tip.style.cssText = `
                position: fixed;
                top: 20px;
                right: 20px;
                background: #2196F3;
                color: white;
                padding: 15px 20px;
                border-radius: 8px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                z-index: 10000;
                max-width: 350px;
                font-size: 14px;
            `;
            tip.innerHTML = `
                <div style="font-weight: bold; margin-bottom: 8px;">💡 扩展使用提示</div>
                <div>1. 确保已安装浏览器扩展</div>
                <div>2. 在扩展弹出窗口中选择账号: <strong>${virtualAccount}</strong></div>
                <div>3. 扩展会自动监控积分变化</div>
                <button onclick="this.parentElement.remove()" style="margin-top: 10px; padding: 5px 15px; border: none; border-radius: 4px; cursor: pointer; background: white; color: #2196F3;">知道了</button>
            `;
            document.body.appendChild(tip);
            setTimeout(() => tip.remove(), 10000);
        }, 500);
    } else {
        alert('无法打开新窗口，请检查浏览器弹窗设置');
    }
}

// 显示积分统计
async function showStats() {
    const selector = document.getElementById('accountSelector');
    const virtualAccount = selector.value;

    if (!virtualAccount) {
        alert('请先选择一个虚拟账号');
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/accounts/${virtualAccount}/details`);
        const data = await response.json();

        const statsContent = document.getElementById('statsContent');
        statsContent.innerHTML = `
            <div class="stat-item">
                <h3>${data.account.virtualAccount}</h3>
                <p><strong>即梦账号:</strong> ${data.account.jimengAccount || '未绑定'}</p>
                <p><strong>总积分消耗:</strong> <span class="points">${data.totalPoints.toFixed(2)}</span></p>
                <p><strong>使用次数:</strong> ${data.usageCount}</p>
                <p><strong>最后使用:</strong> ${data.lastUsed ? new Date(data.lastUsed).toLocaleString('zh-CN') : '从未使用'}</p>
            </div>
            <div style="margin-top: 20px;">
                <h4>最近使用记录</h4>
                ${data.usage.length > 0 ? `
                    <table style="width: 100%; margin-top: 10px; border-collapse: collapse;">
                        <thead>
                            <tr style="background: #f8f9fa;">
                                <th style="padding: 8px; text-align: left;">时间</th>
                                <th style="padding: 8px; text-align: left;">积分</th>
                                <th style="padding: 8px; text-align: left;">说明</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${data.usage.slice(-10).reverse().map(record => `
                                <tr>
                                    <td style="padding: 8px;">${new Date(record.createdAt).toLocaleString('zh-CN')}</td>
                                    <td style="padding: 8px; color: #dc3545; font-weight: 600;">${record.points}</td>
                                    <td style="padding: 8px;">${record.description || '-'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                ` : '<p style="color: #999; margin-top: 10px;">暂无使用记录</p>'}
            </div>
        `;

        document.getElementById('statsModal').style.display = 'block';
    } catch (error) {
        console.error('加载统计失败:', error);
        alert('加载统计信息失败');
    }
}
