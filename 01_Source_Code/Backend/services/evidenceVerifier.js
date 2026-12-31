/**
 * CivicSetu — Extension 04: Field Verification & Anti-Spoofing Engine
 *
 * Principles (non-negotiable):
 *  - Original uploaded evidence is NEVER altered or deleted.
 *  - A missing timestamp alone NEVER proves fraud.
 *  - Image similarity alone NEVER proves cheating.
 *  - AI NEVER declares an officer guilty; suspicious evidence is referred to a human reviewer.
 *  - Outputs:
 *      GREEN  -> Evidence appears consistent.
 *      YELLOW -> Evidence is unclear or incomplete (human review advised).
 *      RED    -> Significant inconsistencies detected (mandatory human review).
 */

const crypto = require('crypto');

function parseDataUrl(url) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(url || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  return { mimeType: m[1].toLowerCase(), buffer: buf };
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Lightweight 64-bin byte-histogram + chunk signature fingerprint for pure-Node
 * similarity estimation (works without native canvas/sharp dependencies on Render).
 */
function computeFingerprint(buf) {
  const bins = new Array(64).fill(0);
  const step = Math.max(1, Math.floor(buf.length / 4096));
  let total = 0;
  for (let i = 0; i < buf.length; i += step) {
    bins[buf[i] >> 2]++;
    total++;
  }
  const hist = bins.map((v) => (total ? v / total : 0));
  // Combine with 16 positional chunk averages so different photos with uniform byte spread stay distinct
  const segs = new Array(16).fill(0);
  const segLen = Math.max(1, Math.floor(buf.length / 16));
  for (let s = 0; s < 16; s++) {
    let sum = 0, cnt = 0;
    const end = Math.min(buf.length, (s + 1) * segLen);
    for (let i = s * segLen; i < end; i++) { sum += buf[i]; cnt++; }
    segs[s] = cnt ? (sum / cnt) / 255 : 0;
  }
  const norm = [...hist, ...segs];
  const hex = segs
    .map((v) => Math.min(255, Math.round(v * 255)).toString(16).padStart(2, '0'))
    .join('');
  return { norm, hex };
}

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    ma += a[i] * a[i];
    mb += b[i] * b[i];
  }
  if (!ma || !mb) return 0;
  return Number(((dot / (Math.sqrt(ma) * Math.sqrt(mb))) * 100).toFixed(2));
}

/**
 * Parse basic PNG or JPEG pixel dimensions directly from binary header.
 */
function extractDimensions(buf, mimeType) {
  try {
    if (mimeType === 'image/png' && buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mimeType === 'image/jpeg' && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let off = 2;
      while (off + 9 < buf.length) {
        if (buf[off] !== 0xff) break;
        const marker = buf[off + 1];
        const len = buf.readUInt16BE(off + 2);
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
        }
        if (len < 2) break;
        off += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function haversineMeters(a, b) {
  if (!a || !b) return null;
  const lat1 = Number(a.lat), lng1 = Number(a.lng);
  const lat2 = Number(b.lat), lng2 = Number(b.lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s))).toFixed(1));
}

function analyzePhotoMetadata(photo) {
  const parsed = parseDataUrl(photo && photo.url);
  if (!parsed) {
    return {
      valid: false,
      sha256: photo && photo.hash ? String(photo.hash) : null,
      byteLength: 0,
      mimeType: null,
      dimensions: null,
      fingerprint: null,
      capturedAt: photo && photo.capturedAt ? new Date(photo.capturedAt) : null,
      gps: photo && photo.gps ? photo.gps : null
    };
  }
  return {
    valid: true,
    sha256: sha256Hex(parsed.buffer),
    byteLength: parsed.buffer.length,
    mimeType: parsed.mimeType,
    dimensions: extractDimensions(parsed.buffer, parsed.mimeType),
    fingerprint: computeFingerprint(parsed.buffer),
    capturedAt: photo && photo.capturedAt && !Number.isNaN(new Date(photo.capturedAt).getTime())
      ? new Date(photo.capturedAt) : null,
    gps: photo && photo.gps && Number.isFinite(Number(photo.gps.lat)) && Number.isFinite(Number(photo.gps.lng))
      ? { lat: Number(photo.gps.lat), lng: Number(photo.gps.lng) } : null
  };
}

