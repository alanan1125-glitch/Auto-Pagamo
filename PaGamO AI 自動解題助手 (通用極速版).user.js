// ==UserScript==
// @name         PaGamO AI 自動解題助手 (通用極速版)
// @namespace    http://tampermonkey.net
// @version      5.1
// @description  支援多科目版面與無p標籤題型、關閉AI思考延遲、極速選答並自動送出
// @match        *://*.pagamo.org/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      ://googleapis.com
// @connect      *
// ==/UserScript==

(function() {
    'use strict';

    // ⚠️ 請替換為你重新申請的 AQ. 開頭金鑰（勿公開貼給別人）
    const API_KEY = "YOUR_API_KEY";

    const API_HOST = "https://" + "generativelanguage" + ".googleapis.com";
    const API_URL = API_HOST + "/v1beta/models/gemini-3-flash-preview:generateContent";

    const realWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const realDoc = realWin.document;

    let isAutoLoop = false;
    let isProcessing = false;
    let lastQuestionText = "";

    // --- 控制面板 UI（上方置中＋自由拖曳）---
    const panel = realDoc.createElement('div');
    Object.assign(panel.style, {
        position: 'fixed', top: '15px', left: '50%', transform: 'translateX(-50%)',
        zIndex: '99999', display: 'flex', alignItems: 'center', gap: '8px',
        backgroundColor: 'rgba(255, 255, 255, 0.95)', padding: '8px 12px',
        borderRadius: '10px', boxShadow: '0 4px 12px rgba(0,0,0,0.2)', cursor: 'move'
    });

    let isDragging = false, offsetX = 0, offsetY = 0;
    panel.addEventListener('mousedown', (e) => {
        if (e.target.tagName === 'BUTTON') return;
        isDragging = true;
        panel.style.transform = 'none';
        offsetX = e.clientX - panel.getBoundingClientRect().left;
        offsetY = e.clientY - panel.getBoundingClientRect().top;
    });
    realDoc.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        panel.style.left = (e.clientX - offsetX) + 'px';
        panel.style.top = (e.clientY - offsetY) + 'px';
    });
    realDoc.addEventListener('mouseup', () => { isDragging = false; });

    const solveBtn = realDoc.createElement('button');
    solveBtn.innerText = '⚡ 極速解題';
    styleButton(solveBtn, '#1a73e8');

    const loopBtn = realDoc.createElement('button');
    loopBtn.innerText = '🔄 自動連刷：關';
    styleButton(loopBtn, '#5f6368');

    panel.append(solveBtn, loopBtn);
    realDoc.body.appendChild(panel);

    function styleButton(btn, bgColor) {
        Object.assign(btn.style, {
            padding: '8px 14px', backgroundColor: bgColor, color: '#fff',
            border: 'none', borderRadius: '6px', cursor: 'pointer',
            fontSize: '14px', fontWeight: 'bold'
        });
    }

    solveBtn.addEventListener('click', () => {
        if (!isProcessing) solveCurrentQuestion(true);
    });

    loopBtn.addEventListener('click', () => {
        isAutoLoop = !isAutoLoop;
        loopBtn.innerText = isAutoLoop ? '🔄 自動連刷：開' : '🔄 自動連刷：關';
        loopBtn.style.backgroundColor = isAutoLoop ? '#188038' : '#5f6368';
        if (isAutoLoop) lastQuestionText = "";
    });

    // 通用題目抓取器（支援有/無 <p> 標籤、公式與不同課程版面）
    function getQuestionElement() {
        return realDoc.querySelector('[class*="QuestionContent-question-block"], [class*="question-block"], [class*="QuestionContent-content"]');
    }

    // 每 0.4 秒極速偵測換題
    setInterval(() => {
        if (!isAutoLoop || isProcessing) return;
        const questionEl = getQuestionElement();
        if (questionEl) {
            const currentText = questionEl.innerText.trim();
            if (currentText && currentText !== lastQuestionText) {
                solveCurrentQuestion(true);
            }
        }
    }, 400);

    function solveCurrentQuestion(autoSubmit = true) {
        const questionEl = getQuestionElement();
        const optionButtons = realDoc.querySelectorAll('button.choice-button, [class*="Selection-selection-button"]');

        if (!questionEl || optionButtons.length === 0) {
            if (!isAutoLoop) alert('找不到題目或選項，請確認目前是否在作答畫面（若是純圖片題則無法純文字辨識）！');
            return;
        }

        const questionText = questionEl.innerText.trim();
        isProcessing = true;
        solveBtn.innerText = '⏳ 秒算中...';

        const optionsMap = {};
        let optionsPrompt = "";
        optionButtons.forEach((btn, idx) => {
            const pos = btn.getAttribute('data-position') || String.fromCharCode(65 + idx);
            const contentEl = btn.querySelector('[class*="selection-content"]') || btn.querySelector('p') || btn;
            const text = contentEl.innerText.trim();
            optionsMap[pos] = btn;
            optionsPrompt += `${pos}: ${text}\n`;
        });

        const prompt = `選出以下題目的唯一正確答案，只回覆一個大寫英文字母代號（A、B、C或D），不要任何解釋或標點。\n題目：${questionText}\n選項：\n${optionsPrompt}`;

        GM_xmlhttpRequest({
            method: "POST",
            url: API_URL,
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": API_KEY
            },
            data: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    thinkingConfig: { thinkingBudget: 0 },
                    maxOutputTokens: 5
                }
            }),
            onload: function(response) {
                try {
                    const data = JSON.parse(response.responseText);
                    if (data.error) {
                        solveBtn.innerText = `❌ 錯誤 ${data.error.code}`;
                        isProcessing = false;
                        return;
                    }

                    const rawText = data.candidates?.at(0)?.content?.parts?.at(0)?.text || "";
                    const answer = rawText.trim().replace(/[^A-Z]/g, '').charAt(0);

                    if (optionsMap[answer]) {
                        fiberClick(optionsMap[answer]);
                        solveBtn.innerText = `✅ 已選 ${answer}`;
                        lastQuestionText = questionText;

                        if (autoSubmit) {
                            setTimeout(() => {
                                const submitBtn = realDoc.getElementById('answer-panel-submit-button') || realDoc.querySelector('[data-tracking*="submit"]');
                                if (submitBtn) fiberClick(submitBtn);
                                isProcessing = false;
                            }, 150);
                        } else {
                            isProcessing = false;
                        }
                    } else {
                        solveBtn.innerText = '⚠️ 判斷失敗';
                        isProcessing = false;
                    }
                } catch (e) {
                    solveBtn.innerText = `❌ 解析錯誤`;
                    isProcessing = false;
                }
            },
            onerror: function() {
                solveBtn.innerText = '❌ 網路錯誤';
                isProcessing = false;
            }
        });
    }

    function fiberClick(el) {
        if (!el) return;
        const keys = Object.keys(el);
        const propsKey = keys.find(k => k.startsWith('__reactProps$') || k.startsWith('__reactEventHandlers$'));
        const fiberKey = keys.find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));

        const makeEvt = (type) => ({
            nativeEvent: new realWin.MouseEvent(type, { view: realWin, bubbles: true, cancelable: true, buttons: 1 }),
            currentTarget: el, target: el, type, bubbles: true, cancelable: true,
            defaultPrevented: false, eventPhase: 3, isTrusted: true, timeStamp: Date.now(),
            button: 0, buttons: 1, preventDefault: () => {}, stopPropagation: () => {},
            isDefaultPrevented: () => false, isPropagationStopped: () => false, persist: () => {}
        });

        if (propsKey && el[propsKey]) {
            const p = el[propsKey];
            if (typeof p.onPointerDown === 'function') p.onPointerDown(makeEvt('pointerdown'));
            if (typeof p.onMouseDown === 'function') p.onMouseDown(makeEvt('mousedown'));
            if (typeof p.onPointerUp === 'function') p.onPointerUp(makeEvt('pointerup'));
            if (typeof p.onMouseUp === 'function') p.onMouseUp(makeEvt('mouseup'));
            if (typeof p.onClick === 'function') p.onClick(makeEvt('click'));
        }

        let fiber = fiberKey ? el[fiberKey]?.return : null;
        for (let i = 0; i < 6 && fiber; i++, fiber = fiber.return) {
            const m = fiber.memoizedProps || fiber.pendingProps;
            if (m?.onMouseDown) m.onMouseDown(makeEvt('mousedown'));
            if (m?.onClick) m.onClick(makeEvt('click'));
        }

        el.focus();
        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => {
            el.dispatchEvent(new realWin.MouseEvent(t, { view: realWin, bubbles: true, cancelable: true, buttons: 1 }));
        });
    }
})();
