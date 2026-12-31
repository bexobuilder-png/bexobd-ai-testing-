import type { Express, NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AiSupportMessage,
  AiSupportSender,
  AiSupportSessionDetail,
  AiSupportSessionSummary,
  AiSupportStatus,
} from '../src/types/aiSupport.js';
import {
  buildProviderUnavailableFallback,
  matchBexobdFaq,
} from '../shared/bexobdFaq.js';

const EXPRESS_GEMINI_SYSTEM_PROMPT = `You are BexoBD Dropshipping's customer support assistant.
Answer politely and concisely in Bengali (or English if the customer asks in English).
Standard delivery charges: Dhaka City 70 BDT, Sub-Dhaka 100 BDT, Outside Dhaka 130 BDT. Same-day dispatch before 3:00 PM.
NEVER share wholesale/reseller purchase prices, cost prices, personal customer data, or secrets.`;

async function callGeminiSupportExpress(
  history: AiSupportMessage[],
  latestText: string,
  isGuest: boolean
): Promise<{ ok: true; text: string; escalate: boolean } | { ok: false }> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return { ok: false };

  const contents = history
    .filter((m) => m.sender !== 'system')
    .slice(-10)
    .map((m) => ({
      role: m.sender === 'customer' ? 'user' : 'model',
      parts: [{ text: m.text.slice(0, 1000) }],
    }));
  if (contents.length === 0 || contents[contents.length - 1].role !== 'user') {
    contents.push({ role: 'user', parts: [{ text: latestText }] });
  }
  const systemPrompt = isGuest
    ? `${EXPRESS_GEMINI_SYSTEM_PROMPT}\nNOTE: Caller is a GUEST; ask them to log in for personal account/order info.`
    : EXPRESS_GEMINI_SYSTEM_PROMPT;

  for (const candidate of [
    { model: 'gemini-2.5-flash', timeoutMs: 16_000 },
    { model: 'gemini-2.5-flash-lite', timeoutMs: 9_000 },
  ]) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), candidate.timeoutMs);
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate.model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { temperature: 0.4, maxOutputTokens: 512 },
          }),
          signal: controller.signal,
        }
      );
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) break;
        continue;
      }
      const data = (await resp.json().catch(() => null)) as any;
      const parts = data?.candidates?.[0]?.content?.parts;
      const rawText = Array.isArray(parts)
        ? parts.map((p: any) => String(p?.text || '')).join('\n').trim()
        : '';
      if (!rawText) continue;
      const escalate = rawText.includes('[ESCALATE_ADMIN]');
      const cleaned = rawText.replace(/\[ESCALATE_ADMIN\]/g, '').replace(/<[^>]*>/g, '').trim().slice(0, 2000);
      if (cleaned) return { ok: true, text: cleaned, escalate };
    } catch {
      // Fall through to fallback model / local FAQ
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false };
}

interface InternalAiSession extends AiSupportSessionDetail {
  visitorTokenHash: string;
  visitorTokenHashes?: string[];
  clientKeyHash?: string;
  visitorUserId?: string;
}

interface PersistedStorePayload {
  nextSerialIndex: number;
  reservedSerialNumbers?: string[];
  sessions: InternalAiSession[];
}

interface SseTicketEntry {
  userId: string;
  role: 'admin' | 'sub_admin';
  expiresAt: number;
}

const STORE_DIR = path.resolve(process.cwd(), '.bexo_runtime');
const STORE_FILE = path.join(STORE_DIR, 'ai-support-chats.json');
const MAX_STORED_SESSIONS = 300;
const MAX_MESSAGES_PER_SESSION = 200;
const MAX_MESSAGE_LENGTH = 2000;
const TYPING_TTL_MS = 9000;
const TICKET_TTL_MS = 60_000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const SERIAL_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

