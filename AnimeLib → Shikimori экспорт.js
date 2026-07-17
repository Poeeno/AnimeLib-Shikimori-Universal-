// ==UserScript==
// @name         AnimeLib → Shikimori экспорт
// @namespace    https://v5.animelib.org/
// @version      2.0
// @description  Экспорт списков аниме с AnimeLib в формат Shikimori (работает с динамической подгрузкой)
// @author       Poeno
// @match        https://v5.animelib.org/ru/user/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const DEBUG = true;
    const log = (...args) => DEBUG && console.log('[AL-EXPORT]', ...args);
    const sleep = ms => new Promise(r => setTimeout(r, ms));

    // Маппинг статусов AnimeLib → Shikimori
    const STATUS_MAP = {
        'Смотрю': 'watching',
        'Просмотрено': 'completed',
        'Отложено': 'on_hold',
        'Брошено': 'dropped',
        'Запланировано': 'planned',
        'Пересматриваю': 'rewatching',
        'Любимые': 'completed',
        'Хэнтай': 'completed'
    };

    // Получить текущий статус и ожидаемое количество
    function getCurrentStatusInfo() {
        const activeItem = document.querySelector('.book-sidebar .menu-item.is-active');
        if (!activeItem) {
            return { status: null, statusText: null, count: null };
        }
        const text = activeItem.querySelector('.menu-item__text')?.textContent.trim() || '';
        const countEl = activeItem.querySelector('.menu-item__icon_label');
        const count = countEl ? parseInt(countEl.textContent.trim(), 10) : null;
        const status = STATUS_MAP[text] || null;
        return { status, statusText: text, count };
    }

    async function waitForListReady(timeout = 15000) {
        const start = Date.now();
        while (Date.now() - start < timeout) {
            if (document.querySelector('.agm_e')) return true;
            await sleep(300);
        }
        return false;
    }

    async function scrollUntilLoaded(expectedCount) {
        let lastCount = 0;
        let stableAttempts = 0;
        const maxStableAttempts = 5;

        while (true) {
            window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
            await sleep(1000);

            const currentCount = document.querySelectorAll('.agm_e').length;
            log(`Загружено: ${currentCount} / ${expectedCount || '?'}`);

            if (expectedCount !== null && currentCount >= expectedCount) {
                log('Достигнуто ожидаемое количество');
                break;
            }

            if (currentCount === lastCount) {
                stableAttempts++;
                if (stableAttempts >= maxStableAttempts) {
                    log('Количество стабилизировалось, прекращаем прокрутку');
                    break;
                }
            } else {
                stableAttempts = 0;
                lastCount = currentCount;
            }


            if (expectedCount === null && currentCount > 0 && stableAttempts >= maxStableAttempts) {
                break;
            }
        }
    }

    // Парсинг одного элемента
    function parseItem(el) {
        const id = el.getAttribute('data-media-id');
        const titleRu = el.querySelector('.agm_agn')?.textContent.trim() || '';
        const titleEn = '';
        const ratingEl = el.querySelector('.rating-label');
        let score = 0;
        if (ratingEl) {
            const scoreText = ratingEl.textContent.trim();
            if (scoreText && !isNaN(parseInt(scoreText, 10))) {
                score = parseInt(scoreText, 10);
            }
        }
        const statusTextEl = el.querySelector('.agm_agq');
        let episodes = 0;
        if (statusTextEl) {
            const text = statusTextEl.textContent.trim();
            const match = text.match(/(\d+)\s*\/\s*(\d+)/);
            if (match) {
                episodes = parseInt(match[1], 10);
            }
        }
        return {
            target_id: id ? parseInt(id, 10) : null,
            target_title: titleEn || titleRu,
            target_title_ru: titleRu,
            target_type: 'Anime',
            score: score,
            status: '',
            rewatches: 0,
            episodes: episodes,
            text: null
        };
    }

    // Основная функция экспорта
    async function exportList() {
        const { status, statusText, count } = getCurrentStatusInfo();
        if (!status) {
            alert('Не удалось определить статус. Убедитесь, что выбрана нужная вкладка списка.');
            return;
        }
        log(`Статус: ${statusText} (${status}), ожидается ${count} элементов`);

        // Создаём индикатор прогресса
        const progress = document.createElement('div');
        progress.id = 'al-export-progress';
        progress.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            padding: 12px 20px;
            background: rgba(0,0,0,0.85);
            color: #fff;
            border-radius: 8px;
            z-index: 9999;
            font-size: 14px;
            font-family: sans-serif;
            box-shadow: 0 2px 10px rgba(0,0,0,0.5);
            pointer-events: none;
        `;
        progress.textContent = 'Ожидание загрузки списка...';
        document.body.appendChild(progress);

        try {
            const ready = await waitForListReady();
            if (!ready) {
                throw new Error('Список не загружен. Попробуйте обновить страницу.');
            }

            progress.textContent = `Сбор данных... 0 / ${count || '?'}`;
            await scrollUntilLoaded(count);

            // Собираем все элементы
            const items = [];
            document.querySelectorAll('.agm_e').forEach(el => {
                const item = parseItem(el);
                item.status = status;
                items.push(item);
            });

            log(`Собрано ${items.length} элементов`);

            if (items.length === 0) {
                throw new Error('Не найдено ни одного аниме. Возможно, список пуст.');
            }


            const json = JSON.stringify(items, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `animelib_${statusText}_${new Date().toISOString().slice(0,10)}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            progress.textContent = `✅ Экспорт завершён (${items.length})`;
            setTimeout(() => progress.remove(), 3000);
        } catch (error) {
            console.error(error);
            alert('Ошибка: ' + error.message);
            progress.remove();
        }
    }

    // Добавление кнопки экспорта
    function addExportButton() {
        if (document.getElementById('al-export-btn')) return;

        const container = document.querySelector('.ly_b3');
        if (!container) {
            log('Контейнер .ly_b3 не найден');
            return;
        }

        const btn = document.createElement('button');
        btn.id = 'al-export-btn';
        btn.className = 'btn size-sm';
        btn.textContent = 'Экспорт в Shikimori';
        btn.style.marginLeft = '8px';
        btn.onclick = exportList;
        container.appendChild(btn);
        log('Кнопка добавлена');
    }

    // Ожидание появления элемента (для динамической загрузки)
    function waitForElement(selector, timeout = 10000) {
        return new Promise((resolve, reject) => {
            const el = document.querySelector(selector);
            if (el) return resolve(el);
            const observer = new MutationObserver(() => {
                const el = document.querySelector(selector);
                if (el) {
                    observer.disconnect();
                    resolve(el);
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
            setTimeout(() => {
                observer.disconnect();
                reject(new Error(`Элемент ${selector} не найден за ${timeout} мс`));
            }, timeout);
        });
    }

    // Инициализация
    async function init() {
        try {
            await waitForElement('.ly_b3');
            addExportButton();
        } catch (e) {
            log('Ошибка инициализации:', e);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();