import { EventEmitter } from 'node:events';

export interface ChatMessagePayload {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_role: 'STUDENT' | 'ADMIN';
  body: string;
  attachment_url?: string | null;
  read_at: string | null;
  created_at: string;
}

export interface ChatRealtimeEvent {
  type: 'NEW_MESSAGE' | 'THREAD_UPDATED' | 'MESSAGES_READ' | 'TYPING';
  threadId: string;
  studentId: string;
  message?: ChatMessagePayload;
  status?: 'OPEN' | 'RESOLVED';
  readByRole?: 'STUDENT' | 'ADMIN';
  readAt?: string;
  isTyping?: boolean;
  senderRole?: 'STUDENT' | 'ADMIN';
  lastMessagePreview?: string | null;
  lastMessageAt?: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(500);

const CHANNEL = 'chat_event';

export function emitChatEvent(event: ChatRealtimeEvent): void {
  emitter.emit(CHANNEL, event);
}

export function subscribeChatEvents(listener: (event: ChatRealtimeEvent) => void): () => void {
  emitter.on(CHANNEL, listener);
  return () => {
    emitter.off(CHANNEL, listener);
  };
}
