/**
 * public/js/speech.js — Universal Cross-Browser Voice Engine
 * Supports:
 * 1) Live Web SpeechRecognition (Chrome, Edge, Safari)
 * 2) Universal MediaRecorder audio capture -> Gemini Audio API (Firefox, Brave, Opera, Android, Desktop)
 * 3) SpeechSynthesis spoken confirmations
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

  function isAudioRecorderSupported() {
    return typeof window !== 'undefined' &&
      !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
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
        return 'Microphone permission denied. Allow mic in your browser address bar, or type below.';
      case 'no_speech':
        return 'Did not hear anything. Tap the mic and speak clearly.';
      case 'no_mic':
        return 'No microphone detected on this device. Please type your command below.';
      case 'network':
        return 'Live speech service unavailable — switching to Universal Mic or type below.';
      case 'lang_unsupported':
        return 'This speech language is not supported here. Try switching to English or Hinglish.';
      case 'unsupported':
        return 'Browser mic is unavailable here. Please type your command below.';
      default:
        return 'Could not hear clearly. Tap mic to try again or type below.';
    }
  }

  function pickRecorderMimeType() {
    if (typeof window === 'undefined' || !window.MediaRecorder || typeof window.MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    var candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/ogg',
      'audio/mp4'
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (window.MediaRecorder.isTypeSupported(candidates[i])) {
        return candidates[i];
      }
    }
    return '';
  }

  /**
   * Universal cross-browser MediaRecorder capture (works on Firefox, Safari, Chrome, Brave, Edge).
   */
  function createAudioRecorder(opts) {
    var options = opts || {};
    var onStateChange = options.onStateChange || function () {};
    var onAudioReady = options.onAudioReady || function () {};
    var onError = options.onError || function () {};
    var onTick = options.onTick || function () {};

    var stream = null;
    var recorder = null;
    var chunks = [];
    var stopped = false;
    var aborted = false;
    var tickTimer = null;
    var autoStopTimer = null;
    var elapsedSec = 0;

    function releaseMedia() {
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
      if (autoStopTimer) { clearTimeout(autoStopTimer); autoStopTimer = null; }
      if (stream) {
        try {
          var tracks = stream.getTracks();
          for (var i = 0; i < tracks.length; i++) tracks[i].stop();
        } catch (ignore) {}
        stream = null;
      }
    }

    return {
      start: function () {
        if (!isAudioRecorderSupported()) {
          onError('unsupported');
          return;
        }
        aborted = false;
        stopped = false;
        chunks = [];
        elapsedSec = 0;

        navigator.mediaDevices.getUserMedia({ audio: true })
          .then(function (mediaStream) {
            if (aborted) {
              mediaStream.getTracks().forEach(function (t) { t.stop(); });
              return;
            }
            stream = mediaStream;
            var mime = pickRecorderMimeType();
            var recOpts = {};
            if (mime) recOpts.mimeType = mime;
            try { recOpts.audioBitsPerSecond = 32000; } catch (ignore) {}

            try {
              recorder = new window.MediaRecorder(stream, recOpts);
            } catch (e) {
              recorder = new window.MediaRecorder(stream);
            }

            recorder.ondataavailable = function (ev) {
              if (ev && ev.data && ev.data.size > 0) chunks.push(ev.data);
            };

            recorder.onerror = function () {
              releaseMedia();
              onError('unknown');
              onStateChange('error');
            };

            recorder.onstop = function () {
              var recordedMime = (recorder && recorder.mimeType) || mime || 'audio/webm';
              releaseMedia();
              if (aborted || !chunks.length) {
                onStateChange('idle');
                return;
              }
              var blob = new Blob(chunks, { type: recordedMime });
              if (blob.size < 400) {
                onError('no_speech');
                onStateChange('error');
                return;
              }
              var reader = new FileReader();
              reader.onload = function () {
                onAudioReady({ dataUrl: String(reader.result || ''), mimeType: recordedMime });
              };
              reader.onerror = function () {
                onError('unknown');
                onStateChange('error');
              };
              reader.readAsDataURL(blob);
            };

            recorder.start(250);
            onStateChange('listening');
            onTick(0);
            tickTimer = setInterval(function () {
              elapsedSec += 1;
              onTick(elapsedSec);
            }, 1000);

            autoStopTimer = setTimeout(function () {
              if (recorder && recorder.state === 'recording' && !stopped) {
                stopped = true;
                try { recorder.stop(); } catch (ignore) {}
              }
            }, 15000);
          })
          .catch(function (err) {
            releaseMedia();
            var name = err && err.name ? err.name : '';
            if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
              onError('mic_denied');
            } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
              onError('no_mic');
            } else {
              onError('unknown');
            }
            onStateChange('error');
          });
      },
      stop: function () {
        if (stopped) return;
        stopped = true;
        if (recorder && recorder.state === 'recording') {
          try { recorder.stop(); } catch (ignore) { releaseMedia(); }
        } else {
          releaseMedia();
          onStateChange('idle');
        }
      },
      abort: function () {
        aborted = true;
        stopped = true;
        if (recorder && recorder.state === 'recording') {
          try { recorder.stop(); } catch (ignore) {}
        }
        releaseMedia();
      }
    };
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
    var finalSent = false;
    var latestTranscript = '';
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
      finalSent = false;
      latestTranscript = '';
      onStateChange('listening');
    };

    recognition.onend = function () {
      clearSilenceTimer();
      isStarted = false;
      hasEnded = true;
      if (!finalSent && latestTranscript.trim()) {
        finalSent = true;
        onFinal({
          transcript: latestTranscript.trim(),
          confidence: 0,
          alternatives: [{ transcript: latestTranscript.trim(), confidence: 0 }],
          lang: lang
        });
      }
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
      var fullText = '';
      var hasFinal = false;
      var alternatives = [];
      var confidence = 0;

      for (var i = 0; i < event.results.length; i++) {
        var result = event.results[i];
        var seg = result && result[0] ? String(result[0].transcript || '') : '';
        fullText += seg;
        if (result.isFinal) {
          hasFinal = true;
          confidence = result[0].confidence || confidence;
          if (i === event.results.length - 1) {
            for (var j = 0; j < result.length; j++) {
              alternatives.push({
                transcript: result[j].transcript,
                confidence: result[j].confidence || 0
              });
            }
          }
        }
      }

      fullText = fullText.trim();
      if (fullText) {
        latestTranscript = fullText;
        onInterim(fullText);
      }

      if (hasFinal && fullText) {
        finalSent = true;
        onFinal({
          transcript: fullText,
          confidence: confidence,
          alternatives: alternatives.length ? alternatives : [{ transcript: fullText, confidence: confidence }],
          lang: lang
        });
      }
    };

    return {
      start: function () {
        if (isStarted) return;
        clearSilenceTimer();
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
    isAudioRecorderSupported: isAudioRecorderSupported,
    isSpeechSynthesisSupported: isSpeechSynthesisSupported,
    mapSpeechError: mapSpeechError,
    getFriendlySpeechErrorMessage: getFriendlySpeechErrorMessage,
    createRecognizer: createRecognizer,
    createAudioRecorder: createAudioRecorder,
    speak: speak,
    cancelSpeech: cancelSpeech
  };
})(window);
