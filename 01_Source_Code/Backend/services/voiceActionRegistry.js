/**
 * CivicSetu Central Allowlisted AI Tool & Action Registry
 *
 * Used by BOTH:
 *  1. Gemini native function calling (tools.functionDeclarations)
 *  2. Strict server-side authorization before ANY action executes
 *
 * Security Guarantees:
 *  - Static allowlist only — unknown tools are rejected and audited.
 *  - Every tool validates req.user.role on the server (never trusts client claims).
 *  - No arbitrary JavaScript, SQL, shell commands, URLs, or credentials allowed.
 *  - Personal complaint reads are scoped strictly by authenticated ownership.
 *  - Complaint submission ALWAYS requires explicit confirmation + real POST /api/complaints.
 */

const VALID_VIEWS = new Set([
  'home', 'assistant', 'overview', 'pulse', 'map',
  'register', 'tracking', 'settings', 'command', 'trust', 'depts', 'ledger'
]);

const VALID_DEPARTMENTS = new Set([
  'Electricity & Streetlights',
  'Water Supply',
  'Roads & Infrastructure',
  'Sanitation & Waste'
]);

const ACTION_REGISTRY = Object.freeze({
  navigate_home: {
    id: 'navigate_home',
    view: 'home',
    requiresAuth: false,
    allowedRoles: ['citizen'],
    category: 'navigation',
    description: 'Navigate the citizen back to the CivicSetu homepage.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  go_back: {
    id: 'go_back',
    view: null,
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'navigation',
    description: 'Go back to the previous page the user was viewing (using conversation viewHistory).',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_citizen_dashboard: {
    id: 'open_citizen_dashboard',
    view: 'overview',
    requiresAuth: true,
    allowedRoles: ['citizen', 'senior'],
    category: 'navigation',
    description: 'Open the Overview / Citizen Dashboard showing summary counts and recent activity.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_civic_map: {
    id: 'open_civic_map',
    view: 'map',
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'navigation',
    description: 'Open the Nanded Civic Map showing municipal complaints and area hotspots.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_complaint_registration: {
    id: 'open_complaint_registration',
    view: 'register',
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'navigation',
    description: 'Open the existing complaint registration form on the homepage (can also pre-fill validated fields).',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Optional short complaint title to pre-fill.' },
        description: { type: 'STRING', description: 'Optional complaint description to pre-fill.' },
        category: { type: 'STRING', description: 'Optional CivicSetu complaint category.' },
        ward: { type: 'STRING', description: 'Optional exact Nanded ward string.' }
      }
    }
  },
  start_guided_complaint_registration: {
    id: 'start_guided_complaint_registration',
    view: 'assistant',
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'registration',
    description: 'Start or restart a fresh guided voice/chat complaint registration (e.g., when citizen wants to file a new or another complaint).',
    parameters: {
      type: 'OBJECT',
      properties: {
        resetDraft: { type: 'BOOLEAN', description: 'True when starting another fresh complaint.' }
      }
    }
  },
  open_complaint_tracking: {
    id: 'open_complaint_tracking',
    view: 'tracking',
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'navigation',
    description: 'Open the Complaint Tracking screen, optionally focused on a specific complaint ID.',
    parameters: {
      type: 'OBJECT',
      properties: {
        complaintId: { type: 'STRING', description: 'Optional complaint ID like CIV-2026-000001.' }
      }
    }
  },
  open_my_complaints: {
    id: 'open_my_complaints',
    view: 'tracking',
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'navigation',
    description: 'Open the citizen\'s complaints list in Tracking (shows only the signed-in citizen\'s complaints).',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_notifications: {
    id: 'open_notifications',
    view: null,
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'navigation',
    description: 'Open the authenticated user\'s alerts and notifications panel.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_profile: {
    id: 'open_profile',
    view: 'settings',
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'navigation',
    description: 'Open the user\'s profile section.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_account_settings: {
    id: 'open_account_settings',
    view: 'settings',
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'navigation',
    description: 'Open account settings (language, larger text, animations, logged-in devices).',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_evidence_upload: {
    id: 'open_evidence_upload',
    view: 'home',
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'navigation',
    description: 'Open the camera and gallery photo evidence upload sheet on the homepage.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  open_resolution_upload: {
    id: 'open_resolution_upload',
    view: 'command',
    requiresAuth: true,
    allowedRoles: ['officer', 'senior'],
    category: 'staff',
    description: 'Open the officer proof-of-resolution upload area (authorized staff only).',
    parameters: { type: 'OBJECT', properties: {} }
  },
  get_my_complaints: {
    id: 'get_my_complaints',
    view: 'tracking',
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'data_read',
    serverDataTool: true,
    description: 'Fetch the signed-in citizen\'s own registered complaints from the authenticated backend database.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  get_complaint_status: {
    id: 'get_complaint_status',
    view: 'tracking',
    requiresAuth: true,
    allowedRoles: ['citizen', 'officer', 'senior'],
    category: 'data_read',
    serverDataTool: true,
    description: 'Fetch the real status of a specific complaint (or the user\'s latest complaint) from the backend database.',
    parameters: {
      type: 'OBJECT',
      properties: {
        complaintId: { type: 'STRING', description: 'Optional complaint ID like CIV-2026-000001.' }
      }
    }
  },
  update_complaint_draft: {
    id: 'update_complaint_draft',
    view: null,
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'registration',
    description: 'Save or update validated details collected for the citizen\'s current complaint draft. Call whenever the citizen provides issue details, location, duration, or corrections.',
    parameters: {
      type: 'OBJECT',
      properties: {
        department: {
          type: 'STRING',
          description: 'One of: "Electricity & Streetlights", "Water Supply", "Roads & Infrastructure", "Sanitation & Waste".'
        },
        category: { type: 'STRING', description: 'Specific CivicSetu complaint category.' },
        categoryKey: { type: 'STRING', description: 'One of: electricity, water, roads, sanitation, drainage.' },
        ward: { type: 'STRING', description: 'Exact Nanded ward string from the official list.' },
        locationDetail: { type: 'STRING', description: 'Landmark or street detail spoken by the citizen.' },
        summary: { type: 'STRING', description: 'Short natural summary of the civic issue.' },
        description: { type: 'STRING', description: 'Detailed description preserving the citizen\'s issue facts.' },
        priority: { type: 'STRING', description: 'One of: Critical, High, Medium, Low.' },
        duration: { type: 'STRING', description: 'How long the problem has been occurring.' },
        safetyRisk: { type: 'BOOLEAN', description: 'True if immediate hazard like sparking wire, burst main, open manhole.' },
        readyForConfirmation: { type: 'BOOLEAN', description: 'Set true ONLY when issue, department, and ward are all known and you are reading the summary aloud for confirmation.' },
        fillForm: { type: 'BOOLEAN', description: 'Set true if the citizen wants to review/edit in the homepage form.' }
      }
    }
  },
  request_complaint_submission: {
    id: 'request_complaint_submission',
    view: null,
    requiresAuth: true,
    allowedRoles: ['citizen'],
    category: 'submission',
    requiresConfirmation: true,
    description: 'Submit the drafted complaint through the real backend API ONLY AFTER reading the complete summary aloud and receiving explicit verbal confirmation (e.g. Yes, हो, हाँ) from the citizen.',
    parameters: { type: 'OBJECT', properties: {} }
  }
});

// Keep backwards-compatible alias mapping for any older callers
const ACTION_ALIASES = Object.freeze({
  open_home: 'navigate_home',
  show_my_complaints: 'get_my_complaints',
  start_guided_registration: 'start_guided_complaint_registration'
});

const ALLOWED_ACTION_IDS = Object.freeze(Object.keys(ACTION_REGISTRY));

function sanitizeComplaintId(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (/^CIV-\d{4}-\d{4,8}$/.test(s)) return s;
  if (/^CT-\d{1,6}$/.test(s)) return s;
  return null;
}

function sanitizeSafeView(raw) {
  const v = String(raw || '').trim().toLowerCase();
  return VALID_VIEWS.has(v) ? v : null;
}

function sanitizeShortText(raw, max = 200) {
  return String(raw ?? '').replace(/</g, '‹').replace(/>/g, '›').trim().slice(0, max);
}

/**
 * Generates native Gemini functionDeclarations scoped strictly to the authenticated user's role.
 */
function getGeminiFunctionDeclarations(userRole = 'citizen') {
  const role = ['citizen', 'officer', 'senior'].includes(userRole) ? userRole : 'citizen';
  return ALLOWED_ACTION_IDS
    .map((id) => ACTION_REGISTRY[id])
    .filter((def) => def.allowedRoles.includes(role))
    .map((def) => ({
      name: def.id,
      description: def.description,
      parameters: def.parameters
    }));
}

/**
 * Strictly validates an action ID & parameters against the allowlist and authenticated user role.
 */
function authorizeAction(rawActionId, user, params = {}) {
  const mappedId = ACTION_ALIASES[rawActionId] || rawActionId;
  const def = ACTION_REGISTRY[mappedId];
  if (!def) {
    return { allowed: false, reason: 'UNKNOWN_ACTION', error: 'Requested action is not in the CivicSetu allowlist.' };
  }
  if (def.requiresAuth && !user) {
    return { allowed: false, reason: 'UNAUTHENTICATED', error: 'Please sign in first to perform this action.' };
  }
  if (user && !def.allowedRoles.includes(user.role)) {
    return { allowed: false, reason: 'FORBIDDEN_ROLE', error: 'Your account role is not authorized for this action.' };
  }

  const safeParams = {};
  const p = params && typeof params === 'object' ? params : {};

  if (p.complaintId) {
    const cid = sanitizeComplaintId(p.complaintId);
    if (cid) safeParams.complaintId = cid;
  }
  if (def.id === 'go_back' && p.targetView) {
    const tv = sanitizeSafeView(p.targetView);
    if (tv) safeParams.targetView = tv;
  }
  if (def.id === 'open_complaint_registration') {
    if (p.title) safeParams.title = sanitizeShortText(p.title, 120);
    if (p.description) safeParams.description = sanitizeShortText(p.description, 1000);
    if (p.category) safeParams.category = sanitizeShortText(p.category, 80);
    if (p.ward) safeParams.ward = sanitizeShortText(p.ward, 140);
  }
  if (def.id === 'start_guided_complaint_registration') {
    safeParams.resetDraft = Boolean(p.resetDraft);
  }
  if (def.id === 'update_complaint_draft') {
    if (p.department && VALID_DEPARTMENTS.has(p.department)) safeParams.department = p.department;
    if (p.category) safeParams.category = sanitizeShortText(p.category, 80);
    if (p.categoryKey && ['electricity', 'water', 'roads', 'sanitation', 'drainage'].includes(p.categoryKey)) safeParams.categoryKey = p.categoryKey;
    if (p.ward) safeParams.ward = sanitizeShortText(p.ward, 140);
    if (p.locationDetail) safeParams.locationDetail = sanitizeShortText(p.locationDetail, 120);
    if (p.summary) safeParams.summary = sanitizeShortText(p.summary, 200);
    if (p.description) safeParams.description = sanitizeShortText(p.description, 1500);
    if (p.priority && ['Critical', 'High', 'Medium', 'Low'].includes(p.priority)) safeParams.priority = p.priority;
    if (p.duration) safeParams.duration = sanitizeShortText(p.duration, 80);
    if (p.safetyRisk !== undefined) safeParams.safetyRisk = Boolean(p.safetyRisk);
    if (p.readyForConfirmation !== undefined) safeParams.readyForConfirmation = Boolean(p.readyForConfirmation);
    if (p.fillForm !== undefined) safeParams.fillForm = Boolean(p.fillForm);
  }

  return {
    allowed: true,
    action: {
      name: def.id,
      view: def.view,
      category: def.category,
      serverDataTool: Boolean(def.serverDataTool),
      params: safeParams
    }
  };
}

/**
 * Lightweight fallback intent matcher used ONLY when GEMINI_API_KEY is not configured
 * or the Gemini API is unreachable. Never overrides Gemini when Gemini succeeds.
 */
function detectFallbackIntent(text, context = {}) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  const idMatch = raw.match(/\b(CIV-\d{4}-\d{4,8}|CT-\d{1,6})\b/i);
  const complaintId = idMatch ? idMatch[1].toUpperCase() : null;

  // Go back (context-aware!)
  if (/^\s*(go\s*back|back|previous\s*page|take\s*me\s*back|return)\s*[.!?]*$/i.test(raw) || /(मागे\s*जा|मागील\s*पान|पीछे\s*जाओ|पिछला\s*पेज)/i.test(raw)) {
    return { actionId: 'go_back', params: {} };
  }

  // Register another complaint (context-aware follow-up!)
  if (/\b(another\s+(one|complaint)|one\s+more\s+complaint|file\s+another|register\s+another|new\s+complaint|want\s+to\s+(file|register|make|lodge|submit)\s+(a\s+)?complaint|takrar\s+karaychi|shikayat\s+darj)\b|(आणखी\s*एक\s*तक्रार|दुसरी\s*तक्रार|मला\s*तक्रार\s*(करायची|नोंदवायची)\s*आहे|नवीन\s*तक्रार|एक\s*और\s*शिकायत|दूसरी\s*शिकायत|मुझे\s*शिकायत\s*(करनी|दर्ज\s*करानी)\s*है|नई\s*शिकायत)/i.test(raw)) {
    return { actionId: 'start_guided_complaint_registration', params: { resetDraft: true } };
  }

  // Resolution proof upload (staff-only — detected so server can politely deny citizens)
  if (/\b(resolution\s+proof|upload\s+resolution|proof\s+of\s+resolution|command\s+center|after\s+repair\s+photo)\b|(निराकरण\s*पुरावा|समाधान\s*सबूत|अधिकारी\s*कमांड)/i.test(raw)) {
    return { actionId: 'open_resolution_upload', params: {} };
  }

  // Evidence / photo upload
  if (/\b(upload\s+(a\s+)?(photo|image|picture|evidence|proof)|attach\s+(a\s+)?photo|add\s+(a\s+)?photo|open\s+camera|take\s+(a\s+)?photo)\b|(फोटो\s*(अपलोड|जोडा|काढा|लें|खींचें|डाल)|पुरावा\s*(अपलोड|जोडा)|सबूत\s*अपलोड|कॅमेरा\s*उघडा|कैमरा\s*खोलो)/i.test(raw)) {
    return { actionId: 'open_evidence_upload', params: {} };
  }

  // Civic Map (flexible natural phrasing)
  if (/\b(map|naksha|nakasha|see\s+my\s+area|area\s+issues|hotspots?|show\s+area)\b|(नकाशा|नक्शा)/i.test(raw)) {
    return { actionId: 'open_civic_map', params: {} };
  }

  // My complaints (broad natural phrasing: old complaints, previous complaints, complaint list)
  if (!complaintId && /\b(my\s+(old|past|previous|all|submitted|registered)?\s*complaints?|complaint\s+list|complaints?\s+i\s+(filed|made|submitted|registered)|how\s+many\s+complaints?)\b|(माझ्या\s*(सर्व|जुन्या|आधीच्या)?\s*तक्रारी|मेरी\s*(सभी|पुरानी|पिछली)?\s*शिकायतें)/i.test(raw)) {
    return { actionId: 'get_my_complaints', params: {} };
  }

  // Complaint status / tracking
  if (complaintId || /\b(status|track|tracking|where\s+is\s+my|progress\s+of|update\s+on\s+my)\b|(कुठपर्यंत\s*आली|कहाँ\s*तक\s*पहुँची|तक्रार\s*स्थिती|शिकायत\s*स्थिति|ट्रॅक|ट्रैक|मागोवा)/i.test(raw)) {
    return { actionId: 'get_complaint_status', params: complaintId ? { complaintId } : {} };
  }

  // Notifications
  if (/\b(notification|notifications|alerts|bell|updates?|where.*notifications?)\b|(सूचना|अॅलर्ट|अलर्ट|नोटिफिकेशन)/i.test(raw)) {
    return { actionId: 'open_notifications', params: {} };
  }

  // Profile vs Account Settings
  if (/\b(my\s+profile|open\s+profile|profile\s+page|profile)\b|(प्रोफाईल|प्रोफाइल)/i.test(raw)) {
    return { actionId: 'open_profile', params: {} };
  }
  if (/\b(settings|account\s+settings|my\s+account|preferences|devices)\b|(सेटिंग|खाते)/i.test(raw)) {
    return { actionId: 'open_account_settings', params: {} };
  }

  // Citizen Dashboard / Overview
  if (/\b(dashboard|overview|summary\s+page)\b|(डॅशबोर्ड|डैशबोर्ड|आढावा|सारांश)/i.test(raw)) {
    return { actionId: 'open_citizen_dashboard', params: {} };
  }

  // Homepage
  if (/\b(home|homepage|home\s+page|main\s+page|main\s+screen)\b|(होम\s*पेज|मुख्य\s*पृष्ठ|होमपेज)/i.test(raw)) {
    return { actionId: 'navigate_home', params: {} };
  }

  // Complaint form explicitly
  if (/\b(complaint\s+form|registration\s+form|registration\s+page)\b|(तक्रार\s*फॉर्म|शिकायत\s*फॉर्म)/i.test(raw)) {
    return { actionId: 'open_complaint_registration', params: {} };
  }

  return null;
}

function buildActionPromptList() {
  return ALLOWED_ACTION_IDS.map((id) => {
    const a = ACTION_REGISTRY[id];
    return `- "${id}" (roles: ${a.allowedRoles.join('/')}): ${a.description}`;
  }).join('\n');
}

module.exports = {
  ACTION_REGISTRY,
  ACTION_ALIASES,
  ALLOWED_ACTION_IDS,
  VALID_VIEWS,
  VALID_DEPARTMENTS,
  sanitizeComplaintId,
  sanitizeSafeView,
  getGeminiFunctionDeclarations,
  authorizeAction,
  detectFallbackIntent,
  detectNavigationIntent: detectFallbackIntent,
  buildActionPromptList
};