/**
 * Pure analytical comparison engine (usable standalone in unit tests and DB-backed verification).
 */
function evaluateEvidence({ ticket, beforePhotos = [], afterPhotos = [], priorTicketHashes = [], submittedAt = null, note = '', resolutionGps = null }) {
  const findings = [];
  const beforeMeta = beforePhotos.map(analyzePhotoMetadata).filter((p) => p.sha256);
  const afterMeta = afterPhotos.map(analyzePhotoMetadata).filter((p) => p.sha256);

  const beforeShaSet = new Set(beforeMeta.map((p) => p.sha256));
  let reusedFromTicketId = null;
  let exactReuseSelf = false;
  let exactReuseOther = false;
  let maxSimilarity = 0;
  let cropSuspected = false;

  // 1. Check exact SHA-256 reuse against before-photos AND other complaints in DB
  for (const a of afterMeta) {
    if (beforeShaSet.has(a.sha256)) {
      exactReuseSelf = true;
      reusedFromTicketId = ticket.complaint_id || ticket.id;
      findings.push({
        code: 'REUSED_BEFORE_PHOTO',
        severity: 'high',
        message: 'Resolution photograph matches the original complaint photograph byte-for-byte (SHA-256 identical). Human review required.'
      });
    }
    const prior = priorTicketHashes.find((h) => h.sha256_hash === a.sha256 && h.ticket_id !== ticket.id);
    if (prior) {
      exactReuseOther = true;
      reusedFromTicketId = prior.ticket_id;
      findings.push({
        code: 'REUSED_CROSS_COMPLAINT_PHOTO',
        severity: 'high',
        message: `Resolution photograph matches a photo already submitted on another complaint (${prior.ticket_id}). Refer to human reviewer — do not assume intent automatically.`
      });
    }
  }

  // 2. Compare visual byte-distribution similarity & aspect ratio (crop/modification hint)
  for (const a of afterMeta) {
    for (const b of beforeMeta) {
      if (a.fingerprint && b.fingerprint) {
        const sim = cosineSimilarity(a.fingerprint.norm, b.fingerprint.norm);
        if (sim > maxSimilarity) maxSimilarity = sim;
      }
      if (a.dimensions && b.dimensions && b.dimensions.width > 0 && b.dimensions.height > 0 && a.dimensions.height > 0) {
        const rBefore = b.dimensions.width / b.dimensions.height;
        const rAfter = a.dimensions.width / a.dimensions.height;
        const ratioShift = Math.abs(rBefore - rAfter) / Math.max(rBefore, rAfter);
        const areaDrop = (a.dimensions.width * a.dimensions.height) < (b.dimensions.width * b.dimensions.height * 0.25);
        if (ratioShift > 0.45 && areaDrop) {
          cropSuspected = true;
          findings.push({
            code: 'POSSIBLE_CROP_OR_RESIZE',
            severity: 'medium',
            message: 'Resolution photo has noticeably different aspect ratio and much smaller pixel area compared with original photo. May be cropped — needs human look.'
          });
        }
      }
    }
  }

  if (!exactReuseSelf && !exactReuseOther && maxSimilarity >= 98.5 && afterMeta.length && beforeMeta.length) {
    findings.push({
      code: 'HIGH_SIMILARITY_HINT',
      severity: 'medium',
      message: `High image similarity (${maxSimilarity}%) between before and after photos. Similarity alone does not prove misuse; reviewer should confirm repair visibility.`
    });
  }

  // 3. Check GPS consistency (Haversine distance)
  const origGps = ticket && ticket.gps && Number.isFinite(Number(ticket.gps.lat)) && Number.isFinite(Number(ticket.gps.lng))
    ? { lat: Number(ticket.gps.lat), lng: Number(ticket.gps.lng) }
    : (beforeMeta.find((m) => m.gps)?.gps || null);
  const resGps = resolutionGps && Number.isFinite(Number(resolutionGps.lat)) && Number.isFinite(Number(resolutionGps.lng))
    ? { lat: Number(resolutionGps.lat), lng: Number(resolutionGps.lng) }
    : (afterMeta.find((m) => m.gps)?.gps || null);

  let gpsDistanceMeters = null;
  let gpsStatus = 'missing';
  if (origGps && resGps) {
    gpsDistanceMeters = haversineMeters(origGps, resGps);
    if (gpsDistanceMeters <= 150) {
      gpsStatus = 'consistent';
    } else if (gpsDistanceMeters <= 500) {
      gpsStatus = 'unclear';
      findings.push({
        code: 'GPS_DRIFT_MODERATE',
        severity: 'medium',
        message: `Resolution GPS is ${gpsDistanceMeters}m away from original report location (moderate offset — possible GPS inaccuracy or nearby street).`
      });
    } else {
      gpsStatus = 'mismatch';
      findings.push({
        code: 'GPS_MISMATCH',
        severity: 'high',
        message: `Resolution GPS is ${gpsDistanceMeters}m away from original complaint location (>500m). Human reviewer must verify site location.`
      });
    }
  } else {
    findings.push({
      code: 'GPS_MISSING',
      severity: 'low',
      message: 'Location metadata was not available on one or both photos. Missing GPS alone does not indicate misconduct.'
    });
  }

  // 4. Check timestamp sequence (missing timestamp ALONE must NEVER cause RED!)
  const complaintTime = submittedAt
    ? new Date(submittedAt)
    : (ticket.created_at ? new Date(ticket.created_at) : (ticket.created_at_epoch ? new Date(Number(ticket.created_at_epoch) * 1000) : null));
  const afterTime = afterMeta.find((m) => m.capturedAt)?.capturedAt || null;
  let timestampStatus = 'missing';
  if (afterTime && complaintTime && !Number.isNaN(complaintTime.getTime())) {
    if (afterTime.getTime() < complaintTime.getTime() - 5 * 60 * 1000) {
      timestampStatus = 'inconsistent';
      findings.push({
        code: 'TIMESTAMP_BEFORE_COMPLAINT',
        severity: 'high',
        message: 'Resolution photo timestamp is earlier than the original complaint submission time. Referred for human verification.'
      });
    } else {
      timestampStatus = 'consistent';
    }
  } else {
    findings.push({
      code: 'TIMESTAMP_MISSING',
      severity: 'low',
      message: 'Resolution photo timestamp was not embedded. A missing timestamp alone is not evidence of fraud.'
    });
  }

  // 5. Missing after-photo check
  if (!afterMeta.length) {
    findings.push({
      code: 'NO_AFTER_PHOTO',
      severity: 'medium',
      message: 'No resolution photograph was attached (note-only resolution). Mark YELLOW if policy allows officer notes, otherwise request photo proof.'
    });
  }

  // 6. Determine verdict (GREEN / YELLOW / RED) + confidence
  const hasHighIssue = exactReuseSelf || exactReuseOther || gpsStatus === 'mismatch' || timestampStatus === 'inconsistent';
  const hasMediumIssue = cropSuspected || gpsStatus === 'unclear' || !afterMeta.length || (maxSimilarity >= 98.5 && afterMeta.length && beforeMeta.length);

  let verdict = 'GREEN';
  let confidence = 85;
  if (hasHighIssue) {
    verdict = 'RED';
    confidence = exactReuseSelf || exactReuseOther ? 92 : 78;
  } else if (hasMediumIssue || (gpsStatus === 'missing' && timestampStatus === 'missing')) {
    verdict = 'YELLOW';
    confidence = afterMeta.length ? 64 : 52;
  } else {
    verdict = 'GREEN';
    confidence = gpsStatus === 'consistent' && timestampStatus === 'consistent' ? 91 : 79;
  }

  const requiresHumanReview = verdict !== 'GREEN';
  const reviewStatus = requiresHumanReview ? 'pending_review' : 'not_required';

  const summaryMessage =
    verdict === 'GREEN'
      ? 'Evidence appears consistent with the reported grievance.'
      : (verdict === 'YELLOW'
          ? 'Evidence is incomplete or unclear. Referred for quick human review before final closure.'
          : 'Significant evidence inconsistencies detected. Held for human reviewer — AI does not declare fault automatically.');

  return {
    verdict,
    confidence,
    summaryMessage,
    requiresHumanReview,
    reviewStatus,
    reusedFromTicketId,
    gpsDistanceMeters,
    timestampStatus,
    imageSimilarityScore: afterMeta.length && beforeMeta.length ? maxSimilarity : null,
    originalPhotoHashes: beforeMeta.map((m) => m.sha256),
    resolutionPhotoHashes: afterMeta.map((m) => m.sha256),
    checks: {
      exactReuseSelf,
      exactReuseOther,
      cropSuspected,
      gpsStatus,
      timestampStatus,
      hasAfterPhoto: afterMeta.length > 0,
      hasBeforePhoto: beforeMeta.length > 0,
      noteLength: String(note || '').trim().length
    },
    findings,
    afterMeta
  };
}

