/**
 * SillyTavern Recent Chats Folders
 * Rearranges already rendered native recent-chat elements into character folders.
 * Never writes to or requests the content of chat files.
 */
(() => {
    'use strict';
    const PREFIX = 'rcf';
    const STORAGE_ENABLED = 'rcf-enabled-v1';
    const STORAGE_OPEN = 'rcf-open-folders-v1';
    const state = { enabled: localStorage.getItem(STORAGE_ENABLED) !== 'false', open: readOpen(), busy: false };
    let observer;
    let timer;

    function readOpen() {
        try {
            const value = JSON.parse(localStorage.getItem(STORAGE_OPEN) || '[]');
            return new Set(Array.isArray(value) ? value.filter(v => typeof v === 'string') : []);
        } catch { return new Set(); }
    }
    const saveOpen = () => localStorage.setItem(STORAGE_OPEN, JSON.stringify([...state.open]));
    const isElement = el => el?.nodeType === 1;
    function listElements() {
        return [...document.querySelectorAll('.welcomePanel .recentChatList')];
    }
    function nativeChats(list) {
        return [...list.querySelectorAll('.recentChat')].filter(el => el.closest('.recentChatList') === list);
    }
    function keyFor(el) {
        // SillyTavern's native avatar ID identifies a card independently of a displayed nickname.
        const group = (el.dataset.group || '').trim();
        if (group) return `group:${group}`;
        const avatar = (el.dataset.avatar || '').trim();
        if (avatar) return `avatar:${avatar}`;
        const label = el.querySelector('.characterName')?.textContent?.trim();
        return `name:${label || '未知角色'}`;
    }
    function titleFor(el) {
        const title = el.querySelector('.characterName')?.textContent?.trim();
        return title || (el.classList.contains('group') ? '群聊' : '未知角色');
    }
    function create(tag, className, text) {
        const element = document.createElement(tag);
        element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }
    function buildFolder(key, chats, expanded) {
        const wrapper = create('section', `${PREFIX}-folder`);
        wrapper.dataset.folderKey = key;
        const button = create('button', `${PREFIX}-folder-header`);
        button.type = 'button';
        button.setAttribute('aria-expanded', String(expanded));
        const name = titleFor(chats[0]);
        const avatar = chats[0].querySelector('.avatar img');
        if (avatar?.getAttribute('src')) {
            const thumb = create('img', `${PREFIX}-avatar`);
            thumb.src = avatar.getAttribute('src');
            thumb.alt = '';
            thumb.loading = 'lazy';
            button.append(thumb);
        } else {
            button.append(create('span', `${PREFIX}-fallback-avatar`, '📁'));
        }
        const labels = create('span', `${PREFIX}-labels`);
        labels.append(create('span', `${PREFIX}-name`, name));
        labels.append(create('span', `${PREFIX}-subtitle`, `${chats.length} 条已加载聊天`));
        button.append(labels);
        if (chats.some(chat => chat.querySelector('.recentChatPinned, .pinChat.active'))) {
            const pinned = create('span', `${PREFIX}-pin`, '📌');
            pinned.title = '包含置顶聊天';
            button.append(pinned);
        }
        button.append(create('span', `${PREFIX}-arrow`, '▾'));
        const body = create('div', `${PREFIX}-folder-body`);
        body.hidden = !expanded;
        body.id = `${PREFIX}-${simpleHash(key)}`;
        button.setAttribute('aria-controls', body.id);
        for (const chat of chats) body.append(chat);
        button.addEventListener('click', () => {
            const next = body.hidden;
            body.hidden = !next;
            button.setAttribute('aria-expanded', String(next));
            if (next) state.open.add(key); else state.open.delete(key);
            saveOpen();
        });
        wrapper.append(button, body);
        return wrapper;
    }
    function simpleHash(str) {
        let hash = 2166136261;
        for (let i = 0; i < str.length; i++) hash = Math.imul(hash ^ str.charCodeAt(i), 16777619);
        return (hash >>> 0).toString(36);
    }
    function createToolbar() {
        const box = create('div', `${PREFIX}-toolbar`);
        const caption = create('span', `${PREFIX}-caption`, '角色文件夹');
        const toggle = create('button', `${PREFIX}-toggle`);
        toggle.type = 'button';
        toggle.addEventListener('click', () => {
            state.enabled = !state.enabled;
            localStorage.setItem(STORAGE_ENABLED, String(state.enabled));
            schedule();
        });
        box.append(caption, toggle);
        return box;
    }
    function resetList(list) {
        const folders = [...list.querySelectorAll(`:scope > .${PREFIX}-folder`)];
        if (!folders.length) return;
        const entries = folders.flatMap(folder => [...folder.querySelectorAll(':scope > .rcf-folder-body > .recentChat')]);
        // Recover the native display order of cards before this script grouped them.
        entries.sort((a, b) => Number(a.dataset.rcfIndex) - Number(b.dataset.rcfIndex));
        for (const folder of folders) folder.remove();
        const more = list.querySelector(':scope > .showMoreChats');
        for (const chat of entries) {
            if (more) list.insertBefore(chat, more); else list.append(chat);
        }
    }
    function renderList(list) {
        resetList(list);
        const chats = nativeChats(list);
        let toolbar = list.parentElement.querySelector(`:scope > .${PREFIX}-toolbar`);
        if (!toolbar) {
            toolbar = createToolbar();
            list.before(toolbar);
        }
        const toggle = toolbar.querySelector(`.${PREFIX}-toggle`);
        toggle.textContent = state.enabled ? '分组中 · 点击关闭' : '原始列表 · 点击分组';
        toggle.setAttribute('aria-pressed', String(state.enabled));
        if (!state.enabled || !chats.length) return;
        const groups = new Map();
        chats.forEach((chat, i) => {
            chat.dataset.rcfIndex = String(i);
            const key = keyFor(chat);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(chat);
        });
        const more = list.querySelector(':scope > .showMoreChats');
        // First folder is expanded unless the user has previously chosen an expansion state.
        const initialized = localStorage.getItem('rcf-open-initialized-v1') === 'true';
        for (const [key, records] of groups) {
            const first = key === groups.keys().next().value;
            const expanded = initialized ? state.open.has(key) : first;
            const folder = buildFolder(key, records, expanded);
            if (more) list.insertBefore(folder, more); else list.append(folder);
        }
        if (!initialized) {
            const first = groups.keys().next().value;
            if (first) state.open.add(first);
            saveOpen();
            localStorage.setItem('rcf-open-initialized-v1', 'true');
        }
    }
    function update() {
        if (state.busy) return;
        state.busy = true;
        observer?.disconnect();
        try { for (const list of listElements()) renderList(list); }
        catch (err) { console.error('[Recent Chats Folders]', err); }
        finally { state.busy = false; observe(); }
    }
    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(update, 90);
    }
    function observe() {
        if (!observer) observer = new MutationObserver(records => {
            const relevant = records.some(r => [...r.addedNodes, ...r.removedNodes].some(node => {
                if (!isElement(node)) return false;
                if (node.closest?.(`.${PREFIX}-folder, .${PREFIX}-toolbar`)) return false;
                return node.matches?.('.welcomePanel, .recentChatList, .recentChat, .showMoreChats') ||
                    Boolean(node.querySelector?.('.welcomePanel .recentChatList, .recentChatList, .recentChat'));
            }));
            if (relevant) schedule();
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }
    function start() {
        if (!document.body) { document.addEventListener('DOMContentLoaded', start, { once: true }); return; }
        update();
    }
    start();
})();
