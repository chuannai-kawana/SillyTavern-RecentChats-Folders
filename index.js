/**
 * Recent Chats Folders 1.1.0
 * Groups native welcome-screen chat cards by character and optional user-created collections.
 * No chat-file reads/writes; custom settings are kept only in this browser's localStorage.
 */
(() => {
    'use strict';
    const P = 'rcf';
    const KEYS = {
        enabled: 'rcf-enabled-v1',
        expanded: 'rcf-open-folders-v1',
        initialized: 'rcf-open-initialized-v1',
        collections: 'rcf-collections-v1',
        assignments: 'rcf-assignments-v1',
    };
    const parse = (key, fallback) => {
        try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; }
        catch { return fallback; }
    };
    const storedCollections = parse(KEYS.collections, []);
    const storedAssignments = parse(KEYS.assignments, {});
    const state = {
        enabled: localStorage.getItem(KEYS.enabled) !== 'false',
        open: new Set(parse(KEYS.expanded, []).filter(v => typeof v === 'string')),
        collections: Array.isArray(storedCollections) ? storedCollections.filter(v => v && typeof v.id === 'string' && typeof v.name === 'string') : [],
        assignments: storedAssignments && typeof storedAssignments === 'object' && !Array.isArray(storedAssignments) ? storedAssignments : {},
        busy: false,
    };
    let observer, timer;

    const persist = () => {
        localStorage.setItem(KEYS.collections, JSON.stringify(state.collections));
        localStorage.setItem(KEYS.assignments, JSON.stringify(state.assignments));
        localStorage.setItem(KEYS.expanded, JSON.stringify([...state.open]));
    };
    const node = (tag, cls, text) => {
        const el = document.createElement(tag);
        el.className = cls;
        if (text !== undefined) el.textContent = text;
        return el;
    };
    const lists = () => [...document.querySelectorAll('.welcomePanel .recentChatList')];
    const chatsWithin = list => [...list.querySelectorAll('.recentChat')].filter(el => el.closest('.recentChatList') === list);
    function characterKey(el) {
        const group = String(el.dataset.group || '').trim();
        if (group) return 'group:' + group;
        const avatar = String(el.dataset.avatar || '').trim();
        if (avatar) return 'avatar:' + avatar;
        return 'name:' + (el.querySelector('.characterName')?.textContent?.trim() || '未知角色');
    }
    function characterTitle(el) {
        return el.querySelector('.characterName')?.textContent?.trim() || '未知角色';
    }
    function hash(value) {
        let h = 2166136261;
        for (const c of value) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
        return (h >>> 0).toString(36);
    }
    const saveExpanded = (key, expanded) => {
        if (expanded) state.open.add(key); else state.open.delete(key);
        persist();
    };
    function addFolder() {
        const raw = window.prompt('新建自定义分组名称（最多40字）');
        if (raw === null) return;
        const name = raw.trim().slice(0, 40);
        if (!name) { window.alert('分组名称不能为空'); return; }
        const id = 'custom:' + (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2));
        state.collections.push({ id, name });
        state.open.add(id);
        persist();
        schedule();
    }
    function renameFolder(collection) {
        const raw = window.prompt('修改分组名称', collection.name);
        if (raw === null) return;
        const name = raw.trim().slice(0, 40);
        if (!name) { window.alert('分组名称不能为空'); return; }
        collection.name = name;
        persist();
        schedule();
    }
    function deleteFolder(collection) {
        if (!window.confirm('删除分组「' + collection.name + '」？\n角色和聊天会返回自动分类，不会删除任何聊天文件。')) return;
        state.collections = state.collections.filter(v => v.id !== collection.id);
        for (const [key, folderId] of Object.entries(state.assignments)) {
            if (folderId === collection.id) delete state.assignments[key];
        }
        state.open.delete(collection.id);
        persist();
        schedule();
    }
    function toolbar() {
        const bar = node('div', P + '-toolbar');
        bar.append(node('span', P + '-caption', '聊天记录 · 分类管理'));
        const controls = node('div', P + '-toolbar-buttons');
        const create = node('button', P + '-action ' + P + '-create', '＋ 新建分组');
        create.type = 'button';
        create.addEventListener('click', addFolder);
        const toggle = node('button', P + '-action ' + P + '-toggle');
        toggle.type = 'button';
        toggle.addEventListener('click', () => {
            state.enabled = !state.enabled;
            localStorage.setItem(KEYS.enabled, String(state.enabled));
            schedule();
        });
        controls.append(create, toggle);
        bar.append(controls);
        return bar;
    }
    function ensureToolbar(list) {
        let bar = list.previousElementSibling;
        if (!bar?.classList.contains(P + '-toolbar')) {
            bar = toolbar();
            list.before(bar);
        }
        const toggle = bar.querySelector('.' + P + '-toggle');
        toggle.textContent = state.enabled ? '关闭分组' : '开启分组';
        toggle.setAttribute('aria-pressed', String(state.enabled));
        bar.querySelector('.' + P + '-create').hidden = !state.enabled;
    }
    function reset(list) {
        const wrappers = [...list.querySelectorAll(':scope > .' + P + '-folder')];
        if (!wrappers.length) return;
        const cards = wrappers.flatMap(folder => [...folder.querySelectorAll('.recentChat')]);
        cards.sort((a, b) => (Number(a.dataset.rcfIndex) || 0) - (Number(b.dataset.rcfIndex) || 0));
        for (const wrapper of wrappers) wrapper.remove();
        const more = list.querySelector(':scope > .showMoreChats');
        for (const card of cards) {
            if (more) list.insertBefore(card, more); else list.append(card);
        }
    }
    function toggleBody(button, body, key) {
        const current = state.open.has(key);
        body.hidden = !current;
        button.setAttribute('aria-expanded', String(current));
        body.id = P + '-' + hash(key);
        button.setAttribute('aria-controls', body.id);
        button.addEventListener('click', () => {
            const expanded = body.hidden;
            body.hidden = !expanded;
            button.setAttribute('aria-expanded', String(expanded));
            saveExpanded(key, expanded);
        });
    }
    function characterFolder(key, cards) {
        const section = node('section', P + '-folder ' + P + '-character-folder');
        const header = node('div', P + '-folder-line');
        const button = node('button', P + '-folder-header');
        button.type = 'button';
        const img = cards[0].querySelector('.avatar img');
        if (img?.getAttribute('src')) {
            const photo = node('img', P + '-avatar');
            photo.src = img.getAttribute('src');
            photo.alt = '';
            photo.loading = 'lazy';
            button.append(photo);
        } else button.append(node('span', P + '-fallback-avatar', '📂'));
        const labels = node('span', P + '-labels');
        labels.append(node('span', P + '-name', characterTitle(cards[0])));
        labels.append(node('span', P + '-subtitle', cards.length + ' 条已加载聊天'));
        button.append(labels, node('span', P + '-arrow', '▾'));
        const select = node('select', P + '-assignment');
        select.setAttribute('aria-label', '选择角色「' + characterTitle(cards[0]) + '」所属分组');
        select.title = '移动角色到自定义分组';
        const auto = node('option', '', '自动分类');
        auto.value = '';
        select.append(auto);
        for (const collection of state.collections) {
            const opt = node('option', '', collection.name);
            opt.value = collection.id;
            select.append(opt);
        }
        select.value = state.collections.some(v => v.id === state.assignments[key]) ? state.assignments[key] : '';
        select.addEventListener('change', () => {
            if (select.value) state.assignments[key] = select.value;
            else delete state.assignments[key];
            if (select.value) state.open.add(select.value);
            persist();
            schedule();
        });
        const body = node('div', P + '-folder-body');
        for (const card of cards) body.append(card);
        toggleBody(button, body, key);
        header.append(button, select);
        section.append(header, body);
        return section;
    }
    function collectionFolder(collection, members) {
        const section = node('section', P + '-folder ' + P + '-collection');
        const header = node('div', P + '-folder-line');
        const toggle = node('button', P + '-folder-header');
        toggle.type = 'button';
        toggle.append(node('span', P + '-fallback-avatar', '🗂️'));
        const labels = node('span', P + '-labels');
        labels.append(node('span', P + '-name', collection.name));
        labels.append(node('span', P + '-subtitle', members.length + ' 个角色'));
        toggle.append(labels, node('span', P + '-arrow', '▾'));
        const edit = node('button', P + '-icon-action', '✎');
        edit.type = 'button';
        edit.title = '重命名分组';
        edit.setAttribute('aria-label', '重命名分组 ' + collection.name);
        edit.addEventListener('click', () => renameFolder(collection));
        const remove = node('button', P + '-icon-action', '×');
        remove.type = 'button';
        remove.title = '删除这个分组（不会删除聊天）';
        remove.setAttribute('aria-label', '删除分组 ' + collection.name);
        remove.addEventListener('click', () => deleteFolder(collection));
        const body = node('div', P + '-folder-body ' + P + '-collection-body');
        if (!members.length) body.append(node('p', P + '-empty', '暂无角色。可通过角色右侧的「自动分类」下拉框移入这里。'));
        for (const [key, cards] of members) body.append(characterFolder(key, cards));
        toggleBody(toggle, body, collection.id);
        header.append(toggle, edit, remove);
        section.append(header, body);
        return section;
    }
    function render(list) {
        reset(list);
        ensureToolbar(list);
        const cards = chatsWithin(list);
        if (!state.enabled) return;
        const groups = new Map();
        cards.forEach((card, index) => {
            card.dataset.rcfIndex = String(index);
            const key = characterKey(card);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(card);
        });
        const initialized = localStorage.getItem(KEYS.initialized) === 'true';
        if (!initialized && groups.size) {
            state.open.add(groups.keys().next().value);
            localStorage.setItem(KEYS.initialized, 'true');
            persist();
        }
        const available = new Set(state.collections.map(v => v.id));
        const customMembers = new Map(state.collections.map(v => [v.id, []]));
        const automatic = [];
        for (const entry of groups) {
            const dest = state.assignments[entry[0]];
            if (available.has(dest)) customMembers.get(dest).push(entry);
            else automatic.push(entry);
        }
        const before = list.querySelector(':scope > .showMoreChats');
        const insert = item => {
            if (before) list.insertBefore(item, before); else list.append(item);
        };
        for (const collection of state.collections) insert(collectionFolder(collection, customMembers.get(collection.id)));
        for (const [key, members] of automatic) insert(characterFolder(key, members));
    }
    function update() {
        if (state.busy) return;
        state.busy = true;
        observer?.disconnect();
        try { for (const list of lists()) render(list); }
        catch (error) { console.error('[Recent Chats Folders]', error); }
        finally { state.busy = false; observe(); }
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(update, 100); }
    function observe() {
        if (!observer) observer = new MutationObserver(records => {
            const change = records.some(record => [...record.addedNodes, ...record.removedNodes].some(item => {
                if (item.nodeType !== 1) return false;
                if (item.closest?.('.' + P + '-folder, .' + P + '-toolbar')) return false;
                return item.matches?.('.welcomePanel, .recentChatList, .recentChat, .showMoreChats') ||
                    !!item.querySelector?.('.welcomePanel .recentChatList, .recentChatList, .recentChat');
            }));
            if (change) schedule();
        });
        observer.observe(document.body, { subtree: true, childList: true });
    }
    function start() {
        if (!document.body) { document.addEventListener('DOMContentLoaded', start, { once: true }); return; }
        update();
    }
    start();
})();