let storeLoaded = false;
let nextSerialIndex = 1;
const reservedSerialNumbers = new Set<string>();
const sessionsMap = new Map<string, InternalAiSession>();
const typingTimers = new Map<string, NodeJS.Timeout>();
const customerStreams = new Map<string, Set<Response>>();
const agentStreams = new Set<Response>();
const sseTickets = new Map<string, SseTicketEntry>();
let supabaseTableAvailable: boolean | null = null;

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function safeTokenEqual(storedHash: string, rawToken: string): boolean {
  if (!storedHash || !rawToken) return false;
  const candidate = hashToken(rawToken);
  const a = Buffer.from(storedHash, 'hex');
  const b = Buffer.from(candidate, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isSessionAuthorized(session: InternalAiSession, rawToken: string): boolean {
  if (!rawToken) return false;
  if (safeTokenEqual(session.visitorTokenHash, rawToken)) return true;
  if (Array.isArray(session.visitorTokenHashes)) {
    return session.visitorTokenHashes.some((h) => safeTokenEqual(h, rawToken));
  }
  return false;
}

function generateRandomSerialNumber(): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += SERIAL_ALPHABET[crypto.randomInt(0, SERIAL_ALPHABET.length)];
    }
    const candidate = `AI-${code}`;
    if (!reservedSerialNumbers.has(candidate)) {
      reservedSerialNumbers.add(candidate);
      return candidate;
    }
  }
  const fallback = `AI-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  reservedSerialNumbers.add(fallback);
  return fallback;
}

async function resolveOptionalSupabaseUserId(
  req: Request,
  supabaseServer: SupabaseClient
): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const jwt = authHeader.slice(7).trim();
  if (!jwt) return null;
  try {
    const { data, error } = await supabaseServer.auth.getUser(jwt);
    if (error || !data?.user?.id) return null;
    return data.user.id;
  } catch {
    return null;
  }
}

function extractGuestToken(req: Request, fallback?: unknown): string {
  const headerToken = String(req.headers['x-guest-token'] || '').trim();
  if (headerToken) return headerToken.slice(0, 256);
  const raw = String(fallback || '').trim();
  return raw.slice(0, 256);
}

function toSummary(session: InternalAiSession): AiSupportSessionSummary {
  return {
    id: session.id,
    ...(session.visitorUserId ? { userId: session.visitorUserId } : {}),
    audience: session.visitorUserId ? 'registered' : 'guest',
    serialNumber: session.serialNumber,
    serialIndex: session.serialIndex,
    visitorName: session.visitorName,
    visitorPhone: session.visitorPhone || '',
    channelTag: 'Chatbot',
    isNew: session.isNew,
    status: session.status,
    unreadByAgent: session.unreadByAgent,
    agentTyping: session.agentTyping,
    assignedAgentName: session.assignedAgentName,
    lastMessagePreview: session.lastMessagePreview,
    lastMessageSender: session.lastMessageSender,
    messageCount: session.messageCount,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    closedAt: session.closedAt || null,
  };
}

function toDetail(session: InternalAiSession): AiSupportSessionDetail {
  return {
    ...toSummary(session),
    messages: session.messages.slice(-MAX_MESSAGES_PER_SESSION),
  };
}

function ensureStoreLoaded(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStorePayload>;
      if (typeof parsed.nextSerialIndex === 'number' && parsed.nextSerialIndex >= 1) {
        nextSerialIndex = Math.floor(parsed.nextSerialIndex);
      }
      if (Array.isArray(parsed.reservedSerialNumbers)) {
        for (const serial of parsed.reservedSerialNumbers) {
          if (typeof serial === 'string' && serial.trim()) {
            reservedSerialNumbers.add(serial.trim());
          }
        }
      }
      if (Array.isArray(parsed.sessions)) {
        for (const item of parsed.sessions) {
          if (item && typeof item.id === 'string' && typeof item.serialNumber === 'string') {
            reservedSerialNumbers.add(item.serialNumber);
            sessionsMap.set(item.id, {
              ...item,
              channelTag: 'Chatbot',
              agentTyping: false,
              messages: Array.isArray(item.messages) ? item.messages : [],
            });
            if (typeof item.serialIndex === 'number' && item.serialIndex >= nextSerialIndex) {
              nextSerialIndex = item.serialIndex + 1;
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('[AiSupport] Could not load local store, starting fresh:', err);
  }
}

let persistPending = false;
function schedulePersist(): void {
  if (persistPending) return;
  persistPending = true;
  setTimeout(() => {
    persistPending = false;
    try {
      if (!fs.existsSync(STORE_DIR)) {
        fs.mkdirSync(STORE_DIR, { recursive: true });
      }
      const ordered = Array.from(sessionsMap.values()).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      if (ordered.length > MAX_STORED_SESSIONS) {
        for (const overflow of ordered.slice(MAX_STORED_SESSIONS)) {
          sessionsMap.delete(overflow.id);
        }
      }
      const payload: PersistedStorePayload = {
        nextSerialIndex,
        reservedSerialNumbers: Array.from(reservedSerialNumbers),
        sessions: ordered.slice(0, MAX_STORED_SESSIONS),
      };
      const tmpPath = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf-8');
      fs.renameSync(tmpPath, STORE_FILE);
    } catch (err) {
      console.warn('[AiSupport] Failed to persist local chat store:', err);
    }
  }, 50);
}

async function trySyncSessionToSupabase(
  supabaseServer: SupabaseClient,
  hasServiceRoleKey: boolean,
  session: InternalAiSession
): Promise<void> {
  if (!hasServiceRoleKey || supabaseTableAvailable === false) return;
  try {
    const { error } = await supabaseServer.from('ai_support_sessions').upsert({
      id: session.id,
      serial_number: session.serialNumber,
      serial_index: session.serialIndex,
      visitor_token_hash: session.visitorTokenHash,
      visitor_name: session.visitorName,
      visitor_phone: session.visitorPhone || '',
      channel_tag: 'Chatbot',
      is_new: session.isNew,
      status: session.status,
      unread_by_agent: session.unreadByAgent,
      assigned_agent_name: session.assignedAgentName || null,
      last_message_preview: session.lastMessagePreview,
      last_message_sender: session.lastMessageSender,
      message_count: session.messageCount,
      created_at: session.createdAt,
      updated_at: session.updatedAt,
      closed_at: session.closedAt || null,
    });
    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('ai_support_sessions')) {
        supabaseTableAvailable = false;
      }
      return;
    }
    supabaseTableAvailable = true;
  } catch {
    // Non-blocking optional cloud mirror
  }
}

async function trySyncMessageToSupabase(
  supabaseServer: SupabaseClient,
  hasServiceRoleKey: boolean,
  msg: AiSupportMessage
): Promise<void> {
  if (!hasServiceRoleKey || supabaseTableAvailable === false) return;
  try {
    const { error } = await supabaseServer.from('ai_support_messages').upsert({
      id: msg.id,
      session_id: msg.sessionId,
      sender: msg.sender,
      sender_label: msg.senderLabel,
      text: msg.text,
      created_at: msg.createdAt,
    });
    if (error && (error.code === 'PGRST205' || error.message?.includes('ai_support_messages'))) {
      supabaseTableAvailable = false;
    }
  } catch {
    // Non-blocking optional cloud mirror
  }
}

async function hydrateFromSupabaseIfAvailable(
  supabaseServer: SupabaseClient,
  hasServiceRoleKey: boolean
): Promise<void> {
  if (!hasServiceRoleKey || supabaseTableAvailable === false) return;
  try {
    const { data: rows, error } = await supabaseServer
      .from('ai_support_sessions')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(MAX_STORED_SESSIONS);

    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('ai_support_sessions')) {
        supabaseTableAvailable = false;
      }
      return;
    }
    supabaseTableAvailable = true;
    if (!Array.isArray(rows) || rows.length === 0) return;

    const sessionIds = rows.map((r: any) => String(r.id));
    const { data: msgRows } = await supabaseServer
      .from('ai_support_messages')
      .select('*')
      .in('session_id', sessionIds)
      .order('created_at', { ascending: true });

    const msgsBySession = new Map<string, AiSupportMessage[]>();
    if (Array.isArray(msgRows)) {
      for (const m of msgRows) {
        const sid = String(m.session_id);
        const list = msgsBySession.get(sid) || [];
        list.push({
          id: String(m.id),
          sessionId: sid,
          sender: m.sender as AiSupportSender,
          senderLabel: String(m.sender_label || ''),
          text: String(m.text || ''),
          createdAt: String(m.created_at),
        });
        msgsBySession.set(sid, list);
      }
    }

    for (const r of rows) {
      const id = String(r.id);
      const serialIndex = Number(r.serial_index) || 1;
      if (serialIndex >= nextSerialIndex) {
        nextSerialIndex = serialIndex + 1;
      }
      if (!sessionsMap.has(id)) {
        const serialNumber = String(r.serial_number || generateRandomSerialNumber());
        reservedSerialNumbers.add(serialNumber);
        sessionsMap.set(id, {
          id,
          serialNumber,
          serialIndex,
          visitorTokenHash: String(r.visitor_token_hash || ''),
          visitorName: String(r.visitor_name || 'কাস্টমার'),
          visitorPhone: String(r.visitor_phone || ''),
          channelTag: 'Chatbot',
          isNew: Boolean(r.is_new),
          status: (r.status === 'open' || r.status === 'new' ? 'ai' : r.status === 'waiting' ? 'waiting_admin' : r.status === 'active' ? 'admin_active' : r.status || 'ai') as AiSupportStatus,
          unreadByAgent: Number(r.unread_by_agent) || 0,
          agentTyping: false,
          assignedAgentName: r.assigned_agent_name ? String(r.assigned_agent_name) : undefined,
          lastMessagePreview: String(r.last_message_preview || ''),
          lastMessageSender: (r.last_message_sender || null) as AiSupportSender | null,
          messageCount: Number(r.message_count) || 0,
          createdAt: String(r.created_at),
          updatedAt: String(r.updated_at),
          closedAt: r.closed_at ? String(r.closed_at) : null,
          messages: msgsBySession.get(id) || [],
        });
      }
    }
    schedulePersist();
  } catch {
    // Graceful fallback to local JSON store
  }
}

function writeSseEvent(res: Response, eventName: string, data: unknown): void {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Client connection closed
  }
}

function broadcastToCustomer(sessionId: string, eventName: string, data: unknown): void {
  const listeners = customerStreams.get(sessionId);
  if (!listeners || listeners.size === 0) return;
  for (const res of listeners) {
    writeSseEvent(res, eventName, data);
  }
}

function broadcastToAgents(eventName: string, data: unknown): void {
  if (agentStreams.size === 0) return;
  for (const res of agentStreams) {
    writeSseEvent(res, eventName, data);
  }
}

function setupSseHeaders(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
}

function setTypingState(session: InternalAiSession, isTyping: boolean): void {
  const existingTimer = typingTimers.get(session.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    typingTimers.delete(session.id);
  }

  const changed = session.agentTyping !== isTyping;
  session.agentTyping = isTyping;

  if (isTyping) {
    const timer = setTimeout(() => {
      const current = sessionsMap.get(session.id);
      if (current && current.agentTyping) {
        current.agentTyping = false;
        broadcastToCustomer(current.id, 'agent:typing', { sessionId: current.id, isTyping: false });
        broadcastToAgents('session:updated', { session: toSummary(current) });
      }
      typingTimers.delete(session.id);
    }, TYPING_TTL_MS);
    timer.unref?.();
    typingTimers.set(session.id, timer);
  }

  if (changed || isTyping) {
    broadcastToCustomer(session.id, 'agent:typing', { sessionId: session.id, isTyping });
    broadcastToAgents('session:updated', { session: toSummary(session) });
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\0/g, '')
    .trim()
    .slice(0, maxLen);
}

function resolveClientIpKey(req: Request, bucket: string): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.socket.remoteAddress || 'unknown';
  return `ai_support:${bucket}:${ip}`;
}

export interface RegisterAiSupportOptions {
  app: Express;
  supabaseServer: SupabaseClient;
  hasServiceRoleKey: boolean;
  requireAdminOrSubAdminAuth: (req: Request, res: Response, next: NextFunction) => void;
  checkRateLimit: (key: string, limitPerMinute?: number) => { allowed: boolean; remaining: number; resetTime: number };
}

export function registerAiSupportRoutes({
  app,
  supabaseServer,
  hasServiceRoleKey,
  requireAdminOrSubAdminAuth,
  checkRateLimit,
}: RegisterAiSupportOptions): void {
  ensureStoreLoaded();
  void hydrateFromSupabaseIfAvailable(supabaseServer, hasServiceRoleKey);

  // Clean up expired one-time SSE tickets periodically
  const ticketCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [ticket, entry] of sseTickets.entries()) {
      if (entry.expiresAt <= now) {
        sseTickets.delete(ticket);
      }
    }
  }, 60_000);
  ticketCleanupTimer.unref?.();

  // ---------------------------------------------------------------------------
  // CUSTOMER ENDPOINTS (Public, scoped by per-session visitorToken)
  // ---------------------------------------------------------------------------

  app.post('/api/ai-support/sessions', async (req: Request, res: Response) => {
    const rl = checkRateLimit(resolveClientIpKey(req, 'create'), 25);
    if (!rl.allowed) {
      res.status(429).json({
        success: false,
        error: 'অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
      });
      return;
    }

    ensureStoreLoaded();
    const visitorName = sanitizeText(req.body?.visitorName, 80) || 'কাস্টমার';
    const visitorPhone = sanitizeText(req.body?.visitorPhone, 30);
    const clientKey = sanitizeText(req.body?.clientKey, 128);
    const existingSessionId = sanitizeText(req.body?.existingSessionId, 100);
    const existingVisitorToken = sanitizeText(req.body?.existingVisitorToken, 128);
    const clientKeyHash = clientKey ? hashToken(clientKey) : '';
    const visitorUserId = await resolveOptionalSupabaseUserId(req, supabaseServer);

    // Every person gets only ONE reserved chat session and ONE reserved randomized serial number
    let existingSession: InternalAiSession | undefined;
    if (visitorUserId) {
      existingSession = Array.from(sessionsMap.values()).find(
        (s) => s.visitorUserId && s.visitorUserId === visitorUserId
      );
    }
    if (!existingSession && clientKeyHash) {
      existingSession = Array.from(sessionsMap.values()).find(
        (s) => s.clientKeyHash && s.clientKeyHash === clientKeyHash
      );
    }
    if (!existingSession && existingSessionId && existingVisitorToken) {
      const candidate = sessionsMap.get(existingSessionId);
      if (candidate && isSessionAuthorized(candidate, existingVisitorToken)) {
        existingSession = candidate;
      }
    }

    if (existingSession) {
      let dirty = false;
      if (visitorUserId && !existingSession.visitorUserId) {
        existingSession.visitorUserId = visitorUserId;
        dirty = true;
      }
      if (clientKeyHash && !existingSession.clientKeyHash) {
        existingSession.clientKeyHash = clientKeyHash;
        dirty = true;
      }
      if (visitorName && visitorName !== 'কাস্টমার' && existingSession.visitorName === 'কাস্টমার') {
        existingSession.visitorName = visitorName;
        dirty = true;
      }
      if (visitorPhone && !existingSession.visitorPhone) {
        existingSession.visitorPhone = visitorPhone;
        dirty = true;
      }

      const issuedToken =
        existingVisitorToken && isSessionAuthorized(existingSession, existingVisitorToken)
          ? existingVisitorToken
          : crypto.randomBytes(24).toString('hex');
      if (!isSessionAuthorized(existingSession, issuedToken)) {
        const existingHashes = Array.isArray(existingSession.visitorTokenHashes)
          ? existingSession.visitorTokenHashes
          : [existingSession.visitorTokenHash];
        existingSession.visitorTokenHashes = [...existingHashes, hashToken(issuedToken)].slice(-5);
      }

      if (dirty) {
        void trySyncSessionToSupabase(supabaseServer, hasServiceRoleKey, existingSession);
        broadcastToAgents('session:updated', { session: toSummary(existingSession) });
      }
      schedulePersist();

      res.status(200).json({
        success: true,
        session: toDetail(existingSession),
        visitorToken: issuedToken,
        reused: true,
      });
      return;
    }

    const serialIndex = nextSerialIndex++;
    const serialNumber = generateRandomSerialNumber();
    const id = `ais_${crypto.randomUUID()}`;
    const visitorToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(visitorToken);
    const nowIso = new Date().toISOString();

    const welcomeMessage: AiSupportMessage = {
      id: `aim_${crypto.randomUUID()}`,
      sessionId: id,
      sender: 'system',
      senderLabel: 'BexoBD সাপোর্ট',
      text: `BexoBD সাপোর্ট ডেস্কে স্বাগতম (সিরিয়াল #${serialNumber})। প্রোডাক্ট, অর্ডার, ডেলিভারি চার্জ, রিসেলিং বা পেআউট বিষয়ে আপনার প্রশ্ন এখানে লিখুন`,
      createdAt: nowIso,
    };

    const newSession: InternalAiSession = {
      id,
      serialNumber,
      serialIndex,
      visitorTokenHash: tokenHash,
      visitorTokenHashes: [tokenHash],
      ...(clientKeyHash ? { clientKeyHash } : {}),
      ...(visitorUserId ? { visitorUserId } : {}),
      visitorName,
      visitorPhone,
      channelTag: 'Chatbot',
      isNew: true,
      status: 'ai',
      unreadByAgent: 1,
      agentTyping: false,
      lastMessagePreview: 'নতুন চ্যাটবট সেশন শুরু হয়েছে',
      lastMessageSender: 'system',
      messageCount: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      closedAt: null,
      messages: [welcomeMessage],
    };

    sessionsMap.set(id, newSession);
    schedulePersist();
    void trySyncSessionToSupabase(supabaseServer, hasServiceRoleKey, newSession);
    void trySyncMessageToSupabase(supabaseServer, hasServiceRoleKey, welcomeMessage);

    broadcastToAgents('session:created', { session: toSummary(newSession) });

    res.status(201).json({
      success: true,
      session: toDetail(newSession),
      visitorToken,
      reused: false,
    });
  });

  app.get('/api/ai-support/sessions/:id', async (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const visitorToken = extractGuestToken(req, req.query.token);
    const hasBearer = Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
    const authedUserId = hasBearer ? await resolveOptionalSupabaseUserId(req, supabaseServer) : null;
    if (hasBearer && !authedUserId) {
      res.status(401).json({ success: false, error: 'আপনার লগইন সেশনের মেয়াদ শেষ বা অবৈধ। পুনরায় লগইন করুন।' });
      return;
    }
    const session = sessionsMap.get(sessionId);

    if (!session) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }
    if (session.visitorUserId) {
      if (!authedUserId || session.visitorUserId !== authedUserId) {
        res.status(403).json({ success: false, error: 'এই চ্যাট সেশনে প্রবেশের অনুমতি নেই।' });
        return;
      }
    } else if (!isSessionAuthorized(session, visitorToken)) {
      res.status(403).json({ success: false, error: 'এই চ্যাট সেশনে প্রবেশের অনুমতি নেই।' });
      return;
    }

    res.json({ success: true, session: toDetail(session) });
  });

  app.post('/api/ai-support/sessions/:id/messages', async (req: Request, res: Response) => {
    const rl = checkRateLimit(resolveClientIpKey(req, 'msg'), 60);
    if (!rl.allowed) {
      res.status(429).json({
        success: false,
        error: 'একটু ধীরে মেসেজ পাঠান, কিছুক্ষণ পর আবার চেষ্টা করুন।',
      });
      return;
    }

    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const visitorToken = extractGuestToken(req, req.body?.visitorToken);
    const text = sanitizeText(req.body?.text, MAX_MESSAGE_LENGTH);
    const hasBearer = Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
    const authedUserId = hasBearer ? await resolveOptionalSupabaseUserId(req, supabaseServer) : null;
    if (hasBearer && !authedUserId) {
      res.status(401).json({ success: false, error: 'আপনার লগইন সেশনের মেয়াদ শেষ বা অবৈধ। পুনরায় লগইন করুন।' });
      return;
    }

    const session = sessionsMap.get(sessionId);
    if (!session) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }
    if (session.visitorUserId) {
      if (!authedUserId || session.visitorUserId !== authedUserId) {
        res.status(403).json({ success: false, error: 'অনুমতি নেই।' });
        return;
      }
    } else if (!isSessionAuthorized(session, visitorToken)) {
      res.status(403).json({ success: false, error: 'অনুমতি নেই।' });
      return;
    }
    if (!text) {
      res.status(400).json({ success: false, error: 'অনুগ্রহ করে একটি মেসেজ লিখুন।' });
      return;
    }

    const nowIso = new Date().toISOString();
    const message: AiSupportMessage = {
      id: `aim_${crypto.randomUUID()}`,
      sessionId: session.id,
      sender: 'customer',
      senderLabel: session.visitorName || 'কাস্টমার',
      text,
      createdAt: nowIso,
    };

    session.messages.push(message);
    if (session.messages.length > MAX_MESSAGES_PER_SESSION) {
      session.messages = session.messages.slice(-MAX_MESSAGES_PER_SESSION);
    }

    session.messageCount = session.messages.length;
    session.lastMessagePreview = text.slice(0, 120);
    session.lastMessageSender = 'customer';
    session.updatedAt = nowIso;
    session.unreadByAgent += 1;
    // Generate immediate AI / local FAQ reply when session is not actively handled by a human agent
    const wasAdminActive = session.status === 'admin_active';
    if (session.status === 'closed') {
      session.closedAt = null;
      session.isNew = true;
    }

    let aiMessage: AiSupportMessage | null = null;
    if (!wasAdminActive) {
      const isGuest = !session.visitorUserId;
      let replyText = '';
      let shouldEscalate = false;

      const geminiResult = await callGeminiSupportExpress(session.messages, text, isGuest);
      if (geminiResult.ok) {
        replyText = geminiResult.text;
        shouldEscalate = geminiResult.escalate;
      } else {
        const faq = matchBexobdFaq(text, isGuest);
        if (faq) {
          replyText = faq.text;
          shouldEscalate = faq.escalate;
        } else {
          const fallback = buildProviderUnavailableFallback(text, isGuest);
          replyText = fallback.text;
          shouldEscalate = fallback.escalate;
        }
      }

      const aiNowIso = new Date().toISOString();
      aiMessage = {
        id: `aim_${crypto.randomUUID()}`,
        sessionId: session.id,
        sender: 'ai',
        senderLabel: 'BexoBD AI',
        text: replyText,
        createdAt: aiNowIso,
      };
      session.messages.push(aiMessage);
      if (session.messages.length > MAX_MESSAGES_PER_SESSION) {
        session.messages = session.messages.slice(-MAX_MESSAGES_PER_SESSION);
      }
      session.messageCount = session.messages.length;
      session.lastMessagePreview = replyText.slice(0, 120);
      session.lastMessageSender = 'ai';
      session.updatedAt = aiNowIso;
      session.status = shouldEscalate ? 'waiting_admin' : 'ai';
    } else {
      session.status = 'waiting_admin';
    }

    schedulePersist();
    void trySyncSessionToSupabase(supabaseServer, hasServiceRoleKey, session);
    void trySyncMessageToSupabase(supabaseServer, hasServiceRoleKey, message);
    if (aiMessage) {
      void trySyncMessageToSupabase(supabaseServer, hasServiceRoleKey, aiMessage);
    }

    const summary = toSummary(session);
    broadcastToCustomer(session.id, 'message:created', { message, session: summary });
    broadcastToAgents('message:created', { message, session: summary });
    if (aiMessage) {
      broadcastToCustomer(session.id, 'message:created', { message: aiMessage, session: summary });
      broadcastToAgents('message:created', { message: aiMessage, session: summary });
    }

    res.status(201).json({ success: true, message, aiMessage, session: summary });
  });

  app.get('/api/ai-support/sessions/:id/stream', async (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const visitorToken = extractGuestToken(req, req.query.token);
    const hasBearer = Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
    const authedUserId = hasBearer ? await resolveOptionalSupabaseUserId(req, supabaseServer) : null;
    const session = sessionsMap.get(sessionId);

    if (!session) {
      res.status(404).end();
      return;
    }
    if (session.visitorUserId) {
      if (!authedUserId || session.visitorUserId !== authedUserId) {
        res.status(403).end();
        return;
      }
    } else if (!isSessionAuthorized(session, visitorToken)) {
      res.status(403).end();
      return;
    }

    setupSseHeaders(res);

    let listeners = customerStreams.get(sessionId);
    if (!listeners) {
      listeners = new Set<Response>();
      customerStreams.set(sessionId, listeners);
    }
    listeners.add(res);

    writeSseEvent(res, 'session:init', { session: toDetail(session) });

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, HEARTBEAT_INTERVAL_MS);

    req.on('close', () => {
      clearInterval(heartbeat);
      const set = customerStreams.get(sessionId);
      if (set) {
        set.delete(res);
        if (set.size === 0) customerStreams.delete(sessionId);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // SUB-ADMIN / ADMIN AI SUPPORT ENDPOINTS
  // ---------------------------------------------------------------------------

  app.post('/api/sub-admin/ai-support/stream-token', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    const actorUser = (req as any).actorUser;
    const actorRole = (req as any).actorRole as 'admin' | 'sub_admin';
    const ticket = crypto.randomBytes(24).toString('hex');
    sseTickets.set(ticket, {
      userId: actorUser?.id || 'unknown',
      role: actorRole || 'sub_admin',
      expiresAt: Date.now() + TICKET_TTL_MS,
    });
    res.json({ success: true, ticket });
  });

  app.get('/api/sub-admin/ai-support/stream', (req: Request, res: Response) => {
    const ticket = String(req.query.ticket || '').trim();
    const entry = sseTickets.get(ticket);
    if (!entry || entry.expiresAt <= Date.now()) {
      res.status(401).end();
      return;
    }
    sseTickets.delete(ticket);

    ensureStoreLoaded();
    setupSseHeaders(res);
    agentStreams.add(res);

    const sessions = Array.from(sessionsMap.values())
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map(toSummary);

    writeSseEvent(res, 'sessions:init', { sessions });

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, HEARTBEAT_INTERVAL_MS);

    req.on('close', () => {
      clearInterval(heartbeat);
      agentStreams.delete(res);
    });
  });

  app.get('/api/sub-admin/ai-support/sessions', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    ensureStoreLoaded();
    const statusFilter = String(req.query.status || 'all').toLowerCase().trim();
    const audienceFilter = String(req.query.audience || 'all').toLowerCase().trim();
    const search = sanitizeText(req.query.q, 80).toLowerCase();
    const limitParam = Number(req.query.limit || 50);
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, limitParam)) : 50;
    const offsetParam = Number(req.query.offset || 0);
    const offset = Number.isFinite(offsetParam) ? Math.max(0, offsetParam) : 0;

    const allSessions = Array.from(sessionsMap.values());
    const counts = {
      registered: 0,
      guest: 0,
      unreadRegistered: 0,
      unreadGuest: 0,
    };
    for (const s of allSessions) {
      if (s.visitorUserId) {
        counts.registered += 1;
        if (s.unreadByAgent > 0) counts.unreadRegistered += 1;
      } else {
        counts.guest += 1;
        if (s.unreadByAgent > 0) counts.unreadGuest += 1;
      }
    }

    let list = allSessions;

    if (audienceFilter === 'guest') {
      list = list.filter((s) => !s.visitorUserId);
    } else if (audienceFilter === 'registered') {
      list = list.filter((s) => Boolean(s.visitorUserId));
    }

    if (statusFilter === 'ai' || statusFilter === 'waiting_admin' || statusFilter === 'admin_active' || statusFilter === 'closed') {
      list = list.filter((s) => s.status === statusFilter);
    }

    if (search) {
      list = list.filter(
        (s) =>
          s.serialNumber.toLowerCase().includes(search) ||
          s.visitorName.toLowerCase().includes(search) ||
          (s.visitorPhone || '').toLowerCase().includes(search) ||
          s.lastMessagePreview.toLowerCase().includes(search)
      );
    }

    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    const paginated = list.slice(offset, offset + limit);

    res.json({
      success: true,
      sessions: paginated.map(toSummary),
      total: list.length,
      counts,
    });
  });

  app.get('/api/sub-admin/ai-support/sessions/:id', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const session = sessionsMap.get(sessionId);
    if (!session) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }

    // Opening a chat acknowledges unread messages while keeping serial number & chatbot remark intact
    if (session.unreadByAgent > 0 || session.isNew) {
      session.unreadByAgent = 0;
      if (session.isNew && session.status !== 'ai') {
        session.isNew = false;
      }
      schedulePersist();
      void trySyncSessionToSupabase(supabaseServer, hasServiceRoleKey, session);
      broadcastToAgents('session:updated', { session: toSummary(session) });
    }

    res.json({ success: true, session: toDetail(session) });
  });

  app.post('/api/sub-admin/ai-support/sessions/:id/typing', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const session = sessionsMap.get(sessionId);
    if (!session) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }

    const isTyping = Boolean(req.body?.isTyping);
    setTypingState(session, isTyping);
    res.json({ success: true });
  });

  app.post('/api/sub-admin/ai-support/sessions/:id/reply', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const text = sanitizeText(req.body?.text, MAX_MESSAGE_LENGTH);
    const session = sessionsMap.get(sessionId);

    if (!session) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }
    if (!text) {
      res.status(400).json({ success: false, error: 'উত্তর লিখে পাঠান।' });
      return;
    }

    const actorUser = (req as any).actorUser;
    const actorName =
      sanitizeText(actorUser?.user_metadata?.personal_name || actorUser?.user_metadata?.full_name, 60) ||
      'Muse Agent';

    const nowIso = new Date().toISOString();
    const message: AiSupportMessage = {
      id: `aim_${crypto.randomUUID()}`,
      sessionId: session.id,
      sender: 'agent',
      senderLabel: 'BexoBD সাপোর্ট',
      text,
      createdAt: nowIso,
    };

    session.messages.push(message);
    if (session.messages.length > MAX_MESSAGES_PER_SESSION) {
      session.messages = session.messages.slice(-MAX_MESSAGES_PER_SESSION);
    }

    session.messageCount = session.messages.length;
    session.lastMessagePreview = text.slice(0, 120);
    session.lastMessageSender = 'agent';
    session.updatedAt = nowIso;
    session.isNew = false;
    session.unreadByAgent = 0;
    session.assignedAgentName = actorName;
    session.status = 'admin_active';
    session.closedAt = null;

    setTypingState(session, false);
    schedulePersist();
    void trySyncSessionToSupabase(supabaseServer, hasServiceRoleKey, session);
    void trySyncMessageToSupabase(supabaseServer, hasServiceRoleKey, message);

    const summary = toSummary(session);
    broadcastToCustomer(session.id, 'message:created', { message, session: summary });
    broadcastToAgents('message:created', { message, session: summary });

    res.status(201).json({ success: true, message, session: summary });
  });

  app.patch('/api/sub-admin/ai-support/sessions/:id/status', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const nextStatus = String(req.body?.status || '').toLowerCase().trim();
    const session = sessionsMap.get(sessionId);

    if (!session) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }
    if (nextStatus !== 'ai' && nextStatus !== 'waiting_admin' && nextStatus !== 'admin_active' && nextStatus !== 'closed') {
      res.status(400).json({ success: false, error: "শুধুমাত্র 'ai', 'waiting_admin', 'admin_active' অথবা 'closed' স্ট্যাটাস দেওয়া যাবে।" });
      return;
    }

    const nowIso = new Date().toISOString();
    session.status = nextStatus as AiSupportStatus;
    session.isNew = false;
    session.unreadByAgent = 0;
    session.updatedAt = nowIso;
    session.closedAt = nextStatus === 'closed' ? nowIso : null;
    if (nextStatus === 'closed') {
      setTypingState(session, false);
    }

    schedulePersist();
    void trySyncSessionToSupabase(supabaseServer, hasServiceRoleKey, session);

    const summary = toSummary(session);
    broadcastToCustomer(session.id, 'session:updated', { session: summary });
    broadcastToAgents('session:updated', { session: summary });

    res.json({ success: true, session: summary });
  });

  app.delete('/api/sub-admin/ai-support/sessions/:id', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
    ensureStoreLoaded();
    const sessionId = String(req.params.id || '').trim();
    const existed = sessionsMap.delete(sessionId);
    if (!existed) {
      res.status(404).json({ success: false, error: 'চ্যাট সেশনটি পাওয়া যায়নি।' });
      return;
    }

    const existingTimer = typingTimers.get(sessionId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      typingTimers.delete(sessionId);
    }

    schedulePersist();
    if (hasServiceRoleKey && supabaseTableAvailable !== false) {
      void supabaseServer.from('ai_support_sessions').delete().eq('id', sessionId);
    }

    broadcastToCustomer(sessionId, 'session:deleted', { sessionId });
    broadcastToAgents('session:deleted', { sessionId });

    res.json({ success: true });
  });
}
