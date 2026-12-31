/**
 * CivicSetu Voice-to-Voice Conversational Agent Routes
 *
 * Security & Reliability:
 *  - All endpoints require a valid authenticated session.
 *  - Rate-limited per authenticated user to protect AI quota.
 *  - API keys (GEMINI_API_KEY) remain strictly on the server.
 *  - Multi-turn Gemini function calling runs inside voiceAssistant.js with
 *    strict allowlist authorization (voiceActionRegistry.js).
 *  - Complaint submission NEVER happens here; frontend calls POST /api/complaints
 *    ONLY after explicit verbal confirmation.
 */

const guard = require('../protect');
const sec = require('../security');
const promptGuard = require('../services/promptGuard');
const voiceAssistant = require('../services/voiceAssistant');
const actionRegistry = require('../services/voiceActionRegistry');

function attachVoiceRoutes(app, pool, { auth, handleDbError }) {
  const voiceChatLimiter = guard.rate(
    Number(process.env.VOICE_TURNS_PER_MINUTE) || 40,
    60 * 1000,
    (req) => `voice-chat:${req.user ? req.user.id : req.ip}`
  );
  const voiceSttLimiter = guard.rate(
    Number(process.env.VOICE_STT_PER_MINUTE) || 30,
    60 * 1000,
    (req) => `voice-stt:${req.user ? req.user.id : req.ip}`
  );
  const voiceTtsLimiter = guard.rate(
    Number(process.env.VOICE_TTS_PER_MINUTE) || 45,
    60 * 1000,
    (req) => `voice-tts:${req.user ? req.user.id : req.ip}`
  );

  // Capabilities, allowed tools & missing config variable names (no secret values!)
  app.get('/api/voice/config', auth(), (req, res) => {
    const llmConfigured = Boolean(process.env.GEMINI_API_KEY);
    const serverSttConfigured = llmConfigured && process.env.VOICE_STT_ENABLED !== 'false';
    const serverTtsConfigured = llmConfigured && process.env.VOICE_TTS_ENABLED !== 'false';
    const missingConfig = [];
    if (!process.env.GEMINI_API_KEY) missingConfig.push('GEMINI_API_KEY');
    if (!process.env.DATABASE_URL) missingConfig.push('DATABASE_URL');
    if (!process.env.SUPABASE_URL) missingConfig.push('SUPABASE_URL');
    if (!process.env.SUPABASE_ANON_KEY && !process.env.SUPABASE_PUBLISHABLE_KEY) {
      missingConfig.push('SUPABASE_ANON_KEY');
    }

    const allowedActions = actionRegistry.ALLOWED_ACTION_IDS.filter((id) =>
      actionRegistry.ACTION_REGISTRY[id].allowedRoles.includes(req.user.role)
    );

    return res.json({
      ok: true,
      supportedLanguages: [
        { code: 'mr-IN', label: 'मराठी', englishLabel: 'Marathi' },
        { code: 'hi-IN', label: 'हिन्दी', englishLabel: 'Hindi' },
        { code: 'en-IN', label: 'English', englishLabel: 'English' }
      ],
      llmConfigured,
      serverSttConfigured,
      serverTtsConfigured,
      missingConfig,
      allowedActions,
      dynamicGreeting: llmConfigured
    });
  });

  // Dynamic LLM-generated greeting (never a static prerecorded sentence!)
  app.post('/api/voice/greet', auth(), voiceChatLimiter, async (req, res) => {
    try {
      const lang = voiceAssistant.normalizeLang(req.body?.language || 'mr-IN');
      const currentView = req.body?.currentView || 'assistant';
      const out = await voiceAssistant.generateDynamicGreeting({
        language: lang,
        user: req.user,
        currentView
      });
      if (!out.ok) {
        return res.status(503).json({ ok: false, engine: out.engine, error: out.error });
      }
      return res.json(out);
    } catch (err) {
      return handleDbError(res, err, 'Could not generate greeting.');
    }
  });

  // Server-side Speech-to-Text (Gemini multimodal audio — Marathi/Hindi/English)
  app.post('/api/voice/stt', auth(), voiceSttLimiter, async (req, res) => {
    try {
      const body = req.body || {};
      const out = await voiceAssistant.transcribeAudioWithGemini(
        body.audioBase64,
        body.mimeType,
        body.language
      );
      if (!out.ok) {
        const status = out.reason === 'MISSING_API_KEY' || out.reason === 'STT_DISABLED'
          ? 200
          : (out.reason === 'INVALID_AUDIO' || out.reason === 'INVALID_MIME' || out.reason === 'AUDIO_TOO_LARGE' ? 400 : 502);
        return res.status(status).json({
          ok: false,
          reason: out.reason,
          error: out.error,
          fallback: out.reason === 'MISSING_API_KEY' || out.reason === 'STT_DISABLED' ? 'browser' : null
        });
      }
      return res.json({ ok: true, transcript: out.transcript, language: out.language });
    } catch (err) {
      return handleDbError(res, err, 'Could not transcribe voice input.');
    }
  });

  // Authenticated citizen's own complaints (strict ownership scope)
  app.get('/api/voice/my-complaints', auth('citizen'), voiceChatLimiter, async (req, res) => {
    try {
      const rows = await voiceAssistant.queryAuthorizedComplaints(pool, req.user, null);
      return res.json({ ok: true, complaints: rows });
    } catch (err) {
      return handleDbError(res, err, 'Could not load your complaints.');
    }
  });

  // Natural conversational agent endpoint with context-aware Gemini function calling
  app.post('/api/voice/chat', auth(), voiceChatLimiter, async (req, res) => {
    try {
      const body = req.body || {};
      const result = await voiceAssistant.processVoiceTurn({
        message: body.message,
        altTranscripts: Array.isArray(body.altTranscripts) ? body.altTranscripts.slice(0, 3) : [],
        language: body.language,
        langLocked: body.langLocked,
        stage: body.stage,
        draft: body.draft,
        history: body.history,
        currentView: body.currentView,
        previousView: body.previousView,
        viewHistory: body.viewHistory,
        user: req.user, // Verified server-side user object
        pool,
        // Smuggled privilege keys checked by promptGuard
        role: body.role,
        isAdmin: body.isAdmin,
        adminAccess: body.adminAccess,
        autoClose: body.autoClose,
        bypassAuth: body.bypassAuth,
        overridePolicy: body.overridePolicy,
        grantPermissions: body.grantPermissions
      });

      if (result.action === 'SUBMIT_COMPLAINT' && req.user.role !== 'citizen') {
        result.action = 'NONE';
        result.stage = 'collect_issue';
        result.reply = 'Only registered citizens can submit complaints.';
      }

      if (((result.security && result.security.flagged) || result.unauthorizedToolAttempt) && pool) {
        promptGuard.recordSecurityEvent(pool, {
          complaintId: null,
          sourceChannel: 'voice_assistant',
          threatTypes: result.security && result.security.threatTypes && result.security.threatTypes.length
            ? result.security.threatTypes
            : ['UNAUTHORIZED_ACTION'],
          blockedActions: result.security && result.security.blockedActions && result.security.blockedActions.length
            ? result.security.blockedActions
            : ['Blocked unauthorized website action request from AI agent'],
          reason: (result.security && result.security.reason) || 'Role check blocked requested tool action.',
          processingOutcome: (result.security && result.security.processingOutcome) || 'Action blocked; state unchanged.',
          actorMasked: promptGuard.maskActor(req.user, false)
        }).catch(() => {});
      }

      if (!result.ok) {
        return res.status(503).json({
          ok: false,
          engine: result.engine || 'llm_unavailable',
          error: result.error || result.reply,
          reply: result.reply,
          llmConfigured: Boolean(result.llmConfigured)
        });
      }

      return res.json({
        ok: true,
        reply: result.reply,
        originalTranscript: result.originalTranscript || body.message,
        language: result.language,
        langLocked: result.langLocked,
        stage: result.stage,
        draft: result.draft,
        action: result.action,
        toolAction: result.toolAction || null,
        toolActions: result.toolActions || [],
        statusSummary: result.statusSummary || null,
        summaryCard: result.summaryCard || null,
        offTopic: Boolean(result.offTopic),
        securityFlagged: Boolean(result.security && result.security.flagged),
        engine: result.engine,
        llmConfigured: Boolean(result.llmConfigured)
      });
    } catch (err) {
      return handleDbError(res, err, 'Voice assistant could not process your message. Please try again.');
    }
  });

  // Format an already-registered real complaint ID into clear spoken audio text
  app.post('/api/voice/receipt-text', auth('citizen'), voiceChatLimiter, (req, res) => {
    const id = sec.text(req.body?.complaintId || '', 40).toUpperCase();
    const lang = voiceAssistant.normalizeLang(req.body?.language || 'en-IN');
    if (!/^CIV-\d{4}-\d{4,8}$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Valid complaint ID is required.' });
    }
    const spokenId = voiceAssistant.formatComplaintIdForSpeech(id);
    const dept = sec.text(req.body?.department || '', 80);
    let text;
    if (lang === 'mr-IN') {
      text = `तुमची तक्रार यशस्वीरित्या नोंदवली गेली आहे. तुमचा तक्रार क्रमांक आहे: ${spokenId}. पुन्हा सांगते: ${spokenId}.${dept ? ' विभाग: ' + dept + '.' : ''} कृपया हा क्रमांक जपून ठेवा.`;
    } else if (lang === 'hi-IN') {
      text = `आपकी शिकायत सफलतापूर्वक दर्ज हो गई है। आपका शिकायत नंबर है: ${spokenId}। दोहराती हूँ: ${spokenId}।${dept ? ' विभाग: ' + dept + '।' : ''} कृपया यह नंबर संभालकर रखें।`;
    } else {
      text = `Your complaint has been registered successfully. Your complaint ID is: ${spokenId}. I repeat: ${spokenId}.${dept ? ' Department: ' + dept + '.' : ''} Please save this ID for tracking.`;
    }
    return res.json({ ok: true, complaintId: id, spokenId, text });
  });

  // Optional server-side TTS
  app.post('/api/voice/tts', auth(), voiceTtsLimiter, async (req, res) => {
    const text = sec.text(req.body?.text || '', 600);
    const lang = voiceAssistant.normalizeLang(req.body?.language || 'en-IN');
    if (!text) return res.status(400).json({ ok: false, error: 'Text is required.' });
    const out = await voiceAssistant.synthesizeSpeechWithGemini(text, lang, {
      preferredModel: req.body?.preferredModel || ''
    });
    if (!out.ok) return res.status(200).json({ ok: false, fallback: 'browser' });
    res.set({
      'Content-Type': out.mimeType || 'audio/wav',
      'Cache-Control': 'private, no-store',
      'X-Voice-Model': out.model || '',
      'X-Voice-Name': out.voiceName || 'Aoede'
    });
    return res.end(out.audio);
  });
}

module.exports = { attachVoiceRoutes, formatStatusSpeech: voiceAssistant.formatStatusSpeech };
