// 即梦AI工具积分监控 - 内容脚本
(function() {
    'use strict';
    
    const API_BASE = 'http://localhost:8080/api';
    const DEBUG = true; // 开启调试模式
    let currentVirtualAccount = null;
    let lastPoints = null;
    let monitoringInterval = null;
    
    // 从存储中获取当前虚拟账号
    async function getCurrentAccount() {
        try {
            const result = await chrome.storage.local.get(['currentVirtualAccount']);
            return result.currentVirtualAccount || null;
        } catch (e) {
            console.error('获取账号失败:', e);
            return null;
        }
    }
    
    // 获取页面上的积分信息（增强版 - 专门针对即梦网站左下角的积分显示）
    function extractPointsFromPage() {
        if (DEBUG) {
            console.log('[积分提取] 开始搜索页面积分信息...', {
                url: window.location.href,
                readyState: document.readyState
            });
        }
        
        let foundPoints = null;
        
        // 方法0: 专门针对即梦网站左下角的积分显示（优先级最高）
        // 积分在"高级会员"文字的上方，需要精确查找上方位置的数字
        try {
            // 查找包含"高级会员"的元素
            const premiumElements = Array.from(document.querySelectorAll('*')).filter(el => {
                const text = el.textContent || '';
                return text.trim() === '高级会员' || (text.includes('高级会员') && text.length < 20);
            });
            
            if (premiumElements.length > 0) {
                if (DEBUG) {
                    console.log(`[积分提取] 找到 ${premiumElements.length} 个包含"高级会员"的元素`);
                }
                
                // 对于每个"高级会员"元素，查找它上方的数字
                for (let premiumEl of premiumElements) {
                    const premiumRect = premiumEl.getBoundingClientRect();
                    
                    // 检查是否在左下角区域（底部30%，左侧40%）
                    const pageHeight = window.innerHeight || document.documentElement.clientHeight;
                    const pageWidth = window.innerWidth || document.documentElement.clientWidth;
                    const isInBottomLeft = premiumRect.top >= pageHeight * 0.7 && premiumRect.left <= pageWidth * 0.4;
                    
                    // 只处理左下角的"高级会员"元素
                    if (!isInBottomLeft) continue;
                    
                    // 查找页面上所有纯数字的元素
                    const allNumbers = Array.from(document.querySelectorAll('*')).filter(el => {
                        const text = el.textContent?.trim() || '';
                        const num = parseFloat(text);
                        // 只匹配合理的积分值（大于0，小于10万，且是纯数字）
                        return /^\d+\.?\d*$/.test(text) && !isNaN(num) && num > 0 && num < 100000;
                    });
                    
                    // 在"高级会员"上方查找数字（Y坐标更小，且水平位置接近）
                    const candidatesAbove = [];
                    
                    for (let numEl of allNumbers) {
                        const numRect = numEl.getBoundingClientRect();
                        const points = parseFloat(numEl.textContent.trim());
                        
                        // 检查位置：数字应该在"高级会员"的上方
                        const isAbove = numRect.bottom <= premiumRect.top;
                        // 水平位置应该接近（在同一列，允许一定偏移）
                        const horizontalDistance = Math.abs((numRect.left + numRect.right) / 2 - (premiumRect.left + premiumRect.right) / 2);
                        const isAligned = horizontalDistance < 50; // 允许50像素的水平偏移
                        // 垂直距离应该很近（在"高级会员"上方一点点）
                        const verticalDistance = premiumRect.top - numRect.bottom;
                        const isClose = verticalDistance >= 0 && verticalDistance < 100; // 在0-100像素之间
                        
                        if (isAbove && isAligned && isClose) {
                            // 计算权重：距离越近权重越高
                            const weight = 100 - verticalDistance - horizontalDistance / 5;
                            
                            candidatesAbove.push({
                                points: points,
                                weight: weight,
                                element: premiumEl,
                                numberElement: numEl,
                                verticalDistance: verticalDistance,
                                horizontalDistance: horizontalDistance
                            });
                        }
                    }
                    
                    // 如果找到了上方的数字，选择权重最高的（距离最近的）
                    if (candidatesAbove.length > 0) {
                        candidatesAbove.sort((a, b) => {
                            if (Math.abs(b.weight - a.weight) > 0.1) return b.weight - a.weight;
                            // 权重很接近时，选择数值更大的（当前积分）
                            return b.points - a.points;
                        });
                        
                        const bestCandidate = candidatesAbove[0];
                        foundPoints = bestCandidate.points;
                        
                        if (DEBUG) {
                            console.log(`[积分提取] ✅ 方法0-找到"高级会员"上方的积分: ${foundPoints}`, {
                                verticalDistance: bestCandidate.verticalDistance.toFixed(1) + 'px',
                                horizontalDistance: bestCandidate.horizontalDistance.toFixed(1) + 'px',
                                weight: bestCandidate.weight.toFixed(1),
                                candidates: candidatesAbove.map(c => `${c.points}(距${c.verticalDistance.toFixed(0)}px)`).join(', ')
                            });
                        }
                        
                        return foundPoints;
                    }
                }
                
                // 如果上面的方法没找到，尝试在容器内查找
                for (let premiumEl of premiumElements) {
                    const container = premiumEl.parentElement || premiumEl.closest('div');
                    if (!container) continue;
                    
                    const containerText = container.textContent || '';
                    const premiumRect = premiumEl.getBoundingClientRect();
                    
                    // 查找容器内的数字元素
                    const numbersInContainer = Array.from(container.querySelectorAll('*')).filter(el => {
                        const text = el.textContent?.trim() || '';
                        const num = parseFloat(text);
                        return /^\d+\.?\d*$/.test(text) && !isNaN(num) && num > 0 && num < 100000;
                    });
                    
                    for (let numEl of numbersInContainer) {
                        const numRect = numEl.getBoundingClientRect();
                        const points = parseFloat(numEl.textContent.trim());
                        
                        // 检查是否在"高级会员"上方
                        if (numRect.bottom <= premiumRect.top) {
                            const verticalDistance = premiumRect.top - numRect.bottom;
                            const horizontalDistance = Math.abs((numRect.left + numRect.right) / 2 - (premiumRect.left + premiumRect.right) / 2);
                            
                            if (verticalDistance < 100 && horizontalDistance < 50) {
                                foundPoints = points;
                                if (DEBUG) {
                                    console.log(`[积分提取] ✅ 方法0-容器内找到"高级会员"上方的积分: ${foundPoints}`, {
                                        verticalDistance: verticalDistance.toFixed(1) + 'px'
                                    });
                                }
                                return foundPoints;
                            }
                        }
                    }
                }
            }
        } catch (e) {
            if (DEBUG) {
                console.warn('[积分提取] 方法0执行出错:', e);
            }
        }
        
        // 方法1: 直接文本匹配（最可靠）- 从整个页面文本中提取
        const textContent = document.body?.textContent || document.documentElement?.textContent || '';
        const directPatterns = [
            /(?:剩余|可用|当前|我的)?[积積]分[：:：\s]*(\d+\.?\d*)/gi,
            /(\d+\.?\d*)\s*[积積]分/gi,
            /[积積]分\s*[：:：]\s*(\d+\.?\d*)/gi,
        ];
        
        for (let pattern of directPatterns) {
            const matches = Array.from(textContent.matchAll(pattern));
            for (let match of matches) {
                const points = parseFloat(match[1] || match[0]);
                if (!isNaN(points) && points >= 0 && points < 1000000) { // 合理的积分范围
                    foundPoints = points;
                    if (DEBUG) {
                        console.log(`[积分提取] ✅ 方法1-文本匹配找到积分: ${points}`, match[0]);
                    }
                    return foundPoints;
                }
            }
        }
        
        // 方法3: DOM元素搜索（查找特定的类名、ID或属性）
        const selectors = [
            '[class*="point"]',
            '[class*="integral"]',
            '[class*="score"]',
            '[class*="credit"]',
            '[id*="point"]',
            '[id*="integral"]',
            '[class*="余额"]',
            '[class*="剩余"]',
        ];
        
        for (let selector of selectors) {
            try {
                const elements = document.querySelectorAll(selector);
                for (let el of elements) {
                    const text = el.textContent?.trim() || '';
                    const numMatch = text.match(/(\d+\.?\d*)/);
                    if (numMatch) {
                        const points = parseFloat(numMatch[1]);
                        if (!isNaN(points) && points >= 0 && points < 1000000) {
                            // 检查是否包含积分相关文字
                            const nearbyText = (el.textContent || '') + ' ' + 
                                (el.parentElement?.textContent || '') + ' ' +
                                (el.previousElementSibling?.textContent || '') + ' ' +
                                (el.nextElementSibling?.textContent || '');
                            
                            if (nearbyText.includes('积分') || nearbyText.includes('积分')) {
                                foundPoints = points;
                                if (DEBUG) {
                                    console.log(`[积分提取] ✅ 方法2-DOM选择器找到积分: ${points}`, el);
                                }
                                return foundPoints;
                            }
                        }
                    }
                }
            } catch (e) {
                // 忽略选择器错误
            }
        }
        
        // 方法4: 查找数字元素，检查上下文
        const numberElements = document.querySelectorAll('span, div, p, td, th, strong, b, em');
        for (let element of numberElements) {
            const text = element.textContent?.trim() || '';
            // 只处理简短文本（避免匹配到长文本中的数字）
            if (text.length > 0 && text.length < 50) {
                const numMatch = text.match(/^(\d+\.?\d*)$/);
                if (numMatch) {
                    const points = parseFloat(numMatch[1]);
                    if (!isNaN(points) && points >= 0 && points < 1000000) {
                        // 检查周围文本
                        const context = [
                            element.previousElementSibling?.textContent || '',
                            element.nextElementSibling?.textContent || '',
                            element.parentElement?.textContent || '',
                            element.textContent || ''
                        ].join(' ');
                        
                        if (context.includes('积分') || context.includes('积分') || 
                            context.includes('剩余') || context.includes('可用') ||
                            context.includes('高级会员')) {
                            foundPoints = points;
                            if (DEBUG) {
                                console.log(`[积分提取] ✅ 方法3-上下文查找找到积分: ${points}`, element, context.substring(0, 50));
                            }
                            return foundPoints;
                        }
                    }
                }
            }
        }
        
        // 方法5: 查找所有包含"积分"的元素，提取其中的数字
        const elementsWithPoints = Array.from(document.querySelectorAll('*')).filter(el => {
            const text = el.textContent || '';
            return text.includes('积分') || text.includes('积分');
        });
        
        for (let el of elementsWithPoints) {
            const text = el.textContent || '';
            const matches = Array.from(text.matchAll(/(\d+\.?\d*)/g));
            for (let match of matches) {
                const points = parseFloat(match[1]);
                if (!isNaN(points) && points >= 0 && points < 1000000) {
                    // 检查数字是否在"积分"附近
                    const matchIndex = text.indexOf(match[0]);
                    const pointsIndex = text.indexOf('积分') !== -1 ? text.indexOf('积分') : text.indexOf('积分');
                    if (pointsIndex !== -1) {
                        const distance = Math.abs(matchIndex - pointsIndex);
                        
                        if (distance < 50) { // 在50个字符内
                            foundPoints = points;
                            if (DEBUG) {
                                console.log(`[积分提取] ✅ 方法4-附近查找找到积分: ${points}`, el);
                            }
                            return foundPoints;
                        }
                    }
                }
            }
        }
        
        if (foundPoints === null && DEBUG) {
            console.warn('[积分提取] ❌ 所有方法都未找到积分信息');
            console.log('[积分提取] 页面内容预览:', textContent.substring(0, 500));
            
            // 列出所有包含数字的元素（用于调试）
            const allNumbers = Array.from(document.querySelectorAll('*')).filter(el => {
                const text = el.textContent?.trim() || '';
                return /^\d+\.?\d*$/.test(text) && parseFloat(text) < 1000000;
            }).slice(0, 10);
            
            if (allNumbers.length > 0) {
                console.log('[积分提取] 找到的数字元素（前10个）:', allNumbers.map(el => ({
                    text: el.textContent,
                    tag: el.tagName,
                    class: el.className,
                    id: el.id
                })));
            }
        }
        
        return foundPoints;
    }
    
    // 监控积分变化
    function startMonitoring() {
        if (monitoringInterval) {
            clearInterval(monitoringInterval);
        }
        
        monitoringInterval = setInterval(async () => {
            const points = extractPointsFromPage();
            const account = await getCurrentAccount();
            
            if (!account) {
                // 调试信息：没有选择账号时不记录日志
                return;
            }
            
            // 首次获取积分，只记录不判断变化
            if (lastPoints === null && points !== null) {
                console.log(`[积分监控] 初始化积分: ${points} (账号: ${account})`);
                lastPoints = points;
                return;
            }
            
            if (points !== null) {
                if (lastPoints !== null && points < lastPoints) {
                    // 积分减少了，记录使用
                    const usedPoints = lastPoints - points;
                    console.log(`[积分监控] 检测到积分减少: ${lastPoints} → ${points} (减少 ${usedPoints})`);
                    await recordUsage(account, usedPoints, '自动记录');
                } else if (lastPoints !== null && points > lastPoints) {
                    // 积分增加了（可能是充值或其他原因）
                    console.log(`[积分监控] 检测到积分增加: ${lastPoints} → ${points} (增加 ${points - lastPoints})`);
                } else if (lastPoints !== null && points === lastPoints) {
                    // 积分没变化（正常情况，每5秒检查一次）
                    if (DEBUG) {
                        console.log(`[积分监控] 积分未变化: ${points}`);
                    }
                }
                lastPoints = points;
            } else if (lastPoints !== null) {
                // 之前有积分但现在找不到了，可能是页面结构变化
                console.warn(`[积分监控] 无法获取积分信息，请检查页面结构`);
            }
        }, 5000); // 每5秒检查一次
    }
    
    // 记录积分使用（通过background script避免CSP限制）
    async function recordUsage(virtualAccount, points, description) {
        try {
            console.log(`[积分记录] 开始记录积分使用: 账号=${virtualAccount}, 积分=${points}`);
            
            // 通过消息传递给background script，避免页面CSP限制
            chrome.runtime.sendMessage({
                action: 'recordUsage',
                data: {
                    virtualAccount: virtualAccount,
                    points: points,
                    description: description || '自动记录',
                    jimengAccount: ''
                }
            }, (response) => {
                // 检查Chrome运行时错误
                if (chrome.runtime.lastError) {
                    console.error('[积分记录] Chrome运行时错误:', chrome.runtime.lastError.message);
                    return;
                }
                
                if (response && response.success) {
                    console.log(`✅ [积分记录] 成功记录积分使用: ${points} 积分`, response.result);
                    // 显示通知
                    showNotification(`已记录 ${points} 积分使用`);
                } else {
                    const errorMsg = response?.error || '未知错误';
                    console.error(`❌ [积分记录] 记录失败: ${errorMsg}`, response);
                    showNotification(`记录失败: ${errorMsg}`, 'error');
                }
            });
        } catch (error) {
            console.error('[积分记录] 异常:', error);
            showNotification(`记录异常: ${error.message}`, 'error');
        }
    }
    
    // 显示通知
    function showNotification(message, type = 'success') {
        // 创建通知元素
        const notification = document.createElement('div');
        const bgColor = type === 'error' ? '#f44336' : '#4CAF50';
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: ${bgColor};
            color: white;
            padding: 15px 20px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.2);
            z-index: 999999;
            font-size: 14px;
            animation: slideIn 0.3s ease-out;
            max-width: 350px;
            word-wrap: break-word;
        `;
        notification.textContent = message;
        
        // 添加动画样式
        if (!document.getElementById('extension-styles')) {
            const style = document.createElement('style');
            style.id = 'extension-styles';
            style.textContent = `
                @keyframes slideIn {
                    from {
                        transform: translateX(100%);
                        opacity: 0;
                    }
                    to {
                        transform: translateX(0);
                        opacity: 1;
                    }
                }
            `;
            document.head.appendChild(style);
        }
        
        document.body.appendChild(notification);
        
        // 3秒后自动移除
        setTimeout(() => {
            notification.style.animation = 'slideIn 0.3s ease-out reverse';
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }
    
    // 初始化
    async function init() {
        console.log('[积分监控扩展] 内容脚本已加载', {
            url: window.location.href,
            timestamp: new Date().toISOString()
        });
        
        // 尝试从 localStorage 获取账号（如果主页面设置了）
        try {
            const storedAccount = localStorage.getItem('jimeng_virtual_account');
            if (storedAccount && !currentVirtualAccount) {
                // 如果localStorage中有账号且当前没有选择，尝试设置
                await chrome.storage.local.set({ currentVirtualAccount: storedAccount });
                console.log('[积分监控扩展] 从localStorage恢复账号:', storedAccount);
            }
        } catch (e) {
            // 跨域限制，忽略
        }
        
        currentVirtualAccount = await getCurrentAccount();
        
        if (currentVirtualAccount) {
            console.log(`[积分监控扩展] 当前监控账号: ${currentVirtualAccount}`);
            // 等待页面加载完成
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => {
                    setTimeout(() => {
                        lastPoints = extractPointsFromPage();
                        if (lastPoints !== null) {
                            console.log(`[积分监控扩展] 已开始监控，初始积分: ${lastPoints}`);
                        } else {
                            console.warn('[积分监控扩展] 无法获取初始积分，可能需要刷新页面');
                        }
                        startMonitoring();
                    }, 2000);
                });
            } else {
                setTimeout(() => {
                    lastPoints = extractPointsFromPage();
                    if (lastPoints !== null) {
                        console.log(`[积分监控扩展] 已开始监控，初始积分: ${lastPoints}`);
                    } else {
                        console.warn('[积分监控扩展] 无法获取初始积分，可能需要刷新页面');
                    }
                    startMonitoring();
                }, 2000);
            }
        } else {
            console.log('[积分监控扩展] 未选择账号，请在扩展弹出窗口中选择账号');
        }
        
        // 监听账号变化
        chrome.storage.onChanged.addListener((changes, namespace) => {
            if (changes.currentVirtualAccount) {
                currentVirtualAccount = changes.currentVirtualAccount.newValue;
                if (currentVirtualAccount) {
                    console.log(`[积分监控扩展] 账号已切换为: ${currentVirtualAccount}`);
                    lastPoints = extractPointsFromPage();
                    if (lastPoints !== null) {
                        console.log(`[积分监控扩展] 重新开始监控，当前积分: ${lastPoints}`);
                    }
                    startMonitoring();
                } else {
                    console.log('[积分监控扩展] 已停止监控（账号已清除）');
                    if (monitoringInterval) {
                        clearInterval(monitoringInterval);
                        monitoringInterval = null;
                    }
                    lastPoints = null;
                }
            }
        });
        
        // 监听来自popup的消息
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (request.action === 'accountChanged') {
                currentVirtualAccount = request.account;
                if (currentVirtualAccount) {
                    console.log(`[积分监控扩展] 收到账号变更消息: ${currentVirtualAccount}`);
                    lastPoints = extractPointsFromPage();
                    startMonitoring();
                }
                sendResponse({ success: true });
            }
            return true;
        });
    }
    
    // 页面加载完成后初始化
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    
    // 监听页面变化（SPA应用和DOM变化）
    let lastUrl = location.href;
    let urlCheckInterval = null;
    
    // 定期检查URL变化（适用于SPA应用）
    function startUrlMonitor() {
        if (urlCheckInterval) {
            clearInterval(urlCheckInterval);
        }
        urlCheckInterval = setInterval(async () => {
            const currentUrl = location.href;
            if (currentUrl !== lastUrl) {
                if (DEBUG) {
                    console.log('[积分监控扩展] 检测到页面跳转:', lastUrl, '→', currentUrl);
                }
                
                // 页面跳转前，先检查是否有积分变化需要记录
                if (lastPoints !== null && currentVirtualAccount) {
                    const finalPoints = extractPointsFromPage();
                    if (finalPoints !== null && finalPoints !== lastPoints) {
                        if (finalPoints < lastPoints) {
                            const usedPoints = lastPoints - finalPoints;
                            console.log(`[积分监控扩展] 页面跳转前检测到积分变化: ${lastPoints} → ${finalPoints} (减少 ${usedPoints})`);
                            await recordUsage(currentVirtualAccount, usedPoints, '自动记录（页面跳转前）');
                        }
                    }
                }
                
                lastUrl = currentUrl;
                // 页面跳转后重新初始化
                setTimeout(() => {
                    lastPoints = null;
                    init();
                }, 2000);
            }
        }, 1000);
    }
    
    // 监听DOM变化（积分可能动态更新）
    const domObserver = new MutationObserver(async (mutations) => {
        // 只在有账号时才处理DOM变化
        if (currentVirtualAccount) {
            // 检查是否有文本变化（可能包含积分更新）
            const hasTextChanges = mutations.some(mutation => {
                if (mutation.type === 'childList' || mutation.type === 'characterData') {
                    const target = mutation.target;
                    const text = target.textContent || '';
                    return text.includes('积分') || text.includes('积分') || text.includes('高级会员') || /^\d+\.?\d*$/.test(text.trim());
                }
                return false;
            });
            
            if (hasTextChanges) {
                // DOM变化后延迟检查积分（避免频繁检查）
                setTimeout(async () => {
                    const newPoints = extractPointsFromPage();
                    if (newPoints !== null && lastPoints !== null && newPoints !== lastPoints) {
                        console.log('[积分监控扩展] DOM变化后检测到积分变化:', lastPoints, '→', newPoints);
                        
                        // 如果积分减少，立即记录
                        if (newPoints < lastPoints) {
                            const usedPoints = lastPoints - newPoints;
                            console.log(`[积分监控扩展] DOM变化导致积分减少: ${lastPoints} → ${newPoints} (减少 ${usedPoints})`);
                            await recordUsage(currentVirtualAccount, usedPoints, '自动记录');
                        }
                        
                        lastPoints = newPoints;
                    } else if (newPoints !== null && lastPoints === null) {
                        lastPoints = newPoints;
                        if (DEBUG) {
                            console.log('[积分监控扩展] DOM变化后首次获取积分:', newPoints);
                        }
                    }
                }, 500);
            }
        }
    });
    
    // 开始监听DOM变化
    domObserver.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true
    });
    
    // 开始监听URL变化
    startUrlMonitor();
    
    // 页面卸载时清理
    window.addEventListener('beforeunload', () => {
        if (urlCheckInterval) {
            clearInterval(urlCheckInterval);
        }
        domObserver.disconnect();
    });
    
})();

