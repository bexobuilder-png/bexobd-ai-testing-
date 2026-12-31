export type AiSupportSender = 'customer' | 'ai' | 'agent' | 'system';

export type AiSupportStatus = 'ai' | 'waiting_admin' | 'admin_active' | 'closed';

export interface AiSupportMessage {
  id: string;
  sessionId: string;
  sender: AiSupportSender;
  senderLabel: string;
  text: string;
  createdAt: string;
}

export interface AiSupportSessionSummary {
  id: string;
  userId?: string;
  audience?: 'guest' | 'registered';
  serialNumber: string;
  serialIndex: number;
  visitorName: string;
  visitorPhone?: string;
  userEmail?: string;
  channelTag: 'Chatbot';
  isNew: boolean;
  status: AiSupportStatus;
  unreadByAgent: number;
  agentTyping: boolean;
  assignedAgentName?: string;
  lastMessagePreview: string;
  lastMessageSender: AiSupportSender | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  closedAt?: string | null;
}

export interface AiSupportSessionDetail extends AiSupportSessionSummary {
  messages: AiSupportMessage[];
}

export interface CustomerAiSessionBootstrap {
  session: AiSupportSessionDetail;
  visitorToken?: string;
  reused?: boolean;
}

export interface StoredCustomerAiSessionRef {
  sessionId: string;
  serialNumber: string;
  visitorToken?: string;
  userId?: string;
}

export interface AiSupportAudienceCounts {
  registered: number;
  guest: number;
  unreadRegistered: number;
  unreadGuest: number;
}

