/**
 * public/js/speech.js — Battle-tested Web Speech Recognition + Speech Synthesis Engine
 * Adapted cleanly from voice-based-inventory-management-system/src/lib/speech.js & synthSpeech.js
 */
(function (global) {
  'use strict';

  var SUPPORTED_LANGS = [
    { id: 'hinglish', code: 'en-IN', label: 'Hinglish' },
    { id: 'hindi', code: 'hi-IN', label: 'Hindi' },
    { id: 'english', code: 'en-IN', label: 'English' }
  ];

  function isSpeechRecognitionSupported() {
    return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function isSpeechSynthesisSupported() {
    return typeof window !== 'undefined' && !!window.speechSynthesis;
  }

  function mapSpeechError(browserError) {
    switch (browserError) {
      case 'not-allowed':
      case 'service-not-allowed':
        return 'mic_denied';
      case 'no-speech':
        return 'no_speech';
      case 'audio-capture':
        return 'no_mic';
      case 'network':
        return 'network';
      case 'language-not-supported':
        return 'lang_unsupported';
      case 'aborted':
        return null;
      default:
        return 'unknown';
    }
  }

  function getFriendlySpeechErrorMessage(errCode) {
    switch (errCode) {
      case 'mic_denied':
        return 'Microphone permission denied. Tap the lock icon in Chrome to allow microphone, or type below.';
      case 'no_speech':
        return 'Did not hear anything. Tap the mic and speak clearly.';
      case 'no_mic':
        return 'No microphone detected on this device. Please type your command below.';
      case 'network':
        return 'Speech recognition needs an active internet connection.';
      case 'lang_unsupported':
        return 'This speech language is not supported here. Try switching to English or Hinglish.';
      case 'unsupported':
        return 'Voice recognition is not supported in this browser (use Chrome on Android/Desktop), or type below.';
      default:
        return 'Could not hear clearly. Tap mic to try again or type below.';
    }
  }

  function createRecognizer(opts) {
    var options = opts || {};
    var lang = options.lang || 'en-IN';
    var onInterim = options.onInterim || function () {};
    var onFinal = options.onFinal || function () {};
    var onError = options.onError || function () {};
    var onStateChange = options.onStateChange || function () {};

    if (!isSpeechRecognitionSupported()) {
      onError('unsupported');
      return { start: function () {}, stop: function () {}, abort: function () {} };
    }

    var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    var recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.lang = lang;

    var isStarted = false;
    var hasEnded = false;
    var silenceTimer = null;

    function clearSilenceTimer() {
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
    }

    function cleanup() {
      clearSilenceTimer();
      isStarted = false;
      recognition.onstart = null;
      recognition.onend = null;
      recognition.onerror = null;
      recognition.onresult = null;
    }

    recognition.onstart = function () {
      isStarted = true;
      onStateChange('listening');
    };

    recognition.onend = function () {
      clearSilenceTimer();
      isStarted = false;
      hasEnded = true;
      onStateChange('idle');
    };

    recognition.onerror = function (event) {
      clearSilenceTimer();
      var mapped = mapSpeechError(event && event.error);
      if (mapped) {
        onError(mapped);
        onStateChange('error');
      }
    };

    recognition.onresult = function (event) {
      clearSilenceTimer();
      var interimTranscript = '';
      var finalResultData = null;

      for (var i = event.resultIndex; i < event.results.length; i++) {
        var result = event.results[i];
        if (result.isFinal) {
          var primary = result[0];
          var alternatives = [];
          for (var j = 0; j < result.length; j++) {
            alternatives.push({
              transcript: result[j].transcript,
              confidence: result[j].confidence || 0
            });
          }
          finalResultData = {
            transcript: primary.transcript,
            confidence: primary.confidence || 0,
            alternatives: alternatives,
            lang: lang
          };
        } else {
          interimTranscript += result[0].transcript;
        }
      }

      if (interimTranscript) {
        onInterim(interimTranscript);
      }
      if (finalResultData) {
        onFinal(finalResultData);
      }
    };

    return {
      start: function () {
        if (isStarted) return;
        clearSilenceTimer();
        // 10s watchdog matching voice-based-inventory-management-system
        silenceTimer = setTimeout(function () {
          try { recognition.stop(); } catch (ignore) {}
          onError('no_speech');
          onStateChange('error');
        }, 10000);

        try {
          hasEnded = false;
          recognition.start();
        } catch (err) {
          clearSilenceTimer();
          if (err && err.name !== 'InvalidStateError') {
            onError('unknown');
          }
        }
      },
      stop: function () {
        clearSilenceTimer();
        if (!isStarted && !hasEnded) return;
        try { recognition.stop(); } catch (ignore) {}
      },
      abort: function () {
        cleanup();
        try { recognition.abort(); } catch (ignore) {}
      }
    };
  }

  function cancelSpeech() {
    if (isSpeechSynthesisSupported()) {
      try { window.speechSynthesis.cancel(); } catch (ignore) {}
    }
  }

  function speak(text, lang) {
    if (!isSpeechSynthesisSupported() || !text) return;
    cancelSpeech();
    try {
      var voices = window.speechSynthesis.getVoices() || [];
      var targetLang = lang === 'hindi' ? 'hi-IN' : 'en-IN';
      var prefix = targetLang.split('-')[0];
      var picked = voices.find(function (v) { return v.lang.toLowerCase() === targetLang.toLowerCase(); }) ||
                   voices.find(function (v) { return v.lang.toLowerCase().startsWith(prefix); }) ||
                   voices.find(function (v) { return v.lang.toLowerCase().startsWith('en-in'); }) ||
                   voices[0] || null;

      var utt = new window.SpeechSynthesisUtterance(String(text).slice(0, 240));
      utt.lang = picked ? picked.lang : targetLang;
      utt.rate = 0.95;
      if (picked) utt.voice = picked;
      window.speechSynthesis.speak(utt);
    } catch (ignore) {}
  }

  global.GharSpeech = {
    SUPPORTED_LANGS: SUPPORTED_LANGS,
    isSpeechRecognitionSupported: isSpeechRecognitionSupported,
    isSpeechSynthesisSupported: isSpeechSynthesisSupported,
    mapSpeechError: mapSpeechError,
    getFriendlySpeechErrorMessage: getFriendlySpeechErrorMessage,
    createRecognizer: createRecognizer,
    speak: speak,
    cancelSpeech: cancelSpeech
  };
})(window);
