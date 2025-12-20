// 即梦AI工具积分监控 - 内容脚本
(function() {
    'use strict';
    
    const API_BASE = 'http://localhost:8080/api';
    const DEBUG = true; // 开启调试模式
    let currentVirtualAccount = null;
    let lastPoints = null;
    let monitoringInterval = null;
    
    // 防重复记录机制：记录最近一次记录的积分和时间
    let lastRecordedUsage = {
        points: null,
        timestamp: 0,
        account: null
    };
    const RECORD_DEBOUNCE_TIME = 10000; // 10秒内相同的积分变化只记录一次
    
    // 生成按钮点击检测：只有点击生成/提交按钮后才记录积分变化
    let hasClickedGenerateButton = false; // 是否点击了生成按钮
    let generateButtonClickTime = 0; // 生成按钮点击时间
    const GENERATE_BUTTON_CLICK_WINDOW = 1000; // 生成按钮点击后1秒内的积分变化才记录
    let fastCheckInterval = null; // 快速检查间隔（用于视频生成等立即扣分的情况）
    let normalCheckInterval = null; // 正常检查间隔（用于图片生成等延迟扣分的情况）
    
    // 会话管理：用于区分不同用户的使用
    const sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const sessionStartTime = Date.now();
    let lastUserActivity = Date.now(); // 最后用户活动时间
    let isUserActive = true; // 用户是否活跃（有鼠标/键盘操作）
    
    // 从存储中获取当前虚拟账号
    async function getCurrentAccount() {
        try {
            const result = await chrome.storage.local.get(['currentVirtualAccount']);
            const account = result.currentVirtualAccount || null;
            if (account) {
                console.log(`[getCurrentAccount] 从chrome.storage获取账号: ${account}`);
            } else {
                console.log(`[getCurrentAccount] chrome.storage中没有账号`);
            }
            return account;
        } catch (e) {
            console.error('[getCurrentAccount] 获取账号失败:', e);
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
        // 积分在"高级会员"或"开会员"文字的上方，需要精确查找上方位置的数字
        try {
            // 查找包含"高级会员"或"开会员"的元素
            const premiumElements = Array.from(document.querySelectorAll('*')).filter(el => {
                const text = el.textContent || '';
                return text.trim() === '高级会员' || 
                       text.trim() === '开会员' ||
                       text.trim().includes('开会员') ||
                       (text.includes('高级会员') && text.length < 20) ||
                       (text.includes('会员') && text.length < 20 && (text.includes('开') || text.includes('高级')));
            });
            
            if (premiumElements.length > 0) {
                if (DEBUG) {
                    console.log(`[积分提取] 找到 ${premiumElements.length} 个包含"高级会员"或"开会员"的元素`);
                }
                
                // 对于每个"高级会员"或"开会员"元素，查找它上方的数字
                for (let premiumEl of premiumElements) {
                    const premiumRect = premiumEl.getBoundingClientRect();
                    const premiumText = (premiumEl.textContent || '').trim();
                    
                    // 检查是否在左下角区域（底部30%，左侧40%）
                    const pageHeight = window.innerHeight || document.documentElement.clientHeight;
                    const pageWidth = window.innerWidth || document.documentElement.clientWidth;
                    const isInBottomLeft = premiumRect.top >= pageHeight * 0.7 && premiumRect.left <= pageWidth * 0.4;
                    
                    // 只处理左下角的"高级会员"或"开会员"元素
                    if (!isInBottomLeft) continue;
                    
                    // 如果是"开会员"，可能需要特殊处理（通常显示的是需要的积分数量，而不是当前积分）
                    const isKaiHuiYuan = premiumText.includes('开会员') || premiumText.includes('开');
                    if (isKaiHuiYuan && DEBUG) {
                        console.log(`[积分提取] ⚠️ 检测到"开会员"文本，可能无法获取当前积分，将尝试查找其他位置的积分信息`);
                    }
                    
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
                        
                        // 如果是"开会员"且找到的数字很大，可能是需要的积分数量而不是当前积分
                        // 这种情况下，继续尝试其他方法查找当前积分
                        if (isKaiHuiYuan && foundPoints > 100) {
                            if (DEBUG) {
                                console.log(`[积分提取] ⚠️ "开会员"上方找到的数字 ${foundPoints} 可能不是当前积分，继续尝试其他方法`);
                            }
                            // 不立即返回，继续尝试其他方法
                            foundPoints = null;
                            continue;
                        }
                        
                        if (DEBUG) {
                            const label = isKaiHuiYuan ? '开会员' : '高级会员';
                            console.log(`[积分提取] ✅ 方法0-找到"${label}"上方的积分: ${foundPoints}`, {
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
        
        // 如果所有方法都失败，检查是否是"开会员"的情况
        if (foundPoints === null) {
            // 检查左下角是否有"开会员"文本
            const pageHeight = window.innerHeight || document.documentElement.clientHeight;
            const pageWidth = window.innerWidth || document.documentElement.clientWidth;
            const bottomLeftElements = Array.from(document.querySelectorAll('*')).filter(el => {
                const rect = el.getBoundingClientRect();
                const isInBottomLeft = rect.top >= pageHeight * 0.7 && rect.left <= pageWidth * 0.4;
                const text = (el.textContent || '').trim();
                return isInBottomLeft && (text.includes('开会员') || (text.includes('会员') && text.includes('开')));
            });
            
            if (bottomLeftElements.length > 0) {
                console.warn('[积分提取] ⚠️ 检测到"开会员"文本，当前可能无法获取积分信息');
                console.warn('[积分提取] 💡 提示：当显示"开会员"时，通常表示积分不足或需要开通会员，无法获取当前积分值');
                console.warn('[积分提取] 💡 建议：刷新页面或等待页面更新后再试');
            } else if (DEBUG) {
                console.warn('[积分提取] ❌ 所有方法都未找到积分信息');
            }
            
            if (DEBUG) {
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
        }
        
        return foundPoints;
    }
    
    // 监控积分变化
    function startMonitoring() {
        if (monitoringInterval) {
            clearInterval(monitoringInterval);
        }
        
        // 清除快速检查（如果存在）
        if (fastCheckInterval) {
            clearInterval(fastCheckInterval);
            fastCheckInterval = null;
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
                console.log(`[积分监控] ✅ 初始化积分: ${points} (账号: ${account})`);
                lastPoints = points;
                return;
            }
            
            // 如果积分从有值变为null（比如页面显示"开会员"），给出提示
            if (lastPoints !== null && points === null) {
                console.warn(`[积分监控] ⚠️ 积分信息丢失（可能显示"开会员"），上次积分: ${lastPoints} (账号: ${account})`);
                console.warn(`[积分监控] 💡 提示：当页面显示"开会员"时，无法获取当前积分值`);
                // 不清空lastPoints，保留上次的值，等待页面更新
                return;
            }
            
            if (points !== null) {
                if (lastPoints !== null && points < lastPoints) {
                    // 积分减少了，记录使用
                    const usedPoints = lastPoints - points;
                    console.log(`[积分监控] 🔔 检测到积分减少: ${lastPoints} → ${points} (减少 ${usedPoints}) [账号: ${account}]`);
                    
                    // 核心逻辑：只有点击了生成按钮后的积分变化才记录
                    const timeSinceGenerateClick = Date.now() - generateButtonClickTime;
                    if (!hasClickedGenerateButton) {
                        console.warn(`[积分监控] ⚠️ 未检测到生成按钮点击，跳过自动记录`);
                        console.warn(`[积分监控] ⚠️ 这可能是其他用户的操作或页面自动刷新导致的积分变化`);
                        // 仍然更新积分值，但不记录
                        lastPoints = points;
                        return;
                    }
                    
                    // 对于图片生成，允许更长的等待时间（因为延迟扣分）
                    const isVideoGeneration = window.location.href.includes('type=video');
                    const allowedWindow = isVideoGeneration ? GENERATE_BUTTON_CLICK_WINDOW : GENERATE_BUTTON_CLICK_WINDOW * 30; // 视频1秒，图片30秒
                    
                    if (timeSinceGenerateClick > allowedWindow) {
                        const windowType = isVideoGeneration ? '1秒' : '30秒';
                        console.warn(`[积分监控] ⚠️ 生成按钮点击时间过久（${Math.round(timeSinceGenerateClick/1000)}秒前），超过${windowType}窗口，可能不是本次操作导致的积分变化`);
                        console.warn(`[积分监控] ⚠️ 跳过自动记录，请手动确认是否记录到账号 ${account}`);
                        // 仍然更新积分值，但不记录
                        lastPoints = points;
                        // 重置生成按钮点击标志，等待下次点击
                        hasClickedGenerateButton = false;
                        return;
                    }
                    
                    const windowType = isVideoGeneration ? '1秒' : '30秒';
                    console.log(`[积分监控] ✅ 检测到生成按钮点击后 ${timeSinceGenerateClick} 毫秒内的积分变化（在${windowType}窗口内），准备记录`);
                    
                    // 检查用户是否活跃（额外保护）
                    const inactiveTime = Date.now() - lastUserActivity;
                    if (!isUserActive && inactiveTime > 30000) {
                        console.warn(`[积分监控] ⚠️ 用户不活跃（${Math.round(inactiveTime/1000)}秒无操作），但已点击生成按钮，仍然记录`);
                    }
                    
                    // 检查是否有其他用户在同一时间段内也在使用（冲突检测）
                    const conflictCheck = await checkForConflicts(account, usedPoints);
                    if (conflictCheck.hasConflict) {
                        console.warn(`[积分监控] ⚠️ 检测到可能的冲突：${conflictCheck.message}`);
                        console.warn(`[积分监控] ⚠️ 但已点击生成按钮，仍然记录到账号 ${account}`);
                        // 仍然记录，因为用户确实点击了生成按钮
                    }
                    
                    // 再次确认账号（确保使用最新值）
                    const finalAccount = await getCurrentAccount();
                    const accountToRecord = finalAccount || account;
                    
                    if (finalAccount !== account) {
                        console.warn(`[积分监控] ⚠️ 账号不一致！监控循环获取: ${account}, 最终确认: ${finalAccount}`);
                    }
                    
                    const isVideoGeneration = window.location.href.includes('type=video');
                    const recordType = isVideoGeneration ? '自动记录（视频生成）' : '自动记录（图片生成）';
                    const typeLabel = isVideoGeneration ? '视频' : '图片';
                    
                    console.log(`[积分监控] 📝 准备记录积分使用: ${usedPoints} 积分 → 账号: ${accountToRecord} [会话: ${sessionId}] [类型: ${typeLabel}生成]`);
                    // 确保使用最新获取的账号，而不是缓存的currentVirtualAccount
                    const recordResult = await recordUsage(accountToRecord, usedPoints, recordType, sessionId);
                    if (recordResult) {
                        console.log(`[积分监控] ✅ 积分记录调用完成`);
                        // 记录成功后，重置生成按钮点击标志，等待下次点击
                        hasClickedGenerateButton = false;
                    } else {
                        console.warn(`[积分监控] ⚠️ 积分记录可能失败，请检查日志`);
                    }
                } else if (lastPoints !== null && points > lastPoints) {
                    // 积分增加了（可能是充值或其他原因）
                    console.log(`[积分监控] 📈 检测到积分增加: ${lastPoints} → ${points} (增加 ${points - lastPoints})`);
                    lastPoints = points; // 更新积分值
                } else if (lastPoints !== null && points === lastPoints) {
                    // 积分没变化（正常情况，每5秒检查一次）
                    // 不输出日志，避免刷屏
                } else {
                    // lastPoints为null但points不为null的情况已在上面处理
                }
                // 更新lastPoints（无论是否变化）
                if (lastPoints !== points) {
                    console.log(`[积分监控] 📊 更新积分值: ${lastPoints} → ${points}`);
                }
                lastPoints = points;
            } else if (lastPoints !== null) {
                // 之前有积分但现在找不到了，可能是页面结构变化
                console.warn(`[积分监控] ⚠️ 无法获取积分信息，请检查页面结构`);
            }
        }, 5000); // 每5秒检查一次（正常模式，用于图片生成等延迟扣分的情况）
    }
    
    // 记录积分使用（通过background script避免CSP限制）
    // 检查是否有其他用户在同一时间段内也在使用（冲突检测）
    async function checkForConflicts(account, points) {
        try {
            const response = await fetch(`http://localhost:8080/api/check-conflict?account=${account}&points=${points}&time=${Date.now()}`);
            if (response.ok) {
                const data = await response.json();
                return data;
            }
        } catch (e) {
            console.log('[冲突检测] 无法检查冲突（服务器可能未运行）');
        }
        return { hasConflict: false, message: '' };
    }
    
    async function recordUsage(virtualAccount, points, description, sessionIdParam = null) {
        const useSessionId = sessionIdParam || sessionId;
        console.log(`[积分记录] 🚀 开始记录: 账号=${virtualAccount}, 积分=${points}, 描述=${description}, 会话=${useSessionId}`);
        try {
            const now = Date.now();
            
            // 再次确认账号（双重检查，确保使用最新账号）
            const confirmedAccount = await getCurrentAccount();
            const accountToUse = confirmedAccount || virtualAccount;
            
            // 最后一次确认账号（三重检查）
            const tripleCheckAccount = await getCurrentAccount();
            const finalAccountToUse = tripleCheckAccount || accountToUse;
            
            console.log(`[积分记录] 🔍 账号检查: 传入=${virtualAccount}, 确认=${confirmedAccount}, 最终=${finalAccountToUse}`);
            
            if (finalAccountToUse !== virtualAccount) {
                console.warn(`[积分记录] ⚠️ 账号不一致！传入: ${virtualAccount}, 最终使用: ${finalAccountToUse}`);
            }
            
            // 防重复记录检查：如果最近10秒内记录过相同的积分变化，则跳过
            if (lastRecordedUsage.account === finalAccountToUse &&
                lastRecordedUsage.points === points &&
                (now - lastRecordedUsage.timestamp) < RECORD_DEBOUNCE_TIME) {
                console.log(`[积分记录] 跳过重复记录: ${points} 积分 (${Math.round((now - lastRecordedUsage.timestamp) / 1000)}秒前已记录) [账号: ${finalAccountToUse}]`);
                return;
            }
            
            console.log(`[积分记录] 📤 开始记录积分使用: 账号=${finalAccountToUse}, 积分=${points}`);
            
            // 通过消息传递给background script，避免页面CSP限制
            chrome.runtime.sendMessage({
                action: 'recordUsage',
                data: {
                    virtualAccount: finalAccountToUse,  // 使用最终确认的账号
                    points: points,
                    description: description || '自动记录',
                    jimengAccount: '',
                    sessionId: useSessionId,  // 添加会话ID
                    timestamp: now  // 添加时间戳
                }
            }, (response) => {
                // 检查Chrome运行时错误
                if (chrome.runtime.lastError) {
                    console.error('[积分记录] Chrome运行时错误:', chrome.runtime.lastError.message);
                    return;
                }
                
                if (response && response.success) {
                    console.log(`✅ [积分记录] 成功记录积分使用: ${points} 积分`, response.result);
                    
                    // 记录成功后才更新防重复记录信息
                    lastRecordedUsage = {
                        points: points,
                        timestamp: now,
                        account: finalAccountToUse  // 使用最终确认的账号
                    };
                    
                    console.log(`[积分记录] ✅ 防重复记录信息已更新: 账号=${finalAccountToUse}, 积分=${points}`);
                    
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
        
        // 首先尝试从服务器获取主界面选择的账号（最新方式）
        try {
            console.log('[积分监控扩展] 🔍 正在从服务器获取主界面选择的账号...');
            const syncResponse = await fetch('http://localhost:8080/api/sync-account');
            console.log('[积分监控扩展] 服务器响应状态:', syncResponse.status, syncResponse.ok);
            
            if (syncResponse.ok) {
                const syncData = await syncResponse.json();
                console.log('[积分监控扩展] 服务器返回数据:', syncData);
                
                if (syncData.success && syncData.account) {
                    console.log('[积分监控扩展] 🔄 从服务器获取到主界面选择的账号:', syncData.account);
                    // 同步到chrome.storage
                    await chrome.storage.local.set({ currentVirtualAccount: syncData.account });
                    console.log('[积分监控扩展] ✅ 已从服务器同步账号到chrome.storage:', syncData.account);
                    currentVirtualAccount = syncData.account;
                } else {
                    console.log('[积分监控扩展] ⚠️ 服务器返回的账号为空或无效:', syncData);
                }
            } else {
                const errorText = await syncResponse.text();
                console.log('[积分监控扩展] ⚠️ 服务器响应失败:', syncResponse.status, errorText);
            }
        } catch (e) {
            console.error('[积分监控扩展] ❌ 无法从服务器获取账号:', e.message, e);
        }
        
        // 尝试从 localStorage 或 URL 参数获取账号（如果主页面设置了）
        // 注意：由于跨域限制，即梦网站无法访问主界面的localStorage
        // 所以主要依赖扩展的chrome.storage
        try {
            // 方法1: 从URL参数获取（如果主界面通过URL传递了账号）
            const urlParams = new URLSearchParams(window.location.search);
            const urlAccount = urlParams.get('account');
            
            // 方法2: 尝试从localStorage获取（可能失败，因为跨域）
            let storedAccount = null;
            try {
                storedAccount = localStorage.getItem('jimeng_virtual_account');
            } catch (e) {
                // 跨域限制，无法访问
            }
            
            // 优先使用URL参数，其次使用localStorage，最后使用扩展存储
            const accountToUse = urlAccount || storedAccount;
            
            if (accountToUse) {
                // 如果找到了账号，同步到扩展存储
                await chrome.storage.local.set({ currentVirtualAccount: accountToUse });
                console.log('[积分监控扩展] 从主界面获取账号:', accountToUse, 
                    urlAccount ? '(来自URL参数)' : storedAccount ? '(来自localStorage)' : '');
                currentVirtualAccount = accountToUse;
            }
        } catch (e) {
            // 跨域限制，忽略
            console.log('[积分监控扩展] 无法从主界面获取账号（跨域限制）:', e.message);
        }
        
        // 从扩展存储获取账号（这是主要方式）
        currentVirtualAccount = await getCurrentAccount();
        
        // 如果扩展存储中有账号，但localStorage/URL中没有，说明用户可能在扩展popup中选择了账号
        // 这种情况下，使用扩展存储中的账号是正确的
        
        if (currentVirtualAccount) {
            console.log(`[积分监控扩展] ✅ 当前监控账号: ${currentVirtualAccount} (从chrome.storage获取)`);
            console.log(`[积分监控扩展] 📌 如果账号不正确，请在扩展弹出窗口中选择正确的账号`);
            console.log(`[积分监控扩展] 🔐 会话ID: ${sessionId} (用于区分不同用户的使用)`);
            
            // 注册会话到服务器
            try {
                await fetch('http://localhost:8080/api/register-session', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        sessionId: sessionId,
                        account: currentVirtualAccount,
                        startTime: sessionStartTime
                    })
                });
                console.log(`[积分监控扩展] ✅ 会话已注册: ${sessionId}`);
            } catch (e) {
                console.log(`[积分监控扩展] ⚠️ 无法注册会话（服务器可能未运行）`);
            }
            
            // 监听生成/提交按钮的点击（黑色圆圈白色箭头按钮）
            // 这个按钮通常是用户主动使用积分的地方
            function setupGenerateButtonListener() {
                // 使用MutationObserver监听DOM变化，因为按钮可能是动态生成的
                const observer = new MutationObserver(() => {
                    // 查找生成/提交按钮（包含向上箭头的黑色圆形按钮）
                    // 可能的特征：包含箭头图标、黑色背景、圆形按钮
                    const buttons = document.querySelectorAll('button, [role="button"], .btn, [class*="button"], [class*="submit"], [class*="generate"]');
                    
                    buttons.forEach(button => {
                        // 检查按钮是否包含向上箭头图标
                        const hasArrow = button.querySelector('svg[viewBox*="0 0"], svg path[d*="M"], .arrow-up, [class*="arrow"], [class*="upload"], [class*="send"]');
                        // 检查按钮样式（黑色背景、圆形）
                        const styles = window.getComputedStyle(button);
                        const isDarkButton = (
                            styles.backgroundColor.includes('rgb(0, 0, 0)') ||
                            styles.backgroundColor.includes('rgb(33, 33, 33)') ||
                            styles.backgroundColor.includes('#000') ||
                            button.classList.toString().toLowerCase().includes('black') ||
                            button.classList.toString().toLowerCase().includes('dark')
                        );
                        const isRound = (
                            styles.borderRadius === '50%' ||
                            parseInt(styles.borderRadius) > 20
                        );
                        
                        // 如果按钮包含箭头且是黑色圆形，监听点击
                        if ((hasArrow || button.textContent.includes('生成') || button.textContent.includes('提交') || button.textContent.includes('开始')) && 
                            (isDarkButton || isRound)) {
                            // 移除旧的监听器（如果存在）
                            button.removeEventListener('click', handleGenerateButtonClick);
                            // 添加新的监听器
                            button.addEventListener('click', handleGenerateButtonClick, { once: false });
                        }
                    });
                });
                
                // 开始观察DOM变化
                observer.observe(document.body, {
                    childList: true,
                    subtree: true
                });
                
                // 立即执行一次检查
                setTimeout(() => {
                    const buttons = document.querySelectorAll('button, [role="button"]');
                    buttons.forEach(button => {
                        const hasArrow = button.querySelector('svg, .arrow-up, [class*="arrow"]');
                        const styles = window.getComputedStyle(button);
                        const isDark = styles.backgroundColor.includes('rgb(0, 0, 0)') || 
                                      styles.backgroundColor.includes('#000');
                        const isRound = styles.borderRadius === '50%' || parseInt(styles.borderRadius) > 20;
                        
                        if ((hasArrow || button.textContent.includes('生成') || button.textContent.includes('提交')) && 
                            (isDark || isRound)) {
                            button.addEventListener('click', handleGenerateButtonClick);
                        }
                    });
                }, 1000);
            }
            
            // 快速监控模式（用于视频生成等立即扣分的情况）
            function startFastMonitoring() {
                // 清除之前的快速检查
                if (fastCheckInterval) {
                    clearInterval(fastCheckInterval);
                }
                
                let fastCheckCount = 0;
                const MAX_FAST_CHECKS = 10; // 最多快速检查10次（2秒）
                
                console.log(`[积分监控扩展] 🚀 启动快速检查模式（每200ms检查一次，最多${MAX_FAST_CHECKS}次）`);
                
                fastCheckInterval = setInterval(async () => {
                    fastCheckCount++;
                    
                    // 如果超过2秒或已经记录过积分，停止快速检查
                    if (fastCheckCount > MAX_FAST_CHECKS || 
                        (Date.now() - generateButtonClickTime) > GENERATE_BUTTON_CLICK_WINDOW * 2) {
                        clearInterval(fastCheckInterval);
                        fastCheckInterval = null;
                        console.log(`[积分监控扩展] 快速检查模式结束（已检查 ${fastCheckCount} 次）`);
                        return;
                    }
                    
                    const points = extractPointsFromPage();
                    const account = await getCurrentAccount();
                    
                    if (!account) return;
                    
                    // 如果积分减少了，立即记录
                    if (lastPoints !== null && points !== null && points < lastPoints) {
                        const usedPoints = lastPoints - points;
                        const timeSinceClick = Date.now() - generateButtonClickTime;
                        
                        if (timeSinceClick <= GENERATE_BUTTON_CLICK_WINDOW) {
                            console.log(`[积分监控扩展] 🚀 快速检查检测到积分减少: ${lastPoints} → ${points} (减少 ${usedPoints}) [账号: ${account}] [点击后 ${timeSinceClick}ms]`);
                            
                            const finalAccount = await getCurrentAccount();
                            await recordUsage(finalAccount || account, usedPoints, '自动记录（视频生成）', sessionId);
                            
                            // 更新积分值
                            lastPoints = points;
                            
                            // 停止快速检查
                            clearInterval(fastCheckInterval);
                            fastCheckInterval = null;
                            hasClickedGenerateButton = false;
                            
                            console.log(`[积分监控扩展] ✅ 快速检查模式已记录积分并停止`);
                        }
                    } else if (points !== null && lastPoints === null) {
                        // 首次获取到积分
                        lastPoints = points;
                        console.log(`[积分监控扩展] 快速检查初始化积分: ${points}`);
                    }
                }, 200); // 每200ms检查一次
            }
            
            // 处理生成按钮点击
            function handleGenerateButtonClick(event) {
                hasClickedGenerateButton = true;
                generateButtonClickTime = Date.now();
                lastUserActivity = Date.now();
                isUserActive = true;
                
                const buttonText = (event.target.textContent || event.target.innerText || '').toLowerCase();
                const pageUrl = window.location.href;
                const isVideoGeneration = buttonText.includes('视频') || 
                                         pageUrl.includes('type=video') ||
                                         document.querySelector('[class*="video"], [id*="video"]');
                
                console.log(`[积分监控扩展] ✅ 检测到生成按钮点击 [会话: ${sessionId}]`);
                console.log(`[积分监控扩展] 📍 按钮信息:`, {
                    text: event.target.textContent || event.target.innerText,
                    className: event.target.className,
                    id: event.target.id,
                    isVideoGeneration: isVideoGeneration,
                    pageUrl: pageUrl
                });
                
                // 如果是视频生成，启动快速检查（立即扣分）
                if (isVideoGeneration) {
                    console.log(`[积分监控扩展] 🎬 检测到视频生成，启动快速检查模式（每200ms检查一次）`);
                    startFastMonitoring();
                } else {
                    console.log(`[积分监控扩展] 🖼️ 检测到图片生成，使用正常检查模式（每5秒检查一次，30秒窗口）`);
                }
                
                // 通知服务器生成按钮被点击
                try {
                    fetch('http://localhost:8080/api/generate-button-clicked', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            sessionId: sessionId,
                            account: currentVirtualAccount,
                            timestamp: generateButtonClickTime,
                            isVideoGeneration: isVideoGeneration
                        })
                    }).catch(e => {
                        // 忽略错误
                    });
                } catch (e) {
                    // 忽略错误
                }
            }
            
            // 设置生成按钮监听器
            setupGenerateButtonListener();
            
            // 监听用户活动（鼠标、键盘、点击等）- 作为备用检测
            document.addEventListener('mousemove', () => {
                lastUserActivity = Date.now();
            }, { passive: true });
            
            document.addEventListener('keydown', () => {
                lastUserActivity = Date.now();
            }, { passive: true });
            
            // 定期检查用户是否活跃（30秒无操作视为不活跃）
            setInterval(() => {
                const inactiveTime = Date.now() - lastUserActivity;
                if (inactiveTime > 30000) {
                    isUserActive = false;
                }
            }, 5000);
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
        
        // 监听账号变化（chrome.storage变化）
        chrome.storage.onChanged.addListener((changes, namespace) => {
            if (changes.currentVirtualAccount) {
                const newAccount = changes.currentVirtualAccount.newValue;
                const oldAccount = currentVirtualAccount;
                
                console.log(`[积分监控扩展] 🔔 检测到账号变化: ${oldAccount || '无'} → ${newAccount} (来自chrome.storage.onChanged)`);
                
                // 立即更新当前账号变量
                currentVirtualAccount = newAccount;
                
                if (newAccount) {
                    console.log(`[积分监控扩展] ✅ 账号已切换为: ${newAccount}`);
                    // 重置积分状态，重新开始监控
                    lastPoints = null;
                    lastRecordedUsage = {
                        points: null,
                        timestamp: 0,
                        account: null
                    };
                    // 停止旧的监控
                    if (monitoringInterval) {
                        clearInterval(monitoringInterval);
                        monitoringInterval = null;
                        console.log(`[积分监控扩展] 已停止旧的监控循环`);
                    }
                    // 立即重新获取账号（确保使用最新值）
                    getCurrentAccount().then(latestAccount => {
                        if (latestAccount !== newAccount) {
                            console.warn(`[积分监控扩展] ⚠️ 账号不一致！期望: ${newAccount}, 实际: ${latestAccount}`);
                            currentVirtualAccount = latestAccount;
                        }
                        // 重新获取积分并开始监控
                        setTimeout(() => {
                            lastPoints = extractPointsFromPage();
                            if (lastPoints !== null) {
                                console.log(`[积分监控扩展] ✅ 重新开始监控，当前积分: ${lastPoints} (账号: ${currentVirtualAccount})`);
                            } else {
                                console.warn('[积分监控扩展] 无法获取初始积分，可能需要刷新页面');
                            }
                            startMonitoring();
                        }, 300); // 缩短延迟，更快响应
                    });
                } else {
                    console.log('[积分监控扩展] 已停止监控（账号已清除）');
                    if (monitoringInterval) {
                        clearInterval(monitoringInterval);
                        monitoringInterval = null;
                    }
                    lastPoints = null;
                    lastRecordedUsage = {
                        points: null,
                        timestamp: 0,
                        account: null
                    };
                }
            }
        });
        
        // 监听来自popup的消息（备用机制，通常chrome.storage.onChanged已经处理了）
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (request.action === 'accountChanged') {
                const newAccount = request.account;
                const oldAccount = currentVirtualAccount;
                
                console.log(`[积分监控扩展] 收到账号变更消息: ${oldAccount || '无'} → ${newAccount} (来自popup消息)`);
                
                // 立即更新当前账号变量
                currentVirtualAccount = newAccount;
                
                if (newAccount) {
                    console.log(`[积分监控扩展] ✅ 账号已切换为: ${newAccount}`);
                    // 重置积分状态
                    lastPoints = null;
                    lastRecordedUsage = {
                        points: null,
                        timestamp: 0,
                        account: null
                    };
                    // 停止旧的监控
                    if (monitoringInterval) {
                        clearInterval(monitoringInterval);
                        monitoringInterval = null;
                    }
                    // 重新获取积分并开始监控
                    setTimeout(() => {
                        lastPoints = extractPointsFromPage();
                        if (lastPoints !== null) {
                            console.log(`[积分监控扩展] 重新开始监控，当前积分: ${lastPoints} (账号: ${newAccount})`);
                        } else {
                            console.warn('[积分监控扩展] 无法获取初始积分，可能需要刷新页面');
                        }
                        startMonitoring();
                    }, 500); // 缩短延迟，更快响应
                } else {
                    console.log('[积分监控扩展] 已停止监控（账号已清除）');
                    if (monitoringInterval) {
                        clearInterval(monitoringInterval);
                        monitoringInterval = null;
                    }
                    lastPoints = null;
                    lastRecordedUsage = {
                        points: null,
                        timestamp: 0,
                        account: null
                    };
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
                // 注意：这里不记录，因为监控循环已经会记录，避免重复
                // 只在监控循环未运行时才记录（作为备用机制）
                const account = await getCurrentAccount();
                if (lastPoints !== null && account && !monitoringInterval) {
                    const finalPoints = extractPointsFromPage();
                    if (finalPoints !== null && finalPoints !== lastPoints) {
                        if (finalPoints < lastPoints) {
                            const usedPoints = lastPoints - finalPoints;
                            console.log(`[积分监控扩展] 页面跳转前检测到积分变化: ${lastPoints} → ${finalPoints} (减少 ${usedPoints}) [账号: ${account}]`);
                            await recordUsage(account, usedPoints, '自动记录（页面跳转前）');
                        }
                    }
                }
                
                lastUrl = currentUrl;
                // 页面跳转后重新初始化（延迟更长，避免频繁刷新）
                setTimeout(() => {
                    // 检查URL是否真的改变了（避免重复初始化）
                    if (location.href === currentUrl) {
                        lastPoints = null;
                        init();
                    }
                }, 3000); // 增加到3秒，避免频繁刷新
            }
        }, 2000); // 检查间隔改为2秒，减少频率
    }
    
    // 监听DOM变化（积分可能动态更新）
    const domObserver = new MutationObserver(async (mutations) => {
        // 实时获取账号，而不是使用缓存的变量
        const account = await getCurrentAccount();
        if (!account) {
            return;
        }
        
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
                // 再次获取账号，确保使用最新值
                const currentAccount = await getCurrentAccount();
                if (!currentAccount) {
                    return;
                }
                
                const newPoints = extractPointsFromPage();
                if (newPoints !== null && lastPoints !== null && newPoints !== lastPoints) {
                    console.log('[积分监控扩展] DOM变化后检测到积分变化:', lastPoints, '→', newPoints, `[账号: ${currentAccount}]`);
                    
                    // 如果积分减少，检查是否需要记录
                    // 注意：优先使用监控循环的记录，这里只作为补充（当监控循环可能错过时）
                    if (newPoints < lastPoints) {
                        const usedPoints = lastPoints - newPoints;
                        const now = Date.now();
                        
                        // 只有在最近10秒内没有记录过相同的积分变化时才记录
                        if (!(lastRecordedUsage.account === currentAccount &&
                              lastRecordedUsage.points === usedPoints &&
                              (now - lastRecordedUsage.timestamp) < RECORD_DEBOUNCE_TIME)) {
                            console.log(`[积分监控扩展] DOM变化导致积分减少: ${lastPoints} → ${newPoints} (减少 ${usedPoints}) [账号: ${currentAccount}]`);
                            await recordUsage(currentAccount, usedPoints, '自动记录');
                        } else {
                            console.log(`[积分监控扩展] DOM变化检测到积分减少，但已由其他机制记录，跳过重复记录`);
                        }
                    }
                    
                    lastPoints = newPoints;
                } else if (newPoints !== null && lastPoints === null) {
                    lastPoints = newPoints;
                    if (DEBUG) {
                        console.log('[积分监控扩展] DOM变化后首次获取积分:', newPoints, `[账号: ${currentAccount}]`);
                    }
                }
            }, 500);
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

