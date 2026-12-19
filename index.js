/**
 * Recent Chats Folders 1.3.0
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
        const left = node('span', P + '-caption', '最近的聊天 · 分类');
        const actions = node('div', P + '-toolbar-buttons');
        const create = node('button', P + '-action ' + P + '-create', '📁＋');
        create.type = 'button';
        create.title = '新建自定义分组';
        create.setAttribute('aria-label', '新建自定义分组');
        create.addEventListener('click', addFolder);
        const toggle = node('button', P + '-action ' + P + '-toggle', '☷');
        toggle.type = 'button';
        toggle.title = '切换分组显示';
        toggle.setAttribute('aria-label', '切换分组显示');
        toggle.addEventListener('click', () => {
            state.enabled = !state.enabled;
            localStorage.setItem(KEYS.enabled, String(state.enabled));
            schedule();
        });
        actions.append(create, toggle);
        bar.append(left, actions);
        return bar;
    }
    function ensureToolbar(list) {
        let bar = list.previousElementSibling;
        if (!bar?.classList.contains(P + '-toolbar')) {
            bar = toolbar();
            list.before(bar);
        }
        const toggle = bar.querySelector('.' + P + '-toggle');
        toggle.textContent = state.enabled ? '☷' : '☰';
        toggle.title = state.enabled ? '显示原始聊天列表' : '开启角色分组';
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
    function menu(label, entries) {
        const wrapper = node('details', P + '-menu');
        const trigger = node('summary', P + '-menu-trigger', '···');
        trigger.setAttribute('aria-label', label);
        trigger.title = label;
        const list = node('div', P + '-menu-list');
        for (const entry of entries) {
            const action = node('button', P + '-menu-item' + (entry.danger ? ' ' + P + '-danger' : ''), entry.label);
            action.type = 'button';
            action.addEventListener('click', event => {
                event.stopPropagation();
                wrapper.open = false;
                entry.action();
            });
            list.append(action);
        }
        wrapper.append(trigger, list);
        // Keep just one dropdown open; close on outside taps.
        wrapper.addEventListener('toggle', () => {
            if (!wrapper.open) return;
            for (const other of document.querySelectorAll('.' + P + '-menu[open]')) {
                if (other !== wrapper) other.open = false;
            }
        });
        return wrapper;
    }
    let startingChat = false;
    async function startChat(avatar, title, button) {
        if (startingChat) return;
        startingChat = true;
        button.disabled = true;
        try {
            if (!window.confirm('和「' + title + '」开始新聊天？\n所有旧聊天都会保留。')) return;
            const st = await import('/script.js');
            const context = () => window.SillyTavern.getContext();
            const matches = st.characters.filter(c => c?.avatar === avatar);
            if (matches.length !== 1 || typeof st.doNewChat !== 'function' ||
                typeof st.selectCharacterById !== 'function' || !window.SillyTavern?.getContext) {
                throw new Error('无法确认角色或酒馆版本不支持，请刷新后重试。');
            }
            const id = st.characters.indexOf(matches[0]);
            const busy = () => st.isGenerating?.() || st.is_send_press;
            if (busy()) throw new Error('请等待当前生成结束。');
            await st.selectCharacterById(id, { switchMenu: false });
            const ctx = context();
            if (busy() || ctx.groupId || String(ctx.characterId) !== String(id) ||
                st.characters[id]?.avatar !== avatar) {
                throw new Error('未能切换到指定角色，已停止新建。');
            }
            await st.doNewChat({ deleteCurrentChat: false });
        } catch (error) {
            console.error('[Recent Chats Folders]', error);
            window.alert('开始新聊天时遇到问题，请检查当前会话。\n' + error.message);
        } finally {
            button.disabled = false;
            startingChat = false;
        }
    }

    function characterFolder(key, cards) {
        const section = node('section', P + '-folder ' + P + '-character-folder');
        const line = node('div', P + '-folder-line');
        const toggle = node('button', P + '-folder-header');
        toggle.type = 'button';
        const img = cards[0].querySelector('.avatar img');
        if (img?.getAttribute('src')) {
            const photo = node('img', P + '-avatar');
            photo.src = img.getAttribute('src');
            photo.alt = '';
            photo.loading = 'lazy';
            toggle.append(photo);
        } else toggle.append(node('span', P + '-fallback-avatar', '◻'));
        const labels = node('span', P + '-labels');
        labels.append(node('span', P + '-name', characterTitle(cards[0])));
        labels.append(node('span', P + '-subtitle', cards.length + ' 条聊天'));
        toggle.append(labels, node('span', P + '-arrow', '›'));
        const options = [{
            label: '自动分类',
            action: () => {
                delete state.assignments[key];
                persist();
                schedule();
            }
        }];
        for (const collection of state.collections) {
            options.push({
                label: '移至 · ' + collection.name,
                action: () => {
                    state.assignments[key] = collection.id;
                    state.open.add(collection.id);
                    persist();
                    schedule();
                }
            });
        }
        const body = node('div', P + '-folder-body');
        for (const card of cards) body.append(card);
        toggleBody(toggle, body, key);
        line.append(toggle);
        if (key.startsWith('avatar:')) {
            const title = characterTitle(cards[0]);
            const create = node('button', P + '-action', '＋ 新聊天');
            create.type = 'button';
            create.style.cssText = 'white-space:nowrap;flex:none;font-size:.85em;min-height:38px';
            create.title = '和「' + title + '」开始新聊天，保留旧记录';
            create.setAttribute('aria-label', create.title);
            create.addEventListener('click', event => {
                event.stopPropagation();
                void startChat(key.slice(7), title, create);
            });
            line.append(create);
        }
        line.append(menu('移动角色到分组', options));
        section.append(line, body);
        return section;
    }
    function collectionFolder(collection, members) {
        const section = node('section', P + '-folder ' + P + '-collection');
        const line = node('div', P + '-folder-line');
        const toggle = node('button', P + '-folder-header');
        toggle.type = 'button';
        toggle.append(node('span', P + '-folder-icon', '▰'));
        const labels = node('span', P + '-labels');
        labels.append(node('span', P + '-name', collection.name));
        labels.append(node('span', P + '-subtitle', members.length + ' 个角色'));
        toggle.append(labels, node('span', P + '-arrow', '›'));
        const options = [
            { label: '重命名分组', action: () => renameFolder(collection) },
            { label: '删除分组', danger: true, action: () => deleteFolder(collection) }
        ];
        const body = node('div', P + '-folder-body ' + P + '-collection-body');
        if (!members.length) body.append(node('p', P + '-empty', '暂无角色 · 点击角色右侧 ··· 移动到这里'));
        for (const [key, cards] of members) body.append(characterFolder(key, cards));
        toggleBody(toggle, body, collection.id);
        line.append(toggle, menu('管理分组 ' + collection.name, options));
        section.append(line, body);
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
        if (automatic.length && state.collections.length) insert(node('div', P + '-auto-heading', '自动分类'));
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
