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

    const BUTTON_CLASS = 'custom-trash-button';

    /**
     * Gmail's class for the trash icon inside the message menu. Works in every interface language.
     */
    const DELETE_ICON_SELECTOR = '.Z5Teic';

    /**
     * Fallback labels for the delete menu item, used only if Gmail renames the icon class.
     * Compared exactly, so that longer labels such as "Delete forever" never match.
     */
    const DELETE_KEYWORDS = [
        'Odstrániť',               // Slovak
        'Delete this message',     // English
        'Supprimer ce message',    // French
        'Eliminar este mensaje',   // Spanish
        'Nachricht löschen',       // German
        'Elimina questo messaggio',// Italian
        'Excluir esta mensagem',   // Portuguese
        'Удалить это сообщение',   // Russian
        '删除此邮件',               // Chinese (Simplified)
        '刪除此郵件',               // Chinese (Traditional)
        'このメッセージを削除',     // Japanese
        '이 메시지 삭제'            // Korean
    ];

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
     * Inject permanent CSS rule that hides menus whenever MASK_CLASS is on <body>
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
        `;
        document.head.appendChild(style);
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
            || items.find(item => DELETE_KEYWORDS.includes(item.textContent.trim()));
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
            return;
        }

        trashBtn.setAttribute('aria-busy', 'true');
        const actionCount = userActionCount;
        const deletion = deleteQueue.then(() => executeSeamlessDelete(moreBtn, actionCount));
        deleteQueue = deletion;

        if (await deletion) await new Promise(resolve => setTimeout(resolve, REPEAT_BLOCK_MS));
        trashBtn.removeAttribute('aria-busy');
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
            
            // Create wrapper element styled identically to Gmail's native action icon buttons
            const trashBtn = document.createElement('div');
            trashBtn.className = BUTTON_CLASS;
            trashBtn.setAttribute('role', 'button');
            trashBtn.setAttribute('title', 'Odstrániť správu (Delete message)');
            trashBtn.setAttribute('data-version', SCRIPT_VERSION);
            
            // Apply exact native sizing, border-radius, and flex spacing (40x40px touch area, 2px margins)
            Object.assign(trashBtn.style, {
                display: 'inline-flex',
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                alignItems: 'center',
                justifyContent: 'center',
                marginLeft: '2px',
                marginRight: '2px',
                cursor: 'pointer',
                transition: 'background-color 0.15s ease',
                backgroundColor: 'transparent',
                verticalAlign: 'middle'
            });
            
            // Construct SVG icon using createElementNS for TrustedHTML policy compliance
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 -960 960 960');
            svg.setAttribute('height', '20');
            svg.setAttribute('width', '20');
            svg.setAttribute('fill', '#5f6368');
            svg.style.pointerEvents = 'none';

            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z');

            svg.appendChild(path);
            trashBtn.appendChild(svg);
            
            // Native circular backdrop hover effects
            trashBtn.addEventListener('mouseenter', () => {
                trashBtn.style.backgroundColor = 'rgba(60, 64, 67, 0.08)';
            });
            trashBtn.addEventListener('mouseleave', () => {
                trashBtn.style.backgroundColor = 'transparent';
            });
            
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
