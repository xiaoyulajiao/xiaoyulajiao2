(() => {
  'use strict';

  const STORAGE_KEY = 'chuanshu_conversations_v1';
  const ACTIVE_KEY = 'chuanshu_active_conversation_v1';
  const MAX_CONVERSATIONS = 30;

  const WORLDS = {
    doupo: { id: 'doupo', name: '斗破苍穹', icon: 'icon-flame', introLine: '斗气为尊，异火现世，少年自乌坦城而起。' },
    zhuxian: { id: 'zhuxian', name: '诛仙', icon: 'icon-lotus', introLine: '青云门下，正魔之间，一念可成仙，一念可成魔。' },
    fanren: { id: 'fanren', name: '凡人修仙传', icon: 'icon-mountain', introLine: '天南之地，仙路渺茫，凡人唯有步步为营。' },
    jianlai: { id: 'jianlai', name: '剑来', icon: 'icon-sword', introLine: '浩然天下，骊珠洞天，少年提剑问心。' },
  };

  const API_BASE = window.location.protocol === 'file:' ? 'http://127.0.0.1:8000' : '';
  const api = axios.create({
    baseURL: API_BASE,
    timeout: 150000,
    headers: { 'Content-Type': 'application/json' },
  });

  const elements = {
    body: document.body,
    sidebar: document.getElementById('sidebar'),
    menuButton: document.getElementById('menu-button'),
    sidebarClose: document.getElementById('sidebar-close'),
    sidebarBackdrop: document.getElementById('sidebar-backdrop'),
    brandHome: document.getElementById('brand-home'),
    newChat: document.getElementById('new-chat'),
    worldSwitch: document.getElementById('world-switch'),
    worldChipText: document.getElementById('world-chip-text'),
    worldGrid: document.getElementById('world-grid'),
    hostStatus: document.getElementById('host-status'),
    historyList: document.getElementById('history-list'),
    historyEmpty: document.getElementById('history-empty'),
    historyCount: document.getElementById('history-count'),
    chatScroll: document.getElementById('chat-scroll'),
    messageList: document.getElementById('message-list'),
    conversationTitle: document.getElementById('conversation-title'),
    conversationSubtitle: document.getElementById('conversation-subtitle'),
    input: document.getElementById('message-input'),
    sendButton: document.getElementById('send-button'),
    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toast-message'),
  };

  let conversations = loadConversations();
  let activeId = null;
  let sending = false;
  let toastTimer = null;

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function buildIntro(world) {
    return [
      '宿主绑定成功。',
      '开始穿越——',
      '穿越成功！',
      `宿主您好，我是您的专属**穿书开挂系统**。您当前穿越的世界是「**${world.name}**」——${world.introLine}`,
      '本系统致力于帮助宿主一路开挂，成为此界主宰。本系统的功能有且不限于：',
      '- **提升修为**：助宿主突破境界，解锁血脉与功法。\n- **奖励道具**：丹药、法宝、异火、机缘，皆可入账。\n- **全知全能**：洞察剧情、人物与危机，但因果需由宿主承担。',
      '请宿主准备好称霸世界。',
    ].join('\n\n');
  }

  function getWorld(conversation) {
    return conversation ? WORLDS[conversation.worldId] || null : null;
  }

  function normalizeConversation(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') {
      return null;
    }
    const world = WORLDS[raw.worldId];
    if (!world) {
      return null;
    }
    const messages = Array.isArray(raw.messages)
      ? raw.messages
          .filter(
            (message) =>
              message &&
              (message.role === 'user' || message.role === 'assistant') &&
              typeof message.content === 'string' &&
              message.content.trim()
          )
          .map((message) => ({
            role: message.role,
            content: message.content,
            intro: message.intro === true,
            createdAt: Number(message.createdAt) || Date.now(),
          }))
      : [];

    if (!messages.length) {
      return null;
    }

    return {
      id: raw.id,
      worldId: raw.worldId,
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : world.name,
      messages,
      createdAt: Number(raw.createdAt) || Date.now(),
      updatedAt: Number(raw.updatedAt) || Date.now(),
    };
  }

  function loadConversations() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(raw)) {
        return [];
      }
      return raw
        .map(normalizeConversation)
        .filter(Boolean)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_CONVERSATIONS);
    } catch (error) {
      return [];
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)));
      if (activeId) {
        localStorage.setItem(ACTIVE_KEY, activeId);
      } else {
        localStorage.removeItem(ACTIVE_KEY);
      }
    } catch (error) {
      // 本地存储不可用时仍保持当前会话可用
    }
  }

  function getActiveConversation() {
    return conversations.find((conversation) => conversation.id === activeId) || null;
  }

  function makeTitle(text) {
    const clean = text.replace(/\s+/g, ' ').trim();
    const characters = Array.from(clean);
    return characters.length > 26 ? `${characters.slice(0, 26).join('')}…` : clean;
  }

  function createConversation(world) {
    const now = Date.now();
    const conversation = {
      id: generateId(),
      worldId: world.id,
      title: `${world.name} · 初入此界`,
      messages: [
        { role: 'assistant', content: buildIntro(world), intro: true, createdAt: now },
      ],
      createdAt: now,
      updatedAt: now,
    };
    conversations.unshift(conversation);
    if (conversations.length > MAX_CONVERSATIONS) {
      conversations = conversations.slice(0, MAX_CONVERSATIONS);
    }
    activeId = conversation.id;
    persist();
    return conversation;
  }

  function saveConversation(conversation) {
    conversation.updatedAt = Date.now();
    conversations = [conversation, ...conversations.filter((item) => item.id !== conversation.id)];
    persist();
    renderHistory();
  }

  function formatHistoryTime(timestamp) {
    const date = new Date(timestamp);
    const diff = Date.now() - timestamp;
    if (diff < 60 * 1000) {
      return '刚刚';
    }
    if (diff < 60 * 60 * 1000) {
      return `${Math.floor(diff / (60 * 1000))} 分钟前`;
    }
    if (diff < 24 * 60 * 60 * 1000) {
      return `${Math.floor(diff / (60 * 60 * 1000))} 小时前`;
    }
    const now = new Date();
    if (date.getFullYear() === now.getFullYear()) {
      return `${date.getMonth() + 1}月${date.getDate()}日`;
    }
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
  }

  function formatClock(timestamp) {
    const date = new Date(timestamp || Date.now());
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  function renderHistory() {
    elements.historyList.replaceChildren();
    elements.historyCount.textContent = String(conversations.length);
    elements.historyEmpty.classList.toggle('visible', conversations.length === 0);

    conversations
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .forEach((conversation) => {
        const world = getWorld(conversation);
        const item = document.createElement('div');
        item.className = 'history-item';
        item.dataset.id = conversation.id;
        item.dataset.world = conversation.worldId;
        if (conversation.id === activeId) {
          item.classList.add('active');
        }

        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'history-open';
        openButton.title = `${world.name} · ${conversation.title}`;

        const icon = document.createElement('span');
        icon.className = 'history-icon';
        icon.innerHTML = `<svg class="icon"><use href="#${world.icon}"></use></svg>`;

        const copy = document.createElement('span');
        copy.className = 'history-copy';

        const title = document.createElement('span');
        title.className = 'history-title';
        title.textContent = conversation.title;

        const time = document.createElement('span');
        time.className = 'history-time';
        time.textContent = `${world.name} · ${formatHistoryTime(conversation.updatedAt)}`;

        copy.append(title, time);
        openButton.append(icon, copy);

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'history-delete';
        deleteButton.title = '删除对话';
        deleteButton.setAttribute('aria-label', `删除对话：${conversation.title}`);
        deleteButton.innerHTML = '<svg class="icon"><use href="#icon-trash"></use></svg>';

        item.append(openButton, deleteButton);
        elements.historyList.append(item);
      });
  }

  function updateHeader(conversation) {
    if (!conversation) {
      elements.conversationTitle.textContent = '穿书开挂系统';
      elements.conversationSubtitle.textContent = '天机已启 · 请择界入书';
      return;
    }
    const world = getWorld(conversation);
    const rounds = conversation.messages.filter((message) => message.role === 'user').length;
    elements.conversationTitle.textContent = conversation.title || world.name;
    elements.conversationSubtitle.textContent = `《${world.name}》 · 共 ${rounds} 轮对话 · DeepSeek-V4.1-Flash-1017`;
  }

  function scrollToBottom(behavior = 'smooth') {
    window.requestAnimationFrame(() => {
      elements.chatScroll.scrollTo({
        top: elements.chatScroll.scrollHeight,
        behavior,
      });
    });
  }

  function createMessageElement(message) {
    const isUser = message.role === 'user';
    const isIntro = !isUser && message.intro === true;
    const article = document.createElement('article');
    article.className = `message ${isUser ? 'user' : 'assistant'}${isIntro ? ' intro' : ''}`;

    const avatar = document.createElement('div');
    avatar.className = `message-avatar ${isUser ? 'user' : 'assistant'}`;
    avatar.innerHTML = isUser
      ? '宿'
      : '<svg class="icon"><use href="#icon-spark"></use></svg>';

    const body = document.createElement('div');
    body.className = 'message-body';

    const meta = document.createElement('div');
    meta.className = 'message-meta';

    const author = document.createElement('span');
    author.className = 'message-author';
    author.textContent = isUser ? '宿主' : isIntro ? '穿书开挂系统' : '系统';

    const time = document.createElement('span');
    time.textContent = formatClock(message.createdAt);

    meta.append(author);

    if (isIntro) {
      const badge = document.createElement('span');
      badge.className = 'message-badge';
      badge.textContent = '系统播报';
      meta.append(badge);
    }

    meta.append(time);

    if (!isUser) {
      const copyButton = document.createElement('button');
      copyButton.type = 'button';
      copyButton.className = 'message-copy';
      copyButton.title = '复制系统回复';
      copyButton.setAttribute('aria-label', '复制系统回复');
      copyButton.innerHTML = '<svg class="icon"><use href="#icon-copy"></use></svg>';
      copyButton.addEventListener('click', () => {
        copyText(message.content, '系统回复已复制');
      });
      meta.append(copyButton);
    }

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (isUser) {
      bubble.innerHTML = escapeHtml(message.content).replace(/\n/g, '<br>');
    } else {
      bubble.innerHTML = renderMarkdown(message.content);
    }

    body.append(meta, bubble);
    article.append(avatar, body);
    return article;
  }

  function appendMessage(message) {
    elements.chatScroll.classList.add('has-messages');
    elements.messageList.append(createMessageElement(message));
    scrollToBottom();
  }

  function renderMessages(conversation, scroll = true) {
    elements.messageList.replaceChildren();
    if (!conversation || conversation.messages.length === 0) {
      elements.chatScroll.classList.remove('has-messages');
      updateHeader(null);
      return;
    }

    elements.chatScroll.classList.add('has-messages');
    conversation.messages.forEach((message) => {
      elements.messageList.append(createMessageElement(message));
    });
    updateHeader(conversation);
    if (scroll) {
      scrollToBottom('auto');
    }
  }

  function updateWorldUI(world) {
    elements.worldChipText.textContent = world ? world.name : '未选择世界';
    elements.hostStatus.textContent = world ? `已绑定《${world.name}》` : '等待系统绑定';
  }

  function applyWorld(conversation) {
    const world = getWorld(conversation);
    elements.body.classList.remove('is-selecting');
    elements.body.dataset.world = world.id;
    updateWorldUI(world);
  }

  function showWorldSelection() {
    if (sending) {
      showToast('系统正在推演因果，请稍候再切换世界。', true);
      return;
    }
    activeId = null;
    persist();
    elements.body.classList.add('is-selecting');
    delete elements.body.dataset.world;
    elements.chatScroll.classList.remove('has-messages');
    elements.messageList.replaceChildren();
    elements.input.value = '';
    resizeInput();
    updateSendButton();
    updateHeader(null);
    updateWorldUI(null);
    renderHistory();
    closeSidebar();
    elements.chatScroll.scrollTop = 0;
  }

  function selectWorld(worldId) {
    if (sending) {
      showToast('系统正在推演因果，请稍候再选择世界。', true);
      return;
    }
    const world = WORLDS[worldId];
    if (!world) {
      return;
    }
    const conversation = createConversation(world);
    activeId = conversation.id;
    applyWorld(conversation);
    renderMessages(conversation, false);
    renderHistory();
    window.requestAnimationFrame(() => {
      elements.chatScroll.scrollTop = 0;
    });
    closeSidebar();
    showToast(`天机已启，宿主已入《${world.name}》`);
    window.setTimeout(() => {
      if (!sending) {
        elements.input.focus();
      }
    }, 180);
  }

  function removeTyping() {
    const typing = document.getElementById('typing-message');
    if (typing) {
      typing.remove();
    }
  }

  function showTyping() {
    removeTyping();
    const article = document.createElement('article');
    article.className = 'message assistant typing-message';
    article.id = 'typing-message';
    article.innerHTML = `
      <div class="message-avatar assistant">
        <svg class="icon"><use href="#icon-spark"></use></svg>
      </div>
      <div class="message-body">
        <div class="message-meta">
          <span class="message-author">穿书开挂系统</span>
          <span>正在推演因果</span>
        </div>
        <div class="bubble typing-bubble">
          <div class="typing-dots"><span></span><span></span><span></span></div>
        </div>
      </div>
    `;
    elements.messageList.append(article);
    scrollToBottom();
  }

  function updateSendButton() {
    elements.sendButton.disabled = sending || !elements.input.value.trim();
  }

  function resizeInput() {
    elements.input.style.height = 'auto';
    const nextHeight = Math.min(elements.input.scrollHeight, 180);
    elements.input.style.height = `${nextHeight}px`;
  }

  function setSending(value) {
    sending = value;
    elements.sendButton.classList.toggle('loading', value);
    elements.sendButton.setAttribute('aria-busy', String(value));
    updateSendButton();
  }

  function startNewChat() {
    showWorldSelection();
  }

  function loadConversation(id) {
    if (sending) {
      showToast('系统正在推演因果，请稍候再切换记录。', true);
      return;
    }
    const conversation = conversations.find((item) => item.id === id);
    if (!conversation) {
      return;
    }
    activeId = conversation.id;
    applyWorld(conversation);
    persist();
    renderMessages(conversation);
    renderHistory();
    closeSidebar();
  }

  async function sendMessage(prompt) {
    if (sending) {
      return;
    }

    const conversation = getActiveConversation();
    if (!conversation) {
      showToast('请先选择一个穿越世界。', true);
      return;
    }

    const text = (typeof prompt === 'string' ? prompt : elements.input.value).trim();
    if (!text) {
      return;
    }

    const previousRounds = conversation.messages.filter((message) => message.role === 'user').length;

    const userMessage = {
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };
    conversation.messages.push(userMessage);

    if (previousRounds === 0) {
      conversation.title = makeTitle(text);
    }

    saveConversation(conversation);
    activeId = conversation.id;
    persist();

    elements.messageList.append(createMessageElement(userMessage));
    updateHeader(conversation);
    renderHistory();
    scrollToBottom();

    elements.input.value = '';
    resizeInput();
    setSending(true);
    showTyping();

    try {
      const history = conversation.messages.slice(-24).map((message) => ({
        role: message.role,
        content: message.content,
      }));

      const response = await api.post('/api/chat', {
        world_id: conversation.worldId,
        messages: history,
      });
      const reply = response.data && response.data.reply;

      if (typeof reply !== 'string' || !reply.trim()) {
        throw new Error('EMPTY_REPLY');
      }

      const assistantMessage = {
        role: 'assistant',
        content: reply,
        createdAt: Date.now(),
      };
      conversation.messages.push(assistantMessage);
      saveConversation(conversation);

      if (activeId === conversation.id) {
        removeTyping();
        appendMessage(assistantMessage);
        updateHeader(conversation);
      }
    } catch (error) {
      if (activeId === conversation.id) {
        removeTyping();
      }
      showToast(getErrorMessage(error), true);
    } finally {
      setSending(false);
      if (activeId === conversation.id) {
        elements.input.focus();
      }
    }
  }

  function getErrorMessage(error) {
    if (error && error.message === 'EMPTY_REPLY') {
      return '系统没有返回有效内容，请重新下达指令。';
    }
    if (error && error.response) {
      const detail = error.response.data && error.response.data.detail;
      if (typeof detail === 'string' && detail) {
        return detail;
      }
      if (error.response.status === 502) {
        return 'AI 服务暂时不可用，请稍后重试。';
      }
      if (error.response.status === 504) {
        return 'AI 响应超时，请稍后重试。';
      }
    }
    if (error && error.code === 'ECONNABORTED') {
      return '请求超时，请稍后重试。';
    }
    if (error && !error.response) {
      return '无法连接后端服务，请确认 FastAPI 已启动。';
    }
    return '发送失败，请稍后重试。';
  }

  function showToast(message, isError = false) {
    clearTimeout(toastTimer);
    elements.toastMessage.textContent = message;
    elements.toast.classList.toggle('error', isError);
    const use = elements.toast.querySelector('use');
    if (use) {
      use.setAttribute('href', isError ? '#icon-close' : '#icon-check');
    }
    elements.toast.classList.add('show');
    toastTimer = setTimeout(() => {
      elements.toast.classList.remove('show');
    }, isError ? 4200 : 2400);
  }

  async function copyText(text, successMessage = '已复制到剪贴板') {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        showToast(successMessage);
        return;
      }
      throw new Error('CLIPBOARD_UNAVAILABLE');
    } catch (error) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.append(textarea);
      textarea.focus();
      textarea.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch (copyError) {
        copied = false;
      }
      textarea.remove();
      showToast(copied ? successMessage : '复制失败，请手动选择文本。', !copied);
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInline(text) {
    return text
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }

  function buildCodeBlock(block) {
    return `
      <div class="code-block">
        <div class="code-toolbar">
          <span>${escapeHtml(block.lang || 'code')}</span>
          <button type="button" class="code-copy">复制</button>
        </div>
        <pre><code>${escapeHtml(block.code)}</code></pre>
      </div>
    `;
  }

  function renderMarkdown(markdown) {
    const codeBlocks = [];
    const inlineCodes = [];
    let source = String(markdown).replace(/\r\n/g, '\n');

    source = source.replace(/```([\w.+-]*)[ \t]*\n?([\s\S]*?)```/g, (match, lang, code) => {
      const index = codeBlocks.length;
      codeBlocks.push({
        lang: lang || 'code',
        code: code.replace(/\n$/, ''),
      });
      return `\n\n@@CODEBLOCK_${index}@@\n\n`;
    });

    source = escapeHtml(source);
    source = source.replace(/`([^`\n]+)`/g, (match, code) => {
      const index = inlineCodes.length;
      inlineCodes.push(`<code>${code}</code>`);
      return `@@INLINECODE_${index}@@`;
    });

    const lines = source.split('\n');
    const html = [];
    let paragraph = [];
    let listType = null;
    let quoteLines = [];

    const flushParagraph = () => {
      if (paragraph.length) {
        html.push(`<p>${paragraph.join(' ')}</p>`);
        paragraph = [];
      }
    };

    const closeList = () => {
      if (listType) {
        html.push(`</${listType}>`);
        listType = null;
      }
    };

    const flushQuote = () => {
      if (quoteLines.length) {
        html.push(`<blockquote>${quoteLines.join('<br>')}</blockquote>`);
        quoteLines = [];
      }
    };

    const flushAll = () => {
      flushParagraph();
      flushQuote();
      closeList();
    };

    for (const line of lines) {
      const trimmed = line.trim();

      if (!trimmed) {
        flushAll();
        continue;
      }

      const codeMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
      if (codeMatch) {
        flushAll();
        const block = codeBlocks[Number(codeMatch[1])];
        if (block) {
          html.push(buildCodeBlock(block));
        }
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        flushAll();
        const level = headingMatch[1].length;
        html.push(`<h${level}>${formatInline(headingMatch[2])}</h${level}>`);
        continue;
      }

      if (/^([-*_])\1{2,}$/.test(trimmed)) {
        flushAll();
        html.push('<hr>');
        continue;
      }

      const quoteMatch = trimmed.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        flushParagraph();
        closeList();
        quoteLines.push(formatInline(quoteMatch[1]));
        continue;
      }
      flushQuote();

      const unorderedMatch = trimmed.match(/^[-*+]\s+(.+)$/);
      const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);

      if (unorderedMatch || orderedMatch) {
        flushParagraph();
        const type = unorderedMatch ? 'ul' : 'ol';
        const content = (unorderedMatch || orderedMatch)[1];
        if (listType && listType !== type) {
          closeList();
        }
        if (!listType) {
          html.push(`<${type}>`);
          listType = type;
        }
        html.push(`<li>${formatInline(content)}</li>`);
        continue;
      }

      closeList();
      paragraph.push(formatInline(trimmed));
    }

    flushAll();

    return html
      .join('\n')
      .replace(/@@INLINECODE_(\d+)@@/g, (match, index) => inlineCodes[Number(index)] || '');
  }

  function openSidebar() {
    elements.body.classList.add('sidebar-open');
    elements.menuButton.setAttribute('aria-expanded', 'true');
    elements.sidebarClose.focus();
  }

  function closeSidebar() {
    elements.body.classList.remove('sidebar-open');
    elements.menuButton.setAttribute('aria-expanded', 'false');
  }

  // 事件绑定
  elements.newChat.addEventListener('click', startNewChat);
  elements.worldSwitch.addEventListener('click', startNewChat);
  elements.brandHome.addEventListener('click', (event) => {
    event.preventDefault();
    startNewChat();
  });

  elements.menuButton.addEventListener('click', openSidebar);
  elements.sidebarClose.addEventListener('click', closeSidebar);
  elements.sidebarBackdrop.addEventListener('click', closeSidebar);

  elements.worldGrid.addEventListener('click', (event) => {
    const card = event.target.closest('.world-card');
    if (card && card.dataset.world) {
      selectWorld(card.dataset.world);
    }
  });

  elements.historyList.addEventListener('click', (event) => {
    const deleteButton = event.target.closest('.history-delete');
    if (deleteButton) {
      const item = deleteButton.closest('.history-item');
      if (!item) {
        return;
      }
      if (sending && item.dataset.id === activeId) {
        showToast('系统正在推演因果，暂时无法删除当前记录。', true);
        return;
      }
      conversations = conversations.filter((conversation) => conversation.id !== item.dataset.id);
      if (activeId === item.dataset.id) {
        showWorldSelection();
      } else {
        persist();
        renderHistory();
      }
      showToast('穿越记录已删除');
      return;
    }

    const openButton = event.target.closest('.history-open');
    if (openButton) {
      const item = openButton.closest('.history-item');
      if (item) {
        loadConversation(item.dataset.id);
      }
    }
  });

  elements.sendButton.addEventListener('click', () => sendMessage());

  elements.input.addEventListener('input', () => {
    resizeInput();
    updateSendButton();
  });

  elements.input.addEventListener('compositionstart', () => {
    elements.input.dataset.composing = 'true';
  });

  elements.input.addEventListener('compositionend', () => {
    elements.input.dataset.composing = 'false';
  });

  elements.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (elements.input.dataset.composing === 'true' || event.isComposing) {
        return;
      }
      event.preventDefault();
      sendMessage();
    }
  });

  elements.messageList.addEventListener('click', async (event) => {
    const copyButton = event.target.closest('.code-copy');
    if (!copyButton) {
      return;
    }
    const block = copyButton.closest('.code-block');
    const code = block && block.querySelector('code');
    if (!code) {
      return;
    }
    await copyText(code.textContent, '代码已复制');
    const original = copyButton.textContent;
    copyButton.textContent = '已复制';
    setTimeout(() => {
      copyButton.textContent = original;
    }, 1500);
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      startNewChat();
    }
    if (event.key === 'Escape') {
      closeSidebar();
    }
  });

  // 初始化
  renderHistory();
  const savedActiveId = localStorage.getItem(ACTIVE_KEY);
  const savedConversation = conversations.find((conversation) => conversation.id === savedActiveId);

  if (savedConversation) {
    activeId = savedConversation.id;
    applyWorld(savedConversation);
    renderMessages(savedConversation, false);
    scrollToBottom('auto');
  } else {
    showWorldSelection();
  }

  resizeInput();
  updateSendButton();
})();
