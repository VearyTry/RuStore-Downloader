// ==UserScript==
// @name         RuStore APK Downloader
// @namespace    https://t.me/VearyCode
// @version      1.0.0
// @description  Кнопка для RuStore
// @author       VearyTry
// @match        https://www.rustore.ru/catalog/app/*
// @match        https://apps.rustore.ru/app/*
// @icon         https://www.rustore.ru/favicon.ico
// @license      MIT
// @grant        GM_xmlhttpRequest
// @connect      backapi.rustore.ru
// @connect      static.rustore.ru
// @updateURL    https://raw.githubusercontent.com/VearyTry/RuStore-Downloader/refs/heads/main/userscript.user.js
// @downloadURL  https://raw.githubusercontent.com/VearyTry/RuStore-Downloader/refs/heads/main/userscript.user.js
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    const RUSTORE_VER_CODE = '110802';
    const BTN_ID = 'rustore-hold-apk-btn';
    const STYLE_ID = 'rustore-hold-apk-style';
    const MODAL_ID = 'rustore-split-apk-modal';
    const TOAST_ID = 'rustore-hold-apk-toast';
    const HOLD_DURATION_SEC = 1.1;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const SpringEngine = (() => {
        const items = new Set();
        let rafId = 0;
        let last = 0;

        const create = (x, k = 320, c = 20) => ({
            x,
            v: 0,
            t: x,
            k,
            c: reduceMotion ? 2 * Math.sqrt(k) : c,
        });

        const tune = (s, k, c) => {
            s.k = k;
            s.c = reduceMotion ? 2 * Math.sqrt(k) : c;
        };

        const step = (s, dt) => {
            const a = -s.k * (s.x - s.t) - s.c * s.v;
            s.v += a * dt;
            s.x += s.v * dt;
        };

        const tick = (now) => {
            const dt = Math.min((now - last) / 1000, 1 / 30);
            last = now;

            let anyActive = false;
            items.forEach((comp) => {
                if (!comp.isAlive()) {
                    items.delete(comp);
                    return;
                }
                const sub = 4;
                for (let i = 0; i < sub; i++) comp.frame(dt / sub);
                comp.render();
                if (comp.isActive()) anyActive = true;
            });

            if (anyActive && items.size > 0) {
                rafId = requestAnimationFrame(tick);
            } else {
                rafId = 0;
            }
        };

        const wake = () => {
            if (!rafId && items.size > 0) {
                last = performance.now();
                rafId = requestAnimationFrame(tick);
            }
        };

        const register = (comp) => {
            items.add(comp);
            wake();
            return () => items.delete(comp);
        };

        return { create, tune, step, register, wake };
    })();

    function getPackageNameFromUrl() {
        const parts = window.location.pathname.split('/').filter(Boolean);
        if (parts.length >= 2 && (parts[0] === 'app' || (parts[0] === 'catalog' && parts[1] === 'app'))) {
            return parts[parts.length - 1];
        }
        return null;
    }

    function gmRequestJson(method, url, body = null) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method,
                url,
                headers: {
                    ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
                    ruStoreVerCode: RUSTORE_VER_CODE,
                },
                data: body ? JSON.stringify(body) : undefined,
                responseType: 'json',
                onload: (res) => {
                    let payload = res.response;
                    if (!payload && res.responseText) {
                        try {
                            payload = JSON.parse(res.responseText);
                        } catch {
                            payload = null;
                        }
                    }
                    if (res.status >= 200 && res.status < 300 && payload && payload.code === 'OK') {
                        resolve(payload.body);
                    } else {
                        reject(new Error(payload?.message || `Ошибка RuStore API (HTTP ${res.status})`));
                    }
                },
                onerror: () => reject(new Error('Ошибка сети при обращении к RuStore API')),
            });
        });
    }

    async function fetchAppAndUrls(packageName) {
        const appInfo = await gmRequestJson(
            'GET',
            `https://backapi.rustore.ru/applicationData/overallInfo/${encodeURIComponent(packageName)}`
        );

        if (!appInfo?.appId) {
            throw new Error('Не удалось получить информацию о приложении');
        }

        const normalizeUrl = (u) => u?.replace(/\.zip$/i, '.apk');

        // Пробуем целый APK, иначе отдаём split 
        try {
            const universal = await gmRequestJson('POST', 'https://backapi.rustore.ru/applicationData/v2/download-link', {
                appId: appInfo.appId,
                firstInstall: true,
                supportedAbis: ['arm64-v8a', 'armeabi-v7a'],
                screenDensity: 640,
                sdkVersion: appInfo.minSdkVersion || 24,
                withoutSplits: true,
            });
            const list = universal?.downloadUrls;
            if (Array.isArray(list) && list.length === 1) {
                return {
                    appInfo,
                    items: [{ url: normalizeUrl(list[0].url), size: list[0].size || appInfo.fileSize || 0, partIndex: 1 }],
                };
            }
        } catch {}

        try {
            const v1 = await gmRequestJson('POST', 'https://backapi.rustore.ru/applicationData/download-link', {
                appId: appInfo.appId,
                firstInstall: true,
            });
            if (v1?.apkUrl) {
                return {
                    appInfo,
                    items: [{ url: normalizeUrl(v1.apkUrl), size: appInfo.fileSize || 0, partIndex: 1 }],
                };
            }
        } catch {}
        const v2 = await gmRequestJson('POST', 'https://backapi.rustore.ru/applicationData/v2/download-link', {
            appId: appInfo.appId,
            firstInstall: true,
            supportedAbis: ['arm64-v8a'],
            screenDensity: 640,
            sdkVersion: appInfo.minSdkVersion || 24,
            withoutSplits: false,
        });
        const list = v2?.downloadUrls;
        if (Array.isArray(list) && list.length > 0) {
            return {
                appInfo,
                items: list.map((item, i) => ({
                    url: normalizeUrl(item.url),
                    size: item.size || 0,
                    partIndex: i + 1,
                })),
            };
        }

        throw new Error('Не удалось получить ссылку на APK');
    }

    function formatSize(bytes) {
        if (!bytes) return '';
        const units = ['Б', 'КБ', 'МБ', 'ГБ'];
        const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
        return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    }

    function triggerDownload(url, filename) {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function ensureBaseStyles(accentBg, accentFg, origRadius, origWidth, origHeight) {
        let style = document.getElementById(STYLE_ID);
        if (!style) {
            style = document.createElement('style');
            style.id = STYLE_ID;
            document.head.appendChild(style);
        }

        style.textContent = `
            @keyframes rs-dot-rise {
                0%, 60%, 100% { transform: translateY(0); opacity: .35; }
                30% { transform: translateY(-4px); opacity: 1; }
            }

            .rs-hold-native {
                position: relative !important;
                overflow: hidden !important;
                padding: 0 !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                width: ${origWidth}px;
                height: ${origHeight}px !important;
                min-height: ${origHeight}px !important;
                border-radius: ${origRadius};
                cursor: pointer;
                touch-action: none;
                user-select: none;
                -webkit-user-select: none;
                -webkit-tap-highlight-color: transparent;
                outline: none;
                will-change: width, transform;
                flex-shrink: 0;
                --rs-spinner-pace: 1;
                transition: background-color .22s ease, border-color .22s ease, border-radius .32s cubic-bezier(.34,1.56,.64,1);
            }

            @media (prefers-reduced-motion: reduce) {
                .rs-hold-native { --rs-spinner-pace: 3; }
            }

            .rs-hold-native.fallback-style {
                margin: 12px 0 0 0 !important;
                border: 0 !important;
                background: rgb(235, 237, 240);
                color: rgb(34, 34, 34);
                font-family: vkFont, "vkFont Fallback", arial, system-ui, sans-serif;
                font-size: 16px;
                font-weight: 500;
                line-height: 24px;
            }

            .rs-hold-native.fallback-style:hover {
                background: rgb(225, 228, 232);
            }

            .rs-hold-native.loading,
            .rs-hold-native.done {
                border-radius: 999px !important;
            }

            .rs-hold-native.done {
                background: #10b981 !important;
                border-color: #10b981 !important;
                color: #ffffff !important;
            }

            .rs-hold-native.error {
                background: #fee2e2 !important;
                border-color: #ef4444 !important;
                color: #b91c1c !important;
            }

            .rs-hold-fill {
                position: absolute;
                inset: 0 auto 0 0;
                width: 0;
                background: ${accentBg};
                border-radius: inherit;
                pointer-events: none;
            }

            .rs-hold-native.loading .rs-hold-fill,
            .rs-hold-native.done .rs-hold-fill {
                opacity: 0;
                transition: opacity .15s ease;
            }

            .rs-hold-label {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 8px;
                padding: 0 16px;
                white-space: nowrap;
                pointer-events: none;
                transition: opacity .2s ease, filter .2s ease, transform .25s cubic-bezier(.34,1.56,.64,1);
            }

            .rs-hold-label svg {
                width: 24px;
                height: 24px;
                flex-shrink: 0;
                display: block;
            }

            .rs-hold-label.top {
                color: ${accentFg};
            }

            .rs-hold-native.loading .rs-hold-label,
            .rs-hold-native.done .rs-hold-label {
                opacity: 0;
                filter: blur(4px);
                transform: scale(.92);
            }

            .rs-hold-dots {
                position: absolute;
                left: 50%;
                top: 50%;
                width: 24px;
                height: 24px;
                margin: -12px 0 0 -12px;
                color: currentColor;
                opacity: 0;
                transform: scale(.65);
                pointer-events: none;
                transition: opacity .2s ease, transform .35s cubic-bezier(.34,1.56,.64,1);
            }

            .rs-hold-native.loading .rs-hold-dots {
                opacity: 1;
                transform: scale(1);
            }

            .rs-hold-dots circle {
                animation: rs-dot-rise calc(0.85s * var(--rs-spinner-pace)) ease-in-out infinite;
            }
            .rs-hold-dots circle:nth-child(2) {
                animation-delay: calc(0.13s * var(--rs-spinner-pace));
            }
            .rs-hold-dots circle:nth-child(3) {
                animation-delay: calc(0.26s * var(--rs-spinner-pace));
            }

            .rs-hold-check {
                position: absolute;
                left: 50%;
                top: 50%;
                width: 24px;
                height: 24px;
                margin: -12px 0 0 -12px;
                color: #ffffff;
                opacity: 0;
                transform: scale(.55);
                pointer-events: none;
                transition: opacity .15s ease, transform .35s cubic-bezier(.34,1.56,.64,1);
            }

            .rs-hold-check path {
                stroke-dasharray: 26;
                stroke-dashoffset: 26;
            }

            .rs-hold-native.done .rs-hold-check {
                opacity: 1;
                transform: scale(1);
                transition-delay: .1s;
            }

            .rs-hold-native.done .rs-hold-check path {
                stroke-dashoffset: 0;
                transition: stroke-dashoffset .45s cubic-bezier(.65,0,.35,1) .14s;
            }

            #${TOAST_ID} {
                position: fixed;
                right: 20px;
                bottom: 20px;
                z-index: 100000;
                max-width: 360px;
                padding: 12px 16px;
                border-radius: 12px;
                background: #fee2e2;
                color: #991b1b;
                border: 1px solid #fecaca;
                box-shadow: 0 12px 30px rgba(0, 0, 0, 0.14);
                font-family: vkFont, "vkFont Fallback", arial, system-ui, sans-serif;
                font-size: 14px;
                font-weight: 500;
                line-height: 20px;
                opacity: 0;
                transform: translateY(10px) scale(0.96);
                transition: opacity .22s ease, transform .35s cubic-bezier(.34,1.56,.64,1);
                pointer-events: none;
            }

            #${TOAST_ID}.show {
                opacity: 1;
                transform: translateY(0) scale(1);
            }
        `;
    }

    let toastTimer = null;
    function showErrorToast(text) {
        let toast = document.getElementById(TOAST_ID);
        if (!toast) {
            toast = document.createElement('div');
            toast.id = TOAST_ID;
            document.body.appendChild(toast);
        }
        toast.textContent = text;
        requestAnimationFrame(() => toast.classList.add('show'));
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, 4500);
    }

    function openSplitModal(items, appInfo) {
        document.getElementById(MODAL_ID)?.remove();

        const baseName = `${appInfo.packageName}_v${appInfo.versionName || 'latest'}`;
        const overlay = document.createElement('div');
        overlay.id = MODAL_ID;
        overlay.style.cssText = `
            position: fixed; inset: 0; z-index: 99999;
            background: rgba(0, 0, 0, 0.45);
            backdrop-filter: blur(4px);
            display: flex; align-items: center; justify-content: center;
            padding: 16px;
            font-family: vkFont, "vkFont Fallback", arial, system-ui, sans-serif;
            opacity: 0; transition: opacity .2s ease;
        `;

        const card = document.createElement('div');
        card.style.cssText = `
            width: 100%; max-width: 440px;
            background: #ffffff; color: rgb(34, 34, 34);
            border-radius: 16px; padding: 20px;
            box-shadow: 0 24px 60px rgba(0, 0, 0, 0.22);
            transform: scale(0.92) translateY(10px);
            transition: transform .36s cubic-bezier(.34,1.56,.64,1);
        `;

        card.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
                <div style="font-size:18px;font-weight:600;">Split APK · ${items.length} ч.</div>
                <button type="button" data-close style="border:0;background:rgb(235,237,240);color:rgb(34,34,34);width:32px;height:32px;border-radius:10px;cursor:pointer;font-size:18px;line-height:1;">×</button>
            </div>
            <div style="background:rgb(235,237,240);color:rgb(34,34,34);padding:10px 12px;border-radius:12px;font-size:13px;line-height:18px;margin-bottom:12px;">
                Приложение состоит из нескольких частей. Установите их вместе через <b>SAI</b> или <b>ADB</b>.
            </div>
            <div style="max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;" data-list></div>
            <button type="button" data-all style="margin-top:14px;width:100%;height:48px;border:0;border-radius:12px;background:rgb(0,119,255);color:#fff;font-family:inherit;font-size:16px;font-weight:500;cursor:pointer;">
                Скачать все части (${items.length})
            </button>
        `;

        const list = card.querySelector('[data-list]');
        items.forEach((item) => {
            const filename = `${baseName}.part${item.partIndex}.apk`;
            const row = document.createElement('button');
            row.type = 'button';
            row.style.cssText = `
                width:100%;display:flex;align-items:center;justify-content:space-between;
                padding:12px 14px;border:0;border-radius:12px;
                background:rgb(235,237,240);color:rgb(34,34,34);
                font-family:inherit;font-size:14px;font-weight:500;cursor:pointer;
                transition:background-color .18s ease, transform .2s cubic-bezier(.34,1.56,.64,1);
                text-align:left;
            `;
            row.innerHTML = `
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:12px;">${filename}</span>
                <span style="color:#6b7280;font-size:13px;flex-shrink:0;">${formatSize(item.size) || 'APK'}</span>
            `;
            row.addEventListener('mouseenter', () => { row.style.background = 'rgb(225, 228, 232)'; });
            row.addEventListener('mouseleave', () => { row.style.background = 'rgb(235, 237, 240)'; });
            row.addEventListener('click', () => triggerDownload(item.url, filename));
            list.appendChild(row);
        });

        const close = () => {
            overlay.style.opacity = '0';
            card.style.transform = 'scale(0.94) translateY(8px)';
            setTimeout(() => overlay.remove(), 220);
        };

        card.querySelector('[data-close]').addEventListener('click', close);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) close();
        });
        card.querySelector('[data-all]').addEventListener('click', () => {
            items.forEach((item, idx) => {
                setTimeout(() => {
                    triggerDownload(item.url, `${baseName}.part${item.partIndex}.apk`);
                }, idx * 450);
            });
        });

        overlay.appendChild(card);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => {
            overlay.style.opacity = '1';
            card.style.transform = 'scale(1) translateY(0)';
        });
    }

    function createNativeHoldButton(packageName, origBtn) {
        const primaryBtn = document.querySelector('#main-info [data-testid="deepLinkButton"]');
        const pcs = primaryBtn ? getComputedStyle(primaryBtn) : null;
        const isTransparent = (c) => !c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)';

        const accentBg = pcs && !isTransparent(pcs.backgroundColor) ? pcs.backgroundColor : 'rgb(0, 119, 255)';
        const accentFg = pcs && !isTransparent(pcs.color) ? pcs.color : '#ffffff';

        let origRadius = '12px';
        let FULL_W = 243;
        let BTN_H = 48;

        if (origBtn) {
            origBtn.style.display = '';
            const cs = getComputedStyle(origBtn);
            const rect = origBtn.getBoundingClientRect();
            if (cs.borderRadius && cs.borderRadius !== '0px') origRadius = cs.borderRadius;
            if (rect.width > 0) FULL_W = Math.max(200, Math.round(rect.width));
            if (rect.height > 0) BTN_H = Math.round(rect.height);
        }

        const LOADING_W = 88;
        const DONE_W = BTN_H;

        ensureBaseStyles(accentBg, accentFg, origRadius, FULL_W, BTN_H);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = BTN_ID;
        btn.dataset.pkg = packageName;
        btn.className = origBtn ? `${origBtn.className} rs-hold-native` : 'rs-hold-native fallback-style';
        btn.setAttribute('aria-label', 'Зажмите, чтобы скачать APK');

        const iconSvg = `
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 4.5v10.5"></path>
                <path d="m7.5 11 4.5 4.5 4.5-4.5"></path>
                <path d="M5 18.5h14"></path>
            </svg>
        `;

        btn.innerHTML = `
            <span class="rs-hold-label base">${iconSvg}<span>Зажмите для APK</span></span>
            <span class="rs-hold-fill"></span>
            <span class="rs-hold-label top" aria-hidden="true">${iconSvg}<span>Зажмите для APK</span></span>
            <svg class="rs-hold-dots" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="5" cy="13" r="2.4" fill="currentColor"></circle>
                <circle cx="12" cy="13" r="2.4" fill="currentColor"></circle>
                <circle cx="19" cy="13" r="2.4" fill="currentColor"></circle>
            </svg>
            <svg class="rs-hold-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5"></path>
            </svg>
        `;

        const fillEl = btn.querySelector('.rs-hold-fill');
        const topEl = btn.querySelector('.rs-hold-label.top');

        const p = SpringEngine.create(0, 260, 14);
        const W = SpringEngine.create(FULL_W, 320, 18);
        const sc = SpringEngine.create(1, 520, 19);
        const shake = SpringEngine.create(0, 720, 9);

        let mode = 'idle';
        let holding = false;
        let resetTimer = null;

        const isSettled = (s, eps = 0.01) => Math.abs(s.x - s.t) < eps && Math.abs(s.v) < eps;

        SpringEngine.register({
            isAlive: () => btn.isConnected,
            isActive: () =>
                holding ||
                !isSettled(p, 0.002) ||
                !isSettled(W, 0.2) ||
                !isSettled(sc, 0.002) ||
                !isSettled(shake, 0.05),
            frame(dt) {
                if (holding) {
                    p.x = Math.min(1, p.x + dt / HOLD_DURATION_SEC);
                    p.v = 0;
                    p.t = p.x;
                    if (p.x >= 1) startLoading();
                } else {
                    SpringEngine.step(p, dt);
                }
                SpringEngine.step(W, dt);
                SpringEngine.step(sc, dt);
                SpringEngine.step(shake, dt);
            },
            render() {
                const w = Math.max(DONE_W, W.x);
                const fw = Math.max(0, p.x) * w;
                btn.style.width = `${w}px`;
                btn.style.transform = `translateX(${shake.x}px) scale(${sc.x})`;
                fillEl.style.width = `${fw}px`;
                topEl.style.clipPath = `inset(0 ${Math.max(0, w - fw)}px 0 0)`;
            },
        });

        function resetToIdle() {
            clearTimeout(resetTimer);
            mode = 'idle';
            btn.classList.remove('loading', 'done', 'error');
            btn.setAttribute('aria-label', 'Зажмите, чтобы скачать APK');
            SpringEngine.tune(W, 260, 17);
            W.t = FULL_W;
            p.x = 0;
            p.v = 0;
            p.t = 0;
            sc.t = 1;
            SpringEngine.wake();
        }

        function finishSuccess() {
            mode = 'done';
            btn.classList.remove('loading', 'error');
            btn.classList.add('done');
            btn.setAttribute('aria-label', 'Готово');

            SpringEngine.tune(W, 300, 16);
            W.t = DONE_W;
            sc.t = 1;
            sc.v += 3.0;
            SpringEngine.wake();

            clearTimeout(resetTimer);
            resetTimer = setTimeout(resetToIdle, 2100);
        }

        function finishError(message) {
            mode = 'error';
            btn.classList.remove('loading', 'done');
            btn.classList.add('error');

            SpringEngine.tune(W, 280, 18);
            W.t = FULL_W;
            sc.t = 1;
            shake.v += 320;
            SpringEngine.wake();

            showErrorToast(message || 'Не удалось скачать APK');

            clearTimeout(resetTimer);
            resetTimer = setTimeout(resetToIdle, 2200);
        }

        async function startLoading() {
            holding = false;
            mode = 'loading';
            btn.classList.remove('done', 'error');
            btn.classList.add('loading');
            btn.setAttribute('aria-label', 'Загрузка информации...');

            SpringEngine.tune(W, 340, 19);
            W.t = LOADING_W;
            sc.t = 1;
            sc.v += 1.6;
            SpringEngine.wake();

            try {
                const { appInfo, items } = await fetchAppAndUrls(packageName);
                const ver = appInfo.versionName || 'latest';
                const filename = `${appInfo.packageName}_v${ver}.apk`;

                if (items.length === 1) {
                    triggerDownload(items[0].url, filename);
                    finishSuccess();
                } else {
                    finishSuccess();
                    openSplitModal(items, appInfo);
                }
            } catch (err) {
                finishError(err.message);
            }
        }

        function startHold() {
            if (mode !== 'idle') return;
            holding = true;
            mode = 'holding';
            sc.t = 0.96;
            SpringEngine.wake();
        }

        function stopHold() {
            if (mode !== 'holding') return;
            holding = false;
            mode = 'idle';
            sc.t = 1;
            if (p.x < 1) {
                SpringEngine.tune(p, 260, 14);
                p.t = 0;
                shake.v += 260 * Math.min(1, p.x * 2 + 0.3);
            }
            SpringEngine.wake();
        }

        btn.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            startHold();
            try {
                btn.setPointerCapture(e.pointerId);
            } catch {}
        });
        btn.addEventListener('pointerup', stopHold);
        btn.addEventListener('pointercancel', stopHold);
        btn.addEventListener('lostpointercapture', stopHold);
        btn.addEventListener('keydown', (e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                e.preventDefault();
                startHold();
            }
        });
        btn.addEventListener('keyup', (e) => {
            if (e.key === ' ' || e.key === 'Enter') stopHold();
        });
        btn.addEventListener('contextmenu', (e) => e.preventDefault());

        return btn;
    }

    function findMountTarget() {
        const qrBtn = document.querySelector(
            '#main-info ._0oh6ea_1 [data-testid="qr-button"], #main-info [data-testid="qr-button"]'
        );
        if (qrBtn?.parentNode) {
            return { parent: qrBtn.parentNode, replaceEl: qrBtn };
        }

        const container = document.querySelector('#main-info ._0oh6ea_1, ._0oh6ea_1');
        if (container?.parentNode) {
            return { parent: container.parentNode, after: container };
        }

        return null;
    }

    function ensureButtonMounted() {
        const pkg = getPackageNameFromUrl();
        const existing = document.getElementById(BTN_ID);

        if (!pkg) {
            existing?.remove();
            return;
        }

        const target = findMountTarget();

        if (existing) {
            if (existing.dataset.pkg === pkg) {
                if (target?.replaceEl && target.replaceEl.style.display !== 'none') {
                    target.replaceEl.style.display = 'none';
                }
                return;
            }
            existing.remove();
        }

        if (!target) return;

        const btn = createNativeHoldButton(pkg, target.replaceEl || null);

        if (target.replaceEl) {
            target.replaceEl.style.display = 'none';
            target.parent.insertBefore(btn, target.replaceEl);
        } else if (target.after?.nextSibling) {
            target.parent.insertBefore(btn, target.after.nextSibling);
        } else {
            target.parent.appendChild(btn);
        }
    }

    function initObservers() {
        let scheduled = false;
        const scheduleMount = () => {
            if (scheduled) return;
            scheduled = true;
            requestAnimationFrame(() => {
                scheduled = false;
                ensureButtonMounted();
            });
        };

        const observer = new MutationObserver(scheduleMount);
        observer.observe(document.body, { childList: true, subtree: true });

        const wrapHistory = (fnName) => {
            const orig = history[fnName];
            history[fnName] = function (...args) {
                const res = orig.apply(this, args);
                setTimeout(ensureButtonMounted, 200);
                return res;
            };
        };
        wrapHistory('pushState');
        wrapHistory('replaceState');
        window.addEventListener('popstate', () => setTimeout(ensureButtonMounted, 200));

        ensureButtonMounted();
    }

    initObservers();
})();
