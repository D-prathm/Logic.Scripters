/**
 * CivicSetu Voice-to-Voice Conversational AI & Website Control
 *
 * Key upgrades:
 *  - Reliable dual-engine voice input:
 *      1) Browser SpeechRecognition (real-time captions + language fallback mr->hi->en)
 *      2) MediaRecorder -> POST /api/voice/stt (Gemini multimodal audio for Marathi/Hindi/English
 *         on phones, Firefox, Brave, Safari, and whenever Web Speech API fails or is unsupported)
 *  - Live microphone volume meter via AudioContext AnalyserNode so citizens SEE the mic listening.
 *  - Explicit mic permission pre-check & clear error messages (never fails silently).
 *  - Strictly allowlisted website action executor (12 approved CivicSetu features — no eval,
 *    no arbitrary URLs, no unauthorized access).
 *  - Floating global voice command pill on every screen so citizens can operate CivicSetu by voice.
 *  - Real complaint registration via POST /api/complaints ONLY after explicit verbal confirmation.
 *  - Unified with existing text chat (#c-in, #c-send, #c-mic, #c-reset) and Home orb (#orb-go).
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hasTTS = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const hasMediaRecorder = () => typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const UI = {
    'en-IN': {
      title: 'CivicSetu Voice Assistant',
      subtitle: 'Speak naturally to register complaints & use CivicSetu',
      homeCtaTitle: 'Talk to CivicSetu AI (Voice Mode)',
      homeCtaSub: 'Speak in Marathi, Hindi or English to file complaints, open the map, or check status.',
      homeCtaBtn: 'Start Speaking',
      fabIdle: 'Ask AI',
      fabListening: 'Listening…',
      fabSpeaking: 'Speaking…',
      states: {
        idle: 'Ready to listen',
        listening: 'Listening… speak now',
        thinking: 'Thinking…',
        speaking: 'Speaking… tap to interrupt',
        submitting: 'Submitting your complaint…',
        completed: 'Complaint registered!',
        error: 'Microphone issue — tap to retry'
      },
      orb: {
        idle: 'Tap to Talk',
        listening: 'Listening…',
        thinking: 'Please wait',
        speaking: 'Tap to Interrupt',
        submitting: 'Saving…',
        completed: 'New Complaint',
        error: 'Try Again'
      },
      hints: {
        idle: 'Tap the big microphone button and speak in Marathi, Hindi, or English.',
        listening: 'I am listening. Take your time — tap again when finished.',
        thinking: 'Understanding your request…',
        speaking: 'Tap anytime to interrupt and speak.',
        submitting: 'Registering your complaint with Nanded Municipal Corporation…',
        completed: 'Your complaint ID was read aloud. Tap Replay ID to hear it again.',
        error: 'Tap the microphone to try again, or type below.'
      },
      mute: 'Mute',
      unmuted: 'Unmuted',
      muted: 'Muted',
      stopSpeak: 'Stop',
      replay: 'Replay',
      replayId: 'Hear ID Again',
      reset: 'Start Over',
      endConv: 'End Conversation',
      endConfirmDraft: 'You have an unsubmitted complaint draft. End conversation and clear all active messages?',
      endConfirmActive: 'End this conversation and clear the active chat history? Submitted complaints remain saved.',
      endedNotice: 'Conversation ended. Tap the microphone whenever you want to start fresh.',
      bargeInLabel: 'Auto-interrupt while speaking (best with headphones)',
      serverMicLabel: 'Use Server Speech Recognition (better for Marathi/Hindi)',
      you: 'You said',
      ai: 'CivicSetu AI',
      greeting: "Namaste! I'm your CivicSetu assistant for Nanded. Tell me what you need — report a civic problem, open the map, or check your complaint status.",
      lblProblem: 'Problem',
      lblDept: 'Department',
      lblLoc: 'Location',
      lblPriority: 'Priority',
      confirmTitle: 'Please confirm your complaint',
      yesSubmit: 'Yes, Submit Complaint',
      noChange: 'No, Change Something',
      trackBtn: 'Track This Complaint',
      newBtn: 'Register Another',
      noSpeechRetry: "I didn't hear anything. Please speak a little closer to the microphone whenever you're ready.",
      noSpeechRest: 'I paused listening since it was quiet. Tap the microphone whenever you are ready to continue.',
      unsupportedSR: 'Voice input is not supported in this browser without server speech transcription. Please open CivicSetu in Chrome or Edge over HTTPS, or type below.',
      micBlocked: 'Microphone permission is blocked. Tap the lock icon in your browser address bar, allow Microphone, and try again.',
      micMissing: 'No microphone was detected on this device. Please plug in or enable a microphone, or type below.',
      netError: 'Could not reach the server. Please check your internet connection and try again.',
      sttMissingKey: 'Server speech recognition needs GEMINI_API_KEY configured on the backend. Using browser microphone mode.',
      submitErrorPrefix: 'Sorry, your complaint could not be saved right now. ',
      submitErrorRetry: ' Nothing was submitted. Say Yes to try again, or tap the Yes button.',
      receiptTitle: 'Complaint Registered Successfully',
      loginNeeded: 'Please sign in first to use voice registration and personal complaint features.',
      textToggle: 'Type instead (optional)',
      modeBrowser: 'Mic mode: Browser Speech',
      modeServer: 'Mic mode: Server AI Audio',
      quickChips: [
        ['File complaint', 'I want to file a complaint'],
        ['Civic Map', 'Open the civic map'],
        ['My complaints', 'Show my complaints'],
        ['Upload photo', 'Upload a photo']
      ]
    },
    'hi-IN': {
      title: 'सिविकसेतु वॉइस सहायक',
      subtitle: 'बोलकर शिकायत दर्ज करें और पूरा पोर्टल चलाएं',
      homeCtaTitle: 'सिविकसेतु एआई से बात करें (वॉइस मोड)',
      homeCtaSub: 'मराठी, हिंदी या अंग्रेज़ी में बोलकर शिकायत दर्ज करें, नक्शा देखें या स्थिति पूछें।',
      homeCtaBtn: 'बोलना शुरू करें',
      fabIdle: 'बोलें',
      fabListening: 'सुन रही हूँ…',
      fabSpeaking: 'बोल रही हूँ…',
      states: {
        idle: 'सुनने के लिए तैयार',
        listening: 'सुन रही हूँ… बोलिए',
        thinking: 'समझ रही हूँ…',
        speaking: 'बोल रही हूँ… रोकने के लिए टैप करें',
        submitting: 'शिकायत दर्ज की जा रही है…',
        completed: 'शिकायत दर्ज हो गई!',
        error: 'माइक समस्या — फिर कोशिश करें'
      },
      orb: {
        idle: 'बोलने के लिए टैप करें',
        listening: 'सुन रही हूँ…',
        thinking: 'एक पल रुकिए',
        speaking: 'बोलने को टोकें',
        submitting: 'जमा हो रही है…',
        completed: 'नई शिकायत',
        error: 'फिर कोशिश करें'
      },
      hints: {
        idle: 'बड़े माइक बटन को दबाएं और अपनी भाषा में बोलिए।',
        listening: 'मैं सुन रही हूँ। आराम से बोलिए — बात पूरी होने पर फिर टैप करें।',
        thinking: 'आपकी बात समझ रही हूँ…',
        speaking: 'बोलने के लिए कभी भी बटन दबा सकते हैं।',
        submitting: 'नांदेड महानगरपालिका में आपकी शिकायत दर्ज हो रही है…',
        completed: 'आपका शिकायत नंबर बोलकर सुना दिया गया है। दोबारा सुनने के लिए बटन दबाएं।',
        error: 'दोबारा कोशिश करने के लिए माइक दबाएं, या नीचे लिखें।'
      },
      mute: 'म्यूट',
      unmuted: 'आवाज़ चालू',
      muted: 'आवाज़ बंद',
      stopSpeak: 'रोकें',
      replay: 'दोबारा सुनें',
      replayId: 'नंबर दोबारा सुनें',
      reset: 'फिर से शुरू करें',
      endConv: 'बातचीत समाप्त करें',
      endConfirmDraft: 'आपकी एक शिकायत अभी जमा नहीं हुई है। क्या आप बातचीत समाप्त कर संदेश हटाना चाहते हैं?',
      endConfirmActive: 'क्या आप यह बातचीत समाप्त कर सक्रिय संदेश हटाना चाहते हैं? दर्ज शिकायतें सुरक्षित रहेंगी।',
      endedNotice: 'बातचीत समाप्त हो गई। नई बातचीत के लिए माइक दबाएं।',
      bargeInLabel: 'बोलते समय आवाज़ से रोकें (हेडफोन में बेहतर)',
      serverMicLabel: 'सर्वर आवाज़ पहचान उपयोग करें (मराठी/हिंदी के लिए बेहतर)',
      you: 'आपने कहा',
      ai: 'सिविकसेतु एआई',
      greeting: 'नमस्ते! मैं नांदेड सिविकसेतु की सहायक हूँ। बताइए आपको क्या मदद चाहिए — नई शिकायत दर्ज करें, नक्शा देखें, या अपनी शिकायत की स्थिति जानें।',
      lblProblem: 'समस्या',
      lblDept: 'विभाग',
      lblLoc: 'जगह',
      lblPriority: 'प्राथमिकता',
      confirmTitle: 'कृपया अपनी शिकायत की पुष्टि करें',
      yesSubmit: 'हाँ, शिकायत दर्ज करें',
      noChange: 'नहीं, कुछ बदलना है',
      trackBtn: 'शिकायत ट्रैक करें',
      newBtn: 'नई शिकायत दर्ज करें',
      noSpeechRetry: 'मुझे कुछ सुनाई नहीं दिया। कृपया जब तैयार हों, माइक के थोड़ा पास आकर बोलिए।',
      noSpeechRest: 'शांति होने के कारण मैंने सुनना रोक दिया है। जब चाहें माइक दबाकर आगे बोलें।',
      unsupportedSR: 'इस ब्राउज़र में आवाज़ पहचान उपलब्ध नहीं है। कृपया मोबाइल में Chrome या Edge खोलें (HTTPS पर), या नीचे लिखकर बताएं।',
      micBlocked: 'माइक की अनुमति बंद है। ब्राउज़र के लॉक आइकन पर टैप करके माइक की अनुमति दें और फिर कोशिश करें।',
      micMissing: 'इस डिवाइस में कोई माइक नहीं मिला। कृपया माइक जोड़ें या चालू करें।',
      netError: 'सर्वर से संपर्क नहीं हो पाया। कृपया इंटरनेट जांचकर दोबारा कोशिश करें।',
      sttMissingKey: 'सर्वर आवाज़ पहचान के लिए बैकएंड में GEMINI_API_KEY सेट होना चाहिए। अभी ब्राउज़र माइक उपयोग हो रहा है।',
      submitErrorPrefix: 'माफ़ कीजिए, अभी शिकायत सेव नहीं हो सकी। ',
      submitErrorRetry: ' शिकायत दर्ज नहीं हुई है। दोबारा कोशिश के लिए हाँ बोलें।',
      receiptTitle: 'शिकायत सफलतापूर्वक दर्ज हो गई',
      loginNeeded: 'वॉइस से शिकायत दर्ज करने के लिए कृपया पहले साइन इन करें।',
      textToggle: 'लिखकर बताएं (वैकल्पिक)',
      modeBrowser: 'माइक मोड: ब्राउज़र स्पीच',
      modeServer: 'माइक मोड: सर्वर AI ऑडियो',
      quickChips: [
        ['शिकायत दर्ज करें', 'मुझे शिकायत दर्ज करनी है'],
        ['नक्शा देखें', 'मुझे नक्शा दिखाओ'],
        ['मेरी शिकायतें', 'मेरी शिकायतें दिखाओ'],
        ['फोटो अपलोड', 'फोटो अपलोड करना है']
      ]
    },
    'mr-IN': {
      title: 'सिविकसेतू व्हॉइस सहाय्यक',
      subtitle: 'बोलून तक्रार नोंदवा आणि संपूर्ण पोर्टल वापरा',
      homeCtaTitle: 'सिविकसेतू एआयशी बोला (व्हॉइस मोड)',
      homeCtaSub: 'मराठी, हिंदी किंवा इंग्रजीत बोलून तक्रार नोंदवा, नकाशा पहा किंवा स्थिती विचारा.',
      homeCtaBtn: 'बोलायला सुरुवात करा',
      fabIdle: 'बोला',
      fabListening: 'ऐकत आहे…',
      fabSpeaking: 'बोलत आहे…',
      states: {
        idle: 'ऐकण्यासाठी तयार',
        listening: 'ऐकत आहे… बोला',
        thinking: 'समजून घेत आहे…',
        speaking: 'बोलत आहे… थांबवण्यासाठी टॅप करा',
        submitting: 'तक्रार नोंदवत आहे…',
        completed: 'तक्रार नोंदवली गेली!',
        error: 'माइक समस्या — पुन्हा प्रयत्न करा'
      },
      orb: {
        idle: 'बोलायला टॅप करा',
        listening: 'ऐकत आहे…',
        thinking: 'थोडे थांबा',
        speaking: 'थांबवून बोला',
        submitting: 'नोंदवत आहे…',
        completed: 'नवीन तक्रार',
        error: 'पुन्हा प्रयत्न करा'
      },
      hints: {
        idle: 'मोठ्या माइक बटणावर टॅप करा आणि तुमच्या भाषेत बोला.',
        listening: 'मी ऐकत आहे. शांतपणे बोला — बोलून झाल्यावर पुन्हा टॅप करा.',
        thinking: 'तुमची विनंती समजून घेत आहे…',
        speaking: 'मध्येच बोलायचे असल्यास कधीही बटण दाबा.',
        submitting: 'नांदेड महानगरपालिकेत तुमची तक्रार नोंदवली जात आहे…',
        completed: 'तुमचा तक्रार क्रमांक बोलून सांगितला आहे. पुन्हा ऐकण्यासाठी बटण दाबा.',
        error: 'पुन्हा प्रयत्न करण्यासाठी माइक दाबा, किंवा खाली लिहा.'
      },
      mute: 'म्यूट',
      unmuted: 'आवाज चालू',
      muted: 'आवाज बंद',
      stopSpeak: 'थांबा',
      replay: 'पुन्हा ऐका',
      replayId: 'क्रमांक पुन्हा ऐका',
      reset: 'पुन्हा सुरू करा',
      endConv: 'संभाषण समाप्त करा',
      endConfirmDraft: 'तुमची एक तक्रार अजून नोंदवलेली नाही. संभाषण समाप्त करून सक्रिय संदेश काढायचे का?',
      endConfirmActive: 'हे संभाषण समाप्त करून सक्रिय संदेश काढायचे का? नोंदवलेल्या तक्रारी सुरक्षित राहतील.',
      endedNotice: 'संभाषण समाप्त झाले. नवीन संभाषणासाठी माइक दाबा.',
      bargeInLabel: 'बोलताना आवाजाने थांबवा (हेडफोनवर उत्तम)',
      serverMicLabel: 'सर्व्हर आवाज ओळख वापरा (मराठी/हिंदीसाठी उत्तम)',
      you: 'तुम्ही म्हणालात',
      ai: 'सिविकसेतू एआय',
      greeting: 'नमस्कार! मी नांदेड सिविकसेतूची सहाय्यक आहे. सांगा तुम्हाला काय मदत हवी आहे — नवीन तक्रार नोंदवा, नकाशा पहा, किंवा तक्रारीची स्थिती विचारा.',
      lblProblem: 'समस्या',
      lblDept: 'विभाग',
      lblLoc: 'ठिकाण',
      lblPriority: 'प्राधान्य',
      confirmTitle: 'कृपया तुमच्या तक्रारीची खात्री करा',
      yesSubmit: 'हो, तक्रार नोंदवा',
      noChange: 'नाही, काही बदलायचे आहे',
      trackBtn: 'तक्रार ट्रॅक करा',
      newBtn: 'नवीन तक्रार नोंदवा',
      noSpeechRetry: 'मला काही ऐकू आले नाही. तयार असाल तेव्हा माइकच्या थोडे जवळ बोला.',
      noSpeechRest: 'शांतता असल्यामुळे मी ऐकणे थांबवले आहे. पुन्हा सुरू करायला माइक दाबा.',
      unsupportedSR: 'या ब्राउझरमध्ये आवाज ओळख उपलब्ध नाही. कृपया मोबाइलवर Chrome किंवा Edge उघडा (HTTPS वर), किंवा खाली लिहा.',
      micBlocked: 'माइकची परवानगी बंद आहे. कृपया ब्राउझरच्या लॉक आयकॉनवर टॅप करून माइकला परवानगी द्या आणि पुन्हा प्रयत्न करा.',
      micMissing: 'या डिव्हाइसवर माइक सापडला नाही. कृपया माइक चालू करा किंवा खाली लिहा.',
      netError: 'सर्व्हरशी संपर्क होऊ शकला नाही. कृपया इंटरनेट तपासून पुन्हा प्रयत्न करा.',
      sttMissingKey: 'सर्व्हर आवाज ओळखीसाठी बॅकएंडवर GEMINI_API_KEY सेट करावे लागेल. सध्या ब्राउझर माइक वापरला जात आहे.',
      submitErrorPrefix: 'माफ करा, सध्या तक्रार जतन होऊ शकली नाही. ',
      submitErrorRetry: ' तक्रार नोंदवली गेलेली नाही. पुन्हा प्रयत्न करण्यासाठी हो म्हणा.',
      receiptTitle: 'तक्रार यशस्वीरित्या नोंदवली गेली',
      loginNeeded: 'व्हॉइसद्वारे तक्रार नोंदवण्यासाठी कृपया आधी साइन इन करा.',
      textToggle: 'लिहून सांगा (पर्यायी)',
      modeBrowser: 'माइक मोड: ब्राउझर स्पीच',
      modeServer: 'माइक मोड: सर्व्हर AI ऑडियो',
      quickChips: [
        ['तक्रार नोंदवा', 'मला तक्रार करायची आहे'],
        ['नकाशा पहा', 'मला माझ्या भागाचा नकाशा दाखव'],
        ['माझी तक्रार', 'माझी तक्रार कुठपर्यंत आली?'],
        ['फोटो अपलोड', 'मला फोटो अपलोड करायचा आहे']
      ]
    }
  };

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const V = {
    active: false,
    state: 'idle', // idle | listening | thinking | speaking | submitting | completed | error
    language: 'mr-IN',
    langLocked: false,
    muted: false,
    bargeInEnabled: false,
    preferServerStt: false,
    activeInputMode: SR ? 'browser' : 'server',
    stage: 'collect_issue',
    draft: {},
    history: [],
    viewHistory: ['home'],
    engine: 'unknown',
    summaryCard: null,
    lastSpokenText: '',
    lastUserText: '',
    lastActionLabel: '',
    lastReceipt: null,
    pendingRequestKey: null,
    noSpeechCount: 0,
    recognition: null,
    recorder: null,
    recStream: null,
    recChunks: [],
    recCtx: null,
    recRaf: null,
    recMaxTimer: null,
    silenceTimer: null,
    speakTimer: null,
    currentAudio: null,
    currentAudioUrl: null,
    serverSttAvailable: false,
    serverTtsAvailable: false,
    llmConfigured: false,
    missingConfig: [],
    configLoaded: false,
    audioUnlocked: false,
    vadStream: null,
    vadCtx: null,
    vadRaf: null,
    speechGen: 0,
    submittingLock: false,
    greetingSpoken: false,
    micPermissionChecked: false,
    notice: ''
  };

  const ui = () => UI[V.language] || UI['en-IN'];

  function getSession() {
    try {
      return JSON.parse(sessionStorage.getItem('ct_demo_user') || 'null');
    } catch {
      return null;
    }
  }
  const getToken = () => getSession()?.token || null;
  const isCitizenSession = () => {
    const s = getSession();
    return Boolean(s && s.token && (!s.role || s.role === 'citizen'));
  };

  function authHeaders() {
    const h = { 'Content-Type': 'application/json' };
    const tok = getToken();
    if (tok) h.Authorization = `Bearer ${tok}`;
    return h;
  }

  async function loadServerConfig() {
    if (V.configLoaded || !getToken()) return;
    try {
      const r = await fetch('/api/voice/config', { headers: authHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      if (d && d.ok) {
        V.configLoaded = true;
        V.serverSttAvailable = Boolean(d.serverSttConfigured);
        V.serverTtsAvailable = Boolean(d.serverTtsConfigured);
        V.llmConfigured = Boolean(d.llmConfigured);
        V.missingConfig = Array.isArray(d.missingConfig) ? d.missingConfig : [];
        if (!SR && V.serverSttAvailable) {
          V.activeInputMode = 'server';
        }
        if (d.greetings) {
          Object.keys(d.greetings).forEach((k) => {
            if (UI[k] && d.greetings[k]) UI[k].greeting = d.greetings[k];
          });
        }
        render();
      }
    } catch {
      // Non-fatal: browser STT/TTS still works
    }
  }

  function initInitialLang() {
    try {
      const saved = localStorage.getItem('ct_lang');
      if (saved && UI[saved]) V.language = saved;
      else if ($('ui-lang') && UI[$('ui-lang').value]) V.language = $('ui-lang').value;
    } catch {
      V.language = 'mr-IN';
    }
  }

  // ---------------------------------------------------------------------------
  // Mobile Audio Unlock + Explicit Microphone Permission Check
  // ---------------------------------------------------------------------------
  function unlockAudio() {
    if (V.audioUnlocked) return;
    V.audioUnlocked = true;
    // Create and unlock one persistent Audio element for reliable async WAV playback on mobile
    try {
      if (!V.audioEl) {
        V.audioEl = new Audio();
        V.audioEl.preload = 'auto';
        V.audioEl.playsInline = true;
      }
      V.audioEl.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      V.audioEl.play().then(() => { try { V.audioEl.pause(); V.audioEl.currentTime = 0; } catch {} }).catch(() => {});
    } catch {}
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
        setTimeout(() => ctx.close().catch(() => {}), 200);
      }
    } catch {}
    try {
      if (hasTTS()) {
        window.speechSynthesis.getVoices();
        const silent = new SpeechSynthesisUtterance('');
        silent.volume = 0;
        window.speechSynthesis.speak(silent);
      }
    } catch {}
  }

  async function ensureMicPermission() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return { ok: true }; // Older browser: let SpeechRecognition attempt directly
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Release immediately so Android SpeechRecognition does not lose audio focus!
      stream.getTracks().forEach((t) => t.stop());
      V.micPermissionChecked = true;
      return { ok: true };
    } catch (err) {
      const name = err && err.name ? err.name : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return { ok: false, error: ui().micMissing };
      }
      return { ok: false, error: ui().micBlocked };
    }
  }

  // ---------------------------------------------------------------------------
  // Centralized Consistent Voice Profile (prevents random voice switching!)
  // ---------------------------------------------------------------------------
  const VOICE_PROFILE_KEY = 'cs_voice_profile_v1';
  function loadVoiceProfile() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(VOICE_PROFILE_KEY) || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch {}
    return {
      engine: 'auto', // 'auto' | 'server' | 'browser' (sticky once resolved per session)
      serverModel: '',
      serverVoiceName: 'Aoede',
      browserVoiceURI: '',
      rate: 0.96
    };
  }
  function saveVoiceProfile() {
    try { sessionStorage.setItem(VOICE_PROFILE_KEY, JSON.stringify(V.voiceProfile)); } catch {}
  }
  V.voiceProfile = loadVoiceProfile();

  // Returns the single consistent browser voice for the session; never picks randomly.
  function pickBrowserVoice(lang) {
    if (!hasTTS()) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;

    // 1. Reuse locked session voice if it exists and matches the script family
    if (V.voiceProfile.browserVoiceURI) {
      const locked = voices.find((v) => v.voiceURI === V.voiceProfile.browserVoiceURI);
      if (locked) {
        const ll = String(locked.lang || '').toLowerCase();
        const wantPrefix = lang.slice(0, 2).toLowerCase();
        const bothDevanagari = (ll.startsWith('hi') || ll.startsWith('mr')) && (wantPrefix === 'hi' || wantPrefix === 'mr');
        if (ll.startsWith(wantPrefix) || bothDevanagari || wantPrefix === 'en') {
          return locked;
        }
      }
    }

    const norm = (v) => String(v.lang || '').toLowerCase().replace('_', '-');
    const score = (v, target) => {
      const l = norm(v);
      const t = target.toLowerCase();
      let s = 0;
      if (l === t) s += 100;
      else if (l.startsWith(t.slice(0, 2))) s += 50;
      else return -1;
      const n = String(v.name || '').toLowerCase();
      // Consistent presentation bias (prefer Google/Microsoft Natural voices deterministically)
      if (/natural|neural|google/.test(n)) s += 20;
      if (/microsoft/.test(n)) s += 12;
      if (/female|swara|neerja|heera|kalpana|aarohi|aditi|lekha/i.test(n)) s += 8;
      if (v.localService) s += 2;
      return s;
    };
    const chain = lang === 'mr-IN' ? ['mr-IN', 'hi-IN', 'en-IN'] : lang === 'hi-IN' ? ['hi-IN', 'mr-IN', 'en-IN'] : ['en-IN', 'en-GB', 'en-US'];
    let picked = null;
    for (const target of chain) {
      let best = null;
      let bestScore = -1;
      for (const v of voices) {
        const sc = score(v, target);
        if (sc > bestScore) { bestScore = sc; best = v; }
      }
      if (best) { picked = best; break; }
    }
    picked = picked || voices[0] || null;
    if (picked && !V.voiceProfile.browserVoiceURI) {
      V.voiceProfile.browserVoiceURI = picked.voiceURI;
      saveVoiceProfile();
    }
    return picked;
  }

  function splitIntoSpeechChunks(text, maxLen = 135) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const sentences = clean.split(/(?<=[.!?।])\s+/);
    const chunks = [];
    for (const s of sentences) {
      if (s.length <= maxLen) {
        if (s.trim()) chunks.push(s.trim());
      } else {
        const words = s.split(' ');
        let buf = '';
        for (const w of words) {
          if ((buf + ' ' + w).trim().length > maxLen) {
            if (buf.trim()) chunks.push(buf.trim());
            buf = w;
          } else {
            buf = (buf + ' ' + w).trim();
          }
        }
        if (buf.trim()) chunks.push(buf.trim());
      }
    }
    return chunks;
  }

  // ---------------------------------------------------------------------------
  // Optional Echo-Cancelled Voice Barge-In Monitor
  // ---------------------------------------------------------------------------
  function stopVadMonitor() {
    if (V.vadRaf) { cancelAnimationFrame(V.vadRaf); V.vadRaf = null; }
    try { if (V.vadStream) V.vadStream.getTracks().forEach((t) => t.stop()); } catch {}
    try { if (V.vadCtx) V.vadCtx.close().catch(() => {}); } catch {}
    V.vadStream = null;
    V.vadCtx = null;
  }

  async function startVadMonitor() {
    stopVadMonitor();
    if (!V.bargeInEnabled || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (V.state !== 'speaking') {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      V.vadStream = stream;
      V.vadCtx = ctx;
      let loudSince = 0;

      const tick = () => {
        if (V.state !== 'speaking' || !V.bargeInEnabled) { stopVadMonitor(); return; }
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const d = (data[i] - 128) / 128;
          sum += d * d;
        }
        const rms = Math.sqrt(sum / data.length);
        const nowTs = performance.now();
        if (rms > 0.11) {
          if (!loudSince) loudSince = nowTs;
          else if (nowTs - loudSince > 320) {
            stopVadMonitor();
            interruptAndListen();
            return;
          }
        } else {
          loudSince = 0;
        }
        V.vadRaf = requestAnimationFrame(tick);
      };
      V.vadRaf = requestAnimationFrame(tick);
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // Speech Output (prevents overlapping speech!)
  // ---------------------------------------------------------------------------
  function stopSpeaking() {
    V.speechGen++;
    clearTimeout(V.speakTimer);
    stopVadMonitor();
    try {
      if (V.currentAudio) {
        V.currentAudio.pause();
        V.currentAudio.src = '';
        V.currentAudio = null;
      }
      if (V.currentAudioUrl) {
        URL.revokeObjectURL(V.currentAudioUrl);
        V.currentAudioUrl = null;
      }
    } catch {}
    try {
      if (hasTTS()) window.speechSynthesis.cancel();
    } catch {}
    if (V.state === 'speaking') setState('idle');
  }

  async function tryServerTts(text, lang, gen) {
    // Sticky engine: never ping-pong back and forth between Gemini TTS & browser voice mid-session!
    if (V.voiceProfile.engine === 'browser' || !V.serverTtsAvailable || !getToken()) return false;
    try {
      const r = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          text,
          language: lang,
          preferredModel: V.voiceProfile.serverModel || ''
        })
      });
      if (gen !== V.speechGen || !r.ok) {
        if (gen === V.speechGen) { V.voiceProfile.engine = 'browser'; saveVoiceProfile(); }
        return false;
      }
      const ct = String(r.headers.get('content-type') || '');
      if (!ct.startsWith('audio/')) {
        // Server fell back to browser (e.g. quota 429) -> lock browser voice for consistent session!
        V.voiceProfile.engine = 'browser';
        saveVoiceProfile();
        return false;
      }
      const usedModel = r.headers.get('X-Voice-Model');
      const usedVoice = r.headers.get('X-Voice-Name');
      if (usedModel) V.voiceProfile.serverModel = usedModel;
      if (usedVoice) V.voiceProfile.serverVoiceName = usedVoice;
      V.voiceProfile.engine = 'server';
      saveVoiceProfile();

      const blob = await r.blob();
      if (gen !== V.speechGen || !blob.size) return false;
      const url = URL.createObjectURL(blob);
      const audio = V.audioEl || new Audio();
      V.audioEl = audio;
      audio.src = url;
      audio.preload = 'auto';
      audio.playsInline = true;
      V.currentAudioUrl = url;
      V.currentAudio = audio;
      let playedOk = false;
      await new Promise((resolve) => {
        audio.onended = () => { playedOk = true; resolve(); };
        audio.onerror = () => resolve();
        audio.play().then(() => { playedOk = true; }).catch(() => resolve());
      });
      if (V.currentAudioUrl === url) { URL.revokeObjectURL(url); V.currentAudioUrl = null; }
      if (V.currentAudio === audio) V.currentAudio = null;
      if (!playedOk && gen === V.speechGen) {
        V.voiceProfile.engine = 'browser';
        saveVoiceProfile();
      }
      return playedOk;
    } catch {
      if (gen === V.speechGen) { V.voiceProfile.engine = 'browser'; saveVoiceProfile(); }
      return false;
    }
  }

  function speakBrowserChunks(text, lang, gen) {
    return new Promise((resolve) => {
      if (!hasTTS() || gen !== V.speechGen) return resolve();
      const chunks = splitIntoSpeechChunks(text, 135);
      if (!chunks.length) return resolve();
      const voice = pickBrowserVoice(lang);
      let idx = 0;

      const next = () => {
        if (gen !== V.speechGen || idx >= chunks.length) return resolve();
        const part = chunks[idx++];
        const u = new SpeechSynthesisUtterance(part);
        u.lang = voice ? voice.lang : lang;
        if (voice) u.voice = voice;
        u.rate = lang === 'en-IN' ? 0.96 : 0.94;
        u.pitch = 1.0;

        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(V.speakTimer);
          next();
        };
        u.onend = done;
        u.onerror = done;

        const estMs = Math.max(4000, Math.min(18000, part.length * 110));
        V.speakTimer = setTimeout(done, estMs);
        try { window.speechSynthesis.speak(u); } catch { done(); }
      };
      try { window.speechSynthesis.cancel(); } catch {}
      next();
    });
  }

  async function speakText(text, { onDone, forceSpeak = false } = {}) {
    const clean = String(text || '').trim();
    if (!clean) { if (onDone) onDone(); return; }
    V.lastSpokenText = clean;
    renderCaption('ai', clean);

    if (V.muted && !forceSpeak) {
      if (onDone) setTimeout(onDone, 250);
      return;
    }

    stopListening();
    stopSpeaking();
    const gen = ++V.speechGen;
    setState('speaking');
    if (V.bargeInEnabled) startVadMonitor();

    const usedServer = await tryServerTts(clean, V.language, gen);
    if (!usedServer && gen === V.speechGen) {
      await speakBrowserChunks(clean, V.language, gen);
    }

    stopVadMonitor();
    if (gen !== V.speechGen) return;
    if (V.state === 'speaking') setState('idle');
    if (onDone) onDone();
  }

  // ---------------------------------------------------------------------------
  // Dual-Engine Speech Input: Stop helper
  // ---------------------------------------------------------------------------
  function stopListening() {
    clearTimeout(V.silenceTimer);
    clearTimeout(V.recMaxTimer);
    if (V.recRaf) { cancelAnimationFrame(V.recRaf); V.recRaf = null; }
    if (V.recognition) {
      const r = V.recognition;
      V.recognition = null;
      try { r.onend = null; r.onerror = null; r.onresult = null; r.abort(); } catch {}
    }
    if (V.recorder && V.recorder.state !== 'inactive') {
      const mr = V.recorder;
      mr.onstop = null;
      try { mr.stop(); } catch {}
    }
    V.recorder = null;
    try { if (V.recStream) V.recStream.getTracks().forEach((t) => t.stop()); } catch {}
    try { if (V.recCtx) V.recCtx.close().catch(() => {}); } catch {}
    V.recStream = null;
    V.recCtx = null;
    V.recChunks = [];
    const interimEl = $('cs-voice-interim');
    if (interimEl) interimEl.hidden = true;
  }

  function finishActiveListening() {
    if (V.recorder && V.recorder.state === 'recording') {
      try { V.recorder.stop(); } catch {}
      return;
    }
    if (V.recognition) {
      try { V.recognition.stop(); } catch {}
      return;
    }
    setState('idle');
  }

  function animateBarsFromVolume(rms) {
    const bars = document.querySelectorAll('#cs-voice-shell .cs-voice-bar');
    if (!bars.length) return;
    const base = Math.min(28, Math.max(6, Math.round(rms * 160)));
    bars.forEach((b, idx) => {
      const jitter = Math.sin(performance.now() / 120 + idx) * 5;
      b.style.height = `${Math.max(6, Math.min(30, base + jitter))}px`;
      b.style.animation = 'none';
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  // ---------------------------------------------------------------------------
  // Engine B: MediaRecorder + Server Gemini STT (Marathi / Hindi / English)
  // ---------------------------------------------------------------------------
  async function startServerRecording() {
    if (!hasMediaRecorder()) {
      V.notice = ui().unsupportedSR;
      setState('error');
      render();
      return;
    }

    stopSpeaking();
    stopListening();
    V.activeInputMode = 'server';

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (err) {
      const name = err && err.name ? err.name : '';
      V.notice = (name === 'NotFoundError' || name === 'DevicesNotFoundError') ? ui().micMissing : ui().micBlocked;
      setState('error');
      render();
      return;
    }

    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    let pickedMime = '';
    for (const m of mimeCandidates) {
      try { if (MediaRecorder.isTypeSupported(m)) { pickedMime = m; break; } } catch {}
    }

    let recorder;
    try {
      recorder = pickedMime ? new MediaRecorder(stream, { mimeType: pickedMime }) : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      V.notice = ui().unsupportedSR;
      setState('error');
      render();
      return;
    }

    V.recStream = stream;
    V.recorder = recorder;
    V.recChunks = [];
    V.notice = '';
    setState('listening');

    const interimEl = $('cs-voice-interim');
    if (interimEl) {
      interimEl.hidden = false;
      interimEl.textContent = ui().states.listening;
    }

    // Live audio volume meter + smart silence auto-stop
    let heardSpeech = false;
    let lastLoudAt = performance.now();
    const startedAt = performance.now();

    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      V.recCtx = ctx;

      const loop = () => {
        if (!V.recorder || V.recorder.state !== 'recording') return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const d = (data[i] - 128) / 128;
          sum += d * d;
        }
        const rms = Math.sqrt(sum / data.length);
        animateBarsFromVolume(rms);
        const nowTs = performance.now();
        if (rms > 0.035) {
          heardSpeech = true;
          lastLoudAt = nowTs;
        } else if (heardSpeech && nowTs - lastLoudAt > 1250) {
          finishActiveListening();
          return;
        } else if (!heardSpeech && nowTs - startedAt > 7500) {
          finishActiveListening();
          return;
        }
        V.recRaf = requestAnimationFrame(loop);
      };
      V.recRaf = requestAnimationFrame(loop);
    } catch {}

    // Safety cap: max 25 seconds per spoken turn
    V.recMaxTimer = setTimeout(() => finishActiveListening(), 25000);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) V.recChunks.push(ev.data);
    };

    recorder.onstop = async () => {
      clearTimeout(V.recMaxTimer);
      if (V.recRaf) { cancelAnimationFrame(V.recRaf); V.recRaf = null; }
      const mime = recorder.mimeType || pickedMime || 'audio/webm';
      const chunks = V.recChunks.slice();
      V.recChunks = [];
      V.recorder = null;
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}
      try { if (V.recCtx) V.recCtx.close().catch(() => {}); } catch {}
      V.recStream = null;
      V.recCtx = null;

      if (interimEl) interimEl.hidden = true;
      if (!chunks.length || !heardSpeech) {
        handleEmptySpeech();
        return;
      }

      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 1200) {
        handleEmptySpeech();
        return;
      }

      setState('thinking');
      try {
        const audioBase64 = await blobToBase64(blob);
        const r = await fetch('/api/voice/stt', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ audioBase64, mimeType: mime, language: V.language })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) {
          if (d.reason === 'MISSING_API_KEY') {
            V.serverSttAvailable = false;
            V.preferServerStt = false;
            V.notice = ui().sttMissingKey;
            if (SR) {
              V.activeInputMode = 'browser';
              render();
              startBrowserRecognition(V.language);
              return;
            }
          }
          throw new Error(d.error || ui().netError);
        }

        const transcript = String(d.transcript || '').trim();
        if (!transcript) {
          handleEmptySpeech();
          return;
        }
        if (d.language && UI[d.language] && !V.langLocked) {
          V.language = d.language;
          syncLangDropdown(V.language);
        }
        V.noSpeechCount = 0;
        V.lastUserText = transcript;
        handleCitizenUtterance(transcript);
      } catch (err) {
        V.notice = err && err.message ? err.message : ui().netError;
        setState('error');
        render();
      }
    };

    try {
      recorder.start(250);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      V.recorder = null;
      V.notice = ui().micBlocked;
      setState('error');
      render();
    }
  }

  // ---------------------------------------------------------------------------
  // Engine A: Browser SpeechRecognition (with auto-fallback to Server STT)
  // ---------------------------------------------------------------------------
  function startBrowserRecognition(langOverride = null, attemptIdx = 0) {
    if (!V.active) return;
    stopSpeaking();
    stopListening();

    if (!SR) {
      if (V.serverSttAvailable) { startServerRecording(); return; }
      V.notice = ui().unsupportedSR;
      setState('error');
      render();
      return;
    }

    const langChain = V.language === 'mr-IN'
      ? ['mr-IN', 'hi-IN', 'en-IN']
      : V.language === 'hi-IN'
        ? ['hi-IN', 'en-IN']
        : ['en-IN'];
    const useLang = langOverride || langChain[attemptIdx] || V.language;
    V.activeInputMode = 'browser';

    let finalText = '';
    let interimText = '';
    let altTranscripts = [];
    let submitted = false;

    const finalize = (text) => {
      if (submitted) return;
      submitted = true;
      clearTimeout(V.silenceTimer);
      const r = V.recognition;
      V.recognition = null;
      try { if (r) r.stop(); } catch {}
      const clean = String(text || '').trim();
      const interimEl = $('cs-voice-interim');
      if (interimEl) interimEl.hidden = true;

      if (!clean) {
        handleEmptySpeech();
        return;
      }
      V.noSpeechCount = 0;
      V.lastUserText = clean;
      handleCitizenUtterance(clean, { altTranscripts });
    };

    try {
      const rec = new SR();
      rec.lang = useLang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 3;

      rec.onstart = () => {
        V.notice = '';
        setState('listening');
      };

      rec.onresult = (e) => {
        let it = '';
        let gotFinal = false;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const piece = res[0]?.transcript || '';
          if (res.isFinal) {
            gotFinal = true;
            finalText += piece + ' ';
            // Preserve secondary phonetic alternatives so the LLM can resolve accents ("Civic cap" -> "Civic Map")
            for (let a = 1; a < Math.min(3, res.length); a++) {
              const alt = String(res[a]?.transcript || '').trim();
              if (alt && alt !== piece.trim()) altTranscripts.push(alt);
            }
          } else {
            it += piece;
          }
        }
        interimText = it;
        const combined = (finalText + interimText).trim();
        const interimEl = $('cs-voice-interim');
        if (interimEl) {
          interimEl.hidden = !combined;
          interimEl.textContent = `${ui().you}: "${combined}"`;
        }
        clearTimeout(V.silenceTimer);
        // Faster end-of-turn detection once SpeechRecognition marks a phrase final!
        const pauseMs = gotFinal && !it.trim() ? 650 : 1150;
        V.silenceTimer = setTimeout(() => finalize((finalText + interimText).trim()), pauseMs);
      };

      rec.onerror = (e) => {
        const code = e && e.error ? e.error : 'unknown';
        if (code === 'aborted') return;
        submitted = true;
        V.recognition = null;

        if (code === 'no-speech') {
          handleEmptySpeech();
          return;
        }
        if (code === 'language-not-supported') {
          if (V.serverSttAvailable) { startServerRecording(); return; }
          if (attemptIdx + 1 < langChain.length) {
            startBrowserRecognition(langChain[attemptIdx + 1], attemptIdx + 1);
            return;
          }
          V.notice = ui().unsupportedSR;
          setState('error');
          render();
          return;
        }
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          if (V.serverSttAvailable) { startServerRecording(); return; }
          V.notice = ui().micBlocked;
          setState('error');
          render();
          return;
        }
        if (code === 'audio-capture') {
          V.notice = ui().micMissing;
          setState('error');
          render();
          return;
        }
        if (code === 'network') {
          if (V.serverSttAvailable) { startServerRecording(); return; }
          V.notice = ui().netError;
          setState('error');
          render();
          return;
        }
        // Any other unexpected error: surface clearly instead of failing silently
        V.notice = `Voice input stopped (${code}). Tap the mic to try again or type below.`;
        setState('error');
        render();
      };

      rec.onend = () => {
        if (submitted) return;
        finalize((finalText + interimText).trim());
      };

      V.recognition = rec;
      rec.start();
    } catch {
      if (V.serverSttAvailable) { startServerRecording(); return; }
      V.notice = ui().micBlocked;
      setState('error');
      render();
    }
  }

  function startListening() {
    if (!V.active) return;
    if ((V.preferServerStt && V.serverSttAvailable) || (!SR && V.serverSttAvailable)) {
      startServerRecording();
    } else {
      startBrowserRecognition();
    }
  }

  function handleEmptySpeech() {
    V.noSpeechCount++;
    if (V.noSpeechCount <= 2 && V.active && V.stage !== 'completed') {
      speakText(ui().noSpeechRetry, {
        onDone: () => {
          if (V.active && V.state !== 'completed' && !V.submittingLock) {
            setTimeout(() => startListening(), 350);
          }
        }
      });
    } else {
      V.noSpeechCount = 0;
      renderCaption('ai', ui().noSpeechRest);
      setState('idle');
    }
  }

  function interruptAndListen() {
    unlockAudio();
    V.active = true;
    stopSpeaking();
    stopListening();
    startListening();
  }

  // ---------------------------------------------------------------------------
  // Context-Aware Navigation History Stack
  // ---------------------------------------------------------------------------
  function getCurrentView() {
    return (typeof S !== 'undefined' && S.view) ? S.view : 'home';
  }

  function recordView(v) {
    if (!v || typeof v !== 'string') return;
    const clean = v === 'register' ? 'register' : v;
    if (V.viewHistory[V.viewHistory.length - 1] !== clean) {
      V.viewHistory.push(clean);
      if (V.viewHistory.length > 10) V.viewHistory = V.viewHistory.slice(-10);
    }
  }

  function getPreviousView() {
    if (V.viewHistory.length >= 2) return V.viewHistory[V.viewHistory.length - 2];
    return 'home';
  }

  function safeFillComplaintForm(params) {
    if (!params) return;
    if (params.ward && $('in-ward')) {
      const match = [...$('in-ward').options].find((o) => o.value === params.ward || o.text === params.ward);
      if (match) $('in-ward').value = match.value;
    }
    if (params.category && $('in-category')) {
      const match = [...$('in-category').options].find((o) => o.text.toLowerCase().includes(String(params.category).toLowerCase()));
      if (match) $('in-category').value = match.value;
    }
    if (params.title && $('in-title')) $('in-title').value = String(params.title).slice(0, 120);
    if (params.description && $('in-text')) $('in-text').value = String(params.description).slice(0, 1000);
    if ($('in-lang')) $('in-lang').value = V.language;
  }

  // ---------------------------------------------------------------------------
  // Strictly Allowlisted Website Action Executor (No eval, No arbitrary URLs)
  // ---------------------------------------------------------------------------
  function executeToolAction(toolAction, statusSummary) {
    if (!toolAction || typeof toolAction.name !== 'string') return;
    const params = toolAction.params || {};
    const session = getSession();
    const role = session ? session.role : null;

    if (statusSummary && Array.isArray(statusSummary.complaints) && typeof window.CivicSetuAPI !== 'undefined' && window.CivicSetuAPI.hydrateFromBackend) {
      window.CivicSetuAPI.hydrateFromBackend().catch(() => {});
    }

    switch (toolAction.name) {
      case 'navigate_home':
      case 'open_home':
        if (typeof go === 'function') go('home');
        recordView('home');
        V.lastActionLabel = 'Home';
        break;
      case 'go_back': {
        const target = params.targetView || getPreviousView() || 'home';
        if (V.viewHistory.length > 1) V.viewHistory.pop();
        if (typeof go === 'function') go(target);
        V.lastActionLabel = `Back → ${target}`;
        break;
      }
      case 'open_complaint_registration':
        safeFillComplaintForm(params);
        if (typeof go === 'function') go('register');
        recordView('register');
        V.lastActionLabel = 'Complaint Registration Form';
        break;
      case 'start_guided_complaint_registration':
      case 'start_guided_registration':
        if (params.resetDraft) {
          V.draft = {};
          V.stage = 'collect_issue';
          V.summaryCard = null;
          V.lastReceipt = null;
          V.pendingRequestKey = null;
        }
        if (typeof go === 'function') go('assistant');
        recordView('assistant');
        V.lastActionLabel = 'Guided Registration';
        break;
      case 'open_civic_map':
        if (typeof go === 'function') go('map');
        recordView('map');
        V.lastActionLabel = 'Civic Map';
        break;
      case 'open_citizen_dashboard':
        if (typeof go === 'function') go('overview');
        recordView('overview');
        V.lastActionLabel = 'Citizen Dashboard';
        break;
      case 'open_complaint_tracking':
      case 'open_my_complaints':
      case 'show_my_complaints':
      case 'get_my_complaints':
      case 'get_complaint_status':
        if (params.complaintId && typeof S !== 'undefined') {
          S.trackId = params.complaintId;
        }
        if (typeof go === 'function') go('tracking');
        recordView('tracking');
        if ($('trk-search')) {
          $('trk-search').value = params.complaintId || '';
          if (typeof renderTracking === 'function') renderTracking();
        }
        V.lastActionLabel = params.complaintId ? `Tracking ${params.complaintId}` : 'My Complaints / Tracking';
        break;
      case 'open_evidence_upload':
        if (role && role !== 'citizen') return;
        if (typeof go === 'function') go('home');
        recordView('home');
        setTimeout(() => {
          const card = $('cam-card');
          const sheet = $('cam-sheet');
          if (card) card.scrollIntoView({ behavior: 'smooth' });
          if (sheet) sheet.classList.remove('hidden');
        }, 120);
        V.lastActionLabel = 'Evidence Upload';
        break;
      case 'open_resolution_upload':
        if (!role || (role !== 'officer' && role !== 'senior')) return;
        if (typeof go === 'function') go('command');
        recordView('command');
        setTimeout(() => {
          const resEl = $('res-cam') || $('res-file') || $('cmd-i');
          if (resEl && resEl.scrollIntoView) resEl.scrollIntoView({ behavior: 'smooth' });
        }, 150);
        V.lastActionLabel = 'Resolution Proof Upload';
        break;
      case 'open_notifications': {
        const bell = $('btn-bell');
        if (bell) bell.click();
        V.lastActionLabel = 'Notifications';
        break;
      }
      case 'open_profile':
        if (typeof go === 'function') go('settings');
        recordView('settings');
        setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 80);
        V.lastActionLabel = 'Profile';
        break;
      case 'open_account_settings':
        if (typeof go === 'function') go('settings');
        recordView('settings');
        setTimeout(() => {
          const sec = $('v-settings');
          if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'end' });
        }, 120);
        V.lastActionLabel = 'Account Settings';
        break;
      default:
        break;
    }
    updateFab();
  }

  // ---------------------------------------------------------------------------
  // Sync messages with existing CivicSetu text chat
  // ---------------------------------------------------------------------------
  function pushToExistingChat(role, text) {
    try {
      if (typeof A !== 'undefined' && Array.isArray(A.msgs)) {
        A.started = true;
        A.msgs.push([role === 'ai' ? 'ai' : 'me', text]);
        if (typeof renderChat === 'function') renderChat();
      }
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // Core Voice Conversation Turn -> Backend Secure API
  // ---------------------------------------------------------------------------
  async function handleCitizenUtterance(text, opts = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    const shouldSpeak = opts.speakReply !== false;
    const shouldAutoListen = opts.autoListenAfter !== false;
    if (!getToken()) {
      V.notice = ui().loginNeeded;
      setState('error');
      render();
      if (shouldSpeak) speakText(ui().loginNeeded);
      return;
    }

    V.greetingSpoken = true;
    V.lastActionLabel = '';
    pushToExistingChat('me', cleanText);
    renderCaption('me', cleanText);
    V.history.push({ role: 'user', text: cleanText });
    if (V.history.length > 12) V.history = V.history.slice(-12);

    setState('thinking');

    try {
      try { if (V.turnAbort) V.turnAbort.abort(); } catch {}
      V.turnAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const r = await fetch('/api/voice/chat', {
        method: 'POST',
        headers: authHeaders(),
        signal: V.turnAbort ? V.turnAbort.signal : undefined,
        body: JSON.stringify({
          message: cleanText,
          altTranscripts: Array.isArray(opts.altTranscripts) ? opts.altTranscripts.slice(0, 3) : [],
          language: V.language,
          langLocked: V.langLocked,
          stage: V.stage,
          draft: V.draft,
          history: V.history.slice(-8),
          currentView: getCurrentView(),
          previousView: getPreviousView(),
          viewHistory: V.viewHistory.slice(-8)
        })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) {
        const errMsg = d.reply || d.error || ui().netError;
        V.engine = d.engine || 'llm_unavailable';
        throw new Error(errMsg);
      }

      if (d.language && UI[d.language]) {
        V.language = d.language;
        V.langLocked = Boolean(d.langLocked);
        syncLangDropdown(V.language);
      }
      V.stage = d.stage || V.stage;
      V.draft = d.draft || V.draft;
      V.summaryCard = d.summaryCard || null;
      V.engine = d.engine || V.engine;
      if (typeof d.llmConfigured === 'boolean') V.llmConfigured = d.llmConfigured;

      pushToExistingChat('ai', d.reply);
      V.history.push({ role: 'ai', text: d.reply });
      if (V.history.length > 14) V.history = V.history.slice(-14);

      // Execute ALL authorized website actions in order (multi-tool support!)
      const actions = Array.isArray(d.toolActions) && d.toolActions.length
        ? d.toolActions
        : (d.toolAction ? [d.toolAction] : []);
      for (const act of actions) {
        executeToolAction(act, d.statusSummary || null);
      }

      render();

      if (d.action === 'SUBMIT_COMPLAINT') {
        await submitVerifiedVoiceComplaint(d.reply);
        return;
      }

      // Continuous Gemini-like voice conversation: keep listening even across pages while Voice Mode is active!
      const canContinue = shouldAutoListen && V.stage !== 'cancelled' && V.stage !== 'completed';
      if (shouldSpeak) {
        await speakText(d.reply, {
          onDone: () => {
            if (canContinue && V.active && V.state === 'idle' && !V.submittingLock) {
              setTimeout(() => startListening(), 180);
            }
          }
        });
      } else {
        V.lastSpokenText = d.reply;
        renderCaption('ai', d.reply);
        setState('idle');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      const msg = err && err.message ? err.message : ui().netError;
      V.notice = msg;
      setState('error');
      render();
      if (shouldSpeak) await speakText(msg);
    }
  }

  // ---------------------------------------------------------------------------
  // Real Backend Complaint Submission (NO FAKE DEMO SUBMISSION!)
  // ---------------------------------------------------------------------------
  async function submitVerifiedVoiceComplaint(introSpeech) {
    if (V.submittingLock) return;
    V.submittingLock = true;
    setState('submitting');

    if (!V.pendingRequestKey) {
      V.pendingRequestKey = (window.crypto && crypto.randomUUID)
        ? `voice-${crypto.randomUUID()}`
        : `voice-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }

    // Keep UI state visibly on "submitting" while using the exact same centralized locked voice
    if (introSpeech && !V.muted) {
      V.lastSpokenText = introSpeech;
      renderCaption('ai', introSpeech);
      stopSpeaking();
      const cueGen = ++V.speechGen;
      if (V.voiceProfile.engine !== 'browser' && V.serverTtsAvailable) {
        tryServerTts(introSpeech, V.language, cueGen).then((ok) => {
          if (!ok && cueGen === V.speechGen) speakBrowserChunks(introSpeech, V.language, cueGen);
        });
      } else {
        speakBrowserChunks(introSpeech, V.language, cueGen);
      }
    }

    const d = V.draft || {};
    const dept = d.department || 'Roads & Infrastructure';
    const ward = d.ward || ($('in-ward') ? $('in-ward').value : '');
    const summary = (d.summary || d.originalText || 'Civic complaint').slice(0, 190);
    const originalText = (d.originalText || summary).slice(0, 1950);

    try {
      if (!window.CivicSetuAPI || !window.CivicSetuAPI.registerComplaint) {
        throw new Error('CivicSetu API client is unavailable.');
      }

      const saved = await window.CivicSetuAPI.registerComplaint({
        requestKey: V.pendingRequestKey,
        summary,
        originalText,
        department: dept,
        category: d.category || dept,
        ward,
        locationLabel: ward,
        priority: ['Critical', 'High', 'Medium', 'Low'].includes(d.priority) ? d.priority : 'Medium',
        proofs: (typeof S !== 'undefined' && Array.isArray(S.photos)) ? S.photos.slice() : [],
        gps: (typeof S !== 'undefined' && S.gps) ? S.gps : null
      });

      if (!saved || !saved.ok || !saved.complaintId || !saved.ticket) {
        throw new Error('Server did not confirm complaint registration.');
      }

      if (typeof S !== 'undefined' && Array.isArray(S.tickets)) {
        const exists = S.tickets.findIndex((t) => t.id === saved.complaintId);
        if (exists >= 0) S.tickets[exists] = saved.ticket;
        else S.tickets.unshift(saved.ticket);
        S.trackId = saved.complaintId;
      }
      if (window.CivicSetuAPI.hydrateFromBackend) {
        window.CivicSetuAPI.hydrateFromBackend().catch(() => {});
      }

      let spokenReceipt = '';
      let spokenId = saved.complaintId.split('').join(' ');
      try {
        const rr = await fetch('/api/voice/receipt-text', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            complaintId: saved.complaintId,
            language: V.language,
            department: dept
          })
        });
        const rd = await rr.json().catch(() => ({}));
        if (rr.ok && rd.ok && rd.text) {
          spokenReceipt = rd.text;
          spokenId = rd.spokenId || spokenId;
        }
      } catch {}

      if (!spokenReceipt) {
        if (V.language === 'mr-IN') spokenReceipt = `तुमची तक्रार यशस्वीरित्या नोंदवली गेली आहे. तुमचा तक्रार क्रमांक आहे ${spokenId}. पुन्हा सांगते ${spokenId}.`;
        else if (V.language === 'hi-IN') spokenReceipt = `आपकी शिकायत सफलतापूर्वक दर्ज हो गई है। आपका शिकायत नंबर है ${spokenId}। दोहराती हूँ ${spokenId}।`;
        else spokenReceipt = `Your complaint has been registered successfully. Your complaint ID is ${spokenId}. I repeat ${spokenId}.`;
      }

      V.lastReceipt = {
        complaintId: saved.complaintId,
        department: dept,
        ward,
        summary,
        spokenReceipt,
        ticket: saved.ticket
      };
      V.pendingRequestKey = null;
      V.stage = 'completed';
      V.summaryCard = null;
      V.submittingLock = false;
      setState('completed');
      render();
      pushToExistingChat('ai', spokenReceipt);

      await speakText(spokenReceipt, { forceSpeak: true });
    } catch (err) {
      V.submittingLock = false;
      V.stage = 'awaiting_confirmation';
      const failSpeech = `${ui().submitErrorPrefix}${err && err.message ? err.message : ''}${ui().submitErrorRetry}`;
      V.notice = err && err.message ? err.message : ui().netError;
      setState('error');
      render();
      pushToExistingChat('ai', failSpeech);
      await speakText(failSpeech);
    }
  }

  // ---------------------------------------------------------------------------
  // Session Controls
  // ---------------------------------------------------------------------------
  async function startVoiceSession(autoGreet = true) {
    unlockAudio();
    if (!getToken()) {
      V.notice = ui().loginNeeded;
      setState('error');
      render();
      speakText(ui().loginNeeded);
      return;
    }

    // Request mic permission synchronously inside the tap gesture first!
    const permPromise = ensureMicPermission();
    const cfgPromise = loadServerConfig();
    const [perm] = await Promise.all([permPromise, cfgPromise]);

    V.active = true;
    V.notice = '';

    if (!perm.ok) {
      V.notice = perm.error;
      setState('error');
      render();
      speakText(perm.error);
      return;
    }

    if (V.stage === 'completed' || V.stage === 'cancelled') {
      resetSession(false);
    }

    if (autoGreet && !V.greetingSpoken && V.history.length === 0) {
      V.greetingSpoken = true;
      setState('thinking');
      let greetText = '';
      try {
        const gr = await fetch('/api/voice/greet', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ language: V.language, currentView: getCurrentView() })
        });
        const gd = await gr.json().catch(() => ({}));
        if (gr.ok && gd.ok && gd.greeting) {
          greetText = gd.greeting;
          V.engine = gd.engine || V.engine;
        }
      } catch {}
      if (!greetText) {
        V.notice = ui().netError;
        setState('error');
        render();
        return;
      }
      resetChatQuiet();
      pushToExistingChat('ai', greetText);
      V.history.push({ role: 'ai', text: greetText });
      await speakText(greetText, {
        onDone: () => {
          if (V.active && V.state === 'idle') setTimeout(() => startListening(), 300);
        }
      });
    } else {
      startListening();
    }
  }

  function onOrbClick() {
    unlockAudio();
    if (V.state === 'completed') { resetSession(true); return; }
    if (V.state === 'speaking') { interruptAndListen(); return; }
    if (V.state === 'listening') { finishActiveListening(); return; }
    if (V.state === 'thinking' || V.state === 'submitting') return;
    startVoiceSession(!V.greetingSpoken && V.history.length === 0);
  }

  function resetChatQuiet() {
    try {
      if (typeof A !== 'undefined') {
        A.started = true;
        A.msgs = [];
        A.ctx = null;
        if ($('chat-confirm')) $('chat-confirm').innerHTML = '';
        if ($('chat-receipt')) $('chat-receipt').innerHTML = '';
        if (typeof renderChat === 'function') renderChat();
      }
    } catch {}
  }

  function endConversation() {
    const hasDraft = Boolean((V.draft && (V.draft.summary || V.draft.originalText)) || V.stage === 'awaiting_confirmation' || V.summaryCard);
    const hasMessages = (Array.isArray(V.history) && V.history.length > 0) || (typeof A !== 'undefined' && Array.isArray(A.msgs) && A.msgs.length > 0);
    if (hasDraft) {
      if (!window.confirm(ui().endConfirmDraft)) return;
    } else if (hasMessages) {
      if (!window.confirm(ui().endConfirmActive)) return;
    }
    try { if (V.turnAbort) { V.turnAbort.abort(); V.turnAbort = null; } } catch {}
    V.active = false;
    resetSession(false);
    V.notice = ui().endedNotice;
    setState('idle');
    render();
    try { updateFab(); } catch {}
  }

  function resetSession(restartImmediately = false) {
    try { if (V.turnAbort) { V.turnAbort.abort(); V.turnAbort = null; } } catch {}
    stopSpeaking();
    stopListening();
    V.active = false;
    V.stage = 'collect_issue';
    V.draft = {};
    V.history = [];
    V.summaryCard = null;
    V.lastActionLabel = '';
    V.lastReceipt = null;
    V.pendingRequestKey = null;
    V.noSpeechCount = 0;
    V.greetingSpoken = false;
    V.notice = '';
    V.submittingLock = false;
    V.lastSpokenText = '';
    V.lastUserText = '';
    resetChatQuiet();
    setState('idle');
    render();
    if (restartImmediately) startVoiceSession(true);
  }

  function setLanguage(langCode) {
    if (!UI[langCode]) return;
    V.language = langCode;
    V.langLocked = true;
    syncLangDropdown(langCode);
    render();
  }

  function syncLangDropdown(langCode) {
    try {
      const sel = $('ui-lang');
      if (sel && sel.value !== langCode) {
        sel.value = langCode;
        if (typeof setUILang === 'function') setUILang(langCode);
      }
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // UI Rendering
  // ---------------------------------------------------------------------------
  function setState(newState) {
    V.state = newState;
    const shell = $('cs-voice-shell');
    if (shell) shell.setAttribute('data-state', newState);
    const l = ui();
    const statusText = $('cs-voice-status-text');
    if (statusText) statusText.textContent = l.states[newState] || l.states.idle;
    const orbLabel = $('cs-voice-orb-label');
    if (orbLabel) orbLabel.textContent = l.orb[newState] || l.orb.idle;
    const hint = $('cs-voice-hint');
    if (hint) hint.textContent = l.hints[newState] || '';
    const orbBtn = $('cs-voice-orb');
    if (orbBtn) orbBtn.setAttribute('aria-label', l.orb[newState] || 'Microphone');
    const stopBtn = $('cs-voice-stop');
    if (stopBtn) stopBtn.disabled = newState !== 'speaking';
    const replayBtn = $('cs-voice-replay');
    if (replayBtn) replayBtn.disabled = !V.lastSpokenText && !V.lastReceipt;
    // Restore CSS animation on bars when not in server volume mode
    if (newState !== 'listening' || !V.recorder) {
      document.querySelectorAll('#cs-voice-shell .cs-voice-bar').forEach((b) => {
        b.style.animation = '';
        b.style.height = '';
      });
    }
    updateFab();
  }

  function renderCaption(role, text) {
    const roleEl = $('cs-voice-cap-role');
    const textEl = $('cs-voice-cap-text');
    if (roleEl) roleEl.textContent = role === 'me' ? ui().you : ui().ai;
    if (textEl) textEl.textContent = text;
  }

  function buildVoicePanelHtml() {
    const l = ui();
    const modeLabel = V.activeInputMode === 'server' ? l.modeServer : l.modeBrowser;
    const showMissingGemini = V.configLoaded && !V.llmConfigured;
    return `
      <div id="cs-voice-shell" class="cs-voice-shell" data-state="${V.state}" role="region" aria-label="CivicSetu Voice-to-Voice Assistant">
        <div class="cs-voice-top">
          <div class="cs-voice-brand">
            <div>
              <div class="cs-voice-brand-title">${escHtml(l.title)}</div>
              <div class="cs-voice-brand-sub">${escHtml(l.subtitle)}</div>
            </div>
          </div>
          <div class="cs-voice-langs" role="group" aria-label="Voice language">
            <button type="button" class="cs-voice-lang-btn ${V.language === 'mr-IN' ? 'is-active' : ''}" data-vlang="mr-IN" lang="mr">मराठी</button>
            <button type="button" class="cs-voice-lang-btn ${V.language === 'hi-IN' ? 'is-active' : ''}" data-vlang="hi-IN" lang="hi">हिन्दी</button>
            <button type="button" class="cs-voice-lang-btn ${V.language === 'en-IN' ? 'is-active' : ''}" data-vlang="en-IN" lang="en">English</button>
            <button type="button" id="cs-voice-end-top" class="cs-voice-end-btn" aria-label="${escHtml(l.endConv)}">✕ ${escHtml(l.endConv)}</button>
          </div>
        </div>

        <div class="cs-voice-status-pill" aria-live="polite">
          <span class="cs-voice-dot" aria-hidden="true"></span>
          <span id="cs-voice-status-text">${escHtml(l.states[V.state])}</span>
        </div>

        <div class="cs-voice-orb-stage">
          <div class="cs-voice-orb-wrap">
            <div class="cs-voice-orb-ring" aria-hidden="true"></div>
            <button type="button" id="cs-voice-orb" class="cs-voice-orb" aria-label="${escHtml(l.orb[V.state])}">
              <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                ${V.state === 'completed'
                  ? '<path d="M20 6 9 17l-5-5"/>'
                  : '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>'}
              </svg>
              <span id="cs-voice-orb-label" class="cs-voice-orb-label">${escHtml(l.orb[V.state])}</span>
            </button>
          </div>
          <div class="cs-voice-bars" aria-hidden="true">
            <span class="cs-voice-bar"></span><span class="cs-voice-bar"></span><span class="cs-voice-bar"></span>
            <span class="cs-voice-bar"></span><span class="cs-voice-bar"></span><span class="cs-voice-bar"></span><span class="cs-voice-bar"></span>
          </div>
          <p id="cs-voice-hint" class="cs-voice-hint">${escHtml(l.hints[V.state])}</p>
          <span class="cs-voice-mode-badge">${escHtml(modeLabel)} · ${escHtml(V.llmConfigured ? 'AI Agent: Gemini Function Calling' : 'Fallback Mode (GEMINI_API_KEY not set)')}</span>
        </div>

        <div class="cs-voice-caption" aria-live="polite">
          <div id="cs-voice-cap-role" class="cs-voice-caption-role">${escHtml(l.ai)}</div>
          <p id="cs-voice-cap-text" class="cs-voice-caption-text">${escHtml(V.lastSpokenText || l.greeting)}</p>
          <div id="cs-voice-interim" class="cs-voice-interim" hidden></div>
        </div>

        ${V.lastActionLabel ? `<div class="cs-voice-action-pill">✓ Action: ${escHtml(V.lastActionLabel)}</div>` : ''}
        ${V.notice ? `<div class="cs-voice-notice" role="alert">${escHtml(V.notice)}</div>` : ''}

        ${V.summaryCard && V.stage === 'awaiting_confirmation' ? `
          <div class="cs-voice-confirm-card">
            <h3 style="font-weight:800;font-size:1rem;margin:0 0 0.5rem;">${escHtml(l.confirmTitle)}</h3>
            <div class="cs-voice-confirm-row"><span>${escHtml(l.lblProblem)}</span><strong style="text-align:right">${escHtml(V.summaryCard.summary)}</strong></div>
            <div class="cs-voice-confirm-row"><span>${escHtml(l.lblDept)}</span><strong style="text-align:right">${escHtml(V.summaryCard.department || '')}</strong></div>
            <div class="cs-voice-confirm-row"><span>${escHtml(l.lblLoc)}</span><strong style="text-align:right">${escHtml(V.summaryCard.wardShort || V.summaryCard.ward || '')}</strong></div>
            <div class="cs-voice-confirm-row"><span>${escHtml(l.lblPriority)}</span><strong style="text-align:right">${escHtml(V.summaryCard.priority || 'Medium')}</strong></div>
            <div class="cs-voice-confirm-actions">
              <button type="button" id="cs-voice-yes" class="cs-voice-yes-btn">${escHtml(l.yesSubmit)}</button>
              <button type="button" id="cs-voice-no" class="cs-voice-no-btn">${escHtml(l.noChange)}</button>
            </div>
          </div>
        ` : ''}

        ${V.lastReceipt ? `
          <div class="cs-voice-receipt-card">
            <div style="font-weight:800;font-size:1.1rem;">${escHtml(l.receiptTitle)}</div>
            <div class="cs-voice-receipt-id">${escHtml(V.lastReceipt.complaintId)}</div>
            <div style="font-size:0.9rem;margin-bottom:0.85rem;">${escHtml(V.lastReceipt.department)} · ${escHtml(V.lastReceipt.ward)}</div>
            <div style="display:flex;flex-wrap:wrap;gap:0.5rem;justify-content:center;">
              <button type="button" id="cs-voice-replay-id" class="cs-voice-yes-btn" style="padding:0 1.2rem;background:#1e3a8a;">🔊 ${escHtml(l.replayId)}</button>
              <button type="button" id="cs-voice-track" class="cs-voice-no-btn" style="padding:0 1.2rem;">${escHtml(l.trackBtn)}</button>
              <button type="button" id="cs-voice-new" class="cs-voice-no-btn" style="padding:0 1.2rem;">${escHtml(l.newBtn)}</button>
            </div>
          </div>
        ` : ''}

        <div class="cs-voice-controls">
          <button type="button" id="cs-voice-mute" class="cs-voice-ctrl-btn ${V.muted ? 'is-toggled' : ''}" aria-pressed="${V.muted}">
            <span aria-hidden="true">${V.muted ? '🔇' : '🔊'}</span>
            <span>${escHtml(V.muted ? l.muted : l.unmuted)}</span>
          </button>
          <button type="button" id="cs-voice-stop" class="cs-voice-ctrl-btn" ${V.state !== 'speaking' ? 'disabled' : ''}>
            <span aria-hidden="true">⏹</span>
            <span>${escHtml(l.stopSpeak)}</span>
          </button>
          <button type="button" id="cs-voice-replay" class="cs-voice-ctrl-btn" ${!V.lastSpokenText && !V.lastReceipt ? 'disabled' : ''}>
            <span aria-hidden="true">🔁</span>
            <span>${escHtml(V.lastReceipt ? l.replayId : l.replay)}</span>
          </button>
          <button type="button" id="cs-voice-reset" class="cs-voice-ctrl-btn">
            <span aria-hidden="true">↺</span>
            <span>${escHtml(l.reset)}</span>
          </button>
          <button type="button" id="cs-voice-end" class="cs-voice-ctrl-btn cs-voice-end-ctrl">
            <span aria-hidden="true">✕</span>
            <span>${escHtml(l.endConv)}</span>
          </button>
        </div>

        <div class="cs-voice-meta-row">
          <label class="cs-voice-toggle">
            <input type="checkbox" id="cs-voice-bargein" ${V.bargeInEnabled ? 'checked' : ''}>
            <span>${escHtml(l.bargeInLabel)}</span>
          </label>
          ${V.serverSttAvailable ? `
            <label class="cs-voice-toggle">
              <input type="checkbox" id="cs-voice-servermic" ${V.preferServerStt ? 'checked' : ''}>
              <span>${escHtml(l.serverMicLabel)}</span>
            </label>
          ` : ''}
        </div>

        ${showMissingGemini ? `
          <div class="cs-voice-config-note">
            Setup note: <strong>GEMINI_API_KEY</strong> is not set on the server yet. Add <code>GEMINI_API_KEY</code> in backend <code>.env</code> / Render Environment to enable real Gemini conversation, Marathi/Hindi audio transcription, and neural speech output.
          </div>
        ` : ''}
      </div>
    `;
  }

  function render() {
    const host = $('cs-voice-host');
    if (!host) return;
    host.innerHTML = buildVoicePanelHtml();
    bindPanelEvents();
    updateHomeCta();
    updateFab();
    const heading = document.querySelector('#v-assistant .card h1');
    if (heading && heading.dataset.voiceLabeled) heading.textContent = ui().textToggle;
  }

  function bindPanelEvents() {
    const orb = $('cs-voice-orb');
    if (orb) orb.onclick = onOrbClick;

    const mute = $('cs-voice-mute');
    if (mute) mute.onclick = () => { V.muted = !V.muted; if (V.muted) stopSpeaking(); render(); };

    const stopBtn = $('cs-voice-stop');
    if (stopBtn) stopBtn.onclick = () => { stopSpeaking(); if (V.active && V.stage !== 'completed') setState('idle'); };

    const replayBtn = $('cs-voice-replay');
    if (replayBtn) replayBtn.onclick = () => {
      unlockAudio();
      const text = V.lastReceipt ? V.lastReceipt.spokenReceipt : (V.lastSpokenText || ui().greeting);
      speakText(text, { forceSpeak: true });
    };

    const resetBtn = $('cs-voice-reset');
    if (resetBtn) resetBtn.onclick = () => resetSession(false);

    const barge = $('cs-voice-bargein');
    if (barge) barge.onchange = (e) => { V.bargeInEnabled = Boolean(e.target.checked); if (!V.bargeInEnabled) stopVadMonitor(); };

    const smic = $('cs-voice-servermic');
    if (smic) smic.onchange = (e) => {
      V.preferServerStt = Boolean(e.target.checked);
      V.activeInputMode = V.preferServerStt ? 'server' : (SR ? 'browser' : 'server');
      render();
    };

    const yesBtn = $('cs-voice-yes');
    if (yesBtn) yesBtn.onclick = () => {
      unlockAudio();
      const confirmPhrase = V.language === 'mr-IN' ? 'हो' : V.language === 'hi-IN' ? 'हाँ' : 'Yes, submit my complaint';
      handleCitizenUtterance(confirmPhrase);
    };

    const noBtn = $('cs-voice-no');
    if (noBtn) noBtn.onclick = () => {
      unlockAudio();
      const editPhrase = V.language === 'mr-IN' ? 'नाही, मला काही बदलायचे आहे' : V.language === 'hi-IN' ? 'नहीं, मुझे कुछ बदलना है' : 'No, I want to change something';
      handleCitizenUtterance(editPhrase);
    };

    const replayId = $('cs-voice-replay-id');
    if (replayId && V.lastReceipt) {
      replayId.onclick = () => { unlockAudio(); speakText(V.lastReceipt.spokenReceipt, { forceSpeak: true }); };
    }

    const trackBtn = $('cs-voice-track');
    if (trackBtn && V.lastReceipt) {
      trackBtn.onclick = () => {
        if (typeof S !== 'undefined') S.trackId = V.lastReceipt.complaintId;
        if (typeof go === 'function') go('tracking');
      };
    }

    const newBtn = $('cs-voice-new');
    if (newBtn) newBtn.onclick = () => resetSession(true);

    const endTopBtn = $('cs-voice-end-top');
    if (endTopBtn) endTopBtn.onclick = endConversation;
    const endBtn = $('cs-voice-end');
    if (endBtn) endBtn.onclick = endConversation;

    document.querySelectorAll('[data-vlang]').forEach((btn) => {
      btn.onclick = () => { unlockAudio(); setLanguage(btn.dataset.vlang); };
    });

    document.querySelectorAll('[data-vcmd]').forEach((btn) => {
      btn.onclick = () => { unlockAudio(); handleCitizenUtterance(btn.dataset.vcmd, { speakReply: true, autoListenAfter: true }); };
    });
  }

  // ---------------------------------------------------------------------------
  // Home CTA & Global Floating Voice Control Pill
  // ---------------------------------------------------------------------------
  function updateHomeCta() {
    const t = $('cs-home-cta-title');
    const s = $('cs-home-cta-sub');
    const b = $('cs-home-cta-btn');
    const l = ui();
    if (t) t.textContent = l.homeCtaTitle;
    if (s) s.textContent = l.homeCtaSub;
    if (b) b.textContent = l.homeCtaBtn;
  }

  function mountHomeCta() {
    const home = $('v-home');
    if (!home || $('cs-voice-home-cta')) return;
    if (getSession() && !isCitizenSession()) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'cs-voice-home-cta';
    btn.className = 'cs-voice-home-cta';
    const l = ui();
    btn.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.9rem;min-width:0;flex:1;">
        <span class="cs-voice-home-cta-mic" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>
          </svg>
        </span>
        <span style="min-width:0;">
          <span id="cs-home-cta-title" style="display:block;font-family:'Manrope',sans-serif;font-weight:800;font-size:1.15rem;line-height:1.2;">${escHtml(l.homeCtaTitle)}</span>
          <span id="cs-home-cta-sub" style="display:block;font-size:0.86rem;opacity:0.95;margin-top:0.2rem;">${escHtml(l.homeCtaSub)}</span>
        </span>
      </div>
      <span id="cs-home-cta-btn" style="background:#ffffff;color:#065f46;font-weight:800;font-size:0.92rem;padding:0.65rem 1.15rem;border-radius:999px;white-space:nowrap;">${escHtml(l.homeCtaBtn)}</span>
    `;
    btn.onclick = () => {
      unlockAudio();
      if (typeof go === 'function') go('assistant');
      startVoiceSession(true);
    };
    home.prepend(btn);
  }

  function updateFab() {
    const fab = $('cs-voice-fab');
    if (!fab) return;
    const onAssistant = typeof S !== 'undefined' && S.view === 'assistant';
    const loggedIn = Boolean(getToken());
    const loginVisible = Boolean($('login'));
    fab.style.display = (!loggedIn || loginVisible || onAssistant) ? 'none' : 'inline-flex';
    fab.classList.toggle('is-listening', V.state === 'listening');
    fab.classList.toggle('is-speaking', V.state === 'speaking');
    const lbl = $('cs-voice-fab-lbl');
    if (lbl) {
      lbl.textContent = V.state === 'listening' ? ui().fabListening : V.state === 'speaking' ? ui().fabSpeaking : ui().fabIdle;
    }
  }

  function mountFab() {
    if ($('cs-voice-fab')) return;
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'cs-voice-fab';
    fab.className = 'cs-voice-fab';
    fab.setAttribute('aria-label', 'CivicSetu Voice Control');
    fab.innerHTML = `
      <span class="cs-voice-fab-icon" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>
        </svg>
      </span>
      <span id="cs-voice-fab-lbl">${escHtml(ui().fabIdle)}</span>
    `;
    fab.onclick = () => {
      unlockAudio();
      if (V.state === 'listening') { finishActiveListening(); return; }
      if (V.state === 'speaking') { interruptAndListen(); return; }
      V.active = true;
      startVoiceSession(false);
    };
    document.body.appendChild(fab);
    updateFab();
  }

  function mountAssistantPanel() {
    const sec = $('v-assistant');
    if (!sec) return;
    const card = sec.querySelector('.card');
    if (!card || $('cs-voice-host')) return;

    const host = document.createElement('div');
    host.id = 'cs-voice-host';
    host.style.marginBottom = '1.1rem';
    card.prepend(host);

      const heading = card.querySelector('h1');
      if (heading && !heading.dataset.voiceLabeled) {
        heading.dataset.voiceLabeled = '1';
        heading.className = 'text-base font-bold text-slate-600 mt-1';
        heading.textContent = ui().textToggle;
      }
      // Hide legacy scripted demo buttons so citizens always interact with the real LLM
      ['c-demo', 'c-vague'].forEach((id) => {
        const oldBtn = $(id);
        if (oldBtn) oldBtn.style.display = 'none';
      });

    render();
  }

  function init() {
    initInitialLang();
    mountAssistantPanel();
    mountHomeCta();
    mountFab();

    // Track real view navigation history & pause mic only when user explicitly switches manually
    document.addEventListener('click', (e) => {
      const navBtn = e.target.closest('[data-go]');
      if (navBtn) {
        recordView(navBtn.dataset.go);
        setTimeout(updateFab, 30);
        if (navBtn.dataset.go !== 'assistant' && V.state === 'listening') {
          stopListening();
          setState('idle');
        }
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (V.state === 'listening' || V.state === 'speaking')) {
        stopListening();
        stopSpeaking();
      }
    });

    const uiSel = $('ui-lang');
    if (uiSel) {
      uiSel.addEventListener('change', () => {
        if (UI[uiSel.value]) {
          V.language = uiSel.value;
          V.langLocked = true;
          render();
        }
      });
    }

    // Update FAB when login overlay is removed
    if ($('login')) {
      new MutationObserver(() => {
        if (!$('login')) { updateFab(); loadServerConfig(); }
      }).observe(document.body, { childList: true });
    } else {
      loadServerConfig();
    }

    // Unify existing text chat (#c-send / Enter / #c-reset) with voice AI backend
    const cSend = $('c-send');
    const cIn = $('c-in');
    const cReset = $('c-reset');
    if (cSend && cIn) {
      const unifiedSend = (ev) => {
        if (!getToken()) return;
        const val = cIn.value.trim();
        if (!val) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        cIn.value = '';
        unlockAudio();
        handleCitizenUtterance(val, { speakReply: !V.muted, autoListenAfter: false });
      };
      cSend.addEventListener('click', unifiedSend, true);
      cIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') unifiedSend(ev); }, true);
    }
    if (cReset) {
      cReset.addEventListener('click', (ev) => {
        if (!getToken()) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        resetSession(false);
      }, true);
    }

    if (hasTTS() && window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = () => {};
    }

    window.CivicSetuVoice = {
      start: startVoiceSession,
      stop: () => { V.active = false; stopListening(); stopSpeaking(); },
      reset: resetSession,
      sendMessage: (text, opts) => {
        unlockAudio();
        V.active = Boolean(opts && opts.autoListenAfter);
        return handleCitizenUtterance(text, opts || { speakReply: true, autoListenAfter: false });
      },
      executeToolAction,
      setLanguage,
      speak: speakText,
      getState: () => ({
        state: V.state,
        language: V.language,
        stage: V.stage,
        draft: V.draft,
        inputMode: V.activeInputMode,
        hasReceipt: Boolean(V.lastReceipt),
        lastActionLabel: V.lastActionLabel
      })
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
