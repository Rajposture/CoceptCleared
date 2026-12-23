export interface ReplyTarget {
  id: string;
  senderLabel: string;
  snippet: string;
}

export interface ParsedChatBody {
  quote: { sender: string; snippet: string } | null;
  text: string;
}

const QUOTE_HEADER_REGEX = /^> \[([^\]]{1,60})\]: ([^\n]{1,180})\n\n([\s\S]*)$/;

export function stripQuotePrefix(body: string): string {
  const match = body.match(QUOTE_HEADER_REGEX);
  return match ? match[3].trim() : body.trim();
}

export function encodeQuotedReply(replyTo: ReplyTarget | null, text: string): string {
  const cleanText = text.trim();
  if (!replyTo || !cleanText) return cleanText;

  const cleanSender = replyTo.senderLabel.replace(/[\[\]\r\n]/g, ' ').trim().slice(0, 48) || 'Message';
  const cleanSnippet = replyTo.snippet.replace(/[\r\n]+/g, ' ').trim().slice(0, 120) || '📷 Photo';
  const prefix = `> [${cleanSender}]: ${cleanSnippet}\n\n`;
  // Respect backend 1850-character limit gracefully
  const maxBodyLen = Math.max(20, 1840 - prefix.length);
  return `${prefix}${cleanText.slice(0, maxBodyLen)}`;
}

export function parseQuotedReply(body: string): ParsedChatBody {
  if (!body) return { quote: null, text: '' };
  const match = body.match(QUOTE_HEADER_REGEX);
  if (!match) {
    return { quote: null, text: body };
  }
  return {
    quote: {
      sender: match[1].trim(),
      snippet: match[2].trim(),
    },
    text: match[3],
  };
}
