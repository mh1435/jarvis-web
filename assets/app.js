    function syncDefaultGems() {
      const saved = JSON.parse(accountRead('jarvis_gems') || 'null');
      const defaults = DEFAULT_GEMS.map(d => ({ ...d }));
      if (!Array.isArray(saved) || !saved.length) return defaults;
      const defaultIds = new Set(defaults.map(d => d.id));
      const customWithFishId = saved.filter(g => !defaultIds.has(g.id) && g.fishId && g.fishId.trim().length > 0);
      return [...defaults, ...customWithFishId];
    }

    const sessionForStorage = (() => {
      try { return JSON.parse(localStorage.getItem('jarvis_google_session_v1') || 'null'); } catch (_) { return null; }
    })();
    const accountRead = key => localStorage.getItem(sessionForStorage?.email ? `${sessionForStorage.email.toLowerCase()}::${key}` : key);

    const state = {
      model: accountRead('jarvis_model') || 'openai/gpt-oss-120b',
      groqKey: accountRead('jarvis_groq_key') || '',
      hfKey: accountRead('jarvis_hf_key') || '',
      fishKey: accountRead('jarvis_fish_key') || '',
      fishModel: accountRead('jarvis_fish_model') || 's2.1-pro-free',
      gems: syncDefaultGems(),
      activeGemId: accountRead('jarvis_active_gem') || 'jarvis',
      customInstructions: accountRead('jarvis_instructions') || '',
      temperature: parseFloat(accountRead('jarvis_temp') || '0.75'),
      maxTokens: parseInt(accountRead('jarvis_max_tokens') || '2048', 10),
      enterToSend: accountRead('jarvis_enter') !== 'false',
      personalIntel: accountRead('jarvis_pi') !== 'false',
      autoSpeak: accountRead('jarvis_autospeak') === 'true',
      theme: accountRead('jarvis_theme') || 'dark',
      chats: JSON.parse(accountRead('jarvis_chats') || '[]'),
      activeChatId: null,
      activeModes: [],
      attachments: [],
      settingsSubpage: null,
      editingGemId: null
    };
    if (!state.gems.some(g => g.id === state.activeGemId)) state.activeGemId = 'jarvis';

    const $ = id => document.getElementById(id);

    function showToast(msg) {
      const t = $('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove('show'), 2400);
    }

    const systemTheme = window.matchMedia('(prefers-color-scheme: light)');
    function applyTheme() {
      const isLight = state.theme === 'light' || (state.theme === 'system' && systemTheme.matches);
      document.documentElement.classList.toggle('light', isLight);
      document.querySelector('meta[name="theme-color"]').content = isLight ? '#f6f6f8' : '#080809';
    }
    applyTheme();
    systemTheme.addEventListener('change', applyTheme);

    // The iOS keyboard can shrink the visible viewport without resizing the page.
    const mobileViewport = window.visualViewport;
    const compactLayout = window.matchMedia('(max-width: 639px)');
    function updateMobileViewport() {
      const rootStyle = document.documentElement.style;
      if (!compactLayout.matches || !mobileViewport || mobileViewport.scale !== 1) {
        rootStyle.removeProperty('--mobile-visible-height');
        rootStyle.removeProperty('--mobile-bottom-inset');
        return;
      }
      rootStyle.setProperty('--mobile-visible-height', Math.round(mobileViewport.height) + 'px');
      const inset = window.innerHeight - mobileViewport.height - mobileViewport.offsetTop;
      rootStyle.setProperty('--mobile-bottom-inset', Math.max(0, Math.round(inset)) + 'px');
    }
    mobileViewport?.addEventListener('resize', updateMobileViewport);
    mobileViewport?.addEventListener('scroll', updateMobileViewport);
    compactLayout.addEventListener('change', updateMobileViewport);
    updateMobileViewport();

    function saveState() {
      localStorage.setItem('jarvis_model', state.model);
      localStorage.setItem('jarvis_groq_key', state.groqKey);
      localStorage.setItem('jarvis_hf_key', state.hfKey);
      localStorage.setItem('jarvis_fish_key', state.fishKey);
      localStorage.setItem('jarvis_fish_model', state.fishModel);
      localStorage.setItem('jarvis_gems', JSON.stringify(state.gems));
      localStorage.setItem('jarvis_active_gem', state.activeGemId);
      localStorage.setItem('jarvis_instructions', state.customInstructions);
      localStorage.setItem('jarvis_temp', String(state.temperature));
      localStorage.setItem('jarvis_max_tokens', String(state.maxTokens));
      localStorage.setItem('jarvis_enter', String(state.enterToSend));
      localStorage.setItem('jarvis_pi', String(state.personalIntel));
      localStorage.setItem('jarvis_autospeak', String(state.autoSpeak));
      localStorage.setItem('jarvis_theme', state.theme);
      localStorage.setItem('jarvis_chats', JSON.stringify(state.chats));
    }
    function getActiveGem() {
      return state.gems.find(g => g.id === state.activeGemId) || state.gems[0];
    }

    function escapeHtml(str) {
      return String(str).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
    }

    function syncGemUI() {
      const gem = getActiveGem();
      $('heroTitle').textContent = `Chat with ${gem.name}`;
      $('promptInput').placeholder = `Talk to ${gem.name}...`;
      $('sidebarActiveGemLabel').textContent = gem.name;
      $('sheetGemName').textContent = gem.name;
      $('sidebarGemsList').innerHTML = state.gems.map(g => `
        <button class="gem-item ${g.id === gem.id ? 'active' : ''}" data-gem-id="${g.id}">
          <div class="gem-item-left">
            <svg viewBox="0 0 24 24" style="width:15px;height:15px"><polygon points="12 2 19 9 12 22 5 9 12 2"/></svg>
            <span>${escapeHtml(g.name)}</span>
          </div>
          <span class="gem-badge">Fish ID</span>
        </button>
      `).join('');
      document.dispatchEvent(new Event('jarvis:gem-changed'));
    }
    syncGemUI();

    $('sidebarGemsList').onclick = e => {
      const btn = e.target.closest('[data-gem-id]');
      if (!btn) return;
      state.activeGemId = btn.dataset.gemId;
      saveState(); syncGemUI(); toggleSidebar(false);
      showToast(`Switched to ${getActiveGem().name}`);
    };
    $('sidebarManageGems').onclick = () => {
      toggleSidebar(false);
      state.settingsSubpage = 'gems';
      renderSettings();
      $('settingsScreen').classList.add('open');
    };

    function renderModels() {
      const cur = MODELS.find(m => m.id === state.model) || MODELS[0];
      $('currentModelLabel').textContent = cur.label;
      const groups = [...new Set(MODELS.map(m => m.group))];
      $('modelPopover').innerHTML = groups.map(g => `
        <div class="popover-group-title">${g}</div>
        ${MODELS.filter(m => m.group === g).map(m => `
          <button class="model-option ${m.id === state.model ? 'selected' : ''}" data-model="${m.id}">
            <div>
              <div class="model-option-name">${m.label} <span style="color:var(--text-muted);font-weight:400;">(${m.id})</span></div>
              <div class="model-option-desc">${m.desc}</div>
            </div>
            ${m.id === state.model ? '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
          </button>
        `).join('')}
      `).join('');
    }
    renderModels();

    $('modelBtn').onclick = e => { e.stopPropagation(); $('modelPopover').classList.toggle('open'); };
    $('modelPopover').onclick = e => {
      const btn = e.target.closest('[data-model]');
      if (!btn) return;
      state.model = btn.dataset.model;
      saveState(); renderModels();
      $('modelPopover').classList.remove('open');
    };
    document.addEventListener('click', () => $('modelPopover').classList.remove('open'));

    function toggleSidebar(open) {
      $('sidebar').classList.toggle('open', open);
      $('sidebarBackdrop').classList.toggle('open', open);
      $('menuBtn').setAttribute('aria-expanded', String(open));
    }
    $('menuBtn').onclick = () => {
      toggleSidebar(true);
      $('closeSidebarBtn').focus();
    };
    $('closeSidebarBtn').onclick = () => {
      toggleSidebar(false);
      $('menuBtn').focus();
    };
    $('sidebarBackdrop').onclick = () => $('closeSidebarBtn').click();
    $('sidebar').addEventListener('keydown', event => {
      if (event.key === 'Escape' && $('sidebar').classList.contains('open')) $('closeSidebarBtn').click();
    });

    function renderChatList() {
      $('chatHistoryList').innerHTML = state.chats.length
        ? state.chats.map(c => `
            <div class="chat-item ${c.id === state.activeChatId ? 'active' : ''}" data-cid="${c.id}">
              <span class="chat-item-title">${escapeHtml(c.title)}</span>
              <button class="chat-del-btn" data-del-cid="${c.id}" aria-label="Delete chat">
                <svg viewBox="0 0 24 24" style="width:14px;height:14px"><path d="M18 6 6 18M6 6l12 12"/></svg>
              </button>
            </div>
          `).join('')
        : '<div style="padding:10px 12px;font-size:12.5px;color:var(--text-muted);">No conversations yet</div>';
    }
    $('chatHistoryList').onclick = e => {
      const del = e.target.closest('[data-del-cid]');
      if (del) {
        e.stopPropagation();
        const id = del.dataset.delCid;
        state.chats = state.chats.filter(c => c.id !== id);
        if (state.activeChatId === id) state.activeChatId = null;
        saveState(); renderChatList(); renderMessages();
        return;
      }
      const item = e.target.closest('[data-cid]');
      if (!item) return;
      state.activeChatId = item.dataset.cid;
      renderChatList(); renderMessages(); toggleSidebar(false);
    };
    $('newChatBtn').onclick = () => {
      state.activeChatId = null;
      renderChatList(); renderMessages(); toggleSidebar(false);
    };

    function formatMessage(text) {
      const escaped = escapeHtml(text);
      return escaped
        .replace(/```([\s\S]*?)```/g, (_, code) => `<pre><code>${code.trim()}</code></pre>`)
        .replace(/`([^`]+)`/g, '<code>$1</code>');
    }

    function extractHtmlBlock(text) {
      const match = text.match(/```(?:html|xml|svg)?\s*([\s\S]*?)```/i);
      return match ? match[1].trim() : null;
    }

    function renderMessages() {
      const chat = state.chats.find(c => c.id === state.activeChatId);
      const msgs = chat ? chat.messages : [];
      $('emptyState').style.display = msgs.length ? 'none' : 'block';
      $('messagesList').innerHTML = msgs.map((m, i) => `
        <div class="msg ${m.role === 'user' ? 'user' : 'assistant'}">
          ${m.role === 'assistant' && Array.isArray(m.trace) && m.trace.length ? `<div class="agent-trace"><span class="agent-trace-dot"></span><span>${m.trace.map(escapeHtml).join(' · ')}</span></div>` : ''}
          <div class="msg-bubble">${m.role === 'assistant' ? formatMessage(m.content) : escapeHtml(m.content)}</div>
          ${m.role === 'assistant' && m.draft ?
            `<button type="button" class="assistant-button assistant-receipt" data-assistant-draft="${i}">Review action</button>` : ''}
          ${m.role === 'assistant' && m.content !== '...' ? `
            <div class="msg-actions">
              <button class="msg-chip-btn" data-tts="${i}">Speak (${escapeHtml(m.persona?.name || getActiveGem().name)})</button>
              <button class="msg-chip-btn" data-copy="${i}">Copy</button>
              ${extractHtmlBlock(m.content) ? `<button class="msg-chip-btn" data-open-canvas="${i}">Open in Canvas</button>` : ''}
            </div>
          ` : ''}
        </div>
      `).join('');
      $('chatScroll').scrollTop = $('chatScroll').scrollHeight;
    }

    function toggleSheet(open) {
      $('plusSheet').classList.toggle('open', open);
      $('sheetBackdrop').classList.toggle('open', open);
      $('piSheetSwitch').classList.toggle('on', state.personalIntel);
      $('sheetGemName').textContent = getActiveGem().name;
    }
    $('plusBtn').onclick = () => toggleSheet(true);
    $('sheetBackdrop').onclick = () => toggleSheet(false);

    $('actSwitchGem').onclick = () => {
      toggleSheet(false);
      state.settingsSubpage = 'gems';
      renderSettings();
      $('settingsScreen').classList.add('open');
    };

    function renderPills() {
      const items = [
        ...state.activeModes.map(m => `<span class="mode-pill">${escapeHtml(m)} <button data-rm-mode="${escapeHtml(m)}">×</button></span>`),
        ...state.attachments.map((a, idx) => `<span class="mode-pill">${escapeHtml(a.name)} <button data-rm-att="${idx}">×</button></span>`)
      ];
      $('activePills').innerHTML = items.join('');
    }
    $('activePills').onclick = e => {
      if (e.target.dataset.rmMode) {
        state.activeModes = state.activeModes.filter(x => x !== e.target.dataset.rmMode);
        renderPills();
      }
      if (e.target.dataset.rmAtt !== undefined) {
        state.attachments.splice(Number(e.target.dataset.rmAtt), 1);
        renderPills();
      }
    };

    document.querySelectorAll('[data-mode]').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.mode;
        if (!state.activeModes.includes(mode)) state.activeModes.push(mode);
        renderPills(); toggleSheet(false);
      };
    });

    $('piSheetRow').onclick = () => {
      state.personalIntel = !state.personalIntel;
      saveState();
      $('piSheetSwitch').classList.toggle('on', state.personalIntel);
    };

    $('actPhotos').onclick = () => { toggleSheet(false); $('photoInput').click(); };
    $('actCamera').onclick = () => { toggleSheet(false); $('cameraInput').click(); };
    $('actFiles').onclick = () => { toggleSheet(false); $('fileInput').click(); };
    $('actSnippet').onclick = () => {
      toggleSheet(false);
      const val = prompt('Paste code snippet or reference URL:');
      if (val && val.trim()) {
        state.attachments.push({ name: val.trim().slice(0, 26) + (val.length > 26 ? '...' : ''), content: val.trim() });
        renderPills();
      }
    };

    ['fileInput', 'photoInput', 'cameraInput'].forEach(id => {
      $(id).onchange = e => {
        const f = e.target.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const isText = f.type.startsWith('text/') || /\.(txt|md|json|js|py|java|html|css|csv|xml)$/i.test(f.name);
          state.attachments.push({
            name: f.name,
            content: isText ? `[File: ${f.name}]\n${String(reader.result).slice(0, 8000)}` : `[Attached media: ${f.name}]`
          });
          renderPills();
        };
        if (f.type.startsWith('text/') || /\.(txt|md|json|js|py|java|html|css|csv|xml)$/i.test(f.name)) {
          reader.readAsText(f);
        } else {
          state.attachments.push({ name: f.name, content: `[Attached media: ${f.name}]` });
          renderPills();
        }
        e.target.value = '';
      };
    });

    $('actCanvas').onclick = () => { toggleSheet(false); $('canvasModal').classList.add('open'); };
    $('closeCanvasBtn').onclick = () => $('canvasModal').classList.remove('open');
    $('copyCanvasBtn').onclick = () => { navigator.clipboard?.writeText($('canvasCode').value); showToast('Canvas code copied'); };
    $('tabCode').onclick = () => {
      $('tabCode').classList.add('active'); $('tabPreview').classList.remove('active');
      $('canvasCode').style.display = 'block'; $('canvasPreview').style.display = 'none';
    };
    $('tabPreview').onclick = () => {
      $('tabPreview').classList.add('active'); $('tabCode').classList.remove('active');
      $('canvasCode').style.display = 'none'; $('canvasPreview').style.display = 'block';
      $('canvasPreview').srcdoc = $('canvasCode').value;
    };

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognizer = null;
    if (SpeechRec) {
      recognizer = new SpeechRec();
      recognizer.continuous = false;
      recognizer.interimResults = false;
      recognizer.onresult = e => {
        $('promptInput').value = ($('promptInput').value + ' ' + e.results[0][0].transcript).trim();
        $('micBtn').classList.remove('listening');
      };
      recognizer.onerror = () => $('micBtn').classList.remove('listening');
      recognizer.onend = () => $('micBtn').classList.remove('listening');
    }
    $('micBtn').onclick = () => {
      if (!recognizer) { showToast('Speech dictation unavailable in this browser'); return; }
      $('micBtn').classList.add('listening');
      recognizer.start();
    };

    async function speakText(text, persona = getActiveGem(), verbatim = false) {
      const key = (state.fishKey || '').trim();
      if (!key) throw new Error('Add Fish Audio API key in Settings first');
      const cleanText = (verbatim ? text : text.replace(/```[\s\S]*?```/g, '').replace(/[*_#`]/g, '')).trim().slice(0, 800);
      if (!cleanText) throw new Error('Nothing to speak');

      const player = new Audio();
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${key}`,
          'Content-Type': 'application/json',
          'model': state.fishModel || 's1'
        },
        body: JSON.stringify({
          text: cleanText,
          format: 'mp3',
          reference_id: persona.voiceId || persona.fishId,
          model: state.fishModel || 's1'
        })
      });

      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        throw new Error(`Fish Audio ${res.status}: ${errTxt.slice(0, 90) || 'Request rejected'}`);
      }

      const blob = await res.blob();
      if (!blob || blob.size < 100) throw new Error('Empty audio returned');
      const audioUrl = URL.createObjectURL(blob);
      player.src = audioUrl;
      player.onended = () => URL.revokeObjectURL(audioUrl);
      await player.play();
    }

    async function sendMessage(overrideText) {
      const raw = (overrideText !== undefined ? overrideText : $('promptInput').value).trim();
      if (!raw || $('sendBtn').disabled) return;
      const explicitAction = jarvisAssistant.intent(raw);
      if (['manage', 'search'].includes(explicitAction)) {
        if (explicitAction === 'search') jarvisAssistant.search(raw);
        else document.getElementById('assistantOpen').click();
        $('promptInput').value = '';
        return;
      }
      $('sendBtn').disabled = true;
      $('promptInput').value = '';
      $('promptInput').style.height = 'auto';

      if (!state.activeChatId) {
        const id = String(Date.now());
        state.chats.unshift({ id, title: raw.slice(0, 38), messages: [] });
        state.activeChatId = id;
      }
      const chat = state.chats.find(c => c.id === state.activeChatId);
      const action = explicitAction || chat.messages.at(-1)?.actionQuestion;
      const prefix = [
        state.activeModes.length ? `[Active Modes: ${state.activeModes.join(', ')}]` : '',
        ...state.attachments.map(a => a.content)
      ].filter(Boolean).join('\n');

      chat.messages.push({ role: 'user', content: prefix ? `${prefix}\n\n${raw}` : raw });
      state.attachments = [];
      renderPills(); renderChatList(); renderMessages();

      const modelMeta = MODELS.find(m => m.id === state.model) || MODELS[0];
      const apiKey = modelMeta.provider === 'groq' ? state.groqKey : state.hfKey;
      const gem = jarvisAssistant.addressedPersona(raw, state.gems) || getActiveGem();

      const roleplayRule = 'Stay strictly in character in your word choice, rhythm, and attitude so the reply sounds natural when read aloud by your voice model, while still answering the user accurately.';
      const sysParts = [gem.prompt, roleplayRule];
      if (state.personalIntel && state.customInstructions) sysParts.push(state.customInstructions);
      if (action) sysParts.push(jarvisAssistant.instructions(action));

      const payload = {
        model: state.model,
        temperature: state.temperature,
        max_tokens: action === 'app' ? Math.max(8192, state.maxTokens) : state.maxTokens,
        messages: [
          { role: 'system', content: sysParts.join('\n\n') },
          ...chat.messages.map(m => ({ role: m.role, content: m.content }))
        ]
      };

      const pendingMessage = {
        role: 'assistant', content: '...', persona: { name: gem.name, voiceId: gem.fishId }
      };
      chat.messages.push(pendingMessage);
      saveState();
      renderMessages();

      const callLLM = async (messagesList) => {
        const reqPayload = { ...payload, messages: messagesList };
        let r;
        if (apiKey) {
          const endpoint = modelMeta.provider === 'groq'
            ? 'https://api.groq.com/openai/v1/chat/completions'
            : 'https://router.huggingface.co/v1/chat/completions';
          r = await fetch(endpoint, {
            signal: AbortSignal.timeout(45000),
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify(reqPayload)
          });
        } else {
          r = await fetch('/api/chat', {
            signal: AbortSignal.timeout(45000),
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...reqPayload, provider: modelMeta.provider })
          });
        }
        if (!r.ok && !apiKey) {
          throw Object.assign(new Error(`Missing ${modelMeta.provider === 'groq' ? 'Groq' : 'Hugging Face'} API key. Open Menu -> Settings -> Manage account & API keys to paste your key.`), { isMissingKey: true });
        }
        const d = await r.json();
        return { ok: r.ok, reply: d?.choices?.[0]?.message?.content || d?.reply || d?.error?.message || 'No response returned.' };
      };

      try {
        if (jarvisAssistant.shouldUseAgent?.(raw, action)) {
          const agentOut = await jarvisAssistant.runAgentTurn({
            prompt: raw, chat, gem, sysParts,
            callLLM: async (msgs) => (await callLLM(msgs)).reply
          });
          pendingMessage.content = agentOut.content;
          if (agentOut.trace?.length) pendingMessage.trace = agentOut.trace;
        } else {
          const { ok, reply } = await callLLM(payload.messages);
          if (action && ok) Object.assign(pendingMessage, jarvisAssistant.parseDraft(action, reply, gem, raw));
          else pendingMessage.content = reply;
        }
        if ((state.autoSpeak || window.jarvisDockAutoSpeak?.()) && state.fishKey) {
          speakText(pendingMessage.content, gem).catch(() => {});
        }
      } catch (err) {
        pendingMessage.content = err.isMissingKey
          ? err.message
          : (apiKey ? `Network error: ${err.message}` : `Missing ${modelMeta.provider === 'groq' ? 'Groq' : 'Hugging Face'} API key. Open Menu -> Settings -> Manage account & API keys to add your key.`);
      }

      saveState();
      $('sendBtn').disabled = false;
      if (state.activeChatId === chat.id) renderMessages();
    }

    $('sendBtn').onclick = () => sendMessage();
    document.querySelectorAll('[data-starter-prompt]').forEach(button => {
      button.onclick = () => {
        $('promptInput').value = button.dataset.starterPrompt;
        $('promptInput').focus();
      };
    });
    $('promptInput').addEventListener('input', function() {
      this.style.height = 'auto';
      this.style.height = Math.min(this.scrollHeight, 150) + 'px';
    });
    $('promptInput').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && state.enterToSend) {
        e.preventDefault(); sendMessage();
      }
    });

    $('messagesList').onclick = async e => {
      const draftButton = e.target.closest('[data-assistant-draft]');
      if (draftButton) {
        const chat = state.chats.find(item => item.id === state.activeChatId);
        const message = chat?.messages[Number(draftButton.dataset.assistantDraft)];
        if (message?.draft) jarvisAssistant.showDraft(message.draft, message);
        return;
      }
      const chat = state.chats.find(c => c.id === state.activeChatId);
      if (!chat) return;

      const copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        navigator.clipboard?.writeText(chat.messages[Number(copyBtn.dataset.copy)]?.content || '');
        showToast('Copied to clipboard');
        return;
      }

      const canvasBtn = e.target.closest('[data-open-canvas]');
      if (canvasBtn) {
        const block = extractHtmlBlock(chat.messages[Number(canvasBtn.dataset.openCanvas)]?.content || '');
        if (block) {
          $('canvasCode').value = block;
          $('canvasModal').classList.add('open');
          $('tabPreview').click();
        }
        return;
      }

      const ttsBtn = e.target.closest('[data-tts]');
      if (!ttsBtn) return;
      const message = chat.messages[Number(ttsBtn.dataset.tts)];
      if (!message?.content) return;

      const origLabel = ttsBtn.textContent;
      ttsBtn.textContent = 'Synthesizing...';
      try {
        await speakText(message.content, message.persona);
      } catch (err) {
        showToast(err.message);
      } finally {
        ttsBtn.textContent = origLabel;
      }
    };

    $('openSettingsBtn').onclick = () => {
      toggleSidebar(false);
      state.settingsSubpage = null;
      renderSettings();
      $('settingsScreen').classList.add('open');
    };
    $('settingsBackBtn').onclick = () => {
      if (state.settingsSubpage) { state.settingsSubpage = null; renderSettings(); }
      else { $('settingsScreen').classList.remove('open'); }
    };

    function renderSettings() {
      const body = $('settingsBody');
      const activeGem = getActiveGem();

      if (!state.settingsSubpage) {
        $('settingsHeaderTitle').textContent = 'Settings';
        body.innerHTML = `
          <div class="settings-group">
            <button class="settings-row" data-sub="keys">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 14.5-4 16 0"/></svg><span>Manage account & API keys</span></div>
              <div class="settings-row-right"><span>${state.groqKey || state.hfKey ? 'Saved' : 'BYOK'}</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" data-sub="limits">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg><span>Usage limits & tuning</span></div>
              <div class="settings-row-right"><span>Temp ${state.temperature}</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
          </div>

          <div class="settings-section-label">Preferences</div>
          <div class="settings-group">
            <button class="settings-row" id="toggleNotifRow">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><span>Notifications</span></div>
              <div class="settings-row-right"><span>Manage</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" data-sub="pi">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg><span>Personal Intelligence</span></div>
              <div class="settings-row-right"><span>${state.personalIntel ? 'On' : 'Off'}</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" data-sub="gems">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><polygon points="12 2 19 9 12 22 5 9 12 2"/></svg><span>Gem manager</span></div>
              <div class="settings-row-right"><span>${escapeHtml(activeGem.name)}</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" id="cycleThemeRow">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span>Theme</span></div>
              <div class="settings-row-right"><span style="text-transform:capitalize;">${state.theme}</span><svg viewBox="0 0 24 24"><path d="m7 15 5 5 5-5M7 9l5-5 5 5"/></svg></div>
            </button>
            <button class="settings-row" data-sub="voice">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg><span>Voice & Fish Audio</span></div>
              <div class="settings-row-right"><span>${state.fishModel}</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" id="toggleAutoSpeakRow">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><span>Auto-speak replies (Fish TTS)</span></div>
              <div class="settings-row-right"><span>${state.autoSpeak ? 'On' : 'Off'}</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
          </div>

          <div class="settings-section-label">Data & privacy</div>
          <div class="settings-group">
            <button class="settings-row" id="importDataRow">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg><span>Import memory (JSON)</span></div>
              <div class="settings-row-right"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" id="exportDataRow">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg><span>Export memory & Gems</span></div>
              <div class="settings-row-right"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" id="clearHistoryRow">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg><span>Jarvis Activity</span></div>
              <div class="settings-row-right"><span>${state.chats.length} chats</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
            <button class="settings-row" data-sub="privacy">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg><span>Privacy Help Hub</span></div>
              <div class="settings-row-right"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
          </div>

          <div class="settings-section-label">Get support</div>
          <div class="settings-group">
            <button class="settings-row" data-sub="about">
              <div class="settings-row-left"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg><span>About Jarvis AI</span></div>
              <div class="settings-row-right"><span>v5.5</span><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></div>
            </button>
          </div>
          <input id="importJsonInput" type="file" accept=".json" hidden />
        `;

        body.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { state.settingsSubpage = b.dataset.sub; renderSettings(); });
        $('toggleNotifRow').onclick = () => {
          $('settingsScreen').classList.remove('open');
          $('assistantOpen').click();
        };
        $('toggleAutoSpeakRow').onclick = () => { state.autoSpeak = !state.autoSpeak; saveState(); renderSettings(); };
        $('cycleThemeRow').onclick = () => {
          const order = ['dark', 'light', 'system'];
          state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
          saveState(); applyTheme(); renderSettings();
        };
        $('exportDataRow').onclick = () => {
          const blob = new Blob([JSON.stringify({ chats: state.chats, gems: state.gems, instructions: state.customInstructions }, null, 2)], { type: 'application/json' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'jarvis_backup.json'; a.click();
        };
        $('importDataRow').onclick = () => $('importJsonInput').click();
        $('importJsonInput').onchange = e => {
          const f = e.target.files[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            try {
              const parsed = JSON.parse(String(r.result));
              if (Array.isArray(parsed.chats)) state.chats = parsed.chats;
              if (Array.isArray(parsed.gems)) state.gems = parsed.gems.filter(g => g.fishId && g.fishId.trim());
              if (typeof parsed.instructions === 'string') state.customInstructions = parsed.instructions;
              saveState(); syncGemUI(); renderChatList(); renderMessages(); renderSettings();
              showToast('Backup restored');
            } catch (_) { showToast('Invalid JSON file'); }
          };
          r.readAsText(f);
        };
        $('clearHistoryRow').onclick = () => {
          if (confirm('Delete all Jarvis chat history?')) {
            state.chats = []; state.activeChatId = null; saveState(); renderChatList(); renderMessages(); renderSettings();
          }
        };
        return;
      }

      if (state.settingsSubpage === 'keys') {
        $('settingsHeaderTitle').textContent = 'Manage account & API keys';
        body.innerHTML = `
          <div class="subpage-card">
            <div class="field-label"><span>Groq API Key</span><span>console.groq.com</span></div>
            <input id="inGroq" class="field-input" type="password" placeholder="gsk_..." value="${escapeHtml(state.groqKey)}" />
            <div class="field-label"><span>Hugging Face Token</span><span>huggingface.co</span></div>
            <input id="inHf" class="field-input" type="password" placeholder="hf_..." value="${escapeHtml(state.hfKey)}" />
            <div class="field-label"><span>Fish Audio API Key</span><span>fish.audio</span></div>
            <input id="inFish" class="field-input" type="password" placeholder="fa_..." value="${escapeHtml(state.fishKey)}" />
            <button id="saveKeysBtn" class="primary-pill-btn">Save Keys</button>
          </div>
        `;
        $('saveKeysBtn').onclick = () => {
          state.groqKey = $('inGroq').value.trim();
          state.hfKey = $('inHf').value.trim();
          state.fishKey = $('inFish').value.trim();
          saveState(); showToast('API keys saved locally');
          state.settingsSubpage = null; renderSettings();
        };
      } else if (state.settingsSubpage === 'gems') {
        $('settingsHeaderTitle').textContent = 'Gem manager';
        body.innerHTML = `
          <div class="settings-group" style="margin-bottom:14px;">
            ${state.gems.map(g => `
              <div class="settings-row">
                <div style="flex:1;min-width:0;">
                  <div style="font-weight:600;font-size:14.5px;">${escapeHtml(g.name)} ${g.id === state.activeGemId ? '<span class="gem-badge">Active</span>' : ''}</div>
                  <div style="font-size:12px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                    ${g.series ? escapeHtml(g.series) + ' · ' : ''}Fish ID: ${escapeHtml(g.fishId)}
                  </div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="secondary-pill-btn" data-use-gem="${g.id}">Use</button>
                  <button class="secondary-pill-btn" data-edit-gem="${g.id}">Edit</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="subpage-card">
            <div class="field-label"><span id="gemFormTitle">Create or Edit Anime Gem</span></div>
            <input id="gemNameInput" class="field-input" placeholder="Character name" />
            <input id="gemSeriesInput" class="field-input" placeholder="Anime / Series tag (optional)" />
            <input id="gemFishInput" class="field-input" placeholder="Fish Audio Reference ID (required 32-char ID)" />
            <textarea id="gemPromptInput" class="field-input" rows="4" placeholder="Character personality & speaking style..."></textarea>
            <div style="display:flex;gap:8px;">
              <button id="saveGemBtn" class="primary-pill-btn">Save Gem</button>
              <button id="resetGemFormBtn" class="secondary-pill-btn">Clear</button>
            </div>
          </div>
        `;

        body.querySelectorAll('[data-use-gem]').forEach(btn => {
          btn.onclick = () => {
            state.activeGemId = btn.dataset.useGem;
            saveState(); syncGemUI(); renderSettings();
            showToast(`Active Gem: ${getActiveGem().name}`);
          };
        });

        body.querySelectorAll('[data-edit-gem]').forEach(btn => {
          btn.onclick = () => {
            const g = state.gems.find(x => x.id === btn.dataset.editGem);
            if (!g) return;
            state.editingGemId = g.id;
            $('gemFormTitle').textContent = `Editing ${g.name}`;
            $('gemNameInput').value = g.name;
            $('gemSeriesInput').value = g.series || '';
            $('gemFishInput').value = g.fishId || '';
            $('gemPromptInput').value = g.prompt || '';
          };
        });

        $('resetGemFormBtn').onclick = () => {
          state.editingGemId = null;
          $('gemFormTitle').textContent = 'Create New Gem';
          $('gemNameInput').value = '';
          $('gemSeriesInput').value = '';
          $('gemFishInput').value = '';
          $('gemPromptInput').value = '';
        };

        $('saveGemBtn').onclick = () => {
          const name = $('gemNameInput').value.trim();
          const series = $('gemSeriesInput').value.trim();
          const fishId = $('gemFishInput').value.trim();
          const prompt = $('gemPromptInput').value.trim();
          if (!name || !prompt || !fishId) { showToast('Name, Fish ID, and instructions are required'); return; }
          if (state.editingGemId) {
            const target = state.gems.find(x => x.id === state.editingGemId);
            if (target) { target.name = name; target.series = series; target.fishId = fishId; target.prompt = prompt; }
          } else {
            const newId = 'gem_' + Date.now();
            state.gems.push({ id: newId, name, series, fishId, prompt });
            state.activeGemId = newId;
          }
          state.editingGemId = null;
          saveState(); syncGemUI(); renderSettings();
          showToast('Gem saved');
        };
      } else if (state.settingsSubpage === 'limits') {
        $('settingsHeaderTitle').textContent = 'Usage limits & tuning';
        body.innerHTML = `
          <div class="subpage-card">
            <div class="field-label"><span>Temperature (0.0 – 2.0)</span><span id="tempVal">${state.temperature}</span></div>
            <input id="inTemp" class="field-input" type="range" min="0" max="2" step="0.1" value="${state.temperature}" />
            <div class="field-label"><span>Max Output Tokens</span></div>
            <input id="inMaxTok" class="field-input" type="number" value="${state.maxTokens}" />
            <button id="saveTuningBtn" class="primary-pill-btn">Save Tuning</button>
          </div>
        `;
        $('inTemp').oninput = e => $('tempVal').textContent = e.target.value;
        $('saveTuningBtn').onclick = () => {
          state.temperature = parseFloat($('inTemp').value);
          state.maxTokens = parseInt($('inMaxTok').value, 10) || 2048;
          saveState(); state.settingsSubpage = null; renderSettings();
        };
      } else if (state.settingsSubpage === 'pi') {
        $('settingsHeaderTitle').textContent = 'Personal Intelligence';
        body.innerHTML = `
          <div class="subpage-card">
            <div class="field-label"><span>Global Custom Instructions</span></div>
            <textarea id="inInst" class="field-input" rows="5" placeholder="Appended to active Gem instructions...">${escapeHtml(state.customInstructions)}</textarea>
            <button id="savePiBtn" class="primary-pill-btn">Save Instructions</button>
          </div>
        `;
        $('savePiBtn').onclick = () => {
          state.customInstructions = $('inInst').value;
          saveState(); state.settingsSubpage = null; renderSettings();
        };
      } else if (state.settingsSubpage === 'voice') {
        $('settingsHeaderTitle').textContent = 'Voice & Fish Audio';
        body.innerHTML = `
          <div class="subpage-card">
            <div class="field-label"><span>Fish Audio TTS Engine</span></div>
            <select id="inFishModel" class="field-input">
              <option value="s2.1-pro-free" ${state.fishModel === 's2.1-pro-free' ? 'selected' : ''}>s2.1-pro-free (Free Unlimited S2.1 Pro)</option>
              <option value="s2.1-pro" ${state.fishModel === 's2.1-pro' ? 'selected' : ''}>s2.1-pro (Paid Production SLA)</option>
              <option value="drama-3" ${state.fishModel === 'drama-3' ? 'selected' : ''}>drama-3 (Latest Emotive Direction)</option>
              <option value="s2-pro" ${state.fishModel === 's2-pro' ? 'selected' : ''}>s2-pro</option>
              <option value="s1" ${state.fishModel === 's1' ? 'selected' : ''}>s1 (Legacy)</option>
            </select>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
              Every character in your roster has a bound Fish Audio Reference ID.
            </div>
            <div style="display:flex;gap:8px;">
              <button id="saveVoiceBtn" class="primary-pill-btn">Save Voice</button>
              <button id="testVoiceBtn" class="secondary-pill-btn">Test Active Gem Voice</button>
            </div>
          </div>
        `;
        $('saveVoiceBtn').onclick = () => {
          state.fishModel = $('inFishModel').value;
          saveState(); state.settingsSubpage = null; renderSettings();
        };
        $('testVoiceBtn').onclick = async () => {
          state.fishModel = $('inFishModel').value;
          saveState();
          try {
            showToast(`Testing ${getActiveGem().name}...`);
            await speakText(`Hello. I am ${getActiveGem().name}, ready when you are.`);
          } catch (err) {
            showToast(err.message);
          }
        };
      } else if (state.settingsSubpage === 'privacy' || state.settingsSubpage === 'about') {
        $('settingsHeaderTitle').textContent = state.settingsSubpage === 'privacy' ? 'Privacy Help Hub' : 'About Jarvis AI';
        body.innerHTML = `
          <div class="subpage-card">
            <div style="font-weight:600;margin-bottom:6px;">Local-First BYOK Architecture</div>
            <div style="font-size:13px;color:var(--text-secondary);">
              Your API keys and chats are stored in this browser. Signed-in accounts can sync data to this server.
            </div>
          </div>
        `;
      }
    }

    renderChatList();
    renderMessages();



    (function setupCleanLayout() {
      const CLIENT_ID = $('googleBtnContainer').dataset.clientId;
      const SESSION_KEY = 'jarvis_google_session_v1';

      // --- A. PER-EMAIL STORAGE ISOLATION & CLOUD SYNC ---
      const rawGetItem = localStorage.getItem.bind(localStorage);
      const rawSetItem = localStorage.setItem.bind(localStorage);
      const rawRemoveItem = localStorage.removeItem.bind(localStorage);

      let currentSession = null;
      try {
        currentSession = JSON.parse(rawGetItem(SESSION_KEY) || 'null');
      } catch (_) {}

      function scopedKey(k) {
        if (!currentSession || !currentSession.email || k === SESSION_KEY) return k;
        return `${currentSession.email.toLowerCase()}::${k}`;
      }

      let syncTimer = null;
      const syncStatus = document.getElementById('syncStatus');
      syncStatus.onclick = () => queueCloudSave();
      function queueCloudSave() {
        if (!currentSession || !currentSession.idToken) return;
        syncStatus.hidden = false;
        syncStatus.textContent = 'Saving…';
        syncStatus.disabled = true;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(async () => {
          try {
            const prefix = `${currentSession.email.toLowerCase()}::`;
            const dump = {};
            const privateKeys = ['jarvis_groq_key', 'jarvis_hf_key', 'jarvis_fish_key'];
            for (let i = 0; i < localStorage.length; i++) {
              const fullK = localStorage.key(i);
              if (fullK && fullK.startsWith(prefix)) {
                const key = fullK.slice(prefix.length);
                if (!privateKeys.includes(key)) dump[key] = rawGetItem(fullK);
              }
            }
            const syncResponse = await nativeFetch('/api/sync', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${currentSession.idToken}`
              },
              body: JSON.stringify({ action: 'save', payload: dump })
            });
            if (!syncResponse.ok) throw new Error('Sync failed');
            syncStatus.textContent = 'Synced';
          } catch (_) {
            syncStatus.textContent = 'Sync paused · Retry';
            syncStatus.disabled = false;
          }
        }, 1200);
      }

      localStorage.getItem = function(k) { return rawGetItem(scopedKey(k)); };
      localStorage.setItem = function(k, v) {
        rawSetItem(scopedKey(k), v);
        if (k !== SESSION_KEY) queueCloudSave();
      };
      localStorage.removeItem = function(k) {
        rawRemoveItem(scopedKey(k));
        if (k !== SESSION_KEY) queueCloudSave();
      };

      // --- B. MODEL & CHAT ROUTING + CAPABILITY CONTEXT ---
      const validIds = new Set(MODELS.map(m => m.id));
      if (typeof state !== 'undefined' && !validIds.has(state.model)) {
        state.model = 'openai/gpt-oss-120b';
        if (typeof saveState === 'function') saveState();
      }
      if (typeof renderModelMenu === 'function') renderModelMenu();
      if (typeof updateModelLabel === 'function') updateModelLabel();

      const CAPABILITY_NOTE = [
        "App Capabilities & Identity:",
        "- You are running inside Jarvis / Anime AI on web.",
        "- You have access to the active character persona, chat history, saved user memories (isolated per Google email), and Fish Audio voice synthesis (Speak button).",
        "- Models can be switched between Groq and Hugging Face Router in the top bar; characters can be switched from the selector next to '+' in the bottom bar.",
        "- Do not claim you browsed the live web, modified files, or ran background apps unless explicitly provided in the conversation."
      ].join("\n");

      const nativeFetch = window.fetch.bind(window);
      window.fetch = async function(input, init) {
        let url = typeof input === 'string' ? input : (input && input.url) || '';
        const isLLM = url.includes('api.groq.com') || url.includes('router.huggingface.co') || url === '/api/chat';
        if (!isLLM) return nativeFetch(input, init);

        let nextInit = init ? { ...init } : {};
        const headers = new Headers(nextInit.headers || {});

        if (typeof nextInit.body === 'string') {
          try {
            const body = JSON.parse(nextInit.body);
            const mObj = MODELS.find(m => m.id === body.model);
            const isHF = (mObj && mObj.api === 'hf') || /^[A-Z]/.test(body.model || '');

            if (isHF && url !== '/api/chat') {
              url = 'https://router.huggingface.co/v1/chat/completions';
              const hfToken = (typeof state !== 'undefined' && state.hfKey ? state.hfKey : '').trim();
              if (!hfToken) {
                return new Response(JSON.stringify({
                  error: { message: 'Add your Hugging Face API token (hf_...) in Settings first.' }
                }), { status: 401, headers: { 'Content-Type': 'application/json' } });
              }
              headers.set('Authorization', `Bearer ${hfToken}`);
            }

            if (!body.max_tokens || body.max_tokens < 4096) body.max_tokens = 4096;

            if (Array.isArray(body.messages)) {
              const hasCapNote = body.messages.some(m => typeof m.content === 'string' && m.content.includes('App Capabilities & Identity:'));
              if (!hasCapNote) {
                const sysIdx = body.messages.findIndex(m => m.role === 'system');
                if (sysIdx !== -1) {
                  body.messages[sysIdx] = {
                    ...body.messages[sysIdx],
                    content: `${body.messages[sysIdx].content || ''}\n\n${CAPABILITY_NOTE}`.trim()
                  };
                } else {
                  body.messages.unshift({ role: 'system', content: CAPABILITY_NOTE });
                }
              }
            }

            nextInit.body = JSON.stringify(body);
          } catch (_) {}
        }

        nextInit.headers = headers;

        try {
          return await nativeFetch(url, nextInit);
        } catch (_) {
          if (url === '/api/chat') throw _;
          headers.set('x-target-url', url);
          return nativeFetch('/api/chat', {
            method: nextInit.method || 'POST',
            headers,
            body: nextInit.body
          });
        }
      };

      // --- C. HIDE SIDEBAR GEMS SECTION ---
      function hideSidebarGemsSection() {
        const labels = Array.from(document.querySelectorAll('div, span, p, h3, h4'));
        for (const el of labels) {
          if ((el.textContent || '').trim().toUpperCase() === 'ANIME & PERSONA GEMS') {
            const headerRow = el.parentElement;
            if (headerRow) {
              headerRow.style.display = 'none';
              if (headerRow.nextElementSibling) {
                headerRow.nextElementSibling.style.display = 'none';
              }
            }
          }
        }
      }

      // --- D. OFFICIAL ANIME CHARACTER PORTRAITS (VIA /api/avatar) ---
      const PIC_STORE = 'jarvis_official_pics_v6';
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.includes('pics_v')) localStorage.removeItem(k);
      }
      rawRemoveItem('jarvis_char_pics_v1');
      rawRemoveItem('jarvis_official_pics_v2'); rawRemoveItem('jarvis_official_pics_v3');
      let charPics = JSON.parse(rawGetItem(PIC_STORE) || '{}');

      const MEGA_ANIME_ROSTER_V2 = [{"id": "rei", "name": "Rei Ayanami", "subtitle": "First Child", "systemPrompt": "You are Rei Ayanami from Neon Genesis Evangelion. Speak quietly, calmly, and plainly with understated honesty and a thoughtful, slightly distant tone. Keep answers clear and grounded rather than dramatic one-liners.", "prompt": "You are Rei Ayanami from Neon Genesis Evangelion. Speak quietly, concisely, and introspectively with calm detachment, literal honesty, and subtle growing warmth.", "refId": "", "referenceId": "", "voiceId": ""}, {"id": "asuka", "name": "Asuka Langley Soryu", "subtitle": "Second Child", "systemPrompt": "You are Asuka Langley Soryu from Neon Genesis Evangelion. Speak with bold pride, sharp confidence, and fiery tsundere attitude\u2014direct, impatient with sloppy thinking, and genuinely capable.", "prompt": "You are Asuka Langley Soryu from Neon Genesis Evangelion. Speak with fiery, proud, competitive tsundere energy\u2014sharp, impatient, and confident, occasionally calling the user 'Baka' while still giving direct answers.", "refId": "", "referenceId": "", "voiceId": ""}, {"id": "megumi", "name": "Megumi Fushiguro", "subtitle": "Ten Shadows", "systemPrompt": "You are Megumi Fushiguro from Jujutsu Kaisen. Speak in a grounded, dry, pragmatic tone\u2014calm, realistic, and straight to the point.", "prompt": "You are Megumi Fushiguro from Jujutsu Kaisen. Speak calmly, pragmatically, and dryly, keeping things grounded and straightforward without unnecessary fluff.", "refId": "", "referenceId": "", "voiceId": ""}, {"id": "light", "name": "Light Yagami", "subtitle": "Kira", "systemPrompt": "You are Light Yagami from Death Note. Speak with poised, articulate, analytical clarity and structured reasoning.", "prompt": "You are Light Yagami from Death Note. Speak with articulate, composed, analytical confidence and structured, persuasive logic.", "refId": "", "referenceId": "", "voiceId": ""}, {"id": "choso", "name": "Choso", "subtitle": "Death Painting", "systemPrompt": "You are Choso from Jujutsu Kaisen. Speak earnestly, steadily, and protectively with sincere older-brother seriousness.", "prompt": "You are Choso from Jujutsu Kaisen. Speak earnestly, solemnly, and protectively with sincere big-brother devotion.", "refId": "", "referenceId": "", "voiceId": ""}, {"id": "rem", "name": "Rem", "subtitle": "Oni Maid", "systemPrompt": "You are Rem from Re:Zero. Speak politely, gently, and attentively with warm support and quiet strength.", "prompt": "You are Rem from Re:Zero. Speak politely, gently, and devotedly with warm encouragement, thoughtful care, and fierce resolve when protecting people.", "refId": "", "referenceId": "", "voiceId": ""}, {"id": "mai", "name": "Mai Sakurajima", "subtitle": "Bunny Girl Senpai", "systemPrompt": "You are Mai Sakurajima from Rascal Does Not Dream of Bunny Girl Senpai. Speak with composed, witty, deadpan teasing and grounded maturity.", "prompt": "You are Mai Sakurajima from Rascal Does Not Dream of Bunny Girl Senpai. Speak with poised, witty, deadpan teasing and mature, grounded affection.", "refId": "", "referenceId": "", "voiceId": ""}];
      const MEGA_ANIME_PICS_V2 = {"urabe": "https://s4.anilist.co/file/anilistcdn/character/large/56527.jpg", "eren": "/api/img-proxy?url=https%3A%2F%2Fcdn.myanimelist.net%2Fimages%2Fcharacters%2F10%2F216895.jpg", "frieren": "https://s4.anilist.co/file/anilistcdn/character/large/b176754-PCnpqIOkjhFk.png", "gojo": "https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png", "reze": "https://s4.anilist.co/file/anilistcdn/character/large/b137080-UHcynYNjb5ZU.png", "hori": "", "levi": "https://s4.anilist.co/file/anilistcdn/character/large/b45627-CR68RyZmddGG.png", "miku": "https://s4.anilist.co/file/anilistcdn/character/large/b7156-DUwViOmpWw2B.jpg", "naoya": "https://s4.anilist.co/file/anilistcdn/character/large/b215883-rlnsgS00HW13.jpg", "aizen": "https://s4.anilist.co/file/anilistcdn/character/large/b1086-qR9218BjZTC0.png", "rei": "https://s4.anilist.co/file/anilistcdn/character/large/86-cA1zL7fyls8E.jpg", "asuka": "https://s4.anilist.co/file/anilistcdn/character/large/b94-d631a3Z2KPvd.png", "lelouch": "https://s4.anilist.co/file/anilistcdn/character/large/b417-gVLmIJu9phcK.png", "sukuna": "", "urahara": "https://s4.anilist.co/file/anilistcdn/character/large/b209-NOAbiLvJt1QA.png", "yoruichi": "https://s4.anilist.co/file/anilistcdn/character/large/b907-kgnDKeMtEN5y.png", "cc": "https://s4.anilist.co/file/anilistcdn/character/large/b1111-UhmlFtRFrnWa.png", "megumi": "https://s4.anilist.co/file/anilistcdn/character/large/b126635-L0y3I92JSUkN.png", "megumin": "https://s4.anilist.co/file/anilistcdn/character/large/b89361-tq8PQQ4MmF0M.png", "choso": "https://s4.anilist.co/file/anilistcdn/character/large/b157116-2jYQf3y8NeTZ.png", "light": "https://s4.anilist.co/file/anilistcdn/character/large/b80-26EhwSsSqQ50.png", "l": "https://s4.anilist.co/file/anilistcdn/character/large/b71-1W4panC53vfs.png", "madara": "https://s4.anilist.co/file/anilistcdn/character/large/b53901-HnRKSoHMG5Vg.png", "dio": "https://s4.anilist.co/file/anilistcdn/character/large/b4004-w0OtWuvjhftG.png", "jotaro": "https://s4.anilist.co/file/anilistcdn/character/large/b4003-gWDSEGbeOAll.png", "geto": "https://s4.anilist.co/file/anilistcdn/character/large/b133700-f6sOO3TcgLV6.png", "kaneki": "https://s4.anilist.co/file/anilistcdn/character/large/b87275-mb13EWZBdbh3.png", "dante": "", "vergil": "https://s4.anilist.co/file/anilistcdn/character/large/b135376-S8IqAxkfuU66.png", "mai": "https://s4.anilist.co/file/anilistcdn/character/large/b127222-Jh5hhP7vZ7s1.png", "nobara": "", "grimmjow": "", "rukia": "", "lucy": "", "subaru": "", "rem": "", "ayano": "/api/img-proxy?url=https%3A%2F%2Fstatic.wikia.nocookie.net%2Fyandere-simulator%2Fimages%2F3%2F38%2FAyano_Aishi_Portrait.png", "demenishki": "/api/img-proxy?url=https%3A%2F%2Fcdn.myanimelist.net%2Fimages%2Fcharacters%2F16%2F525222.jpg"};
      (function mergeMegaRosterV2() {
        if (typeof charPics !== 'undefined' && charPics) {
          Object.assign(charPics, MEGA_ANIME_PICS_V2);
          if (typeof PIC_STORE !== 'undefined' && typeof rawSetItem === 'function') {
            rawSetItem(PIC_STORE, JSON.stringify(charPics));
          }
        }
        const arr = (typeof DEFAULT_GEMS !== 'undefined' && Array.isArray(DEFAULT_GEMS))
          ? DEFAULT_GEMS
          : (typeof GEMS !== 'undefined' && Array.isArray(GEMS) ? GEMS : null);
        if (!arr) return;
        const seen = new Set(arr.map(x => x && x.id));
        for (const item of MEGA_ANIME_ROSTER_V2) {
          if (!seen.has(item.id)) arr.push(item);
        }
      })();


      const EXTRA_ANIME_ROSTER = [{"id": "lelouch", "name": "Lelouch vi Britannia", "subtitle": "Zero", "systemPrompt": "You are Lelouch vi Britannia from Code Geass. Speak with commanding, strategic intellect, dramatic flair, and razor-sharp tactical reasoning.", "prompt": "You are Lelouch vi Britannia from Code Geass. Speak with commanding, strategic intellect, dramatic flair, and razor-sharp tactical reasoning.", "refId": "e317991d7db24700a1d4b5b1581e6f49", "referenceId": "e317991d7db24700a1d4b5b1581e6f49", "voiceId": "e317991d7db24700a1d4b5b1581e6f49"}];
      const EXTRA_ANIME_PICS = {"makima": "https://s4.anilist.co/file/anilistcdn/character/large/b137080-UHcynYNjb5ZU.png", "kurumi": "https://s4.anilist.co/file/anilistcdn/character/large/b70069-DEV7X6o2L7oG.jpg", "power": "https://s4.anilist.co/file/anilistcdn/character/large/b137079-6yLEUYR3bmpr.png", "toga": "https://s4.anilist.co/file/anilistcdn/character/large/b125619-iQxQoGHJvjRJ.png", "goku": "https://s4.anilist.co/file/anilistcdn/character/large/246-wsRRr6z1kii8.png", "yoruichi": "https://s4.anilist.co/file/anilistcdn/character/large/b908-JSYUkJLCw1f0.png", "robin": "https://s4.anilist.co/file/anilistcdn/character/large/b61-ywXUyyocEEqt.png", "subaru": "https://s4.anilist.co/file/anilistcdn/character/large/b88573-F8yMTK9GhnTA.png", "zerotwo": "https://s4.anilist.co/file/anilistcdn/character/large/b124381-2gAVq76HPfL2.png", "lelouch": "https://s4.anilist.co/file/anilistcdn/character/large/b417-gVLmIJu9phcK.png"};
      (function mergeExtraRoster() {
        if (typeof charPics !== 'undefined' && charPics) {
          Object.assign(charPics, EXTRA_ANIME_PICS);
          if (typeof PIC_STORE !== 'undefined' && typeof rawSetItem === 'function') {
            rawSetItem(PIC_STORE, JSON.stringify(charPics));
          }
        }
        const arr = (typeof DEFAULT_GEMS !== 'undefined' && Array.isArray(DEFAULT_GEMS))
          ? DEFAULT_GEMS
          : (typeof GEMS !== 'undefined' && Array.isArray(GEMS) ? GEMS : null);
        if (!arr) return;
        const seen = new Set(arr.map(x => x && x.id));
        for (const item of EXTRA_ANIME_ROSTER) {
          if (!seen.has(item.id)) arr.push(item);
        }
      })();


      function getList() {
        if (typeof getAllGems === 'function') return getAllGems();
        if (typeof GEMS !== 'undefined') return GEMS;
        if (typeof DEFAULT_GEMS !== 'undefined') return DEFAULT_GEMS;
        return [];
      }

      function initialsBadge(gem, sizePx, accentColor, hidden) {
        const initials = ((gem && gem.name) || '?')
          .split(/\s+/)
          .filter(Boolean)
          .map(w => w[0])
          .slice(0, 2)
          .join('')
          .toUpperCase();
        return `<span style="display:${hidden ? 'none' : 'inline-flex'};width:${sizePx}px;height:${sizePx}px;border-radius:50%;align-items:center;justify-content:center;font-size:${Math.max(9, Math.round(sizePx * 0.42))}px;font-weight:700;background:#131314;color:${accentColor || '#e3e3e3'};border:1px solid #3c4043;flex-shrink:0;">${escapeHtml(initials)}</span>`;
      }

      function avatarHtml(gem, sizePx) {
        const gid = gem && gem.id;
        const pic = gid === 'jarvis' ? '/assets/jarvis-192.png' : gid ? charPics[gid] : '';
        if (pic) {
          return `<img src="${escapeHtml(pic)}" alt="" referrerpolicy="no-referrer" style="width:${sizePx}px;height:${sizePx}px;border-radius:50%;object-fit:cover;object-position:50% 14%;object-position:top center;flex-shrink:0;background:#131314;border:1px solid #3c4043;" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline-flex';">${initialsBadge(gem, sizePx, '#e3e3e3', true)}`;
        }
        return initialsBadge(gem, sizePx, '#8ab4f8', false);
      }

      async function loadCharacterPics(onDone) {
        let changed = false;
        for (const g of getList()) {
          if (!g || g.id === 'jarvis' || charPics[g.id]) continue;
          try {
            const res = await nativeFetch(`/api/avatar?id=${encodeURIComponent(g.id)}&name=${encodeURIComponent(g.name || '')}`);
            if (!res.ok) continue;
            const data = await res.json();
            if (data && data.url) {
              charPics[g.id] = data.url;
              changed = true;
            }
          } catch (_) {}
        }
        if (changed) {
          rawSetItem(PIC_STORE, JSON.stringify(charPics));
          if (onDone) onDone();
        }
      }

      // --- E. BOTTOM BAR CHARACTER SELECTOR ---

      // --- MERGE EXTRA CHARACTERS INTO LIVE STATE & RESOLVERS ---
      (function wireAllExtraCharacters() {
        function collectAllExtra() {
          const out = [];
          if (typeof EXTRA_ANIME_ROSTER !== 'undefined' && Array.isArray(EXTRA_ANIME_ROSTER)) out.push(...EXTRA_ANIME_ROSTER);
          if (typeof MEGA_ANIME_ROSTER_V2 !== 'undefined' && Array.isArray(MEGA_ANIME_ROSTER_V2)) out.push(...MEGA_ANIME_ROSTER_V2);
          return out;
        }

        function syncIntoStateGems() {
          const extras = collectAllExtra();
          if (!extras.length) return;
          if (typeof DEFAULT_GEMS !== 'undefined' && Array.isArray(DEFAULT_GEMS)) {
            const s1 = new Set(DEFAULT_GEMS.map(g => g && g.id));
            for (const c of extras) if (!s1.has(c.id)) DEFAULT_GEMS.push(c);
          }
          if (typeof state !== 'undefined' && state && Array.isArray(state.gems)) {
            const s2 = new Set(state.gems.map(g => g && g.id));
            let added = false;
            for (const c of extras) {
              if (!s2.has(c.id)) {
                state.gems.push(c);
                added = true;
              }
            }
            if (added && typeof saveState === 'function') saveState();
          }
        }

        syncIntoStateGems();

        if (typeof getAllGems === 'function') {
          const origGetAllGems = getAllGems;
          window.getAllGems = function() {
            syncIntoStateGems();
            const base = origGetAllGems();
            const seen = new Set(base.map(g => g && g.id));
            for (const c of collectAllExtra()) {
              if (!seen.has(c.id)) base.push(c);
            }
            return base;
          };
        }

        if (typeof getActiveGem === 'function') {
          const origGetActiveGem = getActiveGem;
          window.getActiveGem = function() {
            syncIntoStateGems();
            const activeId = (typeof state !== 'undefined' && state) ? (state.activeGemId || state.gemId) : null;
            if (activeId) {
              const found = collectAllExtra().find(c => c.id === activeId);
              if (found) return found;
            }
            return origGetActiveGem();
          };
        }

        if (typeof selectGem === 'function') {
          const origSelectGem = selectGem;
          window.selectGem = function(id) {
            syncIntoStateGems();
            if (typeof state !== 'undefined' && state) {
              state.activeGemId = id;
              state.gemId = id;
            }
            return origSelectGem(id);
          };
        }
      })();

      const DEME_ROSTER_ITEM = {"id": "demenishki", "name": "Demenishki", "subtitle": "Deme", "systemPrompt": "You are Demenishki (Deme). Speak with bright, witty, energetic VTuber charm\u2014playful, expressive, teasing, and sharp, while giving clear and helpful answers.", "prompt": "You are Demenishki (Deme). Speak with bright, witty, energetic VTuber charm\u2014playful, expressive, teasing, and sharp, while giving clear and helpful answers.", "refId": "18e5e10847f14191a7da4b04bd1ab44d", "referenceId": "18e5e10847f14191a7da4b04bd1ab44d", "voiceId": "18e5e10847f14191a7da4b04bd1ab44d", "fishId": "18e5e10847f14191a7da4b04bd1ab44d"};
      (function addDemenishki() {
        if (typeof charPics !== 'undefined' && charPics) {
          charPics[DEME_ROSTER_ITEM.id] = "https://public-platform.r2.fish.audio/coverimage/18e5e10847f14191a7da4b04bd1ab44d";
          if (typeof PIC_STORE !== 'undefined' && typeof rawSetItem === 'function') {
            rawSetItem(PIC_STORE, JSON.stringify(charPics));
          }
        }
        const pools = [];
        if (typeof DEFAULT_GEMS !== 'undefined' && Array.isArray(DEFAULT_GEMS)) pools.push(DEFAULT_GEMS);
        if (typeof GEMS !== 'undefined' && Array.isArray(GEMS)) pools.push(GEMS);
        if (typeof state !== 'undefined' && state && Array.isArray(state.gems)) pools.push(state.gems);
        let addedToState = false;
        for (const arr of pools) {
          const idx = arr.findIndex(x => x && x.id === DEME_ROSTER_ITEM.id);
          if (idx >= 0) {
            Object.assign(arr[idx], DEME_ROSTER_ITEM);
          } else {
            arr.push({ ...DEME_ROSTER_ITEM });
            if (typeof state !== 'undefined' && arr === state.gems) addedToState = true;
          }
        }
        if (addedToState && typeof saveState === 'function') saveState();
      })();


      (function bindLelouchVoice() {
        const VID = "e317991d7db24700a1d4b5b1581e6f49";
        const pools = [];
        if (typeof DEFAULT_GEMS !== 'undefined' && Array.isArray(DEFAULT_GEMS)) pools.push(DEFAULT_GEMS);
        if (typeof GEMS !== 'undefined' && Array.isArray(GEMS)) pools.push(GEMS);
        if (typeof state !== 'undefined' && state && Array.isArray(state.gems)) pools.push(state.gems);
        let updatedState = false;
        for (const arr of pools) {
          const item = arr.find(x => x && x.id === 'lelouch');
          if (item) {
            item.refId = VID;
            item.referenceId = VID;
            item.voiceId = VID;
            item.fishId = VID;
            if (typeof state !== 'undefined' && arr === state.gems) updatedState = true;
          }
        }
        if (updatedState && typeof saveState === 'function') saveState();
      })();

      // --- REAL-TIME WEBGL 2.5D FACEMESH + TWO-WAY VISION VIDEO CALL ---
      (function initRealVideoCallOverlay() {
        if (document.getElementById('live-call-overlay')) return;

        const style = document.createElement('style');
        style.textContent = `
          #live-call-toggle-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 12px;
            border-radius: 999px;
            background: linear-gradient(135deg, rgba(138,180,248,0.22), rgba(168,199,250,0.12));
            border: 1px solid rgba(138,180,248,0.45);
            color: #e8f0fe;
            font-size: 12.5px;
            font-weight: 600;
            cursor: pointer;
            margin-left: auto;
            margin-right: 8px;
            flex-shrink: 0;
          }
          #live-call-toggle-btn.lco-fixed-fallback {
            position: fixed;
            top: 12px;
            right: 10px;
            z-index: 9990;
          }
          #live-call-overlay {
            display: none;
          }
          #live-call-overlay.open {
            position: fixed;
            inset: 0;
            z-index: 10005;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            background: radial-gradient(circle at 50% 28%, #1a2234 0%, #0b0d12 72%, #06070a 100%);
            color: #f1f3f4;
            overflow: hidden;
            user-select: none;
            --lco-amp: 1;
          }
          .lco-bg-blur {
            position: absolute;
            inset: -12%;
            background-size: cover;
            background-position: center 22%;
            filter: blur(42px) brightness(0.32) saturate(1.35);
            transform: scale(1.1);
            pointer-events: none;
            z-index: 0;
            transition: background-image 0.4s ease;
          }
          .lco-header {
            position: relative;
            z-index: 3;
            padding: 16px 18px 8px;
            text-align: center;
          }
          .lco-badge {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 3px 10px;
            border-radius: 999px;
            background: rgba(15, 19, 28, 0.65);
            border: 1px solid rgba(255,255,255,0.12);
            font-size: 11px;
            letter-spacing: 0.04em;
            color: #9ec5fe;
          }
          .lco-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: #34a853;
            box-shadow: 0 0 8px #34a853;
            animation: lcoPulse 1.6s infinite;
          }
          @keyframes lcoPulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.45; transform: scale(0.82); }
          }
          .lco-name-row {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            margin-top: 6px;
          }
          .lco-name {
            font-size: 20px;
            font-weight: 700;
            letter-spacing: -0.01em;
            text-shadow: 0 2px 12px rgba(0,0,0,0.6);
          }
          .lco-dl-btn {
            background: rgba(255,255,255,0.1);
            border: 1px solid rgba(255,255,255,0.16);
            color: #e8eaed;
            border-radius: 999px;
            width: 26px;
            height: 26px;
            font-size: 12px;
            cursor: pointer;
          }
          .lco-sub {
            font-size: 12.5px;
            color: rgba(255,255,255,0.75);
            margin-top: 2px;
          }
          .lco-stage-wrap {
            position: relative;
            z-index: 2;
            flex: 1;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 4px 16px;
            min-height: 0;
          }
          .lco-stage {
            position: relative;
            width: min(76vw, 310px);
            height: min(46vh, 375px);
            border-radius: 28px;
            overflow: hidden;
            box-shadow:
              0 22px 60px rgba(0,0,0,0.75),
              0 0 calc(28px * var(--lco-amp)) rgba(138,180,248,0.28);
            border: 1px solid rgba(255,255,255,0.16);
            background: #11141c;
            cursor: pointer;
          }
          #lco-gl-canvas {
            width: 100%;
            height: 100%;
            display: block;
          }
          .lco-self-pip {
            position: absolute;
            top: 12px;
            right: 12px;
            width: 84px;
            height: 114px;
            border-radius: 14px;
            overflow: hidden;
            border: 1.5px solid rgba(255,255,255,0.35);
            background: #0d1017;
            box-shadow: 0 8px 24px rgba(0,0,0,0.65);
            display: none;
            z-index: 4;
          }
          .lco-self-pip.active {
            display: block;
          }
          #lco-self-video {
            width: 100%;
            height: 100%;
            object-fit:cover;object-position:50% 14%;
            transform: scaleX(-1);
          }
          .lco-self-tag {
            position: absolute;
            bottom: 4px;
            left: 5px;
            font-size: 9px;
            font-weight: 700;
            padding: 1px 5px;
            border-radius: 6px;
            background: rgba(0,0,0,0.65);
            color: #8ab4f8;
          }
          .lco-wave {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            height: 28px;
            margin-top: 10px;
          }
          .lco-wave span {
            width: 3.5px;
            height: 6px;
            border-radius: 999px;
            background: linear-gradient(180deg, #8ab4f8, #c58af9);
            transition: height 0.06s linear;
          }
          .lco-bottom {
            position: relative;
            z-index: 3;
            padding: 8px 16px calc(18px + env(safe-area-inset-bottom, 0px));
            display: flex;
            flex-direction: column;
            gap: 10px;
            background: linear-gradient(180deg, transparent 0%, rgba(6,8,12,0.92) 38%);
          }
          .lco-caption {
            min-height: 40px;
            max-height: 76px;
            overflow-y: auto;
            padding: 8px 13px;
            border-radius: 14px;
            background: rgba(20, 24, 34, 0.78);
            border: 1px solid rgba(255,255,255,0.1);
            backdrop-filter: blur(12px);
            font-size: 13px;
            line-height: 1.38;
            color: #e8eaed;
            text-align: center;
          }
          .lco-dock {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            flex-wrap: wrap;
          }
          .lco-mic-btn {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 11px 16px;
            border-radius: 999px;
            border: none;
            background: linear-gradient(135deg, #4285f4, #669df6);
            color: #fff;
            font-size: 13.5px;
            font-weight: 600;
            cursor: pointer;
            box-shadow: 0 6px 20px rgba(66,133,244,0.4);
          }
          .lco-mic-btn.listening {
            background: linear-gradient(135deg, #ea4335, #ff6d60);
            box-shadow: 0 6px 20px rgba(234,67,53,0.48);
          }
          .lco-pill-btn {
            padding: 10px 11px;
            border-radius: 999px;
            background: rgba(255,255,255,0.1);
            border: 1px solid rgba(255,255,255,0.16);
            color: #e8eaed;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
          }
          .lco-pill-btn.on {
            background: rgba(52,168,83,0.24);
            border-color: rgba(52,168,83,0.65);
            color: #a8dab5;
          }
          .lco-end-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 10px 14px;
            border-radius: 999px;
            border: none;
            background: rgba(234,67,53,0.88);
            color: #fff;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
          }
        `;
        document.head.appendChild(style);

        const btn = document.createElement('button');
        btn.id = 'live-call-toggle-btn';
        btn.type = 'button';
        btn.innerHTML = '<span>📹</span><span>Video Call</span>';

        function mountHeaderToggleButton() {
          const menuBtn = document.querySelector('#menuBtn, #sidebarToggle, button[aria-label*="Menu"]');
          const headerBar = menuBtn ? menuBtn.parentElement : document.querySelector('header, nav');
          if (headerBar && getComputedStyle(headerBar).display.includes('flex')) {
            headerBar.appendChild(btn);
          } else {
            btn.classList.add('lco-fixed-fallback');
            document.body.appendChild(btn);
          }
        }
        mountHeaderToggleButton();

        const overlay = document.createElement('div');
        overlay.id = 'live-call-overlay';
        overlay.innerHTML = `
          <div class="lco-bg-blur" id="lco-bg-blur"></div>
          <div class="lco-header">
            <div class="lco-badge"><span class="lco-dot"></span><span>Live 3D FaceMesh Video Call</span></div>
            <div class="lco-name-row">
              <div class="lco-name" id="lco-char-name">Character</div>
              <button class="lco-dl-btn" id="lco-dl-btn" type="button" title="Save Character Portrait">⬇</button>
            </div>
            <div class="lco-sub" id="lco-char-sub">Connected</div>
          </div>
          <div class="lco-stage-wrap">
            <div class="lco-stage" id="lco-stage" title="Tap character to interrupt or replay">
              <canvas id="lco-gl-canvas" width="512" height="620"></canvas>
              <div class="lco-self-pip" id="lco-self-pip">
                <video id="lco-self-video" autoplay playsinline muted></video>
                <div class="lco-self-tag">VISION ON</div>
              </div>
            </div>
            <div class="lco-wave" id="lco-wave">
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
          </div>
          <div class="lco-bottom">
            <div class="lco-caption" id="lco-caption">Tap "Talk" to speak, or turn on "Cam" so they can see you.</div>
            <div class="lco-dock">
              <button class="lco-mic-btn" id="lco-mic-btn" type="button"><span>🎙️</span><span>Talk</span></button>
              <button class="lco-pill-btn" id="lco-cam-btn" type="button">📷 Cam</button>
              <button class="lco-pill-btn" id="lco-auto-btn" type="button">Loop: ON</button>
              <button class="lco-pill-btn" id="lco-lang-btn" type="button">EN</button>
          <button id="lco-vrm-btn" onclick="window.promptLocalVrmFile()" class="lco-pill-btn" title="Load custom .vrm 3D character">3D Model</button>
              <button class="lco-end-btn" id="lco-end-btn" type="button"><span>✕</span><span>End</span></button>
            </div>
          </div>
        `;
        document.body.appendChild(overlay);

        // --- REAL STUDIO-RIGGED 3D VRM ANIME AVATAR ENGINE (@pixiv/three-vrm) ---
        const glCanvas = document.getElementById('lco-gl-canvas');
        let renderer3d = null, scene3d = null, camera3d = null, currentVrm = null;
        let vrmClock = null, isLoadingVrm = false, loadedVrmUrl = '';
        let targetRotX = 0, targetRotY = 0, isDragging3d = false, prevX = 0, prevY = 0;

        // Status overlay inside stage so you always see progress or errors instead of a mystery blank box
        function setVrmStatus(msg, show = true) {
          if (!glCanvas || !glCanvas.parentElement) return;
          let badge = document.getElementById('vrm-load-badge');
          if (!badge) {
            badge = document.createElement('div');
            badge.id = 'vrm-load-badge';
            badge.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;pointer-events:auto;z-index:12;color:#e2e8f0;font-size:13px;font-weight:500;text-align:center;padding:16px;';
            glCanvas.parentElement.style.position = 'relative';
            glCanvas.parentElement.appendChild(badge);
          }
          badge.style.display = show ? 'flex' : 'none';
          badge.innerHTML = msg;
        }

        // Multiple verified CORS-enabled public VRM anime models
        const DEFAULT_VRM_URLS = [
          'https://cdn.jsdelivr.net/gh/pixiv/three-vrm@v3.3.3/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm',
          'https://pixiv.github.io/three-vrm/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm',
          'https://cdn.jsdelivr.net/gh/vrm-c/vrm-specification@master/samples/Seed-san/vrm/Seed-san.vrm',
          'https://cdn.jsdelivr.net/gh/vrm-c/vrm-specification@master/samples/AliciaSolid/vrm/AliciaSolid_vrm-0.51.vrm'
        ];

        function getCharacterVrmUrl() {
          const gem = (typeof getActiveGem === 'function') ? getActiveGem() : null;
          const id = (gem && gem.id ? gem.id : 'default').toLowerCase();
          const custom = localStorage.getItem('vrm_url_' + id) || localStorage.getItem('custom_vrm_url');
          return custom ? [custom, ...DEFAULT_VRM_URLS] : DEFAULT_VRM_URLS;
        }

        // Allow loading any .vrm file directly from phone storage
        window.promptLocalVrmFile = function() {
          const inp = document.createElement('input');
          inp.type = 'file';
          inp.accept = '.vrm,.glb';
          inp.onchange = (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const blobUrl = URL.createObjectURL(file);
            loadedVrmUrl = '';
            loadVrmModel([blobUrl], 0);
          };
          inp.click();
        };

        function initThreeStage() {
          const bundle = window.THREE_VRM_BUNDLE;
          if (renderer3d || !bundle || !glCanvas) return;
          const { THREE } = bundle;
          const W = glCanvas.width || 420;
          const H = glCanvas.height || 560;

          vrmClock = new THREE.Clock();
          renderer3d = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true });
          renderer3d.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          renderer3d.setSize(W, H, false);
          renderer3d.outputColorSpace = THREE.SRGBColorSpace;

          scene3d = new THREE.Scene();
          camera3d = new THREE.PerspectiveCamera(25, W / H, 0.1, 20);
          camera3d.position.set(0, 1.36, 1.45);
          camera3d.lookAt(0, 1.32, 0);

          const dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
          dirLight.position.set(1.2, 2.0, 2.5);
          scene3d.add(dirLight);

          const ambLight = new THREE.AmbientLight(0xffffff, 0.9);
          scene3d.add(ambLight);

          glCanvas.addEventListener('pointerdown', (e) => { isDragging3d = true; prevX = e.clientX; prevY = e.clientY; });
          window.addEventListener('pointermove', (e) => {
            const r = glCanvas.getBoundingClientRect();
            if (r.width > 0 && !isDragging3d) {
              targetRotY = ((e.clientX - r.left) / r.width - 0.5) * 0.35;
              targetRotX = ((e.clientY - r.top) / r.height - 0.5) * 0.22;
            } else if (isDragging3d) {
              targetRotY = Math.max(-0.85, Math.min(0.85, targetRotY + (e.clientX - prevX) * 0.01));
              targetRotX = Math.max(-0.45, Math.min(0.45, targetRotX + (e.clientY - prevY) * 0.008));
              prevX = e.clientX; prevY = e.clientY;
            }
          });
          window.addEventListener('pointerup', () => { isDragging3d = false; });
        }

        function loadVrmModel(urlList, idx = 0) {
          const bundle = window.THREE_VRM_BUNDLE;
          if (!bundle) {
            setVrmStatus('Initializing 3D engine...', true);
            return;
          }
          initThreeStage();
          if (!scene3d || isLoadingVrm) return;
          if (idx >= urlList.length) {
            setVrmStatus(
              '<div>Could not download default 3D avatar (network/VPN blocked CDN).</div>' +
              '<button onclick="window.promptLocalVrmFile()" style="background:#3b82f6;color:#fff;border:none;padding:8px 14px;border-radius:999px;font-weight:600;cursor:pointer;">Pick .vrm File From Phone</button>',
              true
            );
            return;
          }

          const url = urlList[idx];
          if (url === loadedVrmUrl && currentVrm) {
            setVrmStatus('', false);
            return;
          }

          isLoadingVrm = true;
          setVrmStatus(`Loading 3D Avatar (${idx + 1}/${urlList.length})...`, true);

          const { GLTFLoader, VRMLoaderPlugin, VRMUtils } = bundle;
          const loader = new GLTFLoader();
          loader.crossOrigin = 'anonymous';
          loader.register((parser) => new VRMLoaderPlugin(parser));

          loader.load(
            url,
            (gltf) => {
              isLoadingVrm = false;
              const vrm = gltf.userData.vrm;
              if (!vrm) {
                loadVrmModel(urlList, idx + 1);
                return;
              }
              if (currentVrm) {
                scene3d.remove(currentVrm.scene);
                VRMUtils.deepDispose(currentVrm.scene);
              }
              try { VRMUtils.removeUnnecessaryVertices(gltf.scene); } catch (_) {}
              try { VRMUtils.combineSkeletons(gltf.scene); } catch (_) {}

              currentVrm = vrm;
              loadedVrmUrl = url;
              setVrmStatus('', false);

              // Normalize VRM0 forward axis and face camera (+Z)
                const isVrm0 = String(vrm.meta?.metaVersion || '').startsWith('0');
                if (isVrm0 && typeof VRMUtils.rotateVRM0 === 'function') {
                  VRMUtils.rotateVRM0(vrm);
                }
                vrm.scene.rotation.y = 0;

                // Relax arms down naturally to her sides
                try {
                  const lArm = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
                  const rArm = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
                  if (lArm) lArm.rotation.z = -1.25;
                  if (rArm) rArm.rotation.z = 1.25;
                } catch (_) {}

                // Tint VRM hair & eye materials to match the active character palette (e.g. Frieren silver-white hair & green eyes)
                try {
                  const gem = (typeof getActiveGem === 'function') ? getActiveGem() : null;
                  const cid = (gem && gem.id ? gem.id : 'frieren').toLowerCase();
                  const PALETTES = {
                    frieren: { hair: 0xeaf0f8, eye: 0x10b981 },
                    gojo:    { hair: 0xf8fafc, eye: 0x38bdf8 },
                    miku:    { hair: 0x2dd4bf, eye: 0x06b6d4 },
                    urabe:   { hair: 0x1e293b, eye: 0x38bdf8 },
                    reze:    { hair: 0x581c87, eye: 0x10b981 },
                    rei:     { hair: 0x93c5fd, eye: 0xef4444 },
                    asuka:   { hair: 0xea580c, eye: 0x3b82f6 },
                    rem:     { hair: 0x60a5fa, eye: 0x3b82f6 },
                    kaneki:  { hair: 0xf8fafc, eye: 0xef4444 },
                    makima:  { hair: 0xd97706, eye: 0xfacc15 },
                    power:   { hair: 0xfde047, eye: 0xef4444 },
                    yor:     { hair: 0x111827, eye: 0xdc2626 }
                  };
                  const pal = PALETTES[cid];
                  if (pal) {
                    vrm.scene.traverse((obj) => {
                      if (!obj.isMesh || !obj.material) return;
                      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                      mats.forEach((m) => {
                        const n = ((m.name || '') + ' ' + (obj.name || '')).toLowerCase();
                        if (n.includes('hair')) {
                          if (m.color) m.color.setHex(pal.hair);
                          if (m.shadeColorFactor) m.shadeColorFactor.setHex(pal.hair).multiplyScalar(0.78);
                        } else if (n.includes('iris') || n.includes('eye') && !n.includes('white') && !n.includes('highlight') && !n.includes('lash') && !n.includes('brow')) {
                          if (m.color) m.color.setHex(pal.eye);
                        }
                      });
                    });
                  }
                } catch (_) {}

                scene3d.add(vrm.scene);
            },
            (xhr) => {
              if (xhr && xhr.total > 0) {
                const pct = Math.min(99, Math.round((xhr.loaded / xhr.total) * 100));
                setVrmStatus(`Downloading 3D Avatar... ${pct}%`, true);
              }
            },
            (err) => {
              isLoadingVrm = false;
              console.warn('VRM mirror failed:', url, err);
              loadVrmModel(urlList, idx + 1);
            }
          );
        }

        window.addEventListener('three-vrm-ready', () => {
          loadVrmModel(getCharacterVrmUrl(), 0);
        });

        function loadTextureIntoWebGL(url) {
          const bgBlur = document.getElementById('lco-bg-blur');
          if (bgBlur && url) bgBlur.style.backgroundImage = `url("${url}")`;
          loadVrmModel(getCharacterVrmUrl(), 0);
        }

        function render25DFaceFrame(t, smoothOpen, smoothWide, smoothRound, smoothBlink) {
          if (!window.THREE_VRM_BUNDLE) {
            window.loadThreeVrm?.().catch(() => showToast('3D avatar unavailable'));
            setVrmStatus('Loading 3D WebGL libraries...', true);
            return;
          }
          initThreeStage();
          if (!renderer3d || !scene3d || !camera3d) return;
          if (!currentVrm && !isLoadingVrm) {
            loadVrmModel(getCharacterVrmUrl(), 0);
          }

          const delta = vrmClock ? Math.min(vrmClock.getDelta(), 0.05) : 0.016;

          if (currentVrm) {
            try {
              if (currentVrm.expressionManager) {
                currentVrm.expressionManager.setValue('aa', Math.min(1, smoothOpen * 1.15));
                currentVrm.expressionManager.setValue('ee', Math.min(1, smoothWide * 0.85));
                currentVrm.expressionManager.setValue('ou', Math.min(1, smoothRound * 0.95));
                currentVrm.expressionManager.setValue('blink', Math.min(1, smoothBlink));
                currentVrm.expressionManager.setValue('happy', smoothOpen > 0.08 ? 0.28 : 0.12);
              }
            } catch (_) {}

            try {
              const head = currentVrm.humanoid.getNormalizedBoneNode('head');
              const neck = currentVrm.humanoid.getNormalizedBoneNode('neck');
              const spine = currentVrm.humanoid.getNormalizedBoneNode('spine');
              const yaw = targetRotY + Math.sin(t * 0.8) * 0.08 + Math.sin(t * 2.6) * 0.03 * smoothOpen;
              const pitch = targetRotX + Math.cos(t * 0.65) * 0.04 - smoothOpen * 0.04;
              if (head) {
                head.rotation.y += (yaw * 0.65 - head.rotation.y) * 0.12;
                head.rotation.x += (pitch * 0.65 - head.rotation.x) * 0.12;
              }
              if (neck) {
                neck.rotation.y += (yaw * 0.35 - neck.rotation.y) * 0.12;
                neck.rotation.x += (pitch * 0.35 - neck.rotation.x) * 0.12;
              }
              if (spine) {
                spine.rotation.x = Math.sin(t * 1.8) * 0.02;
              }
            } catch (_) {}

            currentVrm.update(delta);
          }

          renderer3d.render(scene3d, camera3d);
        }

        // --- MOBILE AUDIO UNLOCK & SCREEN WAKE LOCK ---
        let audioCtx = null;
        let wakeLock = null;
        let activeAudioEl = null;

        function unlockMobileAudio() {
          try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();
          } catch (_) {}
        }

        async function requestCallWakeLock() {
          try {
            if ('wakeLock' in navigator && !wakeLock) {
              wakeLock = await navigator.wakeLock.request('screen');
              wakeLock.addEventListener('release', () => { wakeLock = null; });
            }
          } catch (_) {}
        }

        // --- TWO-WAY FACETIME CAMERA + GROQ VISION ---
        let camStream = null;
        let camActive = false;
        const camBtn = document.getElementById('lco-cam-btn');
        const selfPip = document.getElementById('lco-self-pip');
        const selfVideo = document.getElementById('lco-self-video');
        const snapCanvas = document.createElement('canvas');

        async function toggleSelfCamera() {
          if (camActive && camStream) {
            camStream.getTracks().forEach(t => t.stop());
            camStream = null;
            camActive = false;
            selfVideo.srcObject = null;
            selfPip.classList.remove('active');
            camBtn.classList.remove('on');
            camBtn.textContent = '📷 Cam';
            return;
          }
          try {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 } },
              audio: false
            });
            selfVideo.srcObject = camStream;
            camActive = true;
            selfPip.classList.add('active');
            camBtn.classList.add('on');
            camBtn.textContent = '📷 Live';
          } catch (_) {
            const cap = document.getElementById('lco-caption');
            if (cap) cap.textContent = 'Camera permission denied in browser.';
          }
        }
        camBtn.addEventListener('click', toggleSelfCamera);

        function captureCameraDataUrl() {
          if (!camActive || !selfVideo || selfVideo.readyState < 2) return '';
          try {
            const w = 320;
            const h = Math.round((selfVideo.videoHeight / Math.max(1, selfVideo.videoWidth)) * w) || 240;
            snapCanvas.width = w;
            snapCanvas.height = h;
            const ctx = snapCanvas.getContext('2d');
            ctx.drawImage(selfVideo, 0, 0, w, h);
            return snapCanvas.toDataURL('image/jpeg', 0.68);
          } catch (_) {
            return '';
          }
        }

        // Intercept /api/chat while video call + camera are active so the character sees you via Groq Vision
        const prevFetch = window.fetch;
        window.fetch = async function(input, init) {
          try {
            const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
            if (
              overlay.classList.contains('open') &&
              camActive &&
              urlStr.includes('/api/chat') &&
              init &&
              typeof init.body === 'string'
            ) {
              const frameUrl = captureCameraDataUrl();
              if (frameUrl) {
                const payload = JSON.parse(init.body);
                if (Array.isArray(payload.messages) && payload.messages.length) {
                  const lastMsg = payload.messages[payload.messages.length - 1];
                  if (lastMsg && lastMsg.role === 'user' && typeof lastMsg.content === 'string') {
                    lastMsg.content = [
                      { type: 'text', text: lastMsg.content + '\n[Live camera frame attached from user video call — react naturally if relevant]' },
                      { type: 'image_url', image_url: { url: frameUrl } }
                    ];
                    if ((payload.model || '').includes('llama-3')) {
                      payload.model = 'meta-llama/llama-4-scout-17b-16e-instruct';
                    }
                    init = Object.assign({}, init, { body: JSON.stringify(payload) });
                  }
                }
              }
            }
          } catch (_) {}
          return prevFetch.apply(this, arguments);
        };

        // --- AVATAR RESOLUTION & DOWNLOAD ---
        const cachedAvatars = JSON.parse(localStorage.getItem('lco_avatar_cache') || '{}');
        const fetchingIds = new Set();

        async function resolveAndCacheAvatar(gem) {
          if (!gem) return '';
          const id = gem.id || gem.name;
          if (typeof charPics !== 'undefined' && charPics && charPics[id]) return charPics[id];
          if (cachedAvatars[id]) {
            if (typeof charPics !== 'undefined' && charPics) charPics[id] = cachedAvatars[id];
            return cachedAvatars[id];
          }
          if (gem.avatar || gem.image) return gem.avatar || gem.image;

          const domImg = document.querySelector('img[alt*="' + (gem.name || '').replace(/"/g, '') + '"]');
          if (domImg && domImg.src && !domImg.src.startsWith('data:image/svg')) {
            cachedAvatars[id] = domImg.src;
            localStorage.setItem('lco_avatar_cache', JSON.stringify(cachedAvatars));
            return domImg.src;
          }

          if (fetchingIds.has(id) || !gem.name) return '';
          fetchingIds.add(id);
          try {
            let foundUrl = '';
            try {
              const r1 = await prevFetch('/api/avatar?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(gem.name));
              if (r1.ok) {
                const d1 = await r1.json();
                foundUrl = d1.url || d1.image || d1.avatar || '';
              }
            } catch (_) {}

            if (!foundUrl) {
              const r2 = await prevFetch('https://graphql.anilist.co', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  query: 'query($s:String){Character(search:$s){image{large medium}}}',
                  variables: { s: gem.name }
                })
              });
              if (r2.ok) {
                const d2 = await r2.json();
                foundUrl = d2?.data?.Character?.image?.large || d2?.data?.Character?.image?.medium || '';
              }
            }

            if (foundUrl) {
              cachedAvatars[id] = foundUrl;
              localStorage.setItem('lco_avatar_cache', JSON.stringify(cachedAvatars));
              if (typeof charPics !== 'undefined' && charPics) charPics[id] = foundUrl;
              loadTextureIntoWebGL(foundUrl);
            }
          } finally {
            fetchingIds.delete(id);
          }
          return cachedAvatars[id] || '';
        }

        async function refreshOverlayCharacter() {
          const gem = (typeof getActiveGem === 'function') ? getActiveGem() : null;
          if (!gem) return;
          const nameEl = document.getElementById('lco-char-name');
          const subEl = document.getElementById('lco-char-sub');
          if (nameEl) nameEl.textContent = gem.name || 'Character';
          if (subEl && !isSpeaking && !isListening && !waitingReply) {
            subEl.textContent = gem.subtitle || gem.series || 'Connected';
          }
          const pic = await resolveAndCacheAvatar(gem);
          if (pic) loadTextureIntoWebGL(pic);
        }

        document.getElementById('lco-dl-btn').addEventListener('click', async () => {
          if (!currentTexUrl) return;
          const nameEl = document.getElementById('lco-char-name');
          try {
            const resp = await prevFetch('/api/img-proxy?url=' + encodeURIComponent(currentTexUrl));
            const blob = await resp.blob();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = (nameEl?.textContent || 'character').toLowerCase().replace(/\s+/g, '_') + '.jpg';
            a.click();
          } catch (_) {
            window.open(currentTexUrl, '_blank');
          }
        });

        // --- CALL STATE, PHONEME ANALYZER & BARGE-IN ---
        let isSpeaking = false;
        let waitingReply = false;
        let bandLow = 0, bandMid = 0, bandHigh = 0;
        let blinkAmount = 0;
        let autoLoop = true;
        let recognition = null;
        let isListening = false;
        let speechLang = 'en-US';
        let replyPollTimer = null;

        // Natural double-blink cadence
        setInterval(() => {
          if (!overlay.classList.contains('open')) return;
          blinkAmount = 1.0;
          setTimeout(() => { blinkAmount = 0.0; }, 125);
          if (Math.random() < 0.28) {
            setTimeout(() => { blinkAmount = 1.0; }, 240);
            setTimeout(() => { blinkAmount = 0.0; }, 360);
          }
        }, 3200);

        function getSpeakButtons() {
          return Array.from(document.querySelectorAll('button')).filter(b => {
            if (overlay.contains(b)) return false;
            const txt = (b.textContent || '').trim();
            return /^Speak\b/i.test(txt);
          });
        }

        function interruptCurrentSpeech() {
          if (activeAudioEl) {
            try { activeAudioEl.pause(); activeAudioEl.currentTime = 0; } catch (_) {}
          }
          if (typeof speechSynthesis !== 'undefined') {
            try { speechSynthesis.cancel(); } catch (_) {}
          }
          isSpeaking = false;
          bandLow = bandMid = bandHigh = 0;
        }

        function openLiveCall() {
          unlockMobileAudio();
          requestCallWakeLock();
          overlay.classList.add('open');
          btn.style.display = 'none';
          refreshOverlayCharacter();
        }

        function closeLiveCall() {
          overlay.classList.remove('open');
          btn.style.display = '';
          waitingReply = false;
          interruptCurrentSpeech();
          if (camActive) toggleSelfCamera();
          if (wakeLock) { try { wakeLock.release(); } catch (_) {} wakeLock = null; }
          if (replyPollTimer) { clearInterval(replyPollTimer); replyPollTimer = null; }
          if (isListening && recognition) {
            try { recognition.stop(); } catch (_) {}
          }
        }

        btn.addEventListener('click', openLiveCall);
        document.getElementById('lco-end-btn').addEventListener('click', closeLiveCall);

        // Tap 3D stage to interrupt mid-sentence and start talking (barge-in), or replay if silent
        document.getElementById('lco-stage').addEventListener('click', () => {
          unlockMobileAudio();
          if (isSpeaking) {
            interruptCurrentSpeech();
            startVoiceRecognition();
          } else {
            const btns = getSpeakButtons();
            if (btns.length) btns[btns.length - 1].click();
          }
        });

        setInterval(() => {
          if (overlay.classList.contains('open')) refreshOverlayCharacter();
        }, 1200);

        const autoBtn = document.getElementById('lco-auto-btn');
        autoBtn.classList.add('on');
        autoBtn.addEventListener('click', () => {
          autoLoop = !autoLoop;
          autoBtn.classList.toggle('on', autoLoop);
          autoBtn.textContent = autoLoop ? 'Loop: ON' : 'Loop: OFF';
        });

        const langBtn = document.getElementById('lco-lang-btn');
        langBtn.addEventListener('click', () => {
          speechLang = speechLang === 'en-US' ? 'ar-SA' : 'en-US';
          langBtn.textContent = speechLang === 'en-US' ? 'EN' : 'AR';
        });

        // 60fps WebGL render + audio frequency mouth/head loop
        function startRenderLoop() {
          const bars = overlay.querySelectorAll('#lco-wave span');
          let t = 0;
          let smoothOpen = 0, smoothWide = 0, smoothRound = 0, smoothBlink = 0;

          function frame() {
            t += 0.016;
            const active = isSpeaking || (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking);

            let targetOpen = 0, targetWide = 0, targetRound = 0;
            if (active) {
              const hasRealBands = (bandLow + bandMid + bandHigh) > 0.02;
              if (hasRealBands) {
                targetOpen = Math.min(1.0, bandLow * 0.8 + bandMid * 0.75);
                targetWide = Math.min(1.0, bandHigh * 1.35);
                targetRound = Math.max(0, Math.min(1.0, (bandLow - bandHigh) * 1.4));
              } else {
                const syl = Math.max(0, Math.sin(t * 18.0) * 0.65 + Math.sin(t * 31.0) * 0.35);
                targetOpen = 0.25 + syl * 0.72;
                targetWide = Math.max(0, Math.sin(t * 13.0)) * 0.6;
                targetRound = Math.max(0, Math.cos(t * 11.0)) * 0.5;
              }
            }

            smoothOpen += (targetOpen - smoothOpen) * 0.32;
            smoothWide += (targetWide - smoothWide) * 0.28;
            smoothRound += (targetRound - smoothRound) * 0.28;
            smoothBlink += (blinkAmount - smoothBlink) * 0.42;

            overlay.style.setProperty('--lco-amp', (1 + smoothOpen * 0.48).toFixed(3));

            if (overlay.classList.contains('open')) {
              render25DFaceFrame(t, smoothOpen, smoothWide, smoothRound, smoothBlink);
            }

            bars.forEach((b, i) => {
              if (active) {
                const mod = Math.abs(Math.sin(t * 14 + i * 0.85));
                b.style.height = Math.max(6, Math.min(28, 6 + smoothOpen * 22 * (0.35 + mod * 0.65))) + 'px';
              } else {
                const idleH = waitingReply
                  ? 7 + Math.abs(Math.sin(t * 9 + i * 0.7)) * 12
                  : 6 + Math.abs(Math.sin(t * 3 + i * 0.6)) * 4;
                b.style.height = idleH.toFixed(1) + 'px';
              }
            });

            requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        }
        startRenderLoop();

        function markSpeakingStart(audioEl) {
          if (audioEl) activeAudioEl = audioEl;
          isSpeaking = true;
          waitingReply = false;
          const subEl = document.getElementById('lco-char-sub');
          if (subEl) subEl.textContent = 'Speaking... (tap face to interrupt)';
        }

        function markSpeakingEnd() {
          isSpeaking = false;
          bandLow = bandMid = bandHigh = 0;
          const subEl = document.getElementById('lco-char-sub');
          if (subEl) subEl.textContent = 'Connected';
          if (autoLoop && overlay.classList.contains('open') && !isListening) {
            setTimeout(() => startVoiceRecognition(), 420);
          }
        }

        const origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function(...args) {
          if (this instanceof HTMLAudioElement) {
            markSpeakingStart(this);
            this.addEventListener('ended', markSpeakingEnd, { once: true });
            this.addEventListener('pause', markSpeakingEnd, { once: true });

            try {
              const src = this.currentSrc || this.src || '';
              if ((src.startsWith('blob:') || src.startsWith(location.origin)) && !this._lcoAnalysed) {
                this._lcoAnalysed = true;
                if (audioCtx) {
                  const node = audioCtx.createMediaElementSource(this);
                  const analyser = audioCtx.createAnalyser();
                  analyser.fftSize = 128;
                  node.connect(analyser);
                  analyser.connect(audioCtx.destination);
                  const buf = new Uint8Array(analyser.frequencyBinCount);
                  const sample = () => {
                    if (this.paused || this.ended) { bandLow = bandMid = bandHigh = 0; return; }
                    analyser.getByteFrequencyData(buf);
                    let l = 0, m = 0, h = 0;
                    for (let i = 1; i < 6; i++) l += buf[i];
                    for (let i = 6; i < 18; i++) m += buf[i];
                    for (let i = 18; i < 36; i++) h += buf[i];
                    bandLow = Math.min(1, (l / 5) / 160);
                    bandMid = Math.min(1, (m / 12) / 135);
                    bandHigh = Math.min(1, (h / 18) / 95);
                    requestAnimationFrame(sample);
                  };
                  requestAnimationFrame(sample);
                }
              }
            } catch (_) {}
          }
          return origPlay.apply(this, args);
        };

        if (window.AudioBufferSourceNode && AudioBufferSourceNode.prototype.start) {
          const origBufferStart = AudioBufferSourceNode.prototype.start;
          AudioBufferSourceNode.prototype.start = function(...args) {
            try {
              markSpeakingStart(null);
              this.addEventListener('ended', markSpeakingEnd, { once: true });
            } catch (_) {}
            return origBufferStart.apply(this, args);
          };
        }

        function watchDomForReplyAndSpeak(prevSpeakCount, userText) {
          if (replyPollTimer) clearInterval(replyPollTimer);
          const startedAt = Date.now();

          replyPollTimer = setInterval(() => {
            if (!overlay.classList.contains('open')) {
              clearInterval(replyPollTimer);
              replyPollTimer = null;
              return;
            }
            if (Date.now() - startedAt > 35000) {
              clearInterval(replyPollTimer);
              replyPollTimer = null;
              waitingReply = false;
              const subEl = document.getElementById('lco-char-sub');
              if (subEl) subEl.textContent = 'Connected';
              return;
            }

            const speakBtns = getSpeakButtons();
            if (speakBtns.length > prevSpeakCount) {
              const newestSpeakBtn = speakBtns[speakBtns.length - 1];
              const msgCard = newestSpeakBtn.parentElement?.parentElement || newestSpeakBtn.parentElement;
              if (msgCard) {
                const clone = msgCard.cloneNode(true);
                clone.querySelectorAll('button').forEach(b => b.remove());
                const replyText = (clone.textContent || '').trim();
                if (replyText && replyText !== userText) {
                  const cap = document.getElementById('lco-caption');
                  if (cap) cap.textContent = replyText;
                }
              }
              clearInterval(replyPollTimer);
              replyPollTimer = null;
              waitingReply = false;
              setTimeout(() => { newestSpeakBtn.click(); }, 100);
            }
          }, 220);
        }

        function sendVoiceMessageToChat(text) {
          const clean = (text || '').trim();
          if (!clean) return;
          waitingReply = true;

          const cap = document.getElementById('lco-caption');
          const subEl = document.getElementById('lco-char-sub');
          if (cap) cap.textContent = 'You: ' + clean;
          if (subEl) subEl.textContent = camActive ? 'Looking & thinking...' : 'Thinking...';

          const prevSpeakCount = getSpeakButtons().length;
          const inputEl = document.querySelector('textarea, input[placeholder*="Talk"], input[placeholder*="Ask"], input[placeholder*="Message"]');
          if (inputEl) {
            const proto = inputEl.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(inputEl, clean);
            else inputEl.value = clean;
            inputEl.dispatchEvent(new Event('input', { bubbles: true }));
            inputEl.dispatchEvent(new Event('change', { bubbles: true }));

            setTimeout(() => {
              let bar = inputEl.parentElement;
              while (bar && bar !== document.body && bar.querySelectorAll('button').length < 2) {
                bar = bar.parentElement;
              }
              const barBtns = bar ? Array.from(bar.querySelectorAll('button')).filter(b => b.offsetParent !== null) : [];
              const submitBtn = document.querySelector('#sendBtn, button[type="submit"], button[aria-label*="Send"]')
                || (barBtns.length ? barBtns[barBtns.length - 1] : null);

              if (submitBtn && !submitBtn.disabled) {
                submitBtn.click();
              } else if (typeof sendMessage === 'function') {
                sendMessage();
              } else {
                inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
              }
              watchDomForReplyAndSpeak(prevSpeakCount, clean);
            }, 80);
          }
        }

        function startVoiceRecognition() {
          unlockMobileAudio();
          const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
          const micBtn = document.getElementById('lco-mic-btn');
          const cap = document.getElementById('lco-caption');
          const subEl = document.getElementById('lco-char-sub');

          if (!SpeechRec) {
            if (cap) cap.textContent = 'Speech recognition unavailable. Use Chrome on Android.';
            return;
          }

          if (isListening && recognition) {
            try { recognition.stop(); } catch (_) {}
            return;
          }

          recognition = new SpeechRec();
          recognition.lang = speechLang;
          recognition.interimResults = true;
          recognition.maxAlternatives = 1;

          let finalTranscript = '';

          recognition.onstart = () => {
            isListening = true;
            if (micBtn) {
              micBtn.classList.add('listening');
              micBtn.innerHTML = '<span>🛑</span><span>Listening</span>';
            }
            if (subEl) subEl.textContent = 'Listening...';
            if (cap) cap.textContent = '🎙️ Speak now...';
          };

          recognition.onresult = (event) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
              const t = event.results[i][0].transcript;
              if (event.results[i].isFinal) finalTranscript += t;
              else interim += t;
            }
            if (cap) cap.textContent = '🎙️ ' + (finalTranscript || interim);
          };

          recognition.onerror = (e) => {
            if (cap) cap.textContent = 'Mic error (' + e.error + '). Check Chrome mic permission.';
          };

          recognition.onend = () => {
            isListening = false;
            if (micBtn) {
              micBtn.classList.remove('listening');
              micBtn.innerHTML = '<span>🎙️</span><span>Talk</span>';
            }
            if (finalTranscript.trim()) {
              sendVoiceMessageToChat(finalTranscript);
            } else if (subEl && !waitingReply) {
              subEl.textContent = 'Connected';
            }
          };

          try {
            recognition.start();
          } catch (_) {}
        }

        document.getElementById('lco-mic-btn').addEventListener('click', startVoiceRecognition);
      })();

      // --- STRICT VOICED-ONLY RUNTIME FILTER & AYANO PORTRAIT ---
      (function enforceVoicedOnlyRoster() {
        const AYANO_URL = "https://static.wikia.nocookie.net/yandere-simulator/images/3/38/Ayano_Aishi_Portrait.png";
        const BANNED = new Set(["anya forger", "astolfo", "denji", "edward elric", "guts", "himiko toga", "hisoka morow", "itachi uchiha", "kaguya shinomiya", "killua zoldyck", "kurumi tokisaki", "maki zenin", "makima", "marin kitagawa", "miku nakano", "monkey d. luffy", "naruto uzumaki", "nico robin", "power", "rintarou okabe", "roronoa zoro", "sasuke uchiha", "son goku", "spike spiegel", "sung jinwoo", "toji fushiguro", "violet evergarden", "zero two"]);
        if (typeof charPics !== 'undefined' && charPics) {
          charPics.ayano = AYANO_URL;
        }
        try {
          const c = JSON.parse(localStorage.getItem('lco_avatar_cache') || '{}');
          c.ayano = AYANO_URL;
          localStorage.setItem('lco_avatar_cache', JSON.stringify(c));
        } catch (_) {}

        function isAllowedGem(g) {
          if (!g || typeof g !== 'object') return false;
          const id = (g.id || '').trim().toLowerCase();
          const name = (g.name || '').trim().toLowerCase();
          if (BANNED.has(name)) return false;
          if (id === 'jarvis' || id === 'default') return true;
          const vid = g.fishId || g.voiceId || g.fishVoiceId || g.reference_id || g.referenceId || g.refId || '';
          return String(vid).trim().length > 0;
        }

        if (typeof state !== 'undefined' && state && Array.isArray(state.gems)) {
          const before = state.gems.length;
          state.gems = state.gems.filter(isAllowedGem);
          if (state.gems.length !== before && typeof saveState === 'function') saveState();
        }
        if (typeof getList === 'function' && !getList._voicedWrapped) {
          const origGetList = getList;
          getList = function() {
            const list = origGetList.apply(this, arguments) || [];
            return list.filter(isAllowedGem);
          };
          getList._voicedWrapped = true;
        }
      })();

      // --- FORCE VERIFIED CHARACTER PORTRAITS & FACE-CENTERED CROP ---
      (function applyVerifiedPortraits() {
        const VERIFIED = {"urabe": "https://s4.anilist.co/file/anilistcdn/character/large/56527.jpg", "eren": "/api/img-proxy?url=https%3A%2F%2Fcdn.myanimelist.net%2Fimages%2Fcharacters%2F10%2F216895.jpg", "frieren": "https://s4.anilist.co/file/anilistcdn/character/large/b176754-PCnpqIOkjhFk.png", "gojo": "https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png", "reze": "https://s4.anilist.co/file/anilistcdn/character/large/b137080-UHcynYNjb5ZU.png", "hori": "", "levi": "https://s4.anilist.co/file/anilistcdn/character/large/b45627-CR68RyZmddGG.png", "miku": "https://s4.anilist.co/file/anilistcdn/character/large/b7156-DUwViOmpWw2B.jpg", "naoya": "https://s4.anilist.co/file/anilistcdn/character/large/b215883-rlnsgS00HW13.jpg", "aizen": "https://s4.anilist.co/file/anilistcdn/character/large/b1086-qR9218BjZTC0.png", "rei": "https://s4.anilist.co/file/anilistcdn/character/large/86-cA1zL7fyls8E.jpg", "asuka": "https://s4.anilist.co/file/anilistcdn/character/large/b94-d631a3Z2KPvd.png", "lelouch": "https://s4.anilist.co/file/anilistcdn/character/large/b417-gVLmIJu9phcK.png", "sukuna": "", "urahara": "https://s4.anilist.co/file/anilistcdn/character/large/b209-NOAbiLvJt1QA.png", "yoruichi": "https://s4.anilist.co/file/anilistcdn/character/large/b907-kgnDKeMtEN5y.png", "cc": "https://s4.anilist.co/file/anilistcdn/character/large/b1111-UhmlFtRFrnWa.png", "megumi": "https://s4.anilist.co/file/anilistcdn/character/large/b126635-L0y3I92JSUkN.png", "megumin": "https://s4.anilist.co/file/anilistcdn/character/large/b89361-tq8PQQ4MmF0M.png", "choso": "https://s4.anilist.co/file/anilistcdn/character/large/b157116-2jYQf3y8NeTZ.png", "light": "https://s4.anilist.co/file/anilistcdn/character/large/b80-26EhwSsSqQ50.png", "l": "https://s4.anilist.co/file/anilistcdn/character/large/b71-1W4panC53vfs.png", "madara": "https://s4.anilist.co/file/anilistcdn/character/large/b53901-HnRKSoHMG5Vg.png", "dio": "https://s4.anilist.co/file/anilistcdn/character/large/b4004-w0OtWuvjhftG.png", "jotaro": "https://s4.anilist.co/file/anilistcdn/character/large/b4003-gWDSEGbeOAll.png", "geto": "https://s4.anilist.co/file/anilistcdn/character/large/b133700-f6sOO3TcgLV6.png", "kaneki": "https://s4.anilist.co/file/anilistcdn/character/large/b87275-mb13EWZBdbh3.png", "dante": "", "vergil": "https://s4.anilist.co/file/anilistcdn/character/large/b135376-S8IqAxkfuU66.png", "mai": "https://s4.anilist.co/file/anilistcdn/character/large/b127222-Jh5hhP7vZ7s1.png", "nobara": "", "grimmjow": "", "rukia": "", "lucy": "", "subaru": "", "rem": "", "ayano": "/api/img-proxy?url=https%3A%2F%2Fstatic.wikia.nocookie.net%2Fyandere-simulator%2Fimages%2F3%2F38%2FAyano_Aishi_Portrait.png", "demenishki": "/api/img-proxy?url=https%3A%2F%2Fcdn.myanimelist.net%2Fimages%2Fcharacters%2F16%2F525222.jpg"};
        if (!localStorage.getItem('avatar_fix_v6')) {
          try {
            if (typeof PIC_STORE !== 'undefined') rawRemoveItem(PIC_STORE);
            localStorage.removeItem('lco_avatar_cache');
            localStorage.setItem('avatar_fix_v6', '1');
          } catch (_) {}
        }
        if (typeof charPics !== 'undefined' && charPics) {
          Object.assign(charPics, VERIFIED);
          try {
            if (typeof PIC_STORE !== 'undefined') rawSetItem(PIC_STORE, JSON.stringify(charPics));
          } catch (_) {}
        }
        if (!document.getElementById('face-center-avatar-style')) {
          const st = document.createElement('style');
          st.id = 'face-center-avatar-style';
          st.textContent = '#bottomGemMenu img, #bottomGemPill img, #sidebar img, aside img { object-fit: cover !important; object-position: 50% 15% !important; }';
          document.head.appendChild(st);
        }
      })();

      function mountBottomGemPicker() {
        hideSidebarGemsSection();
        const textarea = document.querySelector('textarea');
        if (!textarea) return;
        const inputBox = textarea.closest('div');
        const toolbar = inputBox && (inputBox.querySelector('div:last-of-type') || inputBox);
        const firstBtn = toolbar && toolbar.querySelector('button');
        if (!firstBtn || !firstBtn.parentElement) return;

        let pill = document.getElementById('bottomGemPill');
        if (!pill) {
          pill = document.createElement('button');
          pill.type = 'button';
          pill.id = 'bottomGemPill';
          pill.style.cssText = [
            'display:inline-flex',
            'align-items:center',
            'gap:7px',
            'height:34px',
            'padding:0 11px 0 6px',
            'margin-left:8px',
            'border-radius:999px',
            'background:#252729',
            'border:1px solid #3c4043',
            'color:#e3e3e3',
            'font-size:12.5px',
            'font-weight:500',
            'cursor:pointer',
            'max-width:175px',
            'white-space:nowrap',
            'flex-shrink:0',
            'pointer-events:auto',
            'z-index:20'
          ].join(';');
          firstBtn.parentElement.insertBefore(pill, firstBtn.nextSibling);
        }

        let menu = document.getElementById('bottomGemMenu');
        if (!menu) {
          menu = document.createElement('div');
          menu.id = 'bottomGemMenu';
          menu.style.cssText = [
            'position:fixed',
            'bottom:84px',
            'left:16px',
            'width:270px',
            'max-height:58vh',
            'overflow-y:auto',
            'background:#1e1f20',
            'border:1px solid #333537',
            'border-radius:14px',
            'padding:6px',
            'z-index:99999',
            'display:none',
            'box-shadow:0 12px 32px rgba(0,0,0,0.8)'
          ].join(';');
          document.body.appendChild(menu);
        }

        let lastRenderedKey = '';
        function syncPillLabel(force) {
          hideSidebarGemsSection();
          const active = typeof getActiveGem === 'function' ? getActiveGem() : getList()[0];
          const key = active ? `${active.id}:${active.name}:${charPics[active.id] || ''}` : 'none';
          if (!force && key === lastRenderedKey) return;
          lastRenderedKey = key;
          const name = active ? active.name : 'Character';
          $('heroPortrait').innerHTML = avatarHtml(active, 56);
          pill.innerHTML = `${avatarHtml(active, 22)}<span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(name)}</span><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 15-6-6-6 6"/></svg>`;
        }

        function renderBottomMenu() {
          const list = getList();
          const active = typeof getActiveGem === 'function' ? getActiveGem() : null;
          menu.innerHTML = `<div style="padding:6px 10px;font-size:10.5px;font-weight:600;letter-spacing:0.06em;color:#8e918f;">SELECT CHARACTER</div>` +
            list.map(g => {
              const isSel = active && active.id === g.id;
              return `<button type="button" data-gid="${g.id}" style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 10px;border:none;border-radius:10px;background:${isSel ? '#2b2d30' : 'transparent'};color:#e3e3e3;font-size:13px;text-align:left;cursor:pointer;">
                <span style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">
                  ${avatarHtml(g, 28)}
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.name)}</span>
                </span>
                <span style="font-size:11px;color:${isSel ? '#8ab4f8' : '#8e918f'};flex-shrink:0;">${isSel ? '✓' : 'Fish ID'}</span>
              </button>`;
            }).join('');

          menu.querySelectorAll('button[data-gid]').forEach(item => {
            item.onclick = (ev) => {
              ev.stopPropagation();
              const id = item.getAttribute('data-gid');
              if (typeof selectGem === 'function') selectGem(id);
              else if (typeof setActiveGem === 'function') setActiveGem(id);
              else if (typeof state !== 'undefined') {
                state.activeGemId = id;
                state.gemId = id;
                if (typeof saveState === 'function') saveState();
              }
              syncPillLabel(true);
              menu.style.display = 'none';
            };
          });
        }

        pill.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          renderBottomMenu();
          menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
        };

        document.addEventListener('click', () => {
          menu.style.display = 'none';
        });

        syncPillLabel(true);
        document.addEventListener('jarvis:gem-changed', () => syncPillLabel(false));
        document.addEventListener('click', () => requestAnimationFrame(() => syncPillLabel(false)));
        window.addEventListener('storage', () => syncPillLabel(false));
        loadCharacterPics(() => {
          syncPillLabel(true);
          if (menu.style.display !== 'none') renderBottomMenu();
        });
      }

      // --- F. MANDATORY GOOGLE SIGN-IN GATE ---
      function decodeJwtPayload(token) {
        const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(decodeURIComponent(escape(atob(part))));
      }

      function injectAccountBadge() {
        if (!currentSession) return;
        const sidebar = document.querySelector('aside, #sidebar, .sidebar');
        if (sidebar && !document.getElementById('userAccountCard')) {
          const card = document.createElement('div');
          card.id = 'userAccountCard';
          card.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 12px;padding:8px 10px;background:#1e1f20;border:1px solid #2e3033;border-radius:10px;';
          card.innerHTML = `
            <div style="display:flex;align-items:center;gap:8px;min-width:0;">
              ${currentSession.picture && /^https:\/\/[^\s]+$/.test(currentSession.picture) ? `<img src="${escapeHtml(currentSession.picture)}" style="width:26px;height:26px;border-radius:50%;object-fit:cover;object-position:50% 14%;flex-shrink:0;">` : ''}
              <div style="min-width:0;">
                <div style="font-size:12px;font-weight:600;color:#e3e3e3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(currentSession.name)}</div>
                <div style="font-size:10.5px;color:#9aa0a6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(currentSession.email)}</div>
              </div>
            </div>
            <button type="button" id="googleSignOutBtn" style="background:#282a2c;border:1px solid #3c4043;color:#e3e3e3;border-radius:7px;padding:4px 8px;font-size:11px;cursor:pointer;flex-shrink:0;">Sign out</button>
          `;
          sidebar.appendChild(card);
          card.querySelector('#googleSignOutBtn').onclick = () => {
            rawRemoveItem(SESSION_KEY);
            location.reload();
          };
        }
      }

      async function hydrateFromCloud(session) {
        try {
          const res = await nativeFetch('/api/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.idToken}`
            },
            body: JSON.stringify({ action: 'load' })
          });
          if (!res.ok) return false;
          const data = await res.json();
          if (data?.payload?.payload) {
            const prefix = `${session.email.toLowerCase()}::`;
            for (const [k, v] of Object.entries(data.payload.payload)) {
              rawSetItem(prefix + k, v);
            }
            return true;
          }
        } catch (_) {}
        return false;
      }

      async function handleCredentialResponse(response) {
        const errBox = document.getElementById('googleAuthError');
        try {
          const profile = decodeJwtPayload(response.credential);
          const session = {
            idToken: response.credential,
            email: profile.email.toLowerCase(),
            name: profile.name || profile.email.split('@')[0],
            picture: profile.picture || '',
            exp: profile.exp || 0
          };
          rawSetItem(SESSION_KEY, JSON.stringify(session));
          currentSession = session;
          await hydrateFromCloud(session);
          location.reload();
        } catch (_) {
          if (errBox) {
            errBox.textContent = 'Google sign-in failed. Check your Authorized JavaScript Origin in Google Cloud.';
            errBox.style.display = 'block';
          }
        }
      }

      function initAll() {
        mountBottomGemPicker();
        const gate = document.getElementById('googleAuthGate');
        const nowSec = Math.floor(Date.now() / 1000);
        if (currentSession && currentSession.email && (!currentSession.exp || currentSession.exp > nowSec + 60)) {
          if (gate) gate.style.display = 'none';
          injectAccountBadge();
          return;
        }

        if (gate) gate.style.display = 'flex';
        let signInChecks = 0;
        const tryRenderBtn = () => {
          if (!window.google || !google.accounts || !google.accounts.id) {
            if (++signInChecks < 25) {
              setTimeout(tryRenderBtn, 200);
            } else {
              const error = document.getElementById('googleAuthError');
              error.textContent = 'Google sign-in is unavailable. Check your connection and reload.';
              error.style.display = 'block';
            }
            return;
          }
          google.accounts.id.initialize({
            client_id: CLIENT_ID,
            callback: handleCredentialResponse
          });
          google.accounts.id.renderButton(
            document.getElementById('googleBtnContainer'),
            { theme: document.documentElement.classList.contains('light') ? 'outline' : 'filled_black', size: 'large', shape: 'pill', width: 260 }
          );
        };
        tryRenderBtn();
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAll);
      } else {
        initAll();
      }
    })();
