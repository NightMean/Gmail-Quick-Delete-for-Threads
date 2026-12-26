// ==UserScript==
// @name         Gmail Quick Delete for Threads
// @namespace    https://github.com/NightMean/Gmail-Quick-Delete-for-Threads
// @version      1.2.1
// @description  Adds a native-styled trash icon button right next to the favorite (star) button in Gmail message headers to delete specific messages instantly with zero visual flicker.
// @author       NightMean
// @match        https://mail.google.com/mail/*
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/NightMean/Gmail-Quick-Delete-for-Threads/main/gmail-quick-delete-for-threads.user.js
// @updateURL    https://raw.githubusercontent.com/NightMean/Gmail-Quick-Delete-for-Threads/main/gmail-quick-delete-for-threads.user.js
// ==/UserScript==

(function() {
    'use strict';

    /**
     * Single source of truth for version number
     */
    const SCRIPT_VERSION = '1.2.1';

    /**
     * Class applied to <body> during single message deletion
     */
    const MASK_CLASS = 'gmail-single-delete-active';

    /**
     * How long to keep menus hidden after an action, so Gmail's closing animation stays invisible
     */
    const MASK_RELEASE_MS = 400;

    /**
     * How long to wait for Gmail to render the message menu
     */
    const MENU_TIMEOUT_MS = 1000;
    const MENU_POLL_MS = 20;

    /**
     * How long to wait for the message's own menu to finish closing before it is opened again
     */
    const MENU_CLOSE_TIMEOUT_MS = 600;

    /**
     * How long a button ignores further clicks after its message was deleted. Gmail can keep the
     * message on screen for a moment. The button works again later, in case the deletion was undone.
     */
    const REPEAT_BLOCK_MS = 2000;

    /**
     * How long the failure message stays on screen
     */
    const NOTICE_MS = 6000;

    const BUTTON_CLASS = 'custom-trash-button';
    const DARK_CLASS = 'custom-trash-button-dark';
    const NOTICE_ID = 'gmail-single-delete-notice';

    /**
     * Gmail's class for the trash icon inside the message menu. Works in every interface language.
     */
    const DELETE_ICON_SELECTOR = '.Z5Teic';

    /**
     * Texts by interface language.
     * menuLabel is Gmail's own label of the delete menu item. It is the fallback used only if Gmail
     * renames the icon class, and it is compared exactly. It is also the button's tooltip, unless
     * tooltip is set.
     */
    const TEXTS = {
        'en': {
            menuLabel: 'Delete this message',
            failed: 'The message was not deleted. Try again.'
        },
        'sk': {
            menuLabel: 'Odstrániť',
            tooltip: 'Odstrániť správu',
            failed: 'Správa nebola odstránená. Skúste to znova.'
        },
        'fr': {
            menuLabel: 'Supprimer ce message',
            failed: "Le message n'a pas été supprimé. Réessayez."
        },
        'es': {
            menuLabel: 'Eliminar este mensaje',
            failed: 'El mensaje no se ha eliminado. Inténtalo de nuevo.'
        },
        'de': {
            menuLabel: 'Nachricht löschen',
            failed: 'Die Nachricht wurde nicht gelöscht. Versuche es noch einmal.'
        },
        'it': {
            menuLabel: 'Elimina questo messaggio',
            failed: 'Il messaggio non è stato eliminato. Riprova.'
        },
        'pt': {
            menuLabel: 'Excluir esta mensagem',
            failed: 'A mensagem não foi excluída. Tente novamente.'
        },
        'ru': {
            menuLabel: 'Удалить это сообщение',
            failed: 'Сообщение не удалено. Повторите попытку.'
        },
        'zh-Hans': {
            menuLabel: '删除此邮件',
            failed: '邮件未删除，请重试。'
        },
        'zh-Hant': {
            menuLabel: '刪除此郵件',
            failed: '郵件未刪除，請再試一次。'
        },
        'ja': {
            menuLabel: 'このメッセージを削除',
            failed: 'メッセージは削除されませんでした。もう一度お試しください。'
        },
        'ko': {
            menuLabel: '이 메시지 삭제',
            failed: '메시지가 삭제되지 않았습니다. 다시 시도해 주세요.'
        }
    };
    const DELETE_LABELS = Object.values(TEXTS).map(texts => texts.menuLabel);

    /**
     * Returns the texts for Gmail's interface language, or English if it is not listed.
     */
    function getTexts() {
        const language = document.documentElement.lang.toLowerCase();
        if (/^zh\b/.test(language)) {
            return /hant|tw|hk|mo/.test(language) ? TEXTS['zh-Hant'] : TEXTS['zh-Hans'];
        }
        return TEXTS[language.split('-')[0]] || TEXTS['en'];
    }

    /**
     * Words that mark a permanent deletion in the same languages. Such an item is never clicked,
     * even if it has the trash icon.
     */
    const PERMANENT_DELETE_PATTERN = /forever|permanent|natrvalo|définitiv|definitiv|endgültig|навсегда|永久|完全に|완전|영구/i;

    /**
     * Selectors for the "More options" (three dots) button, in order of preference.
     * The label is a fallback, used only if Gmail renames the class.
     */
    const MORE_BUTTON_SELECTORS = [
        '.Wsq5Cf',
        '[aria-label*="možnosti správy"], [aria-label*="message options"]'
    ];

    /**
     * Injects the styles of the button and the failure message, and the rule that hides menus
     * whenever MASK_CLASS is on <body>
     */
    function injectGlobalStyles() {
        if (document.getElementById('gmail-single-delete-style')) return;
        
        const style = document.createElement('style');
        style.id = 'gmail-single-delete-style';
        style.textContent = `
            body.${MASK_CLASS} [role="menu"],
            body.${MASK_CLASS} .GUpjnc,
            body.${MASK_CLASS} [id^="elptr_"],
            body.${MASK_CLASS} .J-M {
                display: none !important;
                opacity: 0 !important;
                visibility: hidden !important;
                pointer-events: none !important;
                transition: none !important;
                animation: none !important;
            }

            /* 40x40px, like Gmail's native header icons */
            .${BUTTON_CLASS} {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 40px;
                height: 40px;
                margin: 0 2px;
                padding: 0;
                border: 0;
                border-radius: 50%;
                background: transparent;
                color: #5f6368;
                cursor: pointer;
                vertical-align: middle;
                transition: background-color 0.15s ease;
            }
            .${BUTTON_CLASS}.${DARK_CLASS} { color: #c4c7c5; }
            .${BUTTON_CLASS}:hover { background-color: rgba(60, 64, 67, 0.08); }
            .${BUTTON_CLASS}.${DARK_CLASS}:hover { background-color: rgba(232, 234, 237, 0.12); }
            .${BUTTON_CLASS}:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
            .${BUTTON_CLASS}[aria-busy="true"] { opacity: 0.4; cursor: default; }
            .${BUTTON_CLASS} svg { fill: currentColor; pointer-events: none; }

            #${NOTICE_ID} {
                position: fixed;
                left: 24px;
                bottom: 24px;
                z-index: 2147483647;
                box-sizing: border-box;
                max-width: calc(100vw - 48px);
                padding: 14px 24px;
                border: 1px solid rgba(255, 255, 255, 0.3); /* visible on dark themes */
                border-radius: 4px;
                background: #202124;
                color: #fff;
                font: 14px/20px Roboto, Arial, sans-serif;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3), 0 4px 8px 3px rgba(0, 0, 0, 0.15);
            }
            #${NOTICE_ID}:empty { display: none; }
        `;
        document.head.appendChild(style);
    }

    let noticeTimeout = null;

    /**
     * Tells the user that nothing was deleted. The technical reason goes to the console.
     */
    function showFailureNotice() {
        let notice = document.getElementById(NOTICE_ID);
        if (!notice) {
            notice = document.createElement('div');
            notice.id = NOTICE_ID;
            notice.setAttribute('role', 'alert');
            document.body.appendChild(notice);
        }
        notice.textContent = getTexts().failed;

        clearTimeout(noticeTimeout);
        noticeTimeout = setTimeout(() => {
            notice.textContent = '';
        }, NOTICE_MS);
    }

    let maskTimeout = null;

    /**
     * Deletions run one at a time, so that each one can only see the menu it opened itself
     */
    let deleteQueue = Promise.resolve();

    function hideMenus() {
        clearTimeout(maskTimeout);
        document.body.classList.add(MASK_CLASS);
    }

    function showMenusAfterDelay() {
        clearTimeout(maskTimeout);
        maskTimeout = setTimeout(() => {
            document.body.classList.remove(MASK_CLASS);
        }, MASK_RELEASE_MS);
    }

    /**
     * Counts user actions outside the trash buttons. A deletion stops if the count changes while it
     * waits, because a menu that appears after such an action can belong to a different message.
     */
    let userActionCount = 0;

    function handleUserAction(event) {
        if (event.repeat) return;
        if (event.target instanceof Element && event.target.closest(`.${BUTTON_CLASS}`)) return;

        userActionCount++;
        // The user may be opening a menu, so it must not stay hidden
        document.body.classList.remove(MASK_CLASS);
    }

    /**
     * True in Trash and Spam, including searches in them, where Gmail deletes messages permanently.
     */
    function isPermanentDeleteView() {
        let hash = location.hash;
        try {
            hash = decodeURIComponent(hash);
        } catch {
            // Malformed escape sequence: check the raw value
        }
        return /^#(trash|spam)([/?]|$)/i.test(hash) || /(^|[^-\w])in:(trash|spam)\b/i.test(hash);
    }

    /**
     * Finds the "More options" button in a message header row.
     * The selectors are tried one by one: a combined selector would return the first match in
     * document order, which can be a different button whose label also contains "options".
     */
    function findMoreButton(headerRow) {
        for (const selector of MORE_BUTTON_SELECTORS) {
            const button = headerRow.querySelector(selector);
            if (button) return button;
        }
        return null;
    }

    function isExpanded(button) {
        return button.getAttribute('aria-expanded') === 'true';
    }

    /**
     * True if the menu that is open now can only belong to this button.
     */
    function ownsOpenMenu(moreBtn) {
        if (moreBtn.getAttribute('aria-expanded') === 'false') return false;
        return Array.from(document.querySelectorAll(MORE_BUTTON_SELECTORS.join(', ')))
            .every(button => button === moreBtn || !isExpanded(button));
    }

    /**
     * Returns the menus that are currently open.
     * Gmail moves a menu out of its message (.adn) while it is open. After closing, it keeps the
     * hidden menu inside the message, so menus found there are leftovers and must be ignored.
     */
    function getOpenMenus() {
        return Array.from(document.querySelectorAll('[role="menu"]')).filter(menu => !menu.closest('.adn'));
    }

    function findDeleteItem(menu) {
        const items = Array.from(menu.querySelectorAll('[role="menuitem"]')).filter(item =>
            item.style.display !== 'none'
            && item.getAttribute('aria-disabled') !== 'true'
            && !PERMANENT_DELETE_PATTERN.test(item.textContent));
        return items.find(item => item.querySelector(DELETE_ICON_SELECTOR))
            || items.find(item => DELETE_LABELS.includes(item.textContent.trim()));
    }

    /**
     * Calls check() until it returns a value, the time is up, or isCancelled() returns true.
     * @returns {Promise<*>} The value, or null.
     */
    async function poll(check, timeoutMs, isCancelled) {
        const deadline = performance.now() + timeoutMs;
        while (!isCancelled()) {
            const result = check();
            if (result) return result;
            if (performance.now() >= deadline) return null;
            await new Promise(resolve => setTimeout(resolve, MENU_POLL_MS));
        }
        return null;
    }

    /**
     * Waits until the message's own menu is closed, if the user had it open.
     * Gmail reuses that menu element, so while it is still open it looks like a leftover menu and
     * would be ignored. A menu found inside the message (.adn) is already closed.
     */
    async function closeOwnMenu(moreBtn, isCancelled) {
        if (isExpanded(moreBtn)) moreBtn.click();

        const message = moreBtn.closest('.adn');
        if (!message) return;
        const closingMenus = getOpenMenus().filter(menu => menu.offsetWidth > 0 && findDeleteItem(menu));
        await poll(
            () => message.querySelector('[role="menu"]') || closingMenus.every(menu => !getOpenMenus().includes(menu)),
            MENU_CLOSE_TIMEOUT_MS,
            isCancelled
        );
    }

    /**
     * Opens the menu of one message and waits for its delete item.
     * Only a menu opened by this click is searched. The delete item of any other menu belongs
     * to a different message.
     * @returns {Promise<Element|null>} The delete item, or null if it did not appear in time.
     */
    function openMenuAndFindDelete(moreBtn, isCancelled) {
        const otherMenus = new Set(getOpenMenus());
        moreBtn.click();

        return poll(() => {
            if (!ownsOpenMenu(moreBtn)) return null;
            for (const menu of getOpenMenus()) {
                const deleteItem = otherMenus.has(menu) ? null : findDeleteItem(menu);
                if (deleteItem) return deleteItem;
            }
            return null;
        }, MENU_TIMEOUT_MS, isCancelled);
    }

    /**
     * Deletes a single message through its own menu, while menus are hidden via CSS.
     * @param {Element} moreBtn - The "More options" three-dots button element for the specific message.
     * @param {number} actionCount - The value of userActionCount when the user clicked the trash button.
     * @returns {Promise<boolean>} True if Gmail was told to delete the message.
     */
    async function executeSeamlessDelete(moreBtn, actionCount) {
        const isCancelled = () =>
            userActionCount !== actionCount || !moreBtn.isConnected || isPermanentDeleteView();

        try {
            await closeOwnMenu(moreBtn, isCancelled);

            if (!isCancelled()) {
                hideMenus();
                const deleteItem = await openMenuAndFindDelete(moreBtn, isCancelled);
                if (deleteItem) {
                    deleteItem.click();
                    return true;
                }
                // Gmail ignores a synthetic Escape key here, but the button toggles its own menu.
                if (isExpanded(moreBtn)) moreBtn.click();
            }

            console.warn('[Gmail Quick Delete] The deletion was stopped or the delete action was not found. Nothing was deleted.');
        } catch (err) {
            console.error('[Gmail Quick Delete] Error during deletion execution:', err);
        } finally {
            showMenusAfterDelay();
        }
        return false;
    }

    /**
     * Handles a click on a trash button.
     */
    async function handleTrashClick(event, trashBtn, headerRow) {
        event.stopPropagation();
        event.preventDefault();

        // After a deletion the next message can move under the cursor, so the second click of a
        // double click must not count, whichever button receives it.
        if (event.detail > 1 || trashBtn.getAttribute('aria-busy') === 'true') return;

        const moreBtn = headerRow && findMoreButton(headerRow);
        if (!moreBtn) {
            console.warn('[Gmail Quick Delete] "More options" button not found for this message.');
            showFailureNotice();
            return;
        }

        trashBtn.setAttribute('aria-busy', 'true');
        const actionCount = userActionCount;
        const deletion = deleteQueue.then(() => executeSeamlessDelete(moreBtn, actionCount));
        deleteQueue = deletion;

        if (await deletion) {
            await new Promise(resolve => setTimeout(resolve, REPEAT_BLOCK_MS));
        } else {
            showFailureNotice();
        }
        trashBtn.removeAttribute('aria-busy');
    }

    /**
     * True if the header has light text, which means that its background is dark.
     * The text color is used because the background can be transparent or an image in Gmail themes.
     */
    function hasLightText(element) {
        const channels = getComputedStyle(element).color.match(/[\d.]+/g);
        if (!channels) return false;
        const [red, green, blue] = channels.map(Number);
        return 0.299 * red + 0.587 * green + 0.114 * blue > 140;
    }

    /**
     * Injects the custom Delete button next to the Star button in expanded message headers
     */
    function injectDeleteButtons() {
        // Ensure global hide styles are present
        injectGlobalStyles();

        if (isPermanentDeleteView()) {
            document.querySelectorAll(`.${BUTTON_CLASS}`).forEach(button => button.remove());
            return;
        }

        // Query visible star buttons inside expanded message headers (.zd.SKW8Ab)
        const starButtons = Array.from(document.querySelectorAll('.zd.SKW8Ab')).filter(el => el.offsetWidth > 0);
        
        starButtons.forEach(star => {
            const starContainer = star.parentElement;
            if (!starContainer) return;
            
            // Locate parent container (.gK) holding the header metadata & action icons
            const gk = starContainer.parentElement;
            if (!gk || gk.tagName !== 'DIV' || !gk.classList.contains('gK')) return;
            
            // Prevent duplicate button injections
            if (gk.querySelector(`.${BUTTON_CLASS}`)) return;
            
            // A native button supports Tab, Enter and Space without extra code
            const trashBtn = document.createElement('button');
            const texts = getTexts();
            const label = texts.tooltip || texts.menuLabel;
            trashBtn.type = 'button';
            trashBtn.className = BUTTON_CLASS;
            trashBtn.classList.toggle(DARK_CLASS, hasLightText(gk));
            trashBtn.title = label;
            trashBtn.setAttribute('aria-label', label);
            trashBtn.setAttribute('data-version', SCRIPT_VERSION);
            
            // Construct SVG icon using createElementNS for TrustedHTML policy compliance
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 -960 960 960');
            svg.setAttribute('height', '20');
            svg.setAttribute('width', '20');
            svg.setAttribute('aria-hidden', 'true');

            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z');

            svg.appendChild(path);
            trashBtn.appendChild(svg);
            
            // Keep Enter and Space away from Gmail's keyboard shortcuts
            for (const type of ['keydown', 'keypress', 'keyup']) {
                trashBtn.addEventListener(type, event => {
                    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
                });
            }
            trashBtn.addEventListener('click', event => handleTrashClick(event, trashBtn, gk.closest('tr')));
            
            // Insert the custom delete button right next to the star button container
            starContainer.after(trashBtn);
        });
    }

    // Debounced MutationObserver to detect message expansion and DOM changes dynamically
    let debounceTimeout = null;
    function scheduleInjection() {
        clearTimeout(debounceTimeout);
        debounceTimeout = setTimeout(injectDeleteButtons, 100);
    }
    const observer = new MutationObserver(scheduleInjection);
    
    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
    
    // Capture on window runs before Gmail's own handlers
    window.addEventListener('mousedown', handleUserAction, true);
    window.addEventListener('keydown', handleUserAction, true);
    window.addEventListener('hashchange', event => {
        handleUserAction(event);
        scheduleInjection();
    });

    // Initial DOM scan on load
    injectDeleteButtons();
    console.log(`[Gmail Quick Delete v${SCRIPT_VERSION}] Initialized successfully.`);
})();
