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
     * Finds the "More options" (three dots) button in a message header row.
     * The class is tried first: a combined selector would return the first match in document
     * order, which can be a different button whose label also contains "options".
     */
    function findMoreButton(headerRow) {
        return headerRow.querySelector('.Wsq5Cf')
            || headerRow.querySelector('[aria-label*="možnosti správy"], [aria-label*="message options"]');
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
        const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
        return items.find(item => item.querySelector(DELETE_ICON_SELECTOR))
            || items.find(item => DELETE_KEYWORDS.includes(item.textContent.trim()));
    }

    /**
     * Opens the menu of one message and waits for its delete item.
     * Only a menu opened by this click is searched. The delete item of any other menu belongs
     * to a different message.
     * @returns {Promise<Element|null>} The delete item, or null if it did not appear in time.
     */
    async function openMenuAndFindDelete(moreBtn) {
        const otherMenus = new Set(getOpenMenus());
        moreBtn.click();

        const deadline = performance.now() + MENU_TIMEOUT_MS;
        for (;;) {
            for (const menu of getOpenMenus()) {
                const deleteItem = otherMenus.has(menu) ? null : findDeleteItem(menu);
                if (deleteItem) return deleteItem;
            }
            if (performance.now() >= deadline) return null;
            await new Promise(resolve => setTimeout(resolve, MENU_POLL_MS));
        }
    }

    /**
     * Deletes a single message through its own menu, while menus are hidden via CSS.
     * @param {Element} moreBtn - The "More options" three-dots button element for the specific message.
     */
    async function executeSeamlessDelete(moreBtn) {
        hideMenus();

        try {
            const deleteItem = await openMenuAndFindDelete(moreBtn);
            if (deleteItem) {
                deleteItem.click();
                return;
            }

            console.warn('[Gmail Quick Delete] Delete action not found in the message menu. Nothing was deleted.');
            // Gmail ignores a synthetic Escape key here, but the button toggles its own menu.
            if (moreBtn.getAttribute('aria-expanded') === 'true') moreBtn.click();
        } catch (err) {
            console.error('[Gmail Quick Delete] Error during deletion execution:', err);
        } finally {
            showMenusAfterDelay();
        }
    }

    /**
     * Injects the custom Delete button next to the Star button in expanded message headers
     */
    function injectDeleteButtons() {
        // Ensure global hide styles are present
        injectGlobalStyles();

        // Query visible star buttons inside expanded message headers (.zd.SKW8Ab)
        const starButtons = Array.from(document.querySelectorAll('.zd.SKW8Ab')).filter(el => el.offsetWidth > 0);
        
        starButtons.forEach(star => {
            const starContainer = star.parentElement;
            if (!starContainer) return;
            
            // Locate parent container (.gK) holding the header metadata & action icons
            const gk = starContainer.parentElement;
            if (!gk || gk.tagName !== 'DIV' || !gk.classList.contains('gK')) return;
            
            // Prevent duplicate button injections
            if (gk.querySelector('.custom-trash-button')) return;
            
            // Create wrapper element styled identically to Gmail's native action icon buttons
            const trashBtn = document.createElement('div');
            trashBtn.className = 'custom-trash-button';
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
            
            // Delete action event listener
            trashBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                e.preventDefault();
                
                // Locate parent table row of this message header section
                let tr = gk.parentElement;
                while (tr && tr.tagName !== 'TR') {
                    tr = tr.parentElement;
                }
                if (!tr) return;
                
                const moreBtn = findMoreButton(tr);
                if (!moreBtn) {
                    console.warn('[Gmail Quick Delete] "More options" button not found for this message.');
                    return;
                }
                
                // Execute zero-flicker deletion
                deleteQueue = deleteQueue.then(() => executeSeamlessDelete(moreBtn));
            });
            
            // Insert the custom delete button right next to the star button container
            starContainer.after(trashBtn);
        });
    }

    // Debounced MutationObserver to detect message expansion and DOM changes dynamically
    let debounceTimeout = null;
    const observer = new MutationObserver(() => {
        if (debounceTimeout) clearTimeout(debounceTimeout);
        debounceTimeout = setTimeout(injectDeleteButtons, 100);
    });
    
    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
    
    // Initial DOM scan on load
    injectDeleteButtons();
    console.log(`[Gmail Quick Delete v${SCRIPT_VERSION}] Initialized successfully.`);
})();
