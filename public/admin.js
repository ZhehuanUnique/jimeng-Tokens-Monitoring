const API_BASE = 'http://localhost:8080/api';

// 初始化
document.addEventListener('DOMContentLoaded', () => {
    loadAccounts();
    loadUsage();
    setupEventListeners();
});

// 设置事件监听
function setupEventListeners() {
    // 创建账号按钮
    document.getElementById('addAccountBtn').addEventListener('click', () => {
        openAccountModal();
    });

    // 记录积分使用按钮
    document.getElementById('addUsageBtn').addEventListener('click', () => {
        openUsageModal();
    });

    // 账号表单提交
    document.getElementById('accountForm').addEventListener('submit', handleAccountSubmit);

    // 积分使用表单提交
    document.getElementById('usageForm').addEventListener('submit', handleUsageSubmit);

    // 筛选账号
    document.getElementById('filterAccount').addEventListener('change', (e) => {
        loadUsage(e.target.value);
    });

    // 关闭模态框
    setupModalClose();

}

// 设置模态框关闭
function setupModalClose() {
    const modals = document.querySelectorAll('.modal');
    modals.forEach(modal => {
        const closeBtn = modal.querySelector('.close');
        closeBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });
    });

    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) {
            e.target.style.display = 'none';
        }
    });
}

// 加载账号列表
async function loadAccounts() {
    try {
        const response = await fetch(`${API_BASE}/stats`);
        const stats = await response.json();

        const tbody = document.getElementById('accountsTableBody');
        tbody.innerHTML = '';

        stats.forEach(stat => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${stat.virtualAccount}</td>
                <td>${stat.jimengAccount || '-'}</td>
                <td class="points-positive">${stat.totalPoints.toFixed(2)}</td>
                <td>${stat.usageCount}</td>
                <td><span class="status-badge status-${stat.status}">${stat.status === 'active' ? '启用' : '禁用'}</span></td>
                <td>${stat.notes || '-'}</td>
                <td>
                    <button class="btn btn-primary btn-small" onclick="editAccount('${stat.id}')">编辑</button>
                    <button class="btn btn-danger btn-small" onclick="deleteAccount('${stat.id}')">删除</button>
                </td>
            `;
            tbody.appendChild(row);
        });

        // 更新筛选器和积分记录表单的账号列表
        updateAccountSelectors(stats);
    } catch (error) {
        console.error('加载账号失败:', error);
    }
}

// 更新账号选择器
function updateAccountSelectors(accounts) {
    const filterSelect = document.getElementById('filterAccount');
    const usageSelect = document.getElementById('usageVirtualAccount');

    // 更新筛选器
    filterSelect.innerHTML = '<option value="">全部账号</option>';
    accounts.forEach(account => {
        const option = document.createElement('option');
        option.value = account.virtualAccount;
        option.textContent = account.virtualAccount;
        filterSelect.appendChild(option);
    });

    // 更新积分记录表单
    usageSelect.innerHTML = '<option value="">请选择...</option>';
    accounts.forEach(account => {
        if (account.status === 'active') {
            const option = document.createElement('option');
            option.value = account.virtualAccount;
            option.textContent = account.virtualAccount;
            usageSelect.appendChild(option);
        }
    });
}

// 加载积分使用记录
async function loadUsage(virtualAccount = '') {
    try {
        const url = virtualAccount 
            ? `${API_BASE}/usage?virtualAccount=${encodeURIComponent(virtualAccount)}`
            : `${API_BASE}/usage`;
        const response = await fetch(url);
        const usage = await response.json();

        const tbody = document.getElementById('usageTableBody');
        tbody.innerHTML = '';

        if (usage.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: #999;">暂无记录</td></tr>';
            return;
        }

        usage.reverse().forEach(record => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${new Date(record.createdAt).toLocaleString('zh-CN')}</td>
                <td>${record.virtualAccount}</td>
                <td>${record.jimengAccount || '-'}</td>
                <td class="points-positive">${record.points}</td>
                <td>${record.description || '-'}</td>
                <td>
                    <button class="btn btn-danger btn-small" onclick="deleteUsage('${record.id}')">删除</button>
                </td>
            `;
            tbody.appendChild(row);
        });
    } catch (error) {
        console.error('加载使用记录失败:', error);
    }
}

