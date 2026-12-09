(function (global) {
  'use strict';

  var voiceState = {
    open: false,
    listening: false,
    processing: false,
    confirming: false,
    // 'speech' (Chrome/Edge live) | 'audio' (Universal MediaRecorder for Firefox/Safari/all browsers)
    captureMode: global.GharSpeech.isSpeechRecognitionSupported() ? 'speech' : 'audio',
    language: 'hinglish',
    transcript: '',
    alternatives: [],
    activeSession: null,
    elapsedSec: 0,
    statusNote: '',
    isErrorNote: false,
    responseCard: null,
    selectedMatchMap: {}
  };

  function getLangLocale(lang) {
    if (lang === 'hindi') return 'hi-IN';
    return 'en-IN';
  }

  function getLangLabel(lang) {
    if (lang === 'hindi') return 'Hindi';
    if (lang === 'english') return 'English';
    return 'Hinglish';
  }

  function cycleLanguage() {
    var order = ['hinglish', 'hindi', 'english'];
    var idx = order.indexOf(voiceState.language);
    voiceState.language = order[(idx + 1) % order.length];
    if (voiceState.listening) {
      stopListening(true);
      startListening();
    } else {
      renderVoiceModal();
    }
  }

  function stopListening(abortOnly) {
    if (voiceState.activeSession) {
      if (abortOnly && voiceState.activeSession.abort) {
        voiceState.activeSession.abort();
      } else if (voiceState.activeSession.stop) {
        voiceState.activeSession.stop();
      }
      if (abortOnly) voiceState.activeSession = null;
    }
    voiceState.listening = false;
  }

  function canUseAudioClipMode() {
    return global.GharSpeech.isAudioRecorderSupported() && !!global.GharState.store.aiEnabled;
  }

  function startAudioRecording() {
    if (!canUseAudioClipMode()) {
      voiceState.isErrorNote = false;
      voiceState.statusNote = 'Live browser mic works without AI on Chrome/Edge. Here, tap the box below and use your keyboard mic (Gboard) or type!';
      renderVoiceModal();
      setTimeout(function () {
        var el = document.getElementById('voiceTranscriptInput');
        if (el) el.focus();
      }, 60);
      return;
    }

    stopListening(true);
    voiceState.captureMode = 'audio';
    voiceState.isErrorNote = false;
    voiceState.alternatives = [];
    voiceState.responseCard = null;
    voiceState.elapsedSec = 0;
    voiceState.statusNote = 'Allow microphone if prompted...';
    renderVoiceModal();

    var recorder = global.GharSpeech.createAudioRecorder({
      onStateChange: function (st) {
        if (st === 'listening') {
          voiceState.listening = true;
          voiceState.isErrorNote = false;
          voiceState.statusNote = 'Recording... Speak clearly, then tap Stop (0:00).';
          renderVoiceModal();
        } else if (st === 'idle' && voiceState.listening) {
          voiceState.listening = false;
          renderVoiceModal();
        }
      },
      onTick: function (sec) {
        voiceState.elapsedSec = sec;
        var noteEl = document.getElementById('voiceStatusNote');
        if (noteEl && voiceState.listening) {
          noteEl.textContent = 'Recording... Tap Stop when done (0:' + (sec < 10 ? '0' : '') + sec + ')';
        }
      },
      onAudioReady: function (audioObj) {
        voiceState.listening = false;
        voiceState.activeSession = null;
        voiceState.processing = true;
        voiceState.isErrorNote = false;
        voiceState.statusNote = 'Listening to your voice with Gemini...';
        renderVoiceModal();

        global.GharApi.interpretVoiceAudio(audioObj.dataUrl, audioObj.mimeType, voiceState.language)
          .then(function (res) {
            voiceState.processing = false;
            if (res && res.transcript) {
              voiceState.transcript = res.transcript;
              voiceState.statusNote = 'Heard your command. Edit text if needed or confirm below.';
            } else {
              voiceState.isErrorNote = true;
              voiceState.statusNote = 'Could not hear clear words. Tap mic to try again or type below.';
            }
            voiceState.responseCard = res;
            if (res && res.type === 'ANSWER' && !global.GharState.store.voiceMuted) {
              global.GharSpeech.speak(res.answer || res.title, voiceState.language);
            }
            renderVoiceModal();
          })
          .catch(function (err) {
            voiceState.processing = false;
            voiceState.isErrorNote = true;
            voiceState.statusNote = 'Could not process audio. Try again or type below.';
            voiceState.responseCard = {
              type: 'ERROR',
              message: err.message || "Couldn't understand audio clip. Please try again."
            };
            renderVoiceModal();
          });
      },
      onError: function (errCode) {
        voiceState.listening = false;
        voiceState.processing = false;
        voiceState.activeSession = null;
        voiceState.isErrorNote = true;
        voiceState.statusNote = global.GharSpeech.getFriendlySpeechErrorMessage(errCode);
        renderVoiceModal();
      }
    });

    voiceState.activeSession = recorder;
    recorder.start();
  }

  function startSpeechRecognition() {
    if (!global.GharSpeech.isSpeechRecognitionSupported()) {
      startAudioRecording();
      return;
    }

    stopListening(true);
    voiceState.captureMode = 'speech';
    voiceState.isErrorNote = false;
    voiceState.alternatives = [];
    voiceState.responseCard = null;
    voiceState.statusNote = 'Starting microphone...';

    var rec = global.GharSpeech.createRecognizer({
      lang: getLangLocale(voiceState.language),
      onInterim: function (text) {
        voiceState.transcript = text;
        var inputEl = document.getElementById('voiceTranscriptInput');
        if (inputEl) inputEl.value = text;
      },
      onFinal: function (resultData) {
        voiceState.listening = false;
        voiceState.activeSession = null;
        voiceState.transcript = String(resultData.transcript || '').trim();
        voiceState.alternatives = (resultData.alternatives || [])
          .map(function (a) { return String(a.transcript || '').trim(); })
          .filter(function (t, idx, arr) { return t && arr.indexOf(t) === idx; });
        voiceState.isErrorNote = false;
        if (voiceState.transcript) {
          voiceState.statusNote = 'Heard: "' + voiceState.transcript + '". Edit above if needed.';
          submitTranscript();
        } else {
          voiceState.statusNote = 'Did not hear clearly. Tap mic to try again.';
          renderVoiceModal();
        }
      },
      onError: function (errCode) {
        voiceState.listening = false;
        voiceState.activeSession = null;
        // Seamless automatic fallback to Universal Audio Mic only when AI audio transcription is enabled
        if ((errCode === 'network' || errCode === 'unsupported' || errCode === 'lang_unsupported') &&
            canUseAudioClipMode()) {
          startAudioRecording();
          return;
        }
        voiceState.isErrorNote = true;
        voiceState.statusNote = global.GharSpeech.getFriendlySpeechErrorMessage(errCode);
        renderVoiceModal();
      },
      onStateChange: function (newStatus) {
        if (newStatus === 'listening') {
          voiceState.listening = true;
          voiceState.isErrorNote = false;
          voiceState.statusNote = 'Listening... Speak in Hindi, English, or Hinglish.';
          renderVoiceModal();
        } else if (newStatus === 'idle' && voiceState.listening) {
          voiceState.listening = false;
          if (!voiceState.transcript && !voiceState.isErrorNote) {
            voiceState.statusNote = 'Tap mic to speak or type below.';
          }
          renderVoiceModal();
        }
      }
    });

    voiceState.activeSession = rec;
    rec.start();
  }

  function startListening() {
    if (voiceState.captureMode === 'speech' && global.GharSpeech.isSpeechRecognitionSupported()) {
      startSpeechRecognition();
    } else if (canUseAudioClipMode()) {
      startAudioRecording();
    } else {
      voiceState.isErrorNote = false;
      voiceState.statusNote = 'Live voice works without AI on Chrome/Edge/Safari. On this browser, type or use your keyboard mic below!';
      renderVoiceModal();
      setTimeout(function () {
        var el = document.getElementById('voiceTranscriptInput');
        if (el) el.focus();
      }, 60);
    }
  }

  function openVoiceModal(mode) {
    var defaultLang = (global.GharState.store.state &&
      global.GharState.store.state.settings &&
      global.GharState.store.state.settings.default_language) || 'hinglish';

    global.GharSpeech.cancelSpeech();
    voiceState.open = true;
    voiceState.language = defaultLang;
    voiceState.captureMode = global.GharSpeech.isSpeechRecognitionSupported() ? 'speech' : 'audio';
    voiceState.transcript = '';
    voiceState.alternatives = [];
    voiceState.responseCard = null;
    voiceState.processing = false;
    voiceState.confirming = false;
    voiceState.selectedMatchMap = {};
    voiceState.isErrorNote = false;

    var anyMicSupported = global.GharSpeech.isSpeechRecognitionSupported() || canUseAudioClipMode();
    voiceState.statusNote = mode === 'type'
      ? 'Type your command in Hindi, English, or Hinglish.'
      : (anyMicSupported ? 'Tap mic or speak now.' : global.GharSpeech.getFriendlySpeechErrorMessage('unsupported'));

    var backdrop = document.getElementById('voiceModalBackdrop');
    if (backdrop) backdrop.classList.remove('hidden');

    renderVoiceModal();

    if (mode === 'voice' && anyMicSupported) {
      startListening();
    } else {
      setTimeout(function () {
        var el = document.getElementById('voiceTranscriptInput');
        if (el) el.focus();
      }, 80);
    }
  }

  function closeVoiceModal() {
    stopListening(true);
    global.GharSpeech.cancelSpeech();
    voiceState.open = false;
    var backdrop = document.getElementById('voiceModalBackdrop');
    if (backdrop) backdrop.classList.add('hidden');
  }

  function submitTranscript() {
    stopListening(true);
    var inputEl = document.getElementById('voiceTranscriptInput');
    if (inputEl) voiceState.transcript = inputEl.value.trim();

    if (!voiceState.transcript) {
      voiceState.isErrorNote = true;
      voiceState.statusNote = 'Please speak or type a command first.';
      renderVoiceModal();
      return;
    }

    voiceState.processing = true;
    voiceState.responseCard = null;
    voiceState.selectedMatchMap = {};
    voiceState.isErrorNote = false;
    renderVoiceModal();

    global.GharApi.interpretVoiceCommand(voiceState.transcript, voiceState.language)
      .then(function (res) {
        voiceState.processing = false;
        voiceState.responseCard = res;
        if (res && res.type === 'ANSWER' && !global.GharState.store.voiceMuted) {
          global.GharSpeech.speak(res.answer || res.title, voiceState.language);
        }
        renderVoiceModal();
      })
      .catch(function (err) {
        voiceState.processing = false;
        voiceState.responseCard = {
          type: 'ERROR',
          message: err.message || "Couldn't understand right now. Please try again."
        };
        renderVoiceModal();
      });
  }

  function confirmProposedAction() {
    var card = voiceState.responseCard;
    if (!card || card.type !== 'CONFIRMATION') return;

    var payloadItems = (card.items || []).map(function (it) {
      var copy = Object.assign({}, it);
      if (card.intent === 'CONSUME_STOCK' && copy.exceeds_stock) {
        copy.confirm_exceed = true;
      }
      return copy;
    });

    voiceState.confirming = true;
    renderVoiceModal();

    global.GharApi.executeConfirmedVoiceAction({
      intent: card.intent,
      transcript: card.transcript || voiceState.transcript,
      items: payloadItems
    })
      .then(function (res) {
        voiceState.confirming = false;
        if (res && res.state) {
          global.GharState.store.state = res.state;
          if (global.GharUI && global.GharUI.render) global.GharUI.render();
        }
        closeVoiceModal();
        var msg = res.message || 'Updated successfully.';
        global.GharState.showToast(msg);
        if (!global.GharState.store.voiceMuted) {
          global.GharSpeech.speak(msg, voiceState.language);
        }
      })
      .catch(function (err) {
        voiceState.confirming = false;
        global.GharState.showToast(err.message || "Couldn't save. Try again.", true);
        renderVoiceModal();
      });
  }

  function applyClarificationChoice() {
    var card = voiceState.responseCard;
    if (!card || card.type !== 'CLARIFICATION' || !card.clarifications) return;

    var resolvedItems = (card.proposedItems || []).slice();
    var allProducts = (global.GharState.store.state && global.GharState.store.state.products) || [];

    for (var i = 0; i < card.clarifications.length; i++) {
      var cl = card.clarifications[i];
      var chosenId = voiceState.selectedMatchMap[i] || cl.product_id || '';
      var selectEl = document.getElementById('clarifySelect_' + i);
      if (selectEl && selectEl.value) chosenId = selectEl.value;

      var qtyInput = document.getElementById('clarifyQty_' + i);
      var qtyVal = qtyInput ? Number(qtyInput.value) : Number(cl.quantity);

      if (!chosenId) {
        global.GharState.showToast('Please select a matching product or create a new one.', true);
        return;
      }
      var minQty = card.intent === 'SET_QUANTITY' ? 0 : 0.001;
      if (!isFinite(qtyVal) || qtyVal < minQty) {
        global.GharState.showToast('Please enter a valid quantity.', true);
        return;
      }

      var prod = allProducts.find(function (p) { return p.product_id === chosenId; });
      if (!prod) continue;

      var afterQty = prod.quantity;
      var exceeds = false;
      if (card.intent === 'ADD_STOCK') {
        afterQty = Math.round((prod.quantity + qtyVal) * 1000) / 1000;
      } else if (card.intent === 'CONSUME_STOCK') {
        exceeds = qtyVal > prod.quantity;
        afterQty = exceeds ? 0 : Math.round((prod.quantity - qtyVal) * 1000) / 1000;
      } else if (card.intent === 'SET_QUANTITY') {
        afterQty = qtyVal;
      }

      resolvedItems.push({
        product_id: prod.product_id,
        product_name: prod.name,
        quantity: qtyVal,
        unit: prod.unit,
        before_quantity: prod.quantity,
        after_quantity: afterQty,
        exceeds_stock: exceeds
      });
    }

    if (!resolvedItems.length) return;

    voiceState.responseCard = {
      status: 'CONFIRMATION',
      type: 'CONFIRMATION',
      intent: card.intent,
      transcript: card.transcript,
      summaryTitle: 'Confirm Action',
      items: resolvedItems
    };
    renderVoiceModal();
  }

  function renderConfirmationSection(card) {
    var esc = global.GharState.escapeHtml;
    var fmt = global.GharState.formatQuantity;
    var isShopping = card.intent === 'ADD_SHOPPING_ITEM' || card.intent === 'REMOVE_SHOPPING_ITEM';
    var hasExceedWarning = false;

    var rowsHtml = (card.items || []).map(function (item) {
      if (item.exceeds_stock) hasExceedWarning = true;
      if (isShopping) {
        return (
          '<div class="list-row">' +
            '<div><div class="t-body-semibold">' + esc(item.product_name) + '</div><div class="t-label-md muted tabular-nums">' + esc(fmt(item.quantity, item.unit)) + '</div></div>' +
            '<span class="pill pill-info">' + (card.intent === 'REMOVE_SHOPPING_ITEM' ? 'Remove' : 'Shopping') + '</span>' +
          '</div>'
        );
      }
      return (
        '<div class="list-row">' +
          '<div style="min-width:0;">' +
            '<div class="t-body-semibold">' + esc(item.product_name) + '</div>' +
            '<div class="t-label-md muted tabular-nums">' + esc(fmt(item.before_quantity, item.unit)) + ' &rarr; <strong>' + esc(fmt(item.after_quantity, item.unit)) + '</strong></div>' +
            (item.exceeds_stock ? '<div class="t-label-sm text-warn" style="margin-top:4px;">Requested ' + esc(fmt(item.quantity, item.unit)) + ' exceeds stock — will set to 0</div>' : '') +
          '</div>' +
          '<span class="pill ' + (card.intent === 'CONSUME_STOCK' ? 'pill-warn' : 'pill-ok') + '">' +
            (card.intent === 'ADD_STOCK' ? '+' : (card.intent === 'CONSUME_STOCK' ? '-' : '=')) + esc(fmt(item.quantity, '')) +
          '</span>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="card" style="background: var(--background); box-shadow:none; border:1px solid var(--outline-variant);">' +
        '<div class="section-header-row" style="margin-bottom:8px;"><span class="t-title-md">' + esc(card.summaryTitle || 'Confirm Action') + '</span><span class="pill pill-ok">Ready</span></div>' +
        (hasExceedWarning ? '<p class="t-label-md text-warn" style="margin:0 0 8px;">Warning: Consumption exceeds current stock. Confirming sets stock to 0 (never negative).</p>' : '') +
        '<div class="list-card" style="box-shadow:none;">' + rowsHtml + '</div>' +
        '<div class="grid-2" style="margin-top:14px;">' +
          '<button type="button" class="btn btn-neutral" id="voiceCancelConfirmBtn"' + (voiceState.confirming ? ' disabled' : '') + '>Cancel</button>' +
          '<button type="button" class="btn btn-primary" id="voiceApproveConfirmBtn"' + (voiceState.confirming ? ' disabled' : '') + '>' +
            (voiceState.confirming ? '<span class="spinner"></span> Saving...' : 'Confirm') +
          '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderClarificationSection(card) {
    var esc = global.GharState.escapeHtml;
    var items = card.clarifications || [];

    if (!items.length) {
      var examples = (card.examples || []).map(function (ex) {
        return '<button type="button" class="chip voice-example-chip" data-example="' + esc(ex) + '">' + esc(ex) + '</button>';
      }).join('');
      return (
        '<div class="card" style="background: var(--warning-container); color: var(--on-warning-container); box-shadow:none;">' +
          '<div class="t-body-semibold" style="margin-bottom:4px;">Need clarification</div>' +
          '<div class="t-label-md">' + esc(card.message || 'Try rephrasing your command.') + '</div>' +
          (examples ? '<div class="chip-row" style="margin-top:10px;">' + examples + '</div>' : '') +
        '</div>'
      );
    }

    var blocks = items.map(function (cl, idx) {
      var options = (cl.candidates && cl.candidates.length) ? cl.candidates : (card.catalogOptions || []);
      var chosenId = voiceState.selectedMatchMap[idx] || cl.product_id || '';
      var optionTags = '<option value="">-- Choose existing product --</option>' + options.map(function (opt) {
        var selected = opt.product_id === chosenId ? ' selected' : '';
        return '<option value="' + esc(opt.product_id) + '"' + selected + '>' + esc(opt.name) + ' (' + esc(opt.quantity + ' ' + opt.unit) + ')</option>';
      }).join('');
      var qtyVal = cl.quantity !== null && cl.quantity !== undefined ? cl.quantity : '';

      return (
        '<div class="card" style="background: var(--background); box-shadow:none; border:1px solid var(--outline-variant); display:flex; flex-direction:column; gap:10px;">' +
          '<div class="t-body-semibold">' + esc(cl.message) + '</div>' +
          (cl.reason !== 'MISSING_QUANTITY'
            ? '<div class="field-group"><label class="field-label" for="clarifySelect_' + idx + '">Match existing product</label><select id="clarifySelect_' + idx + '" class="field-select">' + optionTags + '</select></div>'
            : '') +
          '<div class="field-group"><label class="field-label" for="clarifyQty_' + idx + '">Quantity' + (cl.unit ? ' (' + esc(cl.unit) + ')' : '') + '</label><input id="clarifyQty_' + idx + '" type="number" step="0.01" min="0" class="field-input tabular-nums" value="' + esc(qtyVal) + '" placeholder="Enter quantity"></div>' +
          (cl.reason === 'UNKNOWN_PRODUCT'
            ? '<button type="button" class="btn btn-secondary voice-create-product-btn" data-name="' + esc(cl.spoken_name) + '" data-qty="' + esc(cl.quantity || 1) + '" data-unit="' + esc(cl.unit || 'packet') + '"><span class="material-symbols-outlined" style="font-size:20px;">add_circle</span>Create "' + esc(cl.spoken_name) + '" as new product</button>'
            : '') +
        '</div>'
      );
    }).join('');

    return '<div style="display:flex; flex-direction:column; gap:10px;">' + blocks + '<button type="button" class="btn btn-primary" id="voiceApplyClarifyBtn">Review &amp; Confirm</button></div>';
  }

  function renderAnswerSection(card) {
    var esc = global.GharState.escapeHtml;
    var lines = String(card.answer || '').split('\n').filter(Boolean);
    var body = lines.map(function (line) {
      return '<div class="t-body" style="padding:4px 0;">' + esc(line) + '</div>';
    }).join('');

    return (
      '<div class="card" style="background: var(--primary-container); color: var(--on-primary-container); box-shadow:none;">' +
        '<div class="section-header-row" style="margin-bottom:6px;"><span class="t-title-md">' + esc(card.title || 'Household Answer') + '</span><span class="pill pill-ok">Read-only</span></div>' +
        body +
      '</div>'
    );
  }

  function renderVoiceModal() {
    var container = document.getElementById('voiceSheetBody');
    if (!container || !voiceState.open) return;

    var esc = global.GharState.escapeHtml;
    var muted = global.GharState.store.voiceMuted;
    var bothModes = global.GharSpeech.isSpeechRecognitionSupported() && canUseAudioClipMode();

    var cardHtml = '';
    if (voiceState.responseCard) {
      if (voiceState.responseCard.type === 'CONFIRMATION') cardHtml = renderConfirmationSection(voiceState.responseCard);
      else if (voiceState.responseCard.type === 'CLARIFICATION') cardHtml = renderClarificationSection(voiceState.responseCard);
      else if (voiceState.responseCard.type === 'ANSWER') cardHtml = renderAnswerSection(voiceState.responseCard);
      else if (voiceState.responseCard.type === 'ERROR') {
        cardHtml = '<div class="card" style="background: var(--error-container); color: var(--on-error-container); box-shadow:none;">' + esc(voiceState.responseCard.message) + '</div>';
      }
    }

    var altsHtml = '';
    if (voiceState.alternatives.length > 1 && !voiceState.responseCard && !voiceState.processing) {
      altsHtml = '<div class="chip-row">' + voiceState.alternatives.map(function (alt) {
        return '<button type="button" class="chip voice-example-chip" data-example="' + esc(alt) + '">' + esc(alt) + '</button>';
      }).join('') + '</div>';
    }

    var examplesHtml = '';
    if (!voiceState.responseCard && !voiceState.processing && !voiceState.alternatives.length) {
      var quickSamples = [
        '5 kilo atta add kar do',
        'Ek packet biscuit khatam ho gaya',
        'Ghar mein kitna doodh bacha hai?',
        'Surf Excel shopping list mein daal do'
      ];
      examplesHtml = '<div class="chip-row">' + quickSamples.map(function (ex) {
        return '<button type="button" class="chip voice-example-chip" data-example="' + esc(ex) + '">' + esc(ex) + '</button>';
      }).join('') + '</div>';
    }

    container.innerHTML =
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<div class="section-header-row">' +
        '<h2 id="voiceSheetTitle" class="t-title-lg">Voice &amp; Text Assistant</h2>' +
        '<div style="display:flex; align-items:center; gap:6px;">' +
          '<button type="button" id="voiceMuteToggleBtn" class="btn-icon" aria-label="' + (muted ? 'Unmute voice replies' : 'Mute voice replies') + '">' +
            '<span class="material-symbols-outlined" style="font-size:20px;">' + (muted ? 'volume_off' : 'volume_up') + '</span>' +
          '</button>' +
          '<button type="button" id="voiceLangCycleBtn" class="chip" style="box-shadow:none; background:var(--surface-variant); color:var(--on-surface);">' +
            '<span>' + esc(getLangLabel(voiceState.language)) + '</span>' +
            '<span class="material-symbols-outlined" style="font-size:18px;">expand_more</span>' +
          '</button>' +
          '<button type="button" id="voiceCloseBtn" class="btn-icon" aria-label="Close assistant"><span class="material-symbols-outlined" style="font-size:22px;">close</span></button>' +
        '</div>' +
      '</div>' +

      '<div style="display:flex; flex-direction:column; align-items:center; gap:10px; padding:4px 0;">' +
        '<div class="waveform' + (voiceState.listening ? ' active' : '') + '" aria-hidden="true">' +
          '<span class="wave-bar"></span><span class="wave-bar"></span><span class="wave-bar"></span>' +
          '<span class="wave-bar"></span><span class="wave-bar"></span><span class="wave-bar"></span>' +
        '</div>' +
        '<div class="mic-ring">' +
          '<button type="button" id="voiceToggleMicBtn" class="mic-circle-lg' + (voiceState.listening ? ' listening' : '') + '" aria-label="' + (voiceState.listening ? 'Stop listening' : 'Start listening') + '">' +
            '<span class="material-symbols-outlined" style="font-size:40px;">' + (voiceState.listening ? 'stop' : 'mic') + '</span>' +
          '</button>' +
        '</div>' +
        '<div id="voiceStatusNote" class="t-label-md ' + (voiceState.isErrorNote ? 'text-error' : 'muted') + '" style="text-align:center;">' + esc(voiceState.statusNote) + '</div>' +
        (bothModes
          ? '<button type="button" id="voiceSwitchModeBtn" class="chip" style="box-shadow:none; background:var(--surface-variant); color:var(--on-surface-variant);">' +
              (voiceState.captureMode === 'speech' ? 'Switch to Universal Audio Mic' : 'Switch to Live Browser Speech') +
            '</button>'
          : (!global.GharSpeech.isSpeechRecognitionSupported() && canUseAudioClipMode()
              ? '<span class="pill pill-ok">Universal Browser Mic Active</span>'
              : '<span class="pill pill-neutral">' + (global.GharState.store.aiEnabled ? 'AI + Rule Voice Ready' : 'Works Offline / No-AI Mode') + '</span>')) +
      '</div>' +

      '<div class="field-group">' +
        '<label class="field-label" for="voiceTranscriptInput">Editable command (Hindi, English, or Hinglish)</label>' +
        '<textarea id="voiceTranscriptInput" class="field-textarea devanagari" rows="2" placeholder="e.g. 5 kilo atta add kar do">' + esc(voiceState.transcript) + '</textarea>' +
      '</div>' +

      altsHtml +
      examplesHtml +
      cardHtml +

      '<div class="grid-2">' +
        '<button type="button" id="voiceStopOrClearBtn" class="btn btn-neutral">' + (voiceState.listening ? 'Stop Mic' : 'Clear') + '</button>' +
        '<button type="button" id="voiceSendBtn" class="btn btn-primary"' + (voiceState.processing ? ' disabled' : '') + '>' +
          (voiceState.processing ? '<span class="spinner"></span> Checking...' : 'Send') +
        '</button>' +
      '</div>';

    wireVoiceModalEvents();
  }

  function wireVoiceModalEvents() {
    var closeBtn = document.getElementById('voiceCloseBtn');
    if (closeBtn) closeBtn.onclick = closeVoiceModal;

    var muteBtn = document.getElementById('voiceMuteToggleBtn');
    if (muteBtn) {
      muteBtn.onclick = function () {
        global.GharState.store.voiceMuted = !global.GharState.store.voiceMuted;
        if (global.GharState.store.voiceMuted) global.GharSpeech.cancelSpeech();
        renderVoiceModal();
      };
    }

    var langBtn = document.getElementById('voiceLangCycleBtn');
    if (langBtn) langBtn.onclick = cycleLanguage;

    var switchModeBtn = document.getElementById('voiceSwitchModeBtn');
    if (switchModeBtn) {
      switchModeBtn.onclick = function () {
        stopListening(true);
        voiceState.captureMode = voiceState.captureMode === 'speech' ? 'audio' : 'speech';
        startListening();
      };
    }

    var micBtn = document.getElementById('voiceToggleMicBtn');
    if (micBtn) {
      micBtn.onclick = function () {
        if (voiceState.listening) {
          stopListening(false);
          if (voiceState.captureMode === 'audio') {
            voiceState.processing = true;
            voiceState.statusNote = 'Transcribing your voice...';
            renderVoiceModal();
          } else {
            voiceState.statusNote = voiceState.transcript ? 'Tap Send or edit text.' : 'Stopped. Tap mic to speak or type below.';
            renderVoiceModal();
          }
        } else {
          startListening();
        }
      };
    }

    var inputEl = document.getElementById('voiceTranscriptInput');
    if (inputEl) {
      inputEl.oninput = function () { voiceState.transcript = inputEl.value; };
      inputEl.onkeydown = function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          submitTranscript();
        }
      };
    }

    var stopOrClear = document.getElementById('voiceStopOrClearBtn');
    if (stopOrClear) {
      stopOrClear.onclick = function () {
        if (voiceState.listening) {
          stopListening(false);
          if (voiceState.captureMode === 'audio') {
            voiceState.processing = true;
            voiceState.statusNote = 'Transcribing your voice...';
            renderVoiceModal();
          } else {
            voiceState.statusNote = voiceState.transcript ? 'Tap Send or edit text.' : 'Tap mic to speak or edit text.';
            renderVoiceModal();
          }
        } else {
          voiceState.transcript = '';
          voiceState.alternatives = [];
          voiceState.responseCard = null;
          renderVoiceModal();
        }
      };
    }

    var sendBtn = document.getElementById('voiceSendBtn');
    if (sendBtn) sendBtn.onclick = submitTranscript;

    var exampleChips = document.querySelectorAll('.voice-example-chip');
    for (var i = 0; i < exampleChips.length; i++) {
      exampleChips[i].onclick = function () {
        voiceState.transcript = this.getAttribute('data-example') || '';
        renderVoiceModal();
      };
    }

    var approveBtn = document.getElementById('voiceApproveConfirmBtn');
    if (approveBtn) approveBtn.onclick = confirmProposedAction;

    var cancelConfirmBtn = document.getElementById('voiceCancelConfirmBtn');
    if (cancelConfirmBtn) {
      cancelConfirmBtn.onclick = function () {
        voiceState.responseCard = null;
        renderVoiceModal();
      };
    }

    var applyClarifyBtn = document.getElementById('voiceApplyClarifyBtn');
    if (applyClarifyBtn) applyClarifyBtn.onclick = applyClarificationChoice;

    var createBtns = document.querySelectorAll('.voice-create-product-btn');
    for (var c = 0; c < createBtns.length; c++) {
      createBtns[c].onclick = function () {
        var name = this.getAttribute('data-name') || '';
        var qty = Number(this.getAttribute('data-qty')) || 1;
        var unit = this.getAttribute('data-unit') || 'packet';
        closeVoiceModal();
        if (global.GharUI && global.GharUI.openProductForm) {
          global.GharUI.openProductForm(null, { name: name, quantity: qty, unit: unit });
        }
      };
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && voiceState.listening) {
      stopListening(true);
      renderVoiceModal();
    }
  });

  var backdrop = document.getElementById('voiceModalBackdrop');
  if (backdrop) {
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop) closeVoiceModal();
    });
  }

  global.GharVoice = {
    open: openVoiceModal,
    close: closeVoiceModal
  };
})(window);