/**
 * Run evidence verification against DB, store photo fingerprints + verification result,
 * and leave original photos completely untouched.
 */
async function runAndStoreVerification(db, { ticket, afterPhotos = [], actor, note = '', resolutionGps = null }) {
  const beforePhotos = Array.isArray(ticket.proofs) ? ticket.proofs : [];
  const afterMetaPreview = afterPhotos.map(analyzePhotoMetadata).filter((p) => p.sha256);
  const shaList = afterMetaPreview.map((p) => p.sha256);

  let priorHashes = [];
  if (shaList.length) {
    try {
      const r = await db.query(
        `SELECT ticket_id, sha256_hash, photo_kind FROM public.evidence_photo_hashes
          WHERE sha256_hash = ANY($1::text[]) AND ticket_id <> $2
          LIMIT 20`,
        [shaList, ticket.id]
      );
      priorHashes = r.rows || [];
    } catch (_e) {
      priorHashes = [];
    }
  }

  const evalRes = evaluateEvidence({
    ticket,
    beforePhotos,
    afterPhotos,
    priorTicketHashes: priorHashes,
    note,
    resolutionGps
  });

  // Record photo hashes (non-destructive, additive index)
  try {
    for (const m of evalRes.afterMeta) {
      await db.query(
        `INSERT INTO public.evidence_photo_hashes
         (ticket_id, photo_kind, sha256_hash, dhash_hex, byte_length, mime_type, captured_at, gps_lat, gps_lng)
         VALUES ($1, 'after', $2, $3, $4, $5, $6, $7, $8)`,
        [
          ticket.id, m.sha256, m.fingerprint ? m.fingerprint.hex : null, m.byteLength, m.mimeType,
          m.capturedAt, m.gps ? m.gps.lat : null, m.gps ? m.gps.lng : null
        ]
      );
    }
  } catch (_e) {}

  const ins = await db.query(
    `INSERT INTO public.evidence_verification
     (ticket_id, submitted_by_user_id, submitted_by_staff_id, submitted_by_name,
      original_photo_hashes, resolution_photo_hashes, verdict, confidence, checks_json, findings,
      reused_from_ticket_id, gps_distance_meters, timestamp_status, image_similarity_score,
      requires_human_review, review_status)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16)
     RETURNING *`,
    [
      ticket.id,
      actor ? actor.id : null,
      actor ? actor.staff_id : null,
      actor ? actor.name : null,
      JSON.stringify(evalRes.originalPhotoHashes),
      JSON.stringify(evalRes.resolutionPhotoHashes),
      evalRes.verdict,
      evalRes.confidence,
      JSON.stringify(evalRes.checks),
      JSON.stringify(evalRes.findings),
      evalRes.reusedFromTicketId,
      evalRes.gpsDistanceMeters,
      evalRes.timestampStatus,
      evalRes.imageSimilarityScore,
      evalRes.requiresHumanReview,
      evalRes.reviewStatus
    ]
  );

  // Store summary status on ticket without modifying original proofs
  await db.query(
    `UPDATE public.tickets
        SET evidence_verdict = $2,
            evidence_review_status = $3,
            requires_human_review = requires_human_review OR $4,
            updated_at = NOW()
      WHERE id = $1`,
    [ticket.id, evalRes.verdict, evalRes.reviewStatus, evalRes.verdict === 'RED']
  );

  return { record: ins.rows[0], evaluation: evalRes };
}

module.exports = {
  parseDataUrl,
  sha256Hex,
  computeFingerprint,
  cosineSimilarity,
  extractDimensions,
  haversineMeters,
  analyzePhotoMetadata,
  evaluateEvidence,
  runAndStoreVerification
};