// 打开账号模态框
function openAccountModal(accountId = null) {
    const modal = document.getElementById('accountModal');
    const form = document.getElementById('accountForm');
    const title = document.getElementById('accountModalTitle');

    form.reset();
    document.getElementById('accountId').value = '';

    if (accountId) {
        title.textContent = '编辑账号';
        loadAccountData(accountId);
    } else {
        title.textContent = '创建虚拟账号';
    }

    modal.style.display = 'block';
}

// 加载账号数据
async function loadAccountData(accountId) {
    try {
        const response = await fetch(`${API_BASE}/accounts`);
        const accounts = await response.json();
        const account = accounts.find(acc => acc.id === accountId);

        if (account) {
            document.getElementById('accountId').value = account.id;
            document.getElementById('virtualAccount').value = account.virtualAccount;
            // 即梦账号已改为链接，不再需要设置值
            document.getElementById('notes').value = account.notes || '';
            document.getElementById('status').value = account.status;
        }
    } catch (error) {
        console.error('加载账号数据失败:', error);
    }
}

// 关闭账号模态框
function closeAccountModal() {
    document.getElementById('accountModal').style.display = 'none';
}

// 处理账号表单提交
async function handleAccountSubmit(e) {
    e.preventDefault();

    const accountId = document.getElementById('accountId').value;
    const data = {
        virtualAccount: document.getElementById('virtualAccount').value,
        jimengAccount: '', // 即梦账号已改为链接，不再需要输入
        notes: document.getElementById('notes').value,
        status: document.getElementById('status').value
    };

    try {
        let response;
        if (accountId) {
            response = await fetch(`${API_BASE}/accounts/${accountId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        } else {
            response = await fetch(`${API_BASE}/accounts`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        }

        if (response.ok) {
            closeAccountModal();
            loadAccounts();
            alert('保存成功');
        } else {
            const error = await response.json();
            alert('保存失败: ' + error.error);
        }
    } catch (error) {
        console.error('保存账号失败:', error);
        alert('保存失败');
    }
}

// 编辑账号
function editAccount(accountId) {
    openAccountModal(accountId);
}

// 删除账号
async function deleteAccount(accountId) {
    if (!confirm('确定要删除这个账号吗？')) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/accounts/${accountId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            loadAccounts();
            alert('删除成功');
        } else {
            alert('删除失败');
        }
    } catch (error) {
        console.error('删除账号失败:', error);
        alert('删除失败');
    }
}

// 打开积分使用模态框
function openUsageModal() {
    const modal = document.getElementById('usageModal');
    const form = document.getElementById('usageForm');
    form.reset();
    modal.style.display = 'block';
}

// 关闭积分使用模态框
function closeUsageModal() {
    document.getElementById('usageModal').style.display = 'none';
}

// 处理积分使用表单提交
async function handleUsageSubmit(e) {
    e.preventDefault();

    const data = {
        virtualAccount: document.getElementById('usageVirtualAccount').value,
        points: document.getElementById('usagePoints').value,
        jimengAccount: document.getElementById('usageJimengAccount').value,
        description: document.getElementById('usageDescription').value
    };

    try {
        const response = await fetch(`${API_BASE}/usage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        if (response.ok) {
            closeUsageModal();
            loadUsage(document.getElementById('filterAccount').value);
            alert('记录成功');
        } else {
            const error = await response.json();
            alert('记录失败: ' + error.error);
        }
    } catch (error) {
        console.error('记录积分使用失败:', error);
        alert('记录失败');
    }
}

// 删除积分使用记录
async function deleteUsage(usageId) {
    if (!confirm('确定要删除这条记录吗？')) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/usage/${usageId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            loadUsage(document.getElementById('filterAccount').value);
            alert('删除成功');
        } else {
            const error = await response.json();
            alert('删除失败: ' + error.error);
        }
    } catch (error) {
        console.error('删除记录失败:', error);
        alert('删除失败');
    }
}

